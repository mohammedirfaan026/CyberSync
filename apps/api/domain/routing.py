"""Constrained lead-to-rep routing engine with Greedy baseline and OR-Tools CP-SAT / HiGHS optimization."""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session

from apps.api.db import begin_sqlite_write
from apps.api.domain.audit import get_tenant_now, record_audit
from apps.api.models import (
    Activity,
    Assignment,
    Membership,
    Notification,
    Opportunity,
    Organization,
    RoutingRun,
    Tenant,
)

try:
    from ortools.sat.python import cp_model
    HAS_ORTOOLS = True
except ImportError:
    cp_model = None
    HAS_ORTOOLS = False

from scipy.optimize import Bounds, LinearConstraint, milp
import numpy as np


TERRITORY_ADJACENCY = {
    "BLR-CENTRAL": {"BLR-CENTRAL": 1.0, "BLR-SOUTH": 0.85, "KA-SOUTH": 0.45},
    "BLR-SOUTH": {"BLR-SOUTH": 1.0, "BLR-CENTRAL": 0.85, "KA-SOUTH": 0.55},
    "KA-SOUTH": {"KA-SOUTH": 1.0, "BLR-SOUTH": 0.55, "BLR-CENTRAL": 0.45},
    "MH-WEST": {"MH-WEST": 1.0},
    "TS-HYD": {"TS-HYD": 1.0},
}


def compute_pair_eligibility_and_score(
    *,
    opp: Opportunity,
    rep: Membership,
    active_count: int,
    prior_org_relationships: set[str],
    allow_adjacent_territory: bool = False,
) -> dict[str, Any]:
    """Evaluate hard constraints and compute 0-100 match score with clear plain-English breakdown."""
    exclusions: list[str] = []

    if rep.availability != "available":
        exclusions.append("Currently unavailable (on leave / out of office)")

    remaining_slots = max(0, int(rep.capacity) - int(active_count))
    if remaining_slots <= 0:
        exclusions.append(f"At full capacity ({active_count} of {rep.capacity} active deals)")

    rep_territories = set(rep.territory_set or [])
    is_exact_territory = opp.territory in rep_territories
    best_adj_factor = 0.0
    if not is_exact_territory and allow_adjacent_territory:
        for t in rep_territories:
            adj = TERRITORY_ADJACENCY.get(t, {}).get(opp.territory, 0.0)
            if adj > best_adj_factor:
                best_adj_factor = adj

    backup_coverage = bool(not is_exact_territory and allow_adjacent_territory and best_adj_factor > 0.0)
    if not is_exact_territory and not backup_coverage:
        covered = ", ".join(sorted(rep_territories)) or "None"
        exclusions.append(f"Territory mismatch (needs {opp.territory}; rep covers {covered})")

    rep_skills = set(rep.skills or [])
    if opp.therapy_area not in rep_skills and opp.product not in rep_skills:
        skills_text = ", ".join(sorted(rep_skills)) or "General"
        exclusions.append(f"Missing required expertise ({opp.therapy_area}; rep specializes in {skills_text})")

    if exclusions:
        return {
            "eligible": False,
            "match_score": 0.0,
            "exclusions": exclusions,
            "breakdown": [],
            "backup_coverage": False,
        }

    # Eligible pair: score out of 100 (35 + 15 + 15 + 15 + 15 + 5)
    # 1. Product / Therapy expertise (35)
    if opp.product in rep_skills:
        expertise_pts = 35.0
    elif opp.therapy_area in rep_skills:
        # Slight specialist tie-breaker if rep focuses tightly on fewer skills
        expertise_pts = 33.0 if len(rep_skills) == 1 else 31.0
    else:
        expertise_pts = 0.0

    # 2. Segment expertise (15)
    rep_segments = set(rep.segments or [])
    segment_pts = 15.0 if opp.segment in rep_segments else 7.0

    # 3. Geographic proximity (15) — exact territory gets full 15; adjacent backup gets strictly lower score
    if is_exact_territory:
        prox_factor = 1.0
    else:
        prox_factor = min(0.65, round(best_adj_factor * 0.75, 4))
    proximity_pts = round(15.0 * prox_factor, 2)

    # 4. Prior relationship with organization (15)
    has_rel = bool(opp.organization_id and opp.organization_id in prior_org_relationships)
    relationship_pts = 15.0 if has_rel else 7.5  # neutral prior 7.5 for sparse history

    # 5. Spare capacity share (15)
    spare_ratio = remaining_slots / max(1, int(rep.capacity))
    spare_pts = round(15.0 * spare_ratio, 2)

    # 6. Historical performance (5)
    perf_pts = round(5.0 * float(rep.performance_score or 0.75), 2)

    total_score = round(expertise_pts + segment_pts + proximity_pts + relationship_pts + spare_pts + perf_pts, 2)
    breakdown = [
        {"factor": "Therapy & product match", "points": expertise_pts, "max": 35},
        {"factor": "Customer type familiarity", "points": segment_pts, "max": 15},
        {
            "factor": "Location proximity (adjacent backup)" if backup_coverage else "Location proximity",
            "points": proximity_pts,
            "max": 15,
        },
        {"factor": "Past account relationship", "points": relationship_pts, "max": 15},
        {"factor": "Open capacity", "points": spare_pts, "max": 15},
        {"factor": "Track record", "points": perf_pts, "max": 5},
    ]

    return {
        "eligible": True,
        "match_score": total_score,
        "exclusions": [],
        "breakdown": breakdown,
        "backup_coverage": backup_coverage,
    }


