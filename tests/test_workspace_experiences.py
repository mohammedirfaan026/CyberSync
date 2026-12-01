import hashlib
import secrets

from apps.api.models import Lead, PublicFormKey, PublicInquiryReceipt
from apps.api.seed import MEM_ADMIN_ID, MEM_MANAGER_ID, REP_ANANYA_ID, TENANT_ISOLATED_ID


def _login(client, member_id):
    response = client.post("/v1/auth/login", json={"membership_id": member_id})
    assert response.is_success
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_public_receipt_tracks_one_inquiry_without_disclosing_crm_data(api_client):
    from apps.api.db import session_scope

    form = "/v1/public/forms/bls-web-intake-2026"
    payload = {
        "organization_name": "Tracking Fixture Hospital", "contact_name": "Fixture Contact",
        "email": "contact@example.test", "city": "Bengaluru", "state": "Karnataka",
        "product": "OncoTrace Diagnostic Suite", "notes": "Please share a product overview.",
        "consent_email": True,
    }
    response = api_client.post(form + "/inquiries", json=payload)
    assert response.status_code == 202
    assert response.headers["cache-control"] == "no-store"
    receipt = response.json()
    token = receipt["tracking_code"]
    assert len(token) == 43
    lookup = {"tracking_code": token}
    status = api_client.post(form + "/track", json=lookup)
    assert status.is_success
    assert status.headers["cache-control"] == "no-store"
    assert set(status.json()) == {"receipt_id", "status", "submitted_at"}
    assert status.json()["receipt_id"] == receipt["receipt_id"]
    assert api_client.post(form + "/track", json={"tracking_code": secrets.token_urlsafe(32)}).status_code == 404

    with session_scope() as db:
        saved = db.get(PublicInquiryReceipt, hashlib.sha256(token.encode()).hexdigest())
        assert saved and saved.token_digest != token
        lead = db.get(Lead, saved.lead_id)
        assert "Karnataka" in lead.notes
        lead.status = "disqualified"
        db.add(PublicFormKey(form_key="other-tracking-form", tenant_id=TENANT_ISOLATED_ID, channel_label="website", active=True))

    assert api_client.post(form + "/track", json=lookup).json()["status"] == "closed"
    assert api_client.post("/v1/public/forms/other-tracking-form/track", json=lookup).status_code == 404


def test_new_hospital_can_be_completed_qualified_assigned_and_tracked(api_client):
    """A previously unknown hospital must complete the entire public-to-sales journey."""
    form = "/v1/public/forms/bls-web-intake-2026"
    submitted = api_client.post(form + "/inquiries", json={
        "organization_name": "New Horizon Cancer Centre",
        "contact_name": "Dr. Asha Rao",
        "email": "asha@newhorizon.example",
        "city": "Bengaluru",
        "department": "Oncology",
        "product": "OncoTrace Diagnostic Suite",
        "notes": "Please arrange a diagnostic platform discussion.",
    })
    assert submitted.status_code == 202, submitted.text
    tracking_code = submitted.json()["tracking_code"]
    assert api_client.post(form + "/track", json={"tracking_code": tracking_code}).json()["status"] == "under_review"

    manager = _login(api_client, MEM_MANAGER_ID)
    pending = api_client.get("/v1/leads?q=New%20Horizon%20Cancer%20Centre", headers=manager).json()["items"]
    assert len(pending) == 1
    lead = api_client.get(f"/v1/leads/{pending[0]['id']}", headers=manager).json()
    assert lead["segment"] is None
    assert lead["territory"] is None

    completed = api_client.post(f"/v1/leads/{lead['id']}/resolve", headers=manager, json={
        "expected_version": lead["version"],
        "create_new_organization": True,
        "field_corrections": {"segment": "hospital", "territory": "BLR-CENTRAL"},
        "reason": "Confirmed from the hospital website and territory roster",
    })
    assert completed.status_code == 200, completed.text
    completed_lead = completed.json()
    assert completed_lead["organization_id"]
    assert completed_lead["segment"] == "hospital"
    assert completed_lead["territory"] == "BLR-CENTRAL"

    qualified = api_client.post(f"/v1/leads/{lead['id']}/qualify", headers=manager, json={
        "expected_version": completed_lead["version"],
        "override_decision": "qualified",
        "override_reason": "Manager approved a complete new-hospital request.",
    })
    assert qualified.status_code == 200, qualified.text
    opportunity_id = qualified.json()["opportunity_id"]
    assert opportunity_id

    plan = api_client.post("/v1/routing/previews", headers=manager, json={"opportunity_ids": [opportunity_id]}).json()
    committed = api_client.post(f"/v1/routing/runs/{plan['run_id']}/commit", headers=manager, json={
        "expected_version": plan["version"],
    })
    assert committed.status_code == 200, committed.text
    assert api_client.post(form + "/track", json={"tracking_code": tracking_code}).json()["status"] == "representative_assigned"


