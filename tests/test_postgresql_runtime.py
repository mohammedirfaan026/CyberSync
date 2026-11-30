"""Use a dedicated disposable PostgreSQL database via CYBERSYNC_TEST_POSTGRES_DSN."""

import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

import jwt
import psycopg
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from psycopg import sql
from psycopg.conninfo import make_conninfo
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

from scripts.migrate import migrate


@pytest.fixture
def postgres_runtime(monkeypatch, tmp_path):
    dsn = os.environ.get("CYBERSYNC_TEST_POSTGRES_DSN")
    if not dsn:
        pytest.skip("CYBERSYNC_TEST_POSTGRES_DSN is not configured")

    from apps.api import auth, db
    from apps.api.main import app

    suffix = uuid4().hex[:14]
    schema = sql.Identifier(f"crm_test_{suffix}")
    role_name = f"crm_test_role_{suffix}"
    role = sql.Identifier(role_name)
    password = uuid4().hex
    tenant, other_tenant, membership, subject, other_subject = (str(uuid4()) for _ in range(5))
    with psycopg.connect(dsn, autocommit=True) as owner:
        owner.execute(sql.SQL("CREATE SCHEMA {}").format(schema))
        owner.execute(sql.SQL("CREATE ROLE {} LOGIN PASSWORD {}").format(role, sql.Literal(password)))
        owner.execute(sql.SQL("SET search_path TO {}").format(schema))
        try:
            assert migrate(owner) == ["001_schema.sql", "002_runtime_alignment.sql", "003_public_inquiry_receipts.sql"]
            assert migrate(owner) == []
            owner.execute(sql.SQL("GRANT USAGE ON SCHEMA {} TO {}").format(schema, role))
            owner.execute(sql.SQL("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA {} TO {}").format(schema, role))
            for tenant_id, name, member_id, user_id in [
                (tenant, "Commercial team", membership, subject),
                (other_tenant, "Independent team", str(uuid4()), other_subject),
            ]:
                owner.execute("INSERT INTO tenants (id, name, policy_json) VALUES (%s, %s, '{}')", (tenant_id, name))
                owner.execute(
                    "INSERT INTO memberships (id, tenant_id, auth_user_id, email, full_name, role) "
                    "VALUES (%s, %s, %s, 'manager@example.test', 'Fixture manager', 'manager')",
                    (member_id, tenant_id, user_id),
                )

            restricted_dsn = make_conninfo(dsn, user=role_name, password=password, options=f"-c search_path=crm_test_{suffix}")
            engine = create_engine("postgresql+psycopg://", creator=lambda: psycopg.connect(restricted_dsn))
            try:
                monkeypatch.setattr(db, "_engine", engine)
                monkeypatch.setattr(db, "SessionLocal", sessionmaker(engine, autoflush=False, expire_on_commit=False))
                monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://runtime")
                monkeypatch.setenv("DEMO_MODE", "false")
                monkeypatch.setenv("STORAGE_DIR", str(tmp_path))
                issuer = "https://identity.example.test"
                audience = "authenticated"
                monkeypatch.setenv("JWT_ISSUER", issuer)
                monkeypatch.setenv("JWT_AUDIENCE", audience)
                monkeypatch.setenv("JWKS_URL", issuer + "/keys")
                private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
                keys = SimpleNamespace(get_signing_key_from_jwt=lambda _token: SimpleNamespace(key=private_key.public_key()))
                monkeypatch.setattr(auth, "_signing_keys", lambda _url: keys)
                token = jwt.encode({
                    "iss": issuer, "aud": audience, "sub": subject, "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
                }, private_key, algorithm="RS256")
                with TestClient(app) as client:
                    yield client, db, tenant, other_tenant, membership, token
            finally:
                engine.dispose()
        finally:
            owner.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(schema))
            owner.execute(sql.SQL("DROP ROLE {}").format(role))