def _solve_greedy(
    opps: list[Opportunity],
    reps: list[Membership],
    active_counts: dict[str, int],
    pair_matrix: dict[tuple[str, str], dict[str, Any]],
) -> dict[str, Any]:
    remaining = {r.id: max(0, r.capacity - active_counts.get(r.id, 0)) for r in reps}
    ordered_opps = sorted(opps, key=lambda o: (-float(o.priority_score), o.id))

    allocations: list[dict[str, Any]] = []
    unassigned: list[dict[str, Any]] = []

    for opp in ordered_opps:
        best_rep = None
        best_info = None
        for rep in sorted(reps, key=lambda r: r.id):
            info = pair_matrix[(opp.id, rep.id)]
            if not info["eligible"] or remaining[rep.id] <= 0:
                continue
            if best_info is None or info["match_score"] > best_info["match_score"]:
                best_rep = rep
                best_info = info

        if best_rep is not None and best_info is not None:
            remaining[best_rep.id] -= 1
            allocations.append(
                {
                    "opportunity_id": opp.id,
                    "rep_membership_id": best_rep.id,
                    "rep_name": best_rep.full_name,
                    "match_score": best_info["match_score"],
                    "priority_score": float(opp.priority_score),
                    "breakdown": best_info["breakdown"],
                    "backup_coverage": bool(best_info.get("backup_coverage", False)),
                }
            )
        else:
            reasons = []
            for rep in reps:
                info = pair_matrix[(opp.id, rep.id)]
                if info["eligible"] and remaining[rep.id] <= 0:
                    reasons.append(f"{rep.full_name}: slot used by an earlier higher-priority lead in this batch")
                elif not info["eligible"]:
                    reasons.append(f"{rep.full_name}: {'; '.join(info['exclusions'])}")
            unassigned.append(
                {
                    "opportunity_id": opp.id,
                    "reason": "No remaining eligible specialist slot after earlier greedy picks."
                    if any(pair_matrix[(opp.id, r.id)]["eligible"] for r in reps)
                    else "No team member matches territory, specialty, and availability.",
                    "details": reasons[:4],
                }
            )

    return _summarize_solution("greedy", allocations, unassigned, opps, reps, active_counts)


