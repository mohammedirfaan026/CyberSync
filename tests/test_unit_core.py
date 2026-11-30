"""Unit tests for scoring, confidence, evidence extraction, and consent policy."""

from __future__ import annotations

from pathlib import Path

from apps.api.domain.assistant import evaluate_channel_policy
from apps.api.domain.extraction import extract_structured_evidence
from apps.api.domain.scoring import (
    DEFAULT_POLICY,
    compute_confidence_score,
    compute_priority_score,
    decide_qualification_status,
)


def test_worked_hospital_priority_example():
    """Verify exact 82.5/100 arithmetic from the design spec."""
    res = compute_priority_score(
        policy=DEFAULT_POLICY,
        segment="hospital",
        intent="quotation_request",  # 30 * 1.0 = 30
        product="OncoTrace Diagnostic Suite",  # 20 * 1.0 = 20
        therapy_area="Oncology",
        estimated_value=2000000,  # half potential -> 15 * 0.5 = 7.5
        source="conference",  # half engagement -> 10 * 0.5 = 5.0
        urgency="immediate",  # 10 * 1.0 = 10
        has_territory_coverage=True,  # 10 * 1.0 = 10
        prior_interactions_count=None,  # unknown -> 5 * 0 = 0
    )
    assert res["score"] == 82.5
    assert res["band"] == "high"
    assert "Past organization history" in res["missing_factors"]
    assert any("prescribing volume" in s.lower() for s in res["excluded_signals"])


def test_segment_weights_differ_between_hcp_and_distributor():
    hcp = compute_priority_score(
        policy=DEFAULT_POLICY,
        segment="hcp",
        intent="scientific_inquiry",
        product="OncoTrace Diagnostic Suite",
        therapy_area="Oncology",
        estimated_value=4500000,
        source="webinar",
        urgency="this_quarter",
        has_territory_coverage=True,
        prior_interactions_count=1,
    )
    dist = compute_priority_score(
        policy=DEFAULT_POLICY,
        segment="distributor",
        intent="scientific_inquiry",
        product="OncoTrace Diagnostic Suite",
        therapy_area="Oncology",
        estimated_value=4500000,
        source="webinar",
        urgency="this_quarter",
        has_territory_coverage=True,
        prior_interactions_count=1,
    )
    assert 0 <= hcp["score"] <= 100
    assert 0 <= dist["score"] <= 100
    # Distributor places 25 pts on business potential vs 5 pts for HCP
    assert dist["score"] > hcp["score"]


def test_confidence_scoring_and_qualification_gates():
    conf_complete = compute_confidence_score(
        policy=DEFAULT_POLICY,
        field_states={
            "organization_or_contact": "verified",
            "segment": "verified",
            "product": "extracted",
            "territory": "verified",
            "intent": "extracted",
            "contact_channel": "verified",
        },
    )
    assert conf_complete["score"] == 91.0  # (25+15+14+20+7+10)/100
    decision, _ = decide_qualification_status(
        policy=DEFAULT_POLICY,
        priority_score=80.0,
        confidence_score=conf_complete["score"],
        has_resolved_identity=True,
        has_required_fields=True,
        has_conflicts=False,
    )
    assert decision == "qualified"

    # Low confidence forces review even when priority is high
    decision_low_conf, _ = decide_qualification_status(
        policy=DEFAULT_POLICY,
        priority_score=85.0,
        confidence_score=45.0,
        has_resolved_identity=True,
        has_required_fields=True,
        has_conflicts=False,
    )
    assert decision_low_conf == "review"


def test_pdf_extraction_preserves_spans_and_keeps_missing_specialty_unknown():
    pdf_path = Path(__file__).resolve().parent.parent / "fixtures" / "hospital_oncology_registration.pdf"
    raw = pdf_path.read_bytes()
    out = extract_structured_evidence(raw, filename="hospital_oncology_registration.pdf", mime_type="application/pdf")
    assert out["readable"] is True
    assert out["fields"]["organization_name"] == "Apex Oncology & Multispecialty Hospital"
    assert out["fields"]["department"] == "Medical Oncology"
    assert out["fields"]["product"] == "OncoTrace Diagnostic Suite"
    assert "specialty" not in out["fields"]
    assert "specialty" in out["unknown_fields"]
    assert all(ev["page_row_span"].startswith("Page 1") for ev in out["evidence_items"])


def test_unsupported_product_and_unreadable_file_handling():
    bad_text = b"Organization: Test Clinic\nProduct Interest: MagicCure Quantum Pill\n"
    out = extract_structured_evidence(bad_text, filename="bad.txt", mime_type="text/plain")
    assert out["readable"] is True
    assert "product" not in out["fields"]
    assert len(out["conflicts"]) >= 1

    unreadable = extract_structured_evidence(b"\x00\x01\xff\xfe", filename="corrupt.pdf", mime_type="application/pdf")
    assert unreadable["readable"] is False


def test_consent_policy_blocks_unconsented_outreach():
    res = evaluate_channel_policy({"consent": {"email": False, "phone": False}}, "qualified")
    assert res["consent_ok"] is False
    assert res["preferred_channel"] == "internal_task"
    assert res["allowed_channels"] == ["internal_task"]
