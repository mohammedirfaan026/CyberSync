"""Deterministic segment-aware qualification scoring and data confidence engine."""

from __future__ import annotations

from typing import Any

DEFAULT_POLICY: dict[str, Any] = {
    "segment_weights": {
        "hospital": {
            "explicit_intent": 30,
            "product_therapy_fit": 20,
            "business_potential": 15,
            "engagement": 10,
            "urgency": 10,
            "territory_coverage": 10,
            "prior_interactions": 5,
        },
        "laboratory": {
            "explicit_intent": 30,
            "product_therapy_fit": 20,
            "business_potential": 15,
            "engagement": 10,
            "urgency": 10,
            "territory_coverage": 10,
            "prior_interactions": 5,
        },
        "distributor": {
            "explicit_intent": 25,
            "product_therapy_fit": 15,
            "business_potential": 25,
            "engagement": 10,
            "urgency": 10,
            "territory_coverage": 10,
            "prior_interactions": 5,
        },
        "hcp": {
            "explicit_intent": 25,
            "product_therapy_fit": 25,
            "business_potential": 5,
            "engagement": 20,
            "urgency": 10,
            "territory_coverage": 10,
            "prior_interactions": 5,
        },
        "clinic": {
            "explicit_intent": 25,
            "product_therapy_fit": 20,
            "business_potential": 15,
            "engagement": 15,
            "urgency": 10,
            "territory_coverage": 10,
            "prior_interactions": 5,
        },
        "research": {
            "explicit_intent": 25,
            "product_therapy_fit": 25,
            "business_potential": 15,
            "engagement": 15,
            "urgency": 5,
            "territory_coverage": 10,
            "prior_interactions": 5,
        },
    },
    "confidence_field_weights": {
        "organization_or_contact": 25,
        "segment": 15,
        "product": 20,
        "territory": 20,
        "intent": 10,
        "contact_channel": 10,
    },
    "thresholds": {
        "high_priority": 75.0,
        "medium_priority": 45.0,
        "auto_qualify_priority": 60.0,
        "auto_qualify_confidence": 70.0,
    },
    "routing": {
        "auto_commit_single_candidate": False,
        "sla_due_hours": 48,
        "sla_escalation_hours": 96,
    },
}

KNOWN_PRODUCTS = {
    "OncoTrace Diagnostic Suite": "Oncology",
    "OncoScreen NGS Panel": "Oncology",
    "Targeted Biologic Support": "Oncology",
    "Automated Hematology Analyzer": "Diagnostics",
    "CardioFlow Biomarker Assay": "Cardiology",
    "OncoVax Cold-Chain Kit": "Vaccines",
    "ImmunoPulse Reagent Pack": "Diagnostics",
}

KNOWN_TERRITORIES = {"BLR-CENTRAL", "BLR-SOUTH", "KA-SOUTH", "MH-WEST", "TS-HYD"}

INTENT_VALUES = {
    "quotation_request": 1.0,
    "demo_request": 0.9,
    "product_inquiry": 0.65,
    "scientific_inquiry": 0.55,
    "general_contact": 0.25,
}

URGENCY_VALUES = {
    "immediate": 1.0,
    "this_quarter": 0.6,
    "exploratory": 0.25,
}

SOURCE_ENGAGEMENT_BASELINE = {
    "conference": 0.5,
    "field_rep": 0.7,
    "website": 0.5,
    "webinar": 0.65,
    "distributor_portal": 0.6,
    "crm_import": 0.4,
}

FACTOR_LABELS = {
    "explicit_intent": "Buyer request type",
    "product_therapy_fit": "Product & therapy match",
    "business_potential": "Estimated order size",
    "engagement": "Engagement activity",
    "urgency": "Requested timeline",
    "territory_coverage": "Active team coverage",
    "prior_interactions": "Past organization history",
}