def _solve_lexicographic_ortools(
    opps: list[Opportunity],
    reps: list[Membership],
    active_counts: dict[str, int],
    pair_matrix: dict[tuple[str, str], dict[str, Any]],
    greedy_baseline: dict[str, Any],
) -> tuple[dict[str, Any], str]:
    """4-stage lexicographic CP-SAT optimization with fallback to greedy if time-limited."""
    eligible_pairs = [
        (i, j, pair_matrix[(opps[i].id, reps[j].id)]["match_score"])
        for i in range(len(opps))
        for j in range(len(reps))
        if pair_matrix[(opps[i].id, reps[j].id)]["eligible"]
    ]
    if not eligible_pairs:
        return greedy_baseline | {"method": "optimized"}, "OPTIMAL_NO_CANDIDATES"

    def build_base_model():
        m = cp_model.CpModel()
        x = {(i, j): m.NewBoolVar(f"x_{i}_{j}") for i, j, _ in eligible_pairs}
        for i in range(len(opps)):
            vars_i = [x[(i, j)] for ii, j, _ in eligible_pairs if ii == i]
            if vars_i:
                m.Add(sum(vars_i) <= 1)
        for j, rep in enumerate(reps):
            rem = max(0, rep.capacity - active_counts.get(rep.id, 0))
            vars_j = [x[(i, j)] for i, jj, _ in eligible_pairs if jj == j]
            if vars_j:
                m.Add(sum(vars_j) <= rem)
        # Peak utilization scaled by 1000 (integer)
        peak_util = m.NewIntVar(0, 1000, "peak_util")
        for j, rep in enumerate(reps):
            cap = max(1, rep.capacity)
            act = active_counts.get(rep.id, 0)
            vars_j = [x[(i, j)] for i, jj, _ in eligible_pairs if jj == j]
            assigned_j = sum(vars_j) if vars_j else 0
            # peak_util >= round((act + assigned_j) * 1000 / cap)
            m.Add(peak_util * cap >= (act + assigned_j) * 1000)
        return m, x, peak_util

    # Staged integer objectives: 1) count, 2) priority sum, 3) match sum, 4) -peak_util
    best_solution: dict[tuple[int, int], int] | None = None
    best_tuple = (-1, -1, -1, -10000)
    proven_optimal = True

    stage_bounds: dict[str, int] = {}
    for stage in (1, 2, 3, 4):
        m, x, peak_util = build_base_model()
        covered_expr = sum(x.values())
        prio_expr = sum(int(round(float(opps[i].priority_score) * 10)) * x[(i, j)] for i, j, _ in eligible_pairs)
        match_expr = sum(int(round(score * 10)) * x[(i, j)] for i, j, score in eligible_pairs)

        if "min_covered" in stage_bounds:
            m.Add(covered_expr >= stage_bounds["min_covered"])
        if "min_prio" in stage_bounds:
            m.Add(prio_expr >= stage_bounds["min_prio"])
        if "min_match" in stage_bounds:
            m.Add(match_expr >= stage_bounds["min_match"])

        if stage == 1:
            m.Maximize(covered_expr)
        elif stage == 2:
            m.Maximize(prio_expr)
        elif stage == 3:
            m.Maximize(match_expr)
        else:
            m.Minimize(peak_util)

        solver = cp_model.CpSolver()
        solver.parameters.max_time_in_seconds = 0.5
        status = solver.Solve(m)
        if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            proven_optimal = False
            break

        if status != cp_model.OPTIMAL:
            proven_optimal = False

        sol_map = {(i, j): int(solver.Value(var)) for (i, j), var in x.items() if solver.Value(var) == 1}
        val_cov = len(sol_map)
        val_prio = sum(int(round(float(opps[i].priority_score) * 10)) for i, _ in sol_map)
        val_match = sum(int(round(pair_matrix[(opps[i].id, reps[j].id)]["match_score"] * 10)) for i, j in sol_map)
        val_neg_peak = -int(solver.Value(peak_util))

        cur_tuple = (val_cov, val_prio, val_match, val_neg_peak)
        if cur_tuple > best_tuple:
            best_tuple = cur_tuple
            best_solution = sol_map

        if status == cp_model.OPTIMAL:
            if stage == 1:
                stage_bounds["min_covered"] = val_cov
            elif stage == 2:
                stage_bounds["min_prio"] = val_prio
            elif stage == 3:
                stage_bounds["min_match"] = val_match
        else:
            break

    # Compare against greedy incumbent using identical objective tuple
    g_cov = greedy_baseline["metrics"]["assigned_count"]
    g_prio = int(round(greedy_baseline["metrics"]["total_covered_priority"] * 10))
    g_match = int(round(sum(a["match_score"] for a in greedy_baseline["allocations"]) * 10))
    g_neg_peak = -int(round(greedy_baseline["metrics"]["max_utilization_pct"] * 10))
    if best_solution is None or (g_cov, g_prio, g_match, g_neg_peak) > best_tuple:
        return greedy_baseline | {"method": "optimized"}, "FEASIBLE_INCUMBENT_GREEDY"

    allocations = []
    assigned_opp_ids = set()
    for i, j in sorted(best_solution.keys()):
        opp = opps[i]
        rep = reps[j]
        info = pair_matrix[(opp.id, rep.id)]
        assigned_opp_ids.add(opp.id)
        allocations.append(
            {
                "opportunity_id": opp.id,
                "rep_membership_id": rep.id,
                "rep_name": rep.full_name,
                "match_score": info["match_score"],
                "priority_score": float(opp.priority_score),
                "breakdown": info["breakdown"],
                "backup_coverage": bool(info.get("backup_coverage", False)),
            }
        )

    unassigned = []
    for opp in opps:
        if opp.id not in assigned_opp_ids:
            reasons = [
                f"{r.full_name}: {'; '.join(pair_matrix[(opp.id, r.id)]['exclusions'])}"
                for r in reps
                if not pair_matrix[(opp.id, r.id)]["eligible"]
            ]
            unassigned.append(
                {
                    "opportunity_id": opp.id,
                    "reason": "Team capacity reached for eligible specialists.",
                    "details": reasons[:4],
                }
            )

    summary = _summarize_solution("optimized", allocations, unassigned, opps, reps, active_counts)
    return summary, ("OPTIMAL" if proven_optimal else "FEASIBLE_TIME_LIMITED")