def test_duplicate_receipt_tracks_the_live_primary_inquiry_and_open_leads_cannot_be_demoted(api_client):
    manager = _login(api_client, MEM_MANAGER_ID)
    form = "/v1/public/forms/bls-web-intake-2026"
    initial = api_client.post(form + "/inquiries", json={
        "organization_name": "Receipt Status Hospital", "contact_name": "Dr. Arun Shah",
        "city": "Bengaluru", "department": "Oncology", "product": "OncoTrace Diagnostic Suite",
    })
    repeat = api_client.post(form + "/inquiries", json={
        "organization_name": "Receipt Status Hospital", "contact_name": "Dr. Arun Shah",
        "city": "Bengaluru", "department": "Oncology", "product": "OncoTrace Diagnostic Suite",
    })
    assert initial.status_code == repeat.status_code == 202
    from apps.api.db import session_scope

    with session_scope() as db:
        first_receipt = db.get(PublicInquiryReceipt, hashlib.sha256(initial.json()["tracking_code"].encode()).hexdigest())
        repeat_receipt = db.get(PublicInquiryReceipt, hashlib.sha256(repeat.json()["tracking_code"].encode()).hexdigest())
        assert first_receipt and repeat_receipt
        primary = {"id": first_receipt.lead_id}
        repeat_row = {"id": repeat_receipt.lead_id}
    repeat_detail = api_client.get(f"/v1/leads/{repeat_row['id']}", headers=manager).json()
    merged = api_client.post(f"/v1/leads/{repeat_row['id']}/resolve", headers=manager, json={
        "expected_version": repeat_detail["version"], "duplicate_action": "link_duplicate",
        "canonical_lead_id": primary["id"], "reason": "Same hospital, department and request.",
    })
    assert merged.status_code == 200, merged.text
    assert merged.json()["status"] == "duplicate"
    primary_detail = api_client.get(f"/v1/leads/{primary['id']}", headers=manager).json()
    primary_detail = api_client.post(f"/v1/leads/{primary['id']}/resolve", headers=manager, json={
        "expected_version": primary_detail["version"], "create_new_organization": True,
        "field_corrections": {"segment": "hospital", "territory": "BLR-CENTRAL"},
        "reason": "Completed the primary inquiry before qualification.",
    }).json()
    qualified = api_client.post(f"/v1/leads/{primary['id']}/qualify", headers=manager, json={
        "expected_version": primary_detail["version"], "override_decision": "qualified", "override_reason": "Manager approved the primary inquiry.",
    })
    assert qualified.status_code == 200, qualified.text

    duplicate_status = api_client.post(form + "/track", json={"tracking_code": repeat.json()["tracking_code"]})
    assert duplicate_status.status_code == 200
    assert duplicate_status.json()["status"] == "qualified"

    current = api_client.get(f"/v1/leads/{primary['id']}", headers=manager).json()
    demote = api_client.post(f"/v1/leads/{primary['id']}/resolve", headers=manager, json={
        "expected_version": current["version"], "duplicate_action": "defer", "reason": "Attempting an invalid demotion",
    })
    assert demote.status_code == 409


