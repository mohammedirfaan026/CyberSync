"""Tests for background worker job leasing, retry handling, and analytics reconciliation."""

from __future__ import annotations

from apps.api.seed import MEM_MANAGER_ID, MEM_OPS_ID


def _auth_header(client, membership_id: str) -> dict[str, str]:
    r = client.post("/v1/auth/login", json={"membership_id": membership_id})
    assert r.status_code == 200
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_async_worker_job_lease_and_analytics_reconciliation(api_client):
    from apps.api.db import session_scope
    from apps.api.worker import run_worker_tick

    ops_hdr = _auth_header(api_client, MEM_OPS_ID)
    mgr_hdr = _auth_header(api_client, MEM_MANAGER_ID)

    # Enqueue async evidence extraction job (not inline)
    sample_txt = (
        b"Organization: Sahyadri Diagnostic Centre\n"
        b"Department: Cytogenetics\n"
        b"Product Interest: OncoScreen NGS Panel\n"
        b"Territory: BLR-CENTRAL\n"
        b"Segment: laboratory\n"
    )
    up = api_client.post(
        "/v1/evidence/uploads",
        files={"file": ("reg.txt", sample_txt, "text/plain")},
        data={"source": "conference", "async_mode": "true"},
        headers=ops_hdr,
    )
    assert up.status_code == 202
    job_id = up.json()["job_id"]
    assert up.json()["status"] == "queued"

    # Run background worker tick
    with session_scope() as db:
        stats = run_worker_tick(db)
        assert stats["jobs_processed"] == 1

    job_status = api_client.get(f"/v1/jobs/{job_id}", headers=ops_hdr).json()
    assert job_status["status"] == "completed"
    assert job_status["result"]["extracted_fields"]["department"] == "Cytogenetics"

    # Analytics denominators reconcile with underlying records
    ov = api_client.get("/v1/analytics/overview", headers=mgr_hdr).json()
    funnel = ov["funnel"]
    health = ov["pipeline_health"]
    assert funnel["raw_submissions"] == funnel["canonical_leads"] + funnel["repeat_duplicates"]
    assert len(ov["drilldowns"]["open"]) == health["open_opportunities"]
    assert len(ov["drilldowns"]["stalled"]) == health["stalled_opportunities"]
    assert len(ov["drilldowns"]["uncovered"]) == health["uncovered_opportunities"]