def _solve_lexicographic_milp_fallback(
    opps: list[Opportunity],
    reps: list[Membership],
    active_counts: dict[str, int],
    pair_matrix: dict[tuple[str, str], dict[str, Any]],
    greedy_baseline: dict[str, Any],
) -> tuple[dict[str, Any], str]:
    """Exact SciPy HiGHS MILP fallback if OR-Tools is unavailable."""
    eligible_pairs = [
        (i, j, pair_matrix[(opps[i].id, reps[j].id)]["match_score"])
        for i in range(len(opps))
        for j in range(len(reps))
        if pair_matrix[(opps[i].id, reps[j].id)]["eligible"]
    ]
    if not eligible_pairs:
        return greedy_baseline | {"method": "optimized"}, "OPTIMAL_NO_CANDIDATES"

    n = len(eligible_pairs)
    # Single combined lexicographic scalarization: big weights ensure strict hierarchy
    c = np.zeros(n + 1, dtype=float)  # last var is peak_util in [0, 1]
    for k, (i, _j, score) in enumerate(eligible_pairs):
        c[k] = -(1_000_000.0 + 1_000.0 * float(opps[i].priority_score) + score)
    c[n] = 10.0  # minimize peak_util tie-breaker

    rows = []
    ub = []
    lb = []

    for i in range(len(opps)):
        r = np.zeros(n + 1)
        for k, (ii, _, _) in enumerate(eligible_pairs):
            if ii == i:
                r[k] = 1.0
        rows.append(r)
        lb.append(0.0)
        ub.append(1.0)

    for j, rep in enumerate(reps):
        rem = max(0, rep.capacity - active_counts.get(rep.id, 0))
        r = np.zeros(n + 1)
        for k, (_, jj, _) in enumerate(eligible_pairs):
            if jj == j:
                r[k] = 1.0
        rows.append(r)
        lb.append(0.0)
        ub.append(float(rem))

        cap = max(1, rep.capacity)
        r_peak = r.copy()
        r_peak[n] = -float(cap)
        rows.append(r_peak)
        lb.append(-np.inf)
        ub.append(-float(active_counts.get(rep.id, 0)))

    integrality = np.array([1] * n + [0])
    bounds = Bounds(lb=np.zeros(n + 1), ub=np.ones(n + 1))
    res = milp(c=c, integrality=integrality, bounds=bounds, constraints=LinearConstraint(np.array(rows), lb, ub))
    if not res.success:
        return greedy_baseline | {"method": "optimized"}, "FEASIBLE_INCUMBENT_GREEDY"

    allocations = []
    assigned_opp_ids = set()
    for k, (i, j, _) in enumerate(eligible_pairs):
        if res.x[k] > 0.5:
            opp = opps[i]
            rep = reps[j]
            info = pair_matrix[(opp.id, rep.id)]
            assigned_opp_ids.add(opp.id)
            allocations.append(
                {
                    "opportunity_id": opp.id,
                    "rep_membership_id": rep.id,
                    "rep_name": rep.full_name,
                    "match_score": info["match_score"],
                    "priority_score": float(opp.priority_score),
                    "breakdown": info["breakdown"],
                    "backup_coverage": bool(info.get("backup_coverage", False)),
                }
            )
    unassigned = [
        {"opportunity_id": o.id, "reason": "No remaining eligible capacity.", "details": []}
        for o in opps
        if o.id not in assigned_opp_ids
    ]
    return _summarize_solution("optimized", allocations, unassigned, opps, reps, active_counts), "OPTIMAL"


def _summarize_solution(
    method: str,
    allocations: list[dict[str, Any]],
    unassigned: list[dict[str, Any]],
    opps: list[Opportunity],
    reps: list[Membership],
    active_counts: dict[str, int],
) -> dict[str, Any]:
    added_by_rep: dict[str, int] = {}
    for a in allocations:
        added_by_rep[a["rep_membership_id"]] = added_by_rep.get(a["rep_membership_id"], 0) + 1

    workloads = []
    max_util = 0.0
    for rep in reps:
        before = active_counts.get(rep.id, 0)
        added = added_by_rep.get(rep.id, 0)
        after = before + added
        cap = max(1, int(rep.capacity))
        util = round((after / cap) * 100.0, 1)
        if rep.availability == "available":
            max_util = max(max_util, util)
        workloads.append(
            {
                "rep_membership_id": rep.id,
                "rep_name": rep.full_name,
                "territory_set": rep.territory_set,
                "skills": rep.skills,
                "availability": rep.availability,
                "capacity": rep.capacity,
                "active_before": before,
                "added": added,
                "active_after": after,
                "utilization_after_pct": util,
            }
        )

    assigned_count = len(allocations)
    total_prio = round(sum(a["priority_score"] for a in allocations), 2)
    mean_match = round(sum(a["match_score"] for a in allocations) / assigned_count, 2) if assigned_count else 0.0

    return {
        "method": method,
        "allocations": allocations,
        "unassigned": unassigned,
        "workloads": workloads,
        "metrics": {
            "assigned_count": assigned_count,
            "unassigned_count": len(unassigned),
            "total_leads": len(opps),
            "total_covered_priority": total_prio,
            "mean_match_score": mean_match,
            "max_utilization_pct": round(max_util, 1),
            "constraint_violations": 0,
        },
    }


