"""Time the management endpoint against a disposable, synthetic SQLite workspace."""

import json
import os
from pathlib import Path
from statistics import median, quantiles
from tempfile import TemporaryDirectory
from time import perf_counter


def main() -> None:
    with TemporaryDirectory(prefix="cybersync-benchmark-") as directory:
        root = Path(directory)
        os.environ["DATABASE_URL"] = f"sqlite:///{(root / 'bench.db').as_posix()}"
        os.environ["DEMO_MODE"] = "true"
        os.environ["STORAGE_DIR"] = str(root / "storage")

        from fastapi.testclient import TestClient

        from apps.api.db import get_engine, session_scope
        from apps.api.main import app
        from apps.api.models import Assignment, Lead, Membership, Opportunity
        from apps.api.seed import MEM_MANAGER_ID, TENANT_DEMO_ID

        try:
            with TestClient(app) as client:
                with session_scope() as db:
                    db.execute(Membership.__table__.insert(), [
                        dict(id=f"bench-rep-{i}", tenant_id=TENANT_DEMO_ID, auth_user_id=f"bench-user-{i}",
                             email=f"bench-{i}@example.test", full_name=f"Fixture Rep {i}", role="rep", capacity=12)
                        for i in range(100)
                    ])
                    db.execute(Lead.__table__.insert(), [
                        dict(id=f"bench-lead-{i}", tenant_id=TENANT_DEMO_ID, source="conference",
                             territory="BLR-CENTRAL", status="qualified" if i < 1_000 else "ready")
                        for i in range(10_000)
                    ])
                    db.execute(Opportunity.__table__.insert(), [
                        dict(id=f"bench-opp-{i}", tenant_id=TENANT_DEMO_ID, originating_lead_id=f"bench-lead-{i}",
                             territory="BLR-CENTRAL", segment="hospital", product="Fixture Product", therapy_area="diagnostics")
                        for i in range(1_000)
                    ])
                    db.execute(Assignment.__table__.insert(), [
                        dict(tenant_id=TENANT_DEMO_ID, opportunity_id=f"bench-opp-{i}",
                             rep_membership_id=f"bench-rep-{i % 100}", decision_mode="manual", policy_version=1)
                        for i in range(1_000)
                    ])
                login = client.post("/v1/auth/login", json={"membership_id": MEM_MANAGER_ID})
                login.raise_for_status()
                auth = {"Authorization": f"Bearer {login.json()['access_token']}"}
                samples = []
                errors = 0
                for index in range(23):
                    started = perf_counter()
                    result = client.get("/v1/analytics/overview", headers=auth)
                    elapsed = (perf_counter() - started) * 1000
                    if index >= 3:
                        samples.append(elapsed)
                        errors += int(not result.is_success)
                print(json.dumps({
                    "workload": "10,000 additional leads, 1,000 open assignments and 100 reps",
                    "db": "SQLite", "warmup_requests": 3, "measured_requests": len(samples),
                    "api_p50_ms": round(median(samples), 1),
                    "api_p95_ms": round(quantiles(samples, n=100, method="inclusive")[94], 1),
                    "errors": errors,
                }, indent=2))
        finally:
            get_engine().dispose()


if __name__ == "__main__":
    main()
