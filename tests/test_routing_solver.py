"""Unit tests for constrained routing: two-lead specialist bottleneck and exclusions."""

from __future__ import annotations

from apps.api.domain.routing import _solve_greedy, _solve_lexicographic_ortools, compute_pair_eligibility_and_score
from apps.api.models import Membership, Opportunity


def test_two_lead_specialist_bottleneck_greedy_vs_cpsat():
    """Rep A covers Diagnostics + Oncology (1 slot); Rep B covers Diagnostics only (1 slot).
    Diagnostics has higher priority and slightly prefers A. Greedy leaves Oncology uncovered;
    CP-SAT assigns Diagnostics->B and Oncology->A so both leads are covered.
    """
    opp_diag = Opportunity(
        id="opp-diag",
        tenant_id="t1",
        originating_lead_id="l1",
        organization_id="org-1",
        product="ImmunoPulse Reagent Pack",
        therapy_area="Diagnostics",
        segment="laboratory",
        territory="BLR-CENTRAL",
        priority_score=90.0,
    )
    opp_onco = Opportunity(
        id="opp-onco",
        tenant_id="t1",
        originating_lead_id="l2",
        organization_id="org-2",
        product="OncoScreen NGS Panel",
        therapy_area="Oncology",
        segment="hospital",
        territory="BLR-CENTRAL",
        priority_score=80.0,
    )

    rep_a = Membership(
        id="rep-a",
        tenant_id="t1",
        auth_user_id="a",
        email="a@x.com",
        full_name="Rep A (Oncology + Diag)",
        role="rep",
        territory_set=["BLR-CENTRAL"],
        skills=["Oncology", "Diagnostics"],
        segments=["laboratory", "hospital"],
        availability="available",
        capacity=1,
        performance_score=0.95,
    )
    rep_b = Membership(
        id="rep-b",
        tenant_id="t1",
        auth_user_id="b",
        email="b@x.com",
        full_name="Rep B (Diag only)",
        role="rep",
        territory_set=["BLR-CENTRAL"],
        skills=["Diagnostics"],
        segments=["laboratory"],
        availability="available",
        capacity=1,
        performance_score=0.70,
    )
    rep_unavailable = Membership(
        id="rep-u",
        tenant_id="t1",
        auth_user_id="u",
        email="u@x.com",
        full_name="Rep C (On leave)",
        role="rep",
        territory_set=["BLR-CENTRAL"],
        skills=["Oncology"],
        segments=["hospital"],
        availability="unavailable",
        capacity=2,
        performance_score=0.90,
    )

    opps = [opp_diag, opp_onco]
    reps = [rep_a, rep_b, rep_unavailable]
    active = {"rep-a": 0, "rep-b": 0, "rep-u": 0}
    pair_matrix = {}
    for o in opps:
        for r in reps:
            # Give Rep A a prior relationship with org-1 so greedy prefers A for opp_diag
            prior = {"org-1"} if r.id == "rep-a" else set()
            pair_matrix[(o.id, r.id)] = compute_pair_eligibility_and_score(
                opp=o, rep=r, active_count=0, prior_org_relationships=prior
            )

    assert pair_matrix[(opp_onco.id, rep_b.id)]["eligible"] is False
    assert pair_matrix[(opp_onco.id, rep_unavailable.id)]["eligible"] is False

    greedy = _solve_greedy(opps, reps, active, pair_matrix)
    opt, status = _solve_lexicographic_ortools(opps, reps, active, pair_matrix, greedy)

    assert status == "OPTIMAL"
    assert greedy["metrics"]["assigned_count"] == 1
    assert opt["metrics"]["assigned_count"] == 2
    opt_map = {a["opportunity_id"]: a["rep_membership_id"] for a in opt["allocations"]}
    assert opt_map["opp-diag"] == "rep-b"
    assert opt_map["opp-onco"] == "rep-a"