def compute_priority_score(
    *,
    policy: dict[str, Any],
    segment: str | None,
    intent: str | None,
    product: str | None,
    therapy_area: str | None,
    estimated_value: float | None,
    source: str | None,
    urgency: str | None,
    has_territory_coverage: bool,
    prior_interactions_count: int | None,
    evidence_sources: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Compute segment-aware 0-100 Business Priority score with full point breakdown."""
    seg_key = (segment or "hospital").lower()
    weights_map = policy.get("segment_weights", DEFAULT_POLICY["segment_weights"])
    weights = weights_map.get(seg_key, DEFAULT_POLICY["segment_weights"]["hospital"])
    ev_src = evidence_sources or {}

    # Criterion 1: Explicit Intent
    intent_key = (intent or "").lower()
    if intent_key in INTENT_VALUES:
        intent_val = INTENT_VALUES[intent_key]
        intent_state = "known"
    else:
        intent_val = 0.0
        intent_state = "missing"

    # Criterion 2: Product / Therapy Fit (HCP prescribing volume strictly excluded)
    if product and product in KNOWN_PRODUCTS:
        fit_val = 1.0
        fit_state = "known"
    elif therapy_area:
        fit_val = 0.7
        fit_state = "partial"
    else:
        fit_val = 0.0
        fit_state = "missing"

    # Criterion 3: Evidenced Business Potential (INR)
    if estimated_value is not None and estimated_value > 0:
        if estimated_value >= 4000000:
            pot_val = 1.0
        elif estimated_value >= 1500000:
            pot_val = 0.5
        else:
            pot_val = 0.3
        pot_state = "known"
    else:
        pot_val = 0.0
        pot_state = "missing"

    # Criterion 4: Engagement Level
    src_key = (source or "").lower()
    if src_key in SOURCE_ENGAGEMENT_BASELINE:
        eng_val = SOURCE_ENGAGEMENT_BASELINE[src_key]
        eng_state = "known"
    else:
        eng_val = 0.0
        eng_state = "missing"

    # Criterion 5: Urgency
    urg_key = (urgency or "").lower()
    if urg_key in URGENCY_VALUES:
        urg_val = URGENCY_VALUES[urg_key]
        urg_state = "known"
    else:
        urg_val = 0.0
        urg_state = "missing"

    # Criterion 6: Territory Coverage
    if has_territory_coverage:
        cov_val = 1.0
        cov_state = "known"
    else:
        cov_val = 0.0
        cov_state = "missing"

    # Criterion 7: Prior Interactions
    if prior_interactions_count is None or prior_interactions_count <= 0:
        hist_val = 0.0
        hist_state = "missing" if prior_interactions_count is None else "none"
    else:
        hist_val = min(1.0, prior_interactions_count / 3.0)
        hist_state = "known"

    raw_factors = [
        ("explicit_intent", intent_val, intent_state, ev_src.get("intent", "lead_record")),
        ("product_therapy_fit", fit_val, fit_state, ev_src.get("product", "product_catalog")),
        ("business_potential", pot_val, pot_state, ev_src.get("estimated_value", "inquiry_value")),
        ("engagement", eng_val, eng_state, ev_src.get("source", "capture_channel")),
        ("urgency", urg_val, urg_state, ev_src.get("urgency", "lead_record")),
        ("territory_coverage", cov_val, cov_state, ev_src.get("territory", "territory_roster")),
        ("prior_interactions", hist_val, hist_state, "organization_history"),
    ]

    contributions = []
    total_points = 0.0
    missing_factors = []

    for key, factor_val, status, src_label in raw_factors:
        w = float(weights.get(key, 0))
        pts = round(w * factor_val, 2)
        total_points += pts
        if status == "missing":
            missing_factors.append(FACTOR_LABELS[key])
        contributions.append(
            {
                "key": key,
                "label": FACTOR_LABELS[key],
                "weight": w,
                "feature_value": round(factor_val, 2),
                "points": pts,
                "status": status,
                "source": src_label,
            }
        )

    total_points = round(min(100.0, max(0.0, total_points)), 2)
    thresholds = policy.get("thresholds", DEFAULT_POLICY["thresholds"])
    if total_points >= float(thresholds.get("high_priority", 75.0)):
        band = "high"
    elif total_points >= float(thresholds.get("medium_priority", 45.0)):
        band = "medium"
    else:
        band = "low"

    return {
        "score": total_points,
        "band": band,
        "segment": seg_key,
        "contributions": contributions,
        "missing_factors": missing_factors,
        "excluded_signals": ["HCP prescribing volume (excluded by compliance policy)"],
    }


def compute_confidence_score(
    *,
    policy: dict[str, Any],
    field_states: dict[str, str],
) -> dict[str, Any]:
    """Compute Data Confidence as weighted field coverage * evidence quality (0-100)."""
    weights = policy.get("confidence_field_weights", DEFAULT_POLICY["confidence_field_weights"])
    quality_map = {
        "verified": 1.0,
        "direct": 1.0,
        "extracted": 0.7,
        "conflicting": 0.0,
        "inferred": 0.0,
        "missing": 0.0,
    }

    total_weight = 0.0
    earned_weight = 0.0
    breakdown = []
    gaps = []

    for field, weight in weights.items():
        w = float(weight)
        state = field_states.get(field, "missing")
        mult = quality_map.get(state, 0.0)
        total_weight += w
        earned_weight += w * mult
        if mult == 0.0:
            gaps.append(field)
        breakdown.append(
            {
                "field": field,
                "weight": w,
                "state": state,
                "quality_multiplier": mult,
                "earned": round(w * mult, 2),
            }
        )

    score = round((earned_weight / total_weight) * 100.0, 2) if total_weight > 0 else 0.0
    return {
        "score": score,
        "gaps": gaps,
        "breakdown": breakdown,
    }


def decide_qualification_status(
    *,
    policy: dict[str, Any],
    priority_score: float,
    confidence_score: float,
    has_resolved_identity: bool,
    has_required_fields: bool,
    has_conflicts: bool,
    override_decision: str | None = None,
) -> tuple[str, str]:
    """Determine lead qualification outcome ('qualified' | 'review' | 'nurture')."""
    if override_decision in {"qualified", "nurture", "disqualified", "review"}:
        return override_decision, "Manager override applied with recorded reason."

    thresholds = policy.get("thresholds", DEFAULT_POLICY["thresholds"])
    min_prio = float(thresholds.get("auto_qualify_priority", 60.0))
    min_conf = float(thresholds.get("auto_qualify_confidence", 70.0))

    if not has_resolved_identity:
        return "review", "Hospital or contact still needs matching before moving forward."
    if has_conflicts or not has_required_fields:
        return "review", "Missing or conflicting details need a quick check by operations."
    if confidence_score < min_conf:
        return "review", f"Profile completeness ({confidence_score:.0f}%) is below {min_conf:.0f}% threshold."
    if priority_score >= min_prio:
        return "qualified", f"Ready for sales handoff (Score {priority_score:.1f}/100, Completeness {confidence_score:.0f}%)."
    return "nurture", f"Complete inquiry saved to nurture queue (Score {priority_score:.1f} below {min_prio:.0f})."
