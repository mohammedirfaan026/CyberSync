"""Concurrency & transaction-boundary tests for independent approvals claiming a rep's last slot."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from fastapi.testclient import TestClient
from sqlalchemy import select

from apps.api.db import session_scope
from apps.api.models import Assignment, Lead, Notification, Opportunity
from apps.api.seed import MEM_ADMIN_ID, MEM_MANAGER_ID, REP_ANANYA_ID, TENANT_DEMO_ID


def _auth_header(client: TestClient, membership_id: str) -> dict[str, str]:
    r = client.post("/v1/auth/login", json={"membership_id": membership_id})
    assert r.status_code == 200
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_two_simultaneous_independent_approvals_for_last_rep_slot(api_client: TestClient):
    """Exercise two independent routing previews & simultaneous commits for DIFFERENT opportunities
    both targeting Ananya Rao (capacity=3, active=2 -> 1 remaining slot).
    Acceptance:
      - Exactly ONE new active assignment for Ananya (total active = 3, never 4)
      - Exactly ONE new assignment notification
      - Clean 409 conflict / recompute response for the second approval
    """
    mgr_hdr = _auth_header(api_client, MEM_MANAGER_ID)
    adm_hdr = _auth_header(api_client, MEM_ADMIN_ID)

    # Add a second unassigned Oncology opportunity in Bengaluru so BOTH opp-batch-2 and opp-extra target Ananya
    now = datetime(2026, 11, 30, 11, 0, tzinfo=timezone.utc)
    with session_scope() as db:
        db.add(
            Lead(
                id="lead-extra-onco",
                tenant_id=TENANT_DEMO_ID,
                source="conference",
                external_id="CONF-EXTRA-ONCO",
                origin_time=now,
                organization_id="org-apex",
                contact_id="cnt-apex-onco",
                raw_organization_name="Apex Oncology & Multispecialty Hospital",
                department="Pediatric Oncology",
                product="OncoTrace Diagnostic Suite",
                therapy_area="Oncology",
                segment="hospital",
                territory="BLR-CENTRAL",
                intent="quotation_request",
                urgency="immediate",
                estimated_value=2500000,
                status="qualified",
                priority_score=86.0,
                priority_band="high",
                confidence_score=95.0,
            )
        )
        db.flush()
        db.add(
            Opportunity(
                id="opp-extra-onco",
                tenant_id=TENANT_DEMO_ID,
                originating_lead_id="lead-extra-onco",
                organization_id="org-apex",
                contact_id="cnt-apex-onco",
                department="Pediatric Oncology",
                product="OncoTrace Diagnostic Suite",
                therapy_area="Oncology",
                segment="hospital",
                territory="BLR-CENTRAL",
                stage="qualified",
                amount=2500000,
                currency="INR",
                priority_score=86.0,
                opened_at=now,
            )
        )

    # Create two independent previews (one for opp-batch-2, one for opp-extra-onco)
    prev1 = api_client.post("/v1/routing/previews", json={"opportunity_ids": ["opp-batch-2"]}, headers=mgr_hdr).json()
    prev2 = api_client.post("/v1/routing/previews", json={"opportunity_ids": ["opp-extra-onco"]}, headers=adm_hdr).json()

    assert prev1["optimized"]["allocations"][0]["rep_membership_id"] == REP_ANANYA_ID
    assert prev2["optimized"]["allocations"][0]["rep_membership_id"] == REP_ANANYA_ID

    with session_scope() as db:
        notifs_before = len(
            db.execute(
                select(Notification).where(
                    Notification.tenant_id == TENANT_DEMO_ID,
                    Notification.recipient_membership_id == REP_ANANYA_ID,
                    Notification.notification_type == "assignment",
                )
            )
            .scalars()
            .all()
        )
        active_before = len(
            db.execute(
                select(Assignment).where(
                    Assignment.tenant_id == TENANT_DEMO_ID,
                    Assignment.rep_membership_id == REP_ANANYA_ID,
                    Assignment.ended_at.is_(None),
                )
            )
            .scalars()
            .all()
        )
    assert active_before == 2  # capacity = 3 -> 1 slot left

    # Fire both commits concurrently using separate TestClient sessions
    from apps.api.main import app

    def commit_preview(preview: dict, hdr: dict[str, str]):
        with TestClient(app) as c:
            return c.post(
                f"/v1/routing/runs/{preview['run_id']}/commit",
                json={"expected_version": preview["version"], "selected_mode": "optimized"},
                headers=hdr,
            )

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(commit_preview, prev1, mgr_hdr)
        f2 = pool.submit(commit_preview, prev2, adm_hdr)
        r1, r2 = f1.result(), f2.result()

    statuses = sorted([r1.status_code, r2.status_code])
    assert statuses == [200, 409], f"Expected [200, 409], got {statuses}: r1={r1.text}, r2={r2.text}"

    conflict_resp = r1 if r1.status_code == 409 else r2
    assert conflict_resp.json()["detail"]["code"] == "routing_conflict"

    # Verify exact DB state: 1 new active assignment (total 3 = full capacity, never 4) and 1 new notification
    with session_scope() as db:
        active_after = (
            db.execute(
                select(Assignment).where(
                    Assignment.tenant_id == TENANT_DEMO_ID,
                    Assignment.rep_membership_id == REP_ANANYA_ID,
                    Assignment.ended_at.is_(None),
                )
            )
            .scalars()
            .all()
        )
        notifs_after = (
            db.execute(
                select(Notification).where(
                    Notification.tenant_id == TENANT_DEMO_ID,
                    Notification.recipient_membership_id == REP_ANANYA_ID,
                    Notification.notification_type == "assignment",
                )
            )
            .scalars()
            .all()
        )

    assert len(active_after) == 3
    assert len(notifs_after) == notifs_before + 1
