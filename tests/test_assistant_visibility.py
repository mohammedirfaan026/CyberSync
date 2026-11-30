"""Regression tests for assistant record visibility across rep, manager, and closed deals."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

import httpx

from apps.api.db import session_scope
from apps.api.models import Assignment, Contact, Lead, LeadEvidence, Opportunity, Organization
from apps.api.seed import MEM_MANAGER_ID, REP_ANANYA_ID, REP_KARTHIK_ID, TENANT_DEMO_ID


def _auth_header(client, membership_id: str) -> dict[str, str]:
    r = client.post("/v1/auth/login", json={"membership_id": membership_id})
    assert r.status_code == 200
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _seed_hospital_three_deals() -> dict[str, str]:
    """Create one fictional hospital with:
    - Open oncology deal assigned to Rep A (Ananya)
    - Open lab deal assigned to Rep B (Karthik)
    - Closed (won) cardiology deal
    """
    now = datetime(2026, 11, 30, 10, 0, tzinfo=timezone.utc)
    org_id = "org-vis-hospital"
    cnt_id = "cnt-vis-hospital"
    onco_opp_id = "opp-vis-oncology"
    lab_opp_id = "opp-vis-lab"
    closed_opp_id = "opp-vis-closed"

    with session_scope() as db:
        db.add(
            Organization(
                id=org_id,
                tenant_id=TENANT_DEMO_ID,
                canonical_name="Horizon Specialty Hospital",
                aliases=[],
                org_type="hospital",
                city="Bengaluru",
                territory="BLR-CENTRAL",
                domain="horizonspecialty.in",
                created_at=now,
            )
        )
        db.flush()
        db.add(
            Contact(
                id=cnt_id,
                tenant_id=TENANT_DEMO_ID,
                organization_id=org_id,
                full_name="Dr. Priya Deshpande",
                role_title="Procurement Chair",
                email="priya@horizonspecialty.in",
                phone="+91-9845099887",
                normalized_email="priya@horizonspecialty.in",
                normalized_phone="9845099887",
                consent_json={"email": True, "phone": True, "source": "form"},
            )
        )
        db.flush()

        deals = [
            ("lead-vis-onco", onco_opp_id, "Medical Oncology", "OncoTrace Diagnostic Suite", "Oncology", "evaluation", REP_ANANYA_ID, False),
            ("lead-vis-lab", lab_opp_id, "Central Pathology Lab", "Automated Hematology Analyzer", "Diagnostics", "contacted", REP_KARTHIK_ID, False),
            ("lead-vis-closed", closed_opp_id, "Cardiac Cath Lab", "CardioFlow Biomarker Assay", "Cardiology", "won", REP_ANANYA_ID, True),
        ]
        for lid, oid, dept, prod, therapy, stage, rep_id, is_closed in deals:
            db.add(
                Lead(
                    id=lid,
                    tenant_id=TENANT_DEMO_ID,
                    source="conference",
                    external_id=f"EXT-{lid}",
                    origin_time=now - timedelta(days=5),
                    organization_id=org_id,
                    contact_id=cnt_id,
                    raw_organization_name="Horizon Specialty Hospital",
                    department=dept,
                    product=prod,
                    therapy_area=therapy,
                    segment="hospital",
                    territory="BLR-CENTRAL",
                    intent="quotation_request",
                    urgency="immediate",
                    estimated_value=1800000,
                    status="qualified",
                    priority_score=85.0,
                    priority_band="high",
                    confidence_score=95.0,
                )
            )
            db.add(
                LeadEvidence(
                    tenant_id=TENANT_DEMO_ID,
                    lead_id=lid,
                    field_name="product",
                    observed_text=f"{dept} inquiry for {prod}",
                    page_row_span="Page 1, line 2",
                    normalized_value=prod,
                    extraction_method="direct",
                    verification_state="verified",
                    confidence_weight=1.0,
                )
            )
            db.flush()
            db.add(
                Opportunity(
                    id=oid,
                    tenant_id=TENANT_DEMO_ID,
                    originating_lead_id=lid,
                    organization_id=org_id,
                    contact_id=cnt_id,
                    department=dept,
                    product=prod,
                    therapy_area=therapy,
                    segment="hospital",
                    territory="BLR-CENTRAL",
                    stage=stage,
                    close_reason="Closed annual contract" if is_closed else None,
                    amount=1800000,
                    currency="INR",
                    priority_score=85.0,
                    opened_at=now - timedelta(days=4),
                    closed_at=(now - timedelta(days=1)) if is_closed else None,
                    followup_due_at=None if is_closed else (now + timedelta(days=2)),
                    sla_status="closed" if is_closed else "on_track",
                )
            )
            db.flush()
            db.add(
                Assignment(
                    tenant_id=TENANT_DEMO_ID,
                    opportunity_id=oid,
                    rep_membership_id=rep_id,
                    started_at=now - timedelta(days=4),
                    ended_at=(now - timedelta(days=1)) if is_closed else None,
                    match_score=90.0,
                    decision_mode="manual",
                )
            )
    return {"oncology_opp_id": onco_opp_id, "lab_opp_id": lab_opp_id, "closed_opp_id": closed_opp_id}


def test_assistant_record_visibility_for_rep_vs_manager_and_closed_exclusion(api_client, monkeypatch):
    ids = _seed_hospital_three_deals()
    rep_a_hdr = _auth_header(api_client, REP_ANANYA_ID)
    mgr_hdr = _auth_header(api_client, MEM_MANAGER_ID)

    # 1. Verify deterministic fallback (no LLM key) for Rep A
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    rep_fallback = api_client.post(
        "/v1/assistant/recommendations",
        json={"opportunity_id": ids["oncology_opp_id"], "intent": "summary"},
        headers=rep_a_hdr,
    )
    assert rep_fallback.status_code == 200
    rep_fb_data = rep_fallback.json()
    assert "Medical Oncology" in rep_fb_data["summary_text"]
    assert "Central Pathology Lab" not in rep_fb_data["summary_text"]
    assert "Automated Hematology Analyzer" not in rep_fb_data["summary_text"]
    assert "Cardiac Cath Lab" not in rep_fb_data["summary_text"]
    assert "CardioFlow Biomarker Assay" not in rep_fb_data["summary_text"]

    # Also verify GET /v1/opportunities/{id} does not expose Rep B or closed deals to Rep A
    rep_detail = api_client.get(f"/v1/opportunities/{ids['oncology_opp_id']}", headers=rep_a_hdr).json()
    assert rep_detail["other_department_opportunities"] == []

    # 2. Stubbed external model test inspecting the EXACT payload sent to the model
    captured_payloads: list[dict] = []

    class _FakeResp:
        def raise_for_status(self):
            return None

        def json(self):
            return {
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "text": json.dumps(
                                        {
                                            "summary_text": "Stubbed summary grounded in permitted facts.",
                                            "action_type": "schedule_product_discussion",
                                            "channel": "phone",
                                            "rationale": "Proceed with authorized department follow-up.",
                                            "cited_evidence_ids": [],
                                        }
                                    )
                                }
                            ]
                        }
                    }
                ]
            }

    def fake_post(url, *, json: dict, timeout: float):
        text_prompt = json["contents"][0]["parts"][0]["text"]
        _, facts_json = text_prompt.split("FACTS:\n", 1)
        captured_payloads.append(__import__("json").loads(facts_json))
        return _FakeResp()

    monkeypatch.setenv("GEMINI_API_KEY", "stub-gemini-key")
    monkeypatch.setattr(httpx, "post", fake_post)

    # Rep A calls assistant -> stubbed model context must have ZERO mention of Rep B's lab deal or closed deal
    rep_llm = api_client.post(
        "/v1/assistant/recommendations",
        json={"opportunity_id": ids["oncology_opp_id"], "intent": "summary"},
        headers=rep_a_hdr,
    )
    assert rep_llm.status_code == 200
    assert len(captured_payloads) == 1
    rep_context = captured_payloads[0]
    assert rep_context["opportunity"]["id"] == ids["oncology_opp_id"]
    assert rep_context["other_department_deals"] == []
    serialized_rep_ctx = json.dumps(rep_context)
    assert ids["lab_opp_id"] not in serialized_rep_ctx
    assert ids["closed_opp_id"] not in serialized_rep_ctx
    assert "Central Pathology Lab" not in serialized_rep_ctx
    assert "Cardiac Cath Lab" not in serialized_rep_ctx

    # Manager calls assistant -> sees BOTH open deals (oncology + Rep B's lab), still excludes closed deal!
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    mgr_fallback = api_client.post(
        "/v1/assistant/recommendations",
        json={"opportunity_id": ids["oncology_opp_id"], "intent": "summary"},
        headers=mgr_hdr,
    )
    assert mgr_fallback.status_code == 200
    mgr_fb_text = mgr_fallback.json()["summary_text"]
    assert "Central Pathology Lab" in mgr_fb_text
    assert "Automated Hematology Analyzer" in mgr_fb_text
    assert "Cardiac Cath Lab" not in mgr_fb_text
    assert "CardioFlow Biomarker Assay" not in mgr_fb_text

    monkeypatch.setenv("GEMINI_API_KEY", "stub-gemini-key")
    mgr_llm = api_client.post(
        "/v1/assistant/recommendations",
        json={"opportunity_id": ids["oncology_opp_id"], "intent": "summary"},
        headers=mgr_hdr,
    )
    assert mgr_llm.status_code == 200
    assert len(captured_payloads) == 2
    mgr_context = captured_payloads[1]
    other_ids = [d["opportunity_id"] for d in mgr_context["other_department_deals"]]
    assert ids["lab_opp_id"] in other_ids
    assert ids["closed_opp_id"] not in other_ids
    assert "Cardiac Cath Lab" not in json.dumps(mgr_context)


def test_openrouter_nemotron_adapter_enforces_record_visibility_and_parses_fenced_json(api_client, monkeypatch):
    ids = _seed_hospital_three_deals()
    rep_a_hdr = _auth_header(api_client, REP_ANANYA_ID)
    captured_contexts: list[dict] = []

    class _FakeOpenRouterResp:
        def raise_for_status(self):
            return None

        def json(self):
            return {
                "choices": [
                    {
                        "message": {
                            "content": "```json\n"
                            + json.dumps(
                                {
                                    "summary_text": "OpenRouter summary grounded in permitted oncology records.",
                                    "action_type": "schedule_product_discussion",
                                    "channel": "phone",
                                    "rationale": "Verified phone consent for Medical Oncology.",
                                    "cited_evidence_ids": [],
                                }
                            )
                            + "\n```"
                        }
                    }
                ]
            }

    def fake_openrouter_post(url, *, headers: dict, json: dict, timeout: float):
        assert url == "https://openrouter.ai/api/v1/chat/completions"
        assert headers["Authorization"] == "Bearer stub-openrouter-key"
        assert json["model"] == "nvidia/nemotron-3-ultra-550b-a55b:free"
        user_msg = json["messages"][1]["content"]
        _, facts_json = user_msg.split("FACTS:\n", 1)
        captured_contexts.append(__import__("json").loads(facts_json))
        return _FakeOpenRouterResp()

    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setenv("OPENROUTER_API_KEY", "stub-openrouter-key")
    monkeypatch.setenv("OPENROUTER_MODEL", "nvidia/nemotron-3-ultra-550b-a55b:free")
    monkeypatch.setattr(httpx, "post", fake_openrouter_post)

    res = api_client.post(
        "/v1/assistant/recommendations",
        json={"opportunity_id": ids["oncology_opp_id"], "intent": "summary"},
        headers=rep_a_hdr,
    )
    assert res.status_code == 200
    body = res.json()
    assert body["generation_status"] == "live_llm_verified"
    assert body["model_version"] == "nvidia/nemotron-3-ultra-550b-a55b:free"
    assert len(captured_contexts) == 1
    assert captured_contexts[0]["other_department_deals"] == []
    assert "Central Pathology Lab" not in __import__("json").dumps(captured_contexts[0])
    assert "Cardiac Cath Lab" not in __import__("json").dumps(captured_contexts[0])