def test_postgresql_migrations_identity_rls_and_concurrent_jobs(postgres_runtime):
    from apps.api.models import Job, Membership, PublicFormKey
    from apps.api.worker import run_worker_tick

    client, db_module, tenant, other_tenant, membership, token = postgres_runtime
    headers = {"Authorization": f"Bearer {token}", "X-Tenant-Id": tenant}
    assert client.post("/v1/auth/login", json={"membership_id": membership}).status_code == 404
    assert client.get("/v1/auth/me", headers=headers).json()["membership_id"] == membership
    wrong_workspace = {**headers, "X-Tenant-Id": other_tenant}
    assert client.get("/v1/auth/me", headers=wrong_workspace).status_code == 401

    with db_module.session_scope() as db:
        assert db.scalars(select(Membership.id)).all() == []
        db_module.set_tenant_rls_context(db, tenant)
        assert db.scalars(select(Membership.id)).all() == [membership]
        db.commit()
        assert db.scalars(select(Membership.id)).all() == [membership]
    with db_module.session_scope() as db:
        assert db.scalars(select(Membership.id)).all() == []

    with db_module.session_scope() as db:
        db.add(PublicFormKey(form_key="pg-tenant-form", tenant_id=tenant, active=True, channel_label="website"))
    public = "/v1/public/forms/pg-tenant-form"
    inquiry = client.post(public + "/inquiries", json={
        "organization_name": "PostgreSQL Fixture", "contact_name": "Fixture Contact",
        "product": "OncoTrace Diagnostic Suite",
    })
    assert inquiry.status_code == 202, inquiry.text
    tracking = client.post(public + "/track", json={"tracking_code": inquiry.json()["tracking_code"]})
    assert tracking.status_code == 200
    assert set(tracking.json()) == {"receipt_id", "submitted_at", "status"}

    submitted = client.post(
        "/v1/evidence/uploads", files={"file": ("intake.txt", b"Organization: Fixture hospital\n", "text/plain")},
        data={"source": "conference", "async_mode": "true"}, headers=headers,
    )
    assert submitted.status_code == 202, submitted.text
    job_id = submitted.json()["job_id"]
    with db_module.session_scope() as db:
        db_module.set_tenant_rls_context(db, tenant)
        job = db.get(Job, job_id)
        job.status = "leased"
        job.attempts = 1
        job.lease_deadline = datetime.now(timezone.utc) - timedelta(seconds=5)

    def run():
        with db_module.session_scope() as db:
            return run_worker_tick(db)["jobs_processed"]

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sum(pool.map(lambda _: run(), range(2))) == 1
    assert client.get(f"/v1/jobs/{job_id}", headers=headers).json()["status"] == "completed"


def test_postgresql_approvals_serialize_the_last_rep_slot(postgres_runtime):
    from apps.api.models import Assignment, Lead, Membership, Notification, Opportunity

    client, db_module, tenant, _, _, token = postgres_runtime
    headers = {"Authorization": f"Bearer {token}", "X-Tenant-Id": tenant}
    opportunity_ids = [str(uuid4()), str(uuid4())]
    with db_module.session_scope() as db:
        db_module.set_tenant_rls_context(db, tenant)
        db.add(Membership(
            tenant_id=tenant, auth_user_id=str(uuid4()), email="rep@example.test", full_name="Fixture rep",
            role="rep", capacity=1, skills=["oncology"], territory_set=["BLR-CENTRAL"],
        ))
        for opportunity_id in opportunity_ids:
            lead_id = str(uuid4())
            db.add(Lead(id=lead_id, tenant_id=tenant, source="conference", status="qualified"))
            db.flush()
            db.add(Opportunity(
                id=opportunity_id, tenant_id=tenant, originating_lead_id=lead_id,
                territory="BLR-CENTRAL", therapy_area="oncology", product="Oncology test kit", segment="hospital",
            ))
    previews = [
        client.post("/v1/routing/previews", headers=headers, json={"opportunity_ids": [opp_id]})
        for opp_id in opportunity_ids
    ]
    assert all(response.is_success for response in previews), [response.text for response in previews]

    def approve(preview):
        run = preview.json()
        return client.post(
            f"/v1/routing/runs/{run['run_id']}/commit",
            json={"expected_version": run["version"], "selected_mode": "optimized"},
            headers=headers,
        )

    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(pool.map(approve, previews))
    assert sorted(result.status_code for result in outcomes) == [200, 409], [result.text for result in outcomes]
    with db_module.session_scope() as db:
        db_module.set_tenant_rls_context(db, tenant)
        assert len(db.scalars(select(Assignment.id).where(Assignment.ended_at.is_(None))).all()) == 1
        assert len(db.scalars(select(Notification.id).where(Notification.notification_type == "assignment")).all()) == 1
