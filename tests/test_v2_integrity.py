from datetime import datetime, timedelta

from apps.api.models import Lead, Membership, Tenant
from apps.api.seed import (
    MEM_MANAGER_ID,
    MEM_OTHER_TENANT_MGR_ID,
    OTHER_TENANT_LEAD_ID,
    REP_ANANYA_ID,
    REP_KARTHIK_ID,
    REP_PRIYA_ID,
    TENANT_DEMO_ID,
)


def headers(client, membership_id):
    response = client.post("/v1/auth/login", json={"membership_id": membership_id})
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_demo_login_and_reset_are_confined_to_demo_workspace(api_client):
    from apps.api.db import session_scope

    manager = headers(api_client, MEM_MANAGER_ID)
    other = headers(api_client, MEM_OTHER_TENANT_MGR_ID)
    profiles = api_client.get("/v1/auth/demo-profiles").json()["profiles"]
    assert all(profile["tenant_id"] == TENANT_DEMO_ID for profile in profiles)
    assert api_client.post("/v1/demo/reset", headers=other).status_code == 403
    with session_scope() as db:
        lead = db.get(Lead, OTHER_TENANT_LEAD_ID)
        lead.notes = "Keep this unrelated record"
    assert api_client.post("/v1/demo/reset", headers=manager).status_code == 200
    with session_scope() as db:
        lead = db.get(Lead, OTHER_TENANT_LEAD_ID)
        assert lead.notes == "Keep this unrelated record"
        db.get(Tenant, lead.tenant_id).is_demo = False
        member = db.get(Membership, MEM_OTHER_TENANT_MGR_ID)
        email = member.email
    assert api_client.post("/v1/auth/login", json={"membership_id": MEM_OTHER_TENANT_MGR_ID}).status_code == 401
    assert api_client.post("/v1/auth/login", json={"email": email}).status_code == 401
    assert api_client.get("/v1/auth/me", headers=other).status_code == 401


def test_internal_activity_cannot_renew_customer_engagement(api_client):
    manager = headers(api_client, MEM_MANAGER_ID)
    path = "/v1/opportunities/opp-sla-control"
    before = api_client.get(path, headers=manager).json()
    interaction = {"kind": "note", "note": "Internal preparation", "is_completed_interaction": True}
    assert api_client.post(f"{path}/activities", headers=manager, json=interaction).status_code == 422
    actor = api_client.get("/v1/auth/me", headers=manager).json()
    future = datetime.fromisoformat(actor["business_time"]) + timedelta(hours=1)
    assert api_client.post(f"{path}/activities", headers=manager, json={
        "kind": "call", "note": "Future call", "is_completed_interaction": True, "occurred_at": future.isoformat(),
    }).status_code == 422
    activity = api_client.post(f"{path}/activities", headers=manager, json={
        "kind": "task", "note": "Prepare technical materials", "next_followup_days": 5,
    })
    assert activity.status_code == 201
    for key in ("last_engaged_at", "followup_due_at", "due_version"):
        assert activity.json()[key] == before[key]


def test_only_current_rep_can_accept_recommendation_and_acceptance_cannot_repeat(api_client):
    manager = headers(api_client, MEM_MANAGER_ID)
    unrelated_rep = headers(api_client, REP_ANANYA_ID)
    current_rep = headers(api_client, REP_KARTHIK_ID)
    recommendation = api_client.post("/v1/assistant/recommendations", headers=manager, json={
        "opportunity_id": "opp-sla-control", "intent": "next_action",
    }).json()
    path = f"/v1/recommendations/{recommendation['id']}/accept"
    payload = {"expected_version": recommendation["version"]}
    assert api_client.post(path, headers=unrelated_rep, json=payload).status_code == 403
    assert api_client.post(path, headers=current_rep, json=payload).status_code == 200
    assert api_client.post(path, headers=current_rep, json={"expected_version": 2}).status_code == 409


def test_qualification_can_automatically_assign_a_single_eligible_rep(api_client):
    from apps.api.db import session_scope

    manager = headers(api_client, MEM_MANAGER_ID)
    with session_scope() as db:
        tenant = db.get(Tenant, TENANT_DEMO_ID)
        tenant.policy_json = {
            **tenant.policy_json,
            "routing": {**tenant.policy_json["routing"], "auto_commit_single_candidate": True},
        }
        lead = Lead(
            tenant_id=TENANT_DEMO_ID, source="manual", organization_id="org-telangana",
            segment="distributor", territory="TS-HYD", product="OncoScreen NGS Panel",
            therapy_area="Oncology", status="ready", intent="quotation_request", urgency="immediate",
        )
        db.add(lead)
        db.flush()
        lead_id = lead.id

    qualified = api_client.post(f"/v1/leads/{lead_id}/qualify", headers=manager, json={
        "expected_version": 1, "override_decision": "qualified", "override_reason": "Confirmed product interest",
    })
    assert qualified.status_code == 200, qualified.text
    opportunity = api_client.get(f"/v1/opportunities/{qualified.json()['opportunity_id']}", headers=manager).json()
    assert opportunity["owner"]["rep_membership_id"] == REP_PRIYA_ID


def test_contact_withdrawal_invalidates_a_generated_suggestion(api_client):
    manager = headers(api_client, MEM_MANAGER_ID)
    unauthorized_rep = headers(api_client, REP_ANANYA_ID)
    opportunity_id = "opp-sla-control"
    deal = api_client.get(f"/v1/opportunities/{opportunity_id}", headers=manager).json()
    consent_path = f"/v1/contacts/{deal['contact_id']}/consent"
    for channel in ("phone", "email"):
        grant = api_client.post(consent_path, headers=manager, json={
            "channel": channel, "granted": channel == "email", "evidence_reference": "Fixture signed contact preferences",
        })
        assert grant.status_code == 200

    payload = {"opportunity_id": opportunity_id, "intent": "next_action"}
    recommendation = api_client.post("/v1/assistant/recommendations", headers=manager, json=payload).json()
    assert recommendation["channel"] == "email"
    withdrawal = {"channel": "email", "granted": False, "evidence_reference": "Fixture opt-out request"}
    assert api_client.post(consent_path, headers=unauthorized_rep, json=withdrawal).status_code == 404
    assert api_client.post(consent_path, headers=manager, json=withdrawal).status_code == 200

    denied = api_client.post(f"/v1/recommendations/{recommendation['id']}/accept", headers=manager, json={
        "expected_version": recommendation["version"],
    })
    assert denied.status_code == 422
    assert denied.json()["detail"]["code"] == "consent_withdrawn"
    replacement = api_client.post("/v1/assistant/recommendations", headers=manager, json=payload).json()
    assert replacement["channel"] == "internal_task"