def _compute_snapshot_hash(
    opps: list[Opportunity],
    reps: list[Membership],
    active_counts: dict[str, int],
) -> str:
    payload = {
        "opps": [(o.id, o.version, o.stage) for o in sorted(opps, key=lambda x: x.id)],
        "reps": [
            (r.id, r.availability, r.capacity, active_counts.get(r.id, 0), sorted(r.skills or []), sorted(r.territory_set or []))
            for r in sorted(reps, key=lambda x: x.id)
        ],
    }
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode("utf-8")).hexdigest()[:32]


def _load_routing_snapshot(db: Session, tenant_id: str, opp_ids: list[str]) -> tuple[list[Opportunity], list[Membership], dict[str, int], set[tuple[str, str]]]:
    opps = (
        db.execute(
            select(Opportunity).where(
                Opportunity.tenant_id == tenant_id,
                Opportunity.id.in_(opp_ids),
            )
        )
        .scalars()
        .all()
    )
    reps = (
        db.execute(
            select(Membership).where(
                Membership.tenant_id == tenant_id,
                Membership.role == "rep",
            )
        )
        .scalars()
        .all()
    )
    active_assignments = (
        db.execute(
            select(Assignment).where(
                Assignment.tenant_id == tenant_id,
                Assignment.ended_at.is_(None),
            )
        )
        .scalars()
        .all()
    )
    active_counts: dict[str, int] = {}
    for asgn in active_assignments:
        active_counts[asgn.rep_membership_id] = active_counts.get(asgn.rep_membership_id, 0) + 1

    # Past relationships (any historical assignment linking rep <-> organization)
    past_pairs: set[tuple[str, str]] = set()
    hist = db.execute(
        select(Assignment.rep_membership_id, Opportunity.organization_id)
        .join(Opportunity, Assignment.opportunity_id == Opportunity.id)
        .where(Assignment.tenant_id == tenant_id, Opportunity.organization_id.is_not(None))
    ).all()
    for rep_id, org_id in hist:
        if org_id:
            past_pairs.add((rep_id, org_id))

    return list(opps), list(reps), active_counts, past_pairs