def test_company_roles_and_filtered_lead_pagination(api_client):
    manager = _login(api_client, MEM_MANAGER_ID)
    admin = _login(api_client, MEM_ADMIN_ID)
    rejected = api_client.get("/v1/company/users", headers=manager)
    assert rejected.status_code == 403
    members = api_client.get("/v1/company/users", headers=admin).json()["users"]
    assert {entry["id"] for entry in members} >= {MEM_ADMIN_ID, REP_ANANYA_ID}
    assert api_client.put(f"/v1/company/users/{MEM_ADMIN_ID}/role", headers=admin, json={"role": "manager"}).status_code == 403
    assert api_client.put(f"/v1/company/users/{REP_ANANYA_ID}/role", headers=admin, json={"role": "leadership"}).status_code == 409

    pages = [
        api_client.get(f"/v1/leads?sort=newest&limit=3&offset={offset}", headers=manager).json()
        for offset in (0, 3)
    ]
    assert pages[0]["total"] == pages[1]["total"]
    assert not {lead["id"] for lead in pages[0]["items"]} & {lead["id"] for lead in pages[1]["items"]}
    assert api_client.get("/v1/leads?q=unknown-test-search", headers=manager).json()["total"] == 0
    statuses = api_client.get("/v1/leads?status=pending", headers=manager).json()["items"]
    assert statuses and all(item["status"] in {"received", "review", "ready"} for item in statuses)


def test_reject_assignment_plan_keeps_opportunity_unassigned(api_client):
    manager = _login(api_client, MEM_MANAGER_ID)
    opportunity = api_client.get("/v1/opportunities?unassigned_only=true", headers=manager).json()["items"][0]
    preview = api_client.post("/v1/routing/previews", headers=manager, json={"opportunity_ids": [opportunity["id"]]}).json()
    base = f"/v1/routing/runs/{preview['run_id']}"
    rejected = api_client.post(base + "/reject", headers=manager, json={"expected_version": preview["version"], "reason": "Review territory coverage"})
    assert rejected.status_code == 200
    assert rejected.json()["status"] == "rejected"
    stale = api_client.post(base + "/commit", headers=manager, json={"expected_version": preview["version"] + 1})
    assert stale.status_code == 409
    assert api_client.get(f"/v1/opportunities/{opportunity['id']}", headers=manager).json()["owner"] is None

    opportunity_id = "opp-batch-1"
    new_plan = api_client.post("/v1/routing/previews", headers=manager, json={"opportunity_ids": [opportunity_id]}).json()
    suggested = new_plan["optimized"]["allocations"][0]["rep_membership_id"]
    alternative = next(rep for rep in new_plan["candidates"][opportunity_id] if rep["eligible"] and rep["rep_membership_id"] != suggested)
    decision = api_client.post(f"/v1/routing/runs/{new_plan['run_id']}/commit", headers=manager, json={
        "expected_version": new_plan["version"], "selected_mode": "manual",
        "override_reason": "Existing laboratory relationship",
        "selected_proposals": [{"opportunity_id": opportunity_id, "rep_membership_id": alternative["rep_membership_id"]}],
    })
    assert decision.status_code == 200
    assert decision.json()["committed_assignments"][0]["rep_membership_id"] == alternative["rep_membership_id"]


def test_admin_can_publish_tenant_portfolio_to_customer_portal(api_client):
    manager = _login(api_client, MEM_MANAGER_ID)
    admin = _login(api_client, MEM_ADMIN_ID)
    company = "/v1/company/catalog"
    catalog = api_client.get(company, headers=admin).json()
    product = "OncoTrace Diagnostic Suite"
    payload = {"expected_policy_version": catalog["policy_version"], "published_products": [product]}
    assert api_client.put(company + "/products", headers=manager, json=payload).status_code == 403
    assert api_client.put(company + "/products", headers=admin, json=payload).status_code == 200
    assert api_client.put(company + "/products", headers=admin, json=payload).status_code == 409
    portal = api_client.get("/v1/public/forms/bls-web-intake-2026/catalog").json()
    assert [row["name"] for row in portal["products"]] == [product]
    response = api_client.post("/v1/public/forms/bls-web-intake-2026/inquiries", json={
        "organization_name": "Fixture clinic", "contact_name": "Fixture Contact", "product": "OncoScreen NGS Panel",
    })
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "product_unavailable"
