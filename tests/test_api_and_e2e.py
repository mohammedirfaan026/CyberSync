"""End-to-end integration tests covering intake, dedup, routing conflicts, SLA escalations, assistant consent, and tenant/role isolation."""

from __future__ import annotations

import json
from pathlib import Path

from apps.api.seed import (
    MEM_ADMIN_ID,
    MEM_LEADER_ID,
    MEM_MANAGER_ID,
    MEM_OPS_ID,
    MEM_OTHER_TENANT_MGR_ID,
    OTHER_TENANT_LEAD_ID,
    REP_ANANYA_ID,
    REP_KARTHIK_ID,
    REP_ROHAN_ID,
)

FIXTURES_DIR = Path(__file__).resolve().parent.parent / "fixtures"


def _auth_header(client, membership_id: str) -> dict[str, str]:
    r = client.post("/v1/auth/login", json={"membership_id": membership_id})
    assert r.status_code == 200
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_multichannel_intake_public_form_and_csv_reconciliation(api_client):
    # Public form returns neutral 202 receipt without leaking tenant internals
    pub = api_client.post(
        "/v1/public/forms/bls-web-intake-2026/inquiries",
        json={
            "organization_name": "City Heart Hospital",
            "contact_name": "Dr. Naveen Sharma",
            "email": "naveen@cityheart.in",
            "department": "Cardiology",
            "product": "CardioFlow Biomarker Assay",
            "consent_email": True,
        },
    )
    assert pub.status_code == 202
    assert pub.json()["receipt_id"].startswith("RCP-")

    # Multi-channel JSON samples
    ops_hdr = _auth_header(api_client, MEM_OPS_ID)
    samples = json.loads((FIXTURES_DIR / "channel_samples.json").read_text(encoding="utf-8"))
    for item in samples:
        res = api_client.post("/v1/leads", json=item, headers=ops_hdr)
        assert res.status_code == 201
        assert res.json()["lead"]["source"] == item["source"]

    # CSV import with mixed valid, repeat, and rejected rows
    csv_text = (FIXTURES_DIR / "conference_leads.csv").read_text(encoding="utf-8")
    imp = api_client.post("/v1/imports", json={"csv_text": csv_text, "default_source": "conference"}, headers=ops_hdr)
    assert imp.status_code == 202
    counts = imp.json()["result"]["counts"]
    assert imp.json()["result"]["total_rows"] == 5
    assert counts["duplicate"] >= 1
    assert counts["rejected"] >= 1


def test_one_hospital_two_departments_and_repeat_inquiry(api_client):
    ops_hdr = _auth_header(api_client, MEM_OPS_ID)
    mgr_hdr = _auth_header(api_client, MEM_MANAGER_ID)

    # 1. Upload conference registration PDF for Apex Hospital Medical Oncology
    pdf_bytes = (FIXTURES_DIR / "hospital_oncology_registration.pdf").read_bytes()
    up = api_client.post(
        "/v1/evidence/uploads",
        files={"file": ("hospital_oncology_registration.pdf", pdf_bytes, "application/pdf")},
        data={"source": "conference"},
        headers=ops_hdr,
    )
    assert up.status_code == 202
    lead_id = up.json()["lead_id"]
    lead_detail = api_client.get(f"/v1/leads/{lead_id}", headers=ops_hdr).json()
    assert lead_detail["organization_id"] == "org-apex"
    assert lead_detail["department"] == "Medical Oncology"
    assert lead_detail["specialty"] is None  # missing specialty stays unknown!
    # Existing open Laboratory deal at Apex Hospital must be surfaced separately
    existing_opps = lead_detail["identity_check"]["existing_open_opportunities"]
    assert any(o["opportunity_id"] == "opp-apex-lab-open" and o["same_department"] is False for o in existing_opps)

    # 2. Import repeat conference CSV row -> must link as duplicate without opening another opportunity
    rep_csv = (FIXTURES_DIR / "repeat_conference_leads.csv").read_text(encoding="utf-8")
    imp = api_client.post("/v1/imports", json={"csv_text": rep_csv, "default_source": "conference"}, headers=ops_hdr)
    assert imp.json()["result"]["counts"]["duplicate"] == 1

    # 3. Qualify the canonical Medical Oncology lead -> opens a second distinct opportunity at Apex Hospital
    qual = api_client.post(
        f"/v1/leads/{lead_id}/qualify",
        json={"expected_version": lead_detail["version"]},
        headers=mgr_hdr,
    )
    assert qual.status_code == 200
    assert qual.json()["status"] == "qualified"
    onco_opp_id = qual.json()["opportunity_id"]
    assert onco_opp_id != "opp-apex-lab-open"

    # Verify both Apex Hospital opportunities remain open & independent
    lab_opp = api_client.get("/v1/opportunities/opp-apex-lab-open", headers=mgr_hdr).json()
    onco_opp = api_client.get(f"/v1/opportunities/{onco_opp_id}", headers=mgr_hdr).json()
    assert lab_opp["department"] == "Central Diagnostic Laboratory"
    assert onco_opp["department"] == "Medical Oncology"
    assert lab_opp["stage"] == "evaluation"
    assert onco_opp["stage"] == "qualified"