def create_routing_preview(
    db: Session,
    *,
    tenant: Tenant,
    actor_membership_id: str,
    actor_name: str,
    opportunity_ids: list[str],
    mode: str = "compare",
    allow_adjacent_territory: bool = False,
    correlation_id: str,
) -> RoutingRun:
    unique_ids = list(dict.fromkeys(opportunity_ids))
    opps, reps, active_counts, past_pairs = _load_routing_snapshot(db, tenant.id, unique_ids)

    if len(opps) != len(unique_ids):
        raise ValueError("One or more selected opportunities were not found in this workspace.")

    # Reject already closed or already assigned opportunities
    already_assigned = (
        db.execute(
            select(Assignment.opportunity_id).where(
                Assignment.tenant_id == tenant.id,
                Assignment.opportunity_id.in_(unique_ids),
                Assignment.ended_at.is_(None),
            )
        )
        .scalars()
        .all()
    )
    if already_assigned:
        raise ValueError("One or more selected opportunities already have an active owner.")

    closed = [o.id for o in opps if o.stage in {"won", "lost"}]
    if closed:
        raise ValueError("Closed deals cannot be included in a routing batch.")

    # Build eligibility & score matrix
    pair_matrix: dict[tuple[str, str], dict[str, Any]] = {}
    candidate_report: dict[str, Any] = {}
    for opp in opps:
        opp_cands = []
        for rep in reps:
            rep_orgs = {org_id for (r_id, org_id) in past_pairs if r_id == rep.id}
            info = compute_pair_eligibility_and_score(
                opp=opp,
                rep=rep,
                active_count=active_counts.get(rep.id, 0),
                prior_org_relationships=rep_orgs,
                allow_adjacent_territory=allow_adjacent_territory,
            )
            pair_matrix[(opp.id, rep.id)] = info
            opp_cands.append(
                {
                    "rep_membership_id": rep.id,
                    "rep_name": rep.full_name,
                    "eligible": info["eligible"],
                    "match_score": info["match_score"],
                    "exclusions": info["exclusions"],
                    "breakdown": info["breakdown"],
                    "backup_coverage": bool(info.get("backup_coverage", False)),
                    "active_before": active_counts.get(rep.id, 0),
                    "capacity": rep.capacity,
                }
            )
        opp_cands.sort(key=lambda c: (c["eligible"], c["match_score"]), reverse=True)
        candidate_report[opp.id] = opp_cands

    greedy_res = _solve_greedy(opps, reps, active_counts, pair_matrix)
    if HAS_ORTOOLS:
        opt_res, solver_status = _solve_lexicographic_ortools(opps, reps, active_counts, pair_matrix, greedy_res)
    else:
        opt_res, solver_status = _solve_lexicographic_milp_fallback(opps, reps, active_counts, pair_matrix, greedy_res)

    g_m = greedy_res["metrics"]
    o_m = opt_res["metrics"]
    comparison = {
        "assigned_count_diff": o_m["assigned_count"] - g_m["assigned_count"],
        "covered_priority_diff": round(o_m["total_covered_priority"] - g_m["total_covered_priority"], 2),
        "mean_match_diff": round(o_m["mean_match_score"] - g_m["mean_match_score"], 2),
        "max_utilization_diff": round(o_m["max_utilization_pct"] - g_m["max_utilization_pct"], 1),
        "solver_engine": "Google OR-Tools CP-SAT" if HAS_ORTOOLS else "SciPy HiGHS MILP",
        "allow_adjacent_territory": allow_adjacent_territory,
    }

    now = get_tenant_now(tenant)
    snapshot_hash = _compute_snapshot_hash(opps, reps, active_counts)

    run = RoutingRun(
        tenant_id=tenant.id,
        requested_by_membership_id=actor_membership_id,
        opportunity_ids_json=unique_ids,
        mode=mode,
        snapshot_hash=snapshot_hash,
        candidates_json=candidate_report,
        policy_version=tenant.policy_version,
        solver_status=solver_status,
        greedy_result_json=greedy_res,
        optimized_result_json=opt_res,
        comparison_json=comparison,
        status="preview",
        expires_at=now + timedelta(minutes=15),
    )
    db.add(run)
    db.flush()

    record_audit(
        db,
        tenant_id=tenant.id,
        actor_membership_id=actor_membership_id,
        actor_name=actor_name,
        action="routing_preview_created",
        entity_type="routing_run",
        entity_id=run.id,
        revision=run.version,
        change={"count": len(unique_ids), "solver_status": solver_status, "diff": comparison},
        correlation_id=correlation_id,
    )
    return run


def _acquire_commit_locks(db: Session, *, tenant_id: str, run_id: str, opp_ids: list[str]) -> None:
    """Acquire deterministic row/transaction locks before verifying snapshot & capacity."""
    bind = db.get_bind()
    dialect = bind.dialect.name if bind is not None else ""
    if dialect == "postgresql":
        # Lock run, reps, and opportunities in stable ID order to serialize concurrent approvals
        db.execute(
            select(RoutingRun.id).where(RoutingRun.tenant_id == tenant_id, RoutingRun.id == run_id).with_for_update()
        ).all()
        db.execute(
            select(Membership.id)
            .where(Membership.tenant_id == tenant_id, Membership.role == "rep")
            .order_by(Membership.id.asc())
            .with_for_update()
        ).all()
        if opp_ids:
            db.execute(
                select(Opportunity.id)
                .where(Opportunity.tenant_id == tenant_id, Opportunity.id.in_(sorted(opp_ids)))
                .order_by(Opportunity.id.asc())
                .with_for_update()
            ).all()
    elif dialect == "sqlite":
        begin_sqlite_write(db)


def commit_routing_run(
    db: Session,
    *,
    tenant: Tenant,
    run: RoutingRun,
    expected_version: int,
    selected_mode: str = "optimized",
    selected_proposals: list[dict[str, str]] | None = None,
    override_reason: str | None = None,
    actor_membership_id: str,
    actor_name: str,
    correlation_id: str,
) -> dict[str, Any]:
    """Atomically verify snapshot freshness, recheck capacity & eligibility, and commit single owners."""
    run_id = run.id
    tenant_id = tenant.id
    opp_ids = list(run.opportunity_ids_json or [])

    try:
        _acquire_commit_locks(db, tenant_id=tenant_id, run_id=run_id, opp_ids=opp_ids)
    except OperationalError as exc:
        raise ValueError("CONFLICT: Another manager is committing assignments right now. Please refresh and retry.") from exc

    db.expire_all()
    run = db.execute(select(RoutingRun).where(RoutingRun.id == run_id, RoutingRun.tenant_id == tenant_id)).scalar_one()
    tenant = db.execute(select(Tenant).where(Tenant.id == tenant_id)).scalar_one()

    if run.status == "committed":
        # Safe idempotent return if already committed
        existing = (
            db.execute(
                select(Assignment).where(Assignment.tenant_id == tenant.id, Assignment.routing_run_id == run.id)
            )
            .scalars()
            .all()
        )
        return {
            "run_id": run.id,
            "status": "committed",
            "idempotent_replay": True,
            "committed_assignments": [
                {"assignment_id": a.id, "opportunity_id": a.opportunity_id, "rep_membership_id": a.rep_membership_id}
                for a in existing
            ],
            "exceptions": [],
            "notification_ids": [],
        }

    if run.version != expected_version:
        raise ValueError("CONFLICT: This routing preview has changed. Refresh to get the latest team availability.")
    if run.status != "preview":
        raise ValueError("CONFLICT: This routing preview is no longer available for approval.")

    now = get_tenant_now(tenant)
    expires_at = run.expires_at if run.expires_at.tzinfo else run.expires_at.replace(tzinfo=timezone.utc)
    if now > expires_at:
        run.status = "expired"
        raise ValueError("CONFLICT: This routing preview expired. Run a fresh preview before approving.")

    opps, reps, active_counts, _ = _load_routing_snapshot(db, tenant.id, opp_ids)
    current_hash = _compute_snapshot_hash(opps, reps, active_counts)
    if current_hash != run.snapshot_hash:
        run.status = "stale"
        raise ValueError("CONFLICT: Team capacity or lead state changed since preview. Please recalculate.")

    if selected_proposals:
        proposals = selected_proposals
        decision_mode = "manual"
    elif selected_mode == "greedy":
        proposals = run.greedy_result_json.get("allocations", [])
        decision_mode = "greedy"
    else:
        proposals = run.optimized_result_json.get("allocations", [])
        decision_mode = "optimized"

    opp_map = {o.id: o for o in opps}
    rep_map = {r.id: r for r in reps}
    sla_due_hours = float(tenant.policy_json.get("routing", {}).get("sla_due_hours", 48))

    committed: list[dict[str, Any]] = []
    notification_ids: list[str] = []
    running_active = dict(active_counts)

    allow_adjacent_territory = bool((run.comparison_json or {}).get("allow_adjacent_territory", False))
    for item in proposals:
        opp_id = item.get("opportunity_id")
        rep_id = item.get("rep_membership_id")
        opp = opp_map.get(opp_id)
        rep = rep_map.get(rep_id)
        if not opp or not rep:
            raise ValueError("CONFLICT: Opportunity or representative missing.")

        info = compute_pair_eligibility_and_score(
            opp=opp,
            rep=rep,
            active_count=running_active.get(rep.id, 0),
            prior_org_relationships=set(),
            allow_adjacent_territory=allow_adjacent_territory,
        )
        if not info["eligible"]:
            raise ValueError(f"CONFLICT: {rep.full_name} is no longer eligible ({'; '.join(info['exclusions'])}).")

        running_active[rep.id] = running_active.get(rep.id, 0) + 1
        due_at = now + timedelta(hours=sla_due_hours)

        asgn = Assignment(
            tenant_id=tenant.id,
            opportunity_id=opp.id,
            rep_membership_id=rep.id,
            routing_run_id=run.id,
            started_at=now,
            match_score=float(item.get("match_score", info["match_score"])),
            score_breakdown_json={"factors": item.get("breakdown", info["breakdown"])},
            policy_version=tenant.policy_version,
            decision_mode=decision_mode,
        )
        db.add(asgn)

        opp.followup_due_at = due_at
        opp.due_version += 1
        opp.sla_status = "on_track"
        opp.version += 1
        opp.updated_at = now

        org_name = ""
        if opp.organization_id:
            org = db.execute(select(Organization).where(Organization.id == opp.organization_id)).scalar_one_or_none()
            org_name = org.canonical_name if org else ""

        act = Activity(
            tenant_id=tenant.id,
            opportunity_id=opp.id,
            actor_membership_id=actor_membership_id,
            kind="assignment",
            is_completed_interaction=False,
            occurred_at=now,
            note=f"Assigned to {rep.full_name} ({decision_mode} routing). First follow-up due in {int(sla_due_hours)}h.",
            next_due_at=due_at,
            metadata_json={"rep_membership_id": rep.id, "mode": decision_mode, "override_reason": override_reason},
        )
        db.add(act)

        notif = Notification(
            tenant_id=tenant.id,
            event_key=f"assigned:{opp.id}:v{opp.due_version}:{rep.id}",
            recipient_membership_id=rep.id,
            opportunity_id=opp.id,
            notification_type="assignment",
            title=f"New lead assigned: {org_name or opp.product}",
            message=f"{opp.department or opp.therapy_area} - {opp.product}. First follow-up due {due_at.strftime('%d %b %Y, %H:%M UTC')}.",
            due_at=due_at,
            due_version=opp.due_version,
            severity="info",
        )
        db.add(notif)
        try:
            db.flush()
        except IntegrityError as exc:
            raise ValueError("CONFLICT: Opportunity already claimed or duplicate assignment detected.") from exc

        committed.append(
            {
                "assignment_id": asgn.id,
                "opportunity_id": opp.id,
                "rep_membership_id": rep.id,
                "rep_name": rep.full_name,
                "due_at": due_at.isoformat(),
                "priority_score": float(opp.priority_score),
                "backup_coverage": bool(info.get("backup_coverage", False)),
            }
        )
        notification_ids.append(notif.id)

    run.selected_mode = decision_mode
    run.status = "committed"
    run.version += 1

    record_audit(
        db,
        tenant_id=tenant.id,
        actor_membership_id=actor_membership_id,
        actor_name=actor_name,
        action="routing_run_committed",
        entity_type="routing_run",
        entity_id=run.id,
        revision=run.version,
        change={
            "mode": decision_mode,
            "committed_count": len(committed),
            "override_reason": override_reason,
        },
        correlation_id=correlation_id,
    )

    exceptions = (
        run.greedy_result_json.get("unassigned", [])
        if decision_mode == "greedy"
        else run.optimized_result_json.get("unassigned", [])
    )
    return {
        "run_id": run.id,
        "status": "committed",
        "idempotent_replay": False,
        "committed_assignments": committed,
        "exceptions": exceptions,
        "notification_ids": notification_ids,
    }