def test_routing_commit_conflict_and_idempotent_single_owner(api_client):
    mgr_hdr = _auth_header(api_client, MEM_MANAGER_ID)
    unassigned = api_client.get("/v1/opportunities?unassigned_only=true", headers=mgr_hdr).json()["items"]
    opp_ids = [o["id"] for o in unassigned]
    assert len(opp_ids) == 8

    # Create two concurrent previews for the same batch
    prev1 = api_client.post("/v1/routing/previews", json={"opportunity_ids": opp_ids}, headers=mgr_hdr).json()
    prev2 = api_client.post("/v1/routing/previews", json={"opportunity_ids": opp_ids}, headers=mgr_hdr).json()
    assert prev1["optimized"]["metrics"]["assigned_count"] > prev1["greedy"]["metrics"]["assigned_count"]

    # First commit succeeds
    com1 = api_client.post(
        f"/v1/routing/runs/{prev1['run_id']}/commit",
        json={"expected_version": prev1["version"], "selected_mode": "optimized"},
        headers=mgr_hdr,
    )
    assert com1.status_code == 200
    assert len(com1.json()["committed_assignments"]) == 7

    # Re-committing same run is idempotent
    com1_retry = api_client.post(
        f"/v1/routing/runs/{prev1['run_id']}/commit",
        json={"expected_version": prev1["version"], "selected_mode": "optimized"},
        headers=mgr_hdr,
    )
    assert com1_retry.status_code == 200
    assert com1_retry.json()["idempotent_replay"] is True

    # Committing stale second preview fails with 409 Conflict (no double owner or negative capacity!)
    com2 = api_client.post(
        f"/v1/routing/runs/{prev2['run_id']}/commit",
        json={"expected_version": prev2["version"], "selected_mode": "optimized"},
        headers=mgr_hdr,
    )
    assert com2.status_code == 409

    # Closing one deal releases rep capacity cleanly
    opp_detail = api_client.get("/v1/opportunities/opp-batch-2", headers=mgr_hdr).json()
    unsupported_close = api_client.post(
        "/v1/opportunities/opp-batch-2/transition",
        json={"target_stage": "won", "expected_version": opp_detail["version"]},
        headers=mgr_hdr,
    )
    assert unsupported_close.status_code == 422
    assert unsupported_close.json()["detail"]["code"] == "closure_evidence_required"
    close_res = api_client.post(
        "/v1/opportunities/opp-batch-2/transition",
        json={
            "target_stage": "won", "expected_version": opp_detail["version"],
            "closure_evidence": {"kind": "purchase_order", "reference": "PO-TEST-0001"},
        },
        headers=mgr_hdr,
    )
    assert close_res.status_code == 200
    closed = api_client.get("/v1/opportunities/opp-batch-2", headers=mgr_hdr).json()
    assert closed["closure_evidence"]["reference"] == "PO-TEST-0001"
    assert closed["prediction"] is None
    assert closed["followup_due_at"] is None
    team = api_client.get("/v1/team", headers=mgr_hdr).json()["reps"]
    ananya = next(r for r in team if r["membership_id"] == REP_ANANYA_ID)
    assert ananya["free_slots"] >= 1
    analytics = api_client.get("/v1/analytics/overview", headers=mgr_hdr).json()
    assert any(row["rep_membership_id"] == REP_ANANYA_ID and row["won_count"] >= 1 for row in analytics["rep_workloads"])