def update_rep_availability(
    db: Session,
    *,
    tenant: Tenant,
    actor_membership_id: str,
    actor_name: str,
    target_membership_id: str,
    availability: str,
    requeue_open_deals: bool = True,
    correlation_id: str,
) -> dict[str, Any]:
    """Update representative availability and transactionally re-queue open deals on leave."""
    if availability not in {"available", "unavailable"}:
        raise ValueError("Availability must be 'available' or 'unavailable'.")

    target_rep = (
        db.execute(
            select(Membership).where(
                Membership.id == target_membership_id,
                Membership.tenant_id == tenant.id,
                Membership.role == "rep",
            )
        )
        .scalars()
        .first()
    )
    if target_rep is None:
        raise ValueError("NOT_FOUND: Representative not found in this workspace.")

    now = get_tenant_now(tenant)
    prev_availability = target_rep.availability
    target_rep.availability = availability

    requeued_ids: list[str] = []
    if availability == "unavailable" and requeue_open_deals:
        active_rows = db.execute(
            select(Assignment, Opportunity)
            .join(
                Opportunity,
                (Opportunity.tenant_id == Assignment.tenant_id) & (Opportunity.id == Assignment.opportunity_id),
            )
            .where(
                Assignment.tenant_id == tenant.id,
                Assignment.rep_membership_id == target_rep.id,
                Assignment.ended_at.is_(None),
                Opportunity.stage.notin_(["won", "lost"]),
            )
        ).all()

        for asgn, opp in active_rows:
            asgn.ended_at = now
            prev_breakdown = dict(asgn.score_breakdown_json or {})
            prev_breakdown["end_reason"] = "reassigned_on_leave"
            prev_breakdown["ended_by"] = actor_membership_id
            asgn.score_breakdown_json = prev_breakdown
            requeued_ids.append(opp.id)

    record_audit(
        db,
        tenant_id=tenant.id,
        actor_membership_id=actor_membership_id,
        actor_name=actor_name,
        action="rep_availability_updated",
        entity_type="membership",
        entity_id=target_rep.id,
        revision=1,
        change={
            "previous_availability": prev_availability,
            "new_availability": availability,
            "requeue_open_deals": requeue_open_deals,
            "requeued_opportunity_ids": requeued_ids,
            "previous_owner_name": target_rep.full_name,
        },
        correlation_id=correlation_id,
    )

    return {
        "membership_id": target_rep.id,
        "full_name": target_rep.full_name,
        "previous_availability": prev_availability,
        "availability": target_rep.availability,
        "requeued_count": len(requeued_ids),
        "requeued_opportunity_ids": requeued_ids,
    }