def test_sla_clock_escalation_control_and_zero_duplicate_alerts(api_client):
    adm_hdr = _auth_header(api_client, MEM_ADMIN_ID)
    mgr_hdr = _auth_header(api_client, MEM_MANAGER_ID)
    karthik_hdr = _auth_header(api_client, REP_KARTHIK_ID)

    # Karthik logs a completed call on control deal and sets next due to +5 days
    act = api_client.post(
        "/v1/opportunities/opp-sla-control/activities",
        json={
            "kind": "call",
            "is_completed_interaction": True,
            "note": "Spoke with Dr. Kavita Rao; scheduled instrument demo next week.",
            "next_followup_days": 5,
        },
        headers=karthik_hdr,
    )
    assert act.status_code == 201

    # Advance demo clock by 4 days (96h) -> opp-sla-stale escalates, opp-sla-control stays on_track!
    adv = api_client.post("/v1/demo/clock/advance", json={"advance_hours": 96}, headers=adm_hdr)
    assert adv.status_code == 200
    assert adv.json()["sweep"]["escalation_events"] >= 1

    stale = api_client.get("/v1/opportunities/opp-sla-stale", headers=mgr_hdr).json()
    control = api_client.get("/v1/opportunities/opp-sla-control", headers=mgr_hdr).json()
    assert stale["sla_status"] == "escalated"
    assert control["sla_status"] == "on_track"

    # Repeat SLA sweep must create zero duplicate notifications!
    mgr_notifs_before = api_client.get("/v1/notifications", headers=mgr_hdr).json()
    esc_count_before = sum(1 for n in mgr_notifs_before["items"] if n["opportunity_id"] == "opp-sla-stale")

    sweep2 = api_client.post("/v1/sla/sweep", headers=mgr_hdr)
    assert sweep2.status_code == 200
    assert sweep2.json()["notifications_created"] == 0

    mgr_notifs_after = api_client.get("/v1/notifications", headers=mgr_hdr).json()
    esc_count_after = sum(1 for n in mgr_notifs_after["items"] if n["opportunity_id"] == "opp-sla-stale")
    assert esc_count_after == esc_count_before == 1

    # Mark notification read persists
    notif_id = mgr_notifs_after["items"][0]["id"]
    patch_res = api_client.patch(f"/v1/notifications/{notif_id}", json={"read": True}, headers=mgr_hdr)
    assert patch_res.status_code == 200
    assert patch_res.json()["read_at"] is not None


def test_assistant_consent_guard_and_rbac_tenant_isolation(api_client):
    rohan_hdr = _auth_header(api_client, REP_ROHAN_ID)
    ananya_hdr = _auth_header(api_client, REP_ANANYA_ID)
    leader_hdr = _auth_header(api_client, MEM_LEADER_ID)
    ops_hdr = _auth_header(api_client, MEM_OPS_ID)
    west_mgr_hdr = _auth_header(api_client, MEM_OTHER_TENANT_MGR_ID)

    # 1. Missing consent yields internal verification task rather than email/phone
    rec = api_client.post(
        "/v1/assistant/recommendations",
        json={"opportunity_id": "opp-hcp-noconsent", "intent": "next_action"},
        headers=rohan_hdr,
    )
    assert rec.status_code == 200
    assert rec.json()["channel"] == "internal_task"
    assert rec.json()["consent_ok"] is False

    # Accepting recommendation records a task without resetting engagement time
    acc = api_client.post(
        f"/v1/recommendations/{rec.json()['id']}/accept",
        json={"expected_version": rec.json()["version"]},
        headers=rohan_hdr,
    )
    assert acc.status_code == 200
    assert acc.json()["status"] == "accepted"

    # 2. Cross-tenant isolation: Tenant 1 ops cannot access Tenant 2 lead
    iso = api_client.get(f"/v1/leads/{OTHER_TENANT_LEAD_ID}", headers=ops_hdr)
    assert iso.status_code == 404
    iso_west = api_client.get(f"/v1/leads/{OTHER_TENANT_LEAD_ID}", headers=west_mgr_hdr)
    assert iso_west.status_code == 200

    # 3. Rep cannot access another rep's deal or demo clock endpoint
    forbidden_opp = api_client.get("/v1/opportunities/opp-hcp-noconsent", headers=ananya_hdr)
    assert forbidden_opp.status_code == 403
    forbidden_clock = api_client.post("/v1/demo/clock/advance", json={"advance_hours": 24}, headers=ananya_hdr)
    assert forbidden_clock.status_code == 403

    # 4. Leadership gets aggregate analytics, NOT individual lead list
    assert api_client.get("/v1/leads", headers=leader_hdr).status_code == 403
    assert api_client.get("/v1/analytics/overview", headers=leader_hdr).status_code == 200

    # 5. Policy validation rejects weights != 100
    bad_pol = api_client.put(
        "/v1/settings/policies",
        json={
            "expected_policy_version": 1,
            "segment_weights": {
                "hospital": {
                    "explicit_intent": 50,
                    "product_therapy_fit": 20,
                    "business_potential": 15,
                    "engagement": 10,
                    "urgency": 10,
                    "territory_coverage": 10,
                    "prior_interactions": 5,
                }
            },
        },
        headers=ops_hdr,
    )
    assert bad_pol.status_code == 422
