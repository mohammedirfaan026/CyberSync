"""Tenant-scoped management analytics with strict denominators and drill-down support."""

from __future__ import annotations

from collections import Counter
from datetime import datetime, timedelta, timezone
from statistics import median
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from ml.predictor import load_metrics_report
from apps.api.domain.audit import get_tenant_now
from apps.api.models import Activity, Assignment, Lead, Membership, Opportunity, Organization, Tenant

WORKSPACE_TIME_ZONE = ZoneInfo("Asia/Kolkata")


def _ensure_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def compute_analytics_overview(
    db: Session,
    *,
    tenant: Tenant,
    territory: str | None = None,
    source: str | None = None,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
) -> dict[str, Any]:
    """Compute exact pipeline, SLA, workload, source, territory, and illustrative value metrics."""
    now = get_tenant_now(tenant)
    leads = db.execute(select(
        Lead.id, Lead.created_at, Lead.origin_time, Lead.territory, Lead.source, Lead.status,
    ).where(Lead.tenant_id == tenant.id)).all()
    opps = db.execute(select(Opportunity).where(Opportunity.tenant_id == tenant.id)).scalars().all()
    assignments = db.execute(select(Assignment).where(Assignment.tenant_id == tenant.id)).scalars().all()
    reps = db.execute(
        select(Membership).where(Membership.tenant_id == tenant.id, Membership.role == "rep")
    ).scalars().all()
    orgs = {
        o.id: o
        for o in db.execute(select(Organization).where(Organization.tenant_id == tenant.id)).scalars().all()
    }

    # Filter leads consistently
    def lead_matches(ld) -> bool:
        if territory and (ld.territory or "").upper() != territory.upper():
            return False
        if source and (ld.source or "").lower() != source.lower():
            return False
        created = _ensure_utc(ld.created_at)
        if date_from and created and created < _ensure_utc(date_from):
            return False
        if date_to and created and created > _ensure_utc(date_to):
            return False
        return True

    filtered_leads = [ld for ld in leads if lead_matches(ld)]
    lead_by_id = {ld.id: ld for ld in leads}

    raw_submissions = len(filtered_leads)
    repeat_duplicates = sum(1 for ld in filtered_leads if ld.status == "duplicate")
    canonical_leads = [ld for ld in filtered_leads if ld.status != "duplicate"]
    canonical_count = len(canonical_leads)

    status_counts: dict[str, int] = {}
    for ld in canonical_leads:
        status_counts[ld.status] = status_counts.get(ld.status, 0) + 1
    by_day = Counter(_ensure_utc(ld.created_at).astimezone(WORKSPACE_TIME_ZONE).date() for ld in canonical_leads)
    local_today = now.astimezone(WORKSPACE_TIME_ZONE).date()
    trend_days = [local_today - timedelta(days=days) for days in range(13, -1, -1)]

    # Filter opportunities matching territory/source/date cohort
    def opp_matches(op: Opportunity) -> bool:
        if territory and op.territory.upper() != territory.upper():
            return False
        orig_lead = lead_by_id.get(op.originating_lead_id)
        if source and (not orig_lead or orig_lead.source.lower() != source.lower()):
            return False
        opened = _ensure_utc(op.opened_at)
        if date_from and opened and opened < _ensure_utc(date_from):
            return False
        if date_to and opened and opened > _ensure_utc(date_to):
            return False
        return True

    filtered_opps = [op for op in opps if opp_matches(op)]
    opp_ids_set = {op.id for op in filtered_opps}

    qualified_from_cohort = sum(1 for ld in canonical_leads if ld.status == "qualified")
    canonical_ids = {lead.id for lead in canonical_leads}
    cohort_opportunities = [opp for opp in opps if opp.originating_lead_id in canonical_ids]
    cohort_wins = sum(opp.stage == "won" for opp in cohort_opportunities)
    lead_to_opp_rate = round(len(cohort_opportunities) / canonical_count, 4) if canonical_count > 0 else None

    won_opps = [op for op in filtered_opps if op.stage == "won"]
    lost_opps = [op for op in filtered_opps if op.stage == "lost"]
    open_opps = [op for op in filtered_opps if op.stage not in {"won", "lost"}]
    closed_total = len(won_opps) + len(lost_opps)
    closed_win_rate = round(len(won_opps) / closed_total, 4) if closed_total > 0 else None

    # Assignment time & active owners
    active_asgn_by_opp: dict[str, Assignment] = {}
    first_asgn_by_opp: dict[str, Assignment] = {}
    active_by_rep: dict[str, int] = {}
    closed_dates = {op.id: _ensure_utc(op.closed_at) for op in won_opps if op.closed_at}
    closure_owner: dict[str, str | None] = {}
    for asgn in sorted(assignments, key=lambda a: a.started_at):
        if asgn.opportunity_id not in first_asgn_by_opp:
            first_asgn_by_opp[asgn.opportunity_id] = asgn
        if asgn.ended_at is None:
            active_asgn_by_opp[asgn.opportunity_id] = asgn
            active_by_rep[asgn.rep_membership_id] = active_by_rep.get(asgn.rep_membership_id, 0) + 1
        elif closed_dates.get(asgn.opportunity_id) == _ensure_utc(asgn.ended_at):
            closure_owner[asgn.opportunity_id] = asgn.rep_membership_id

    if closed_dates:
        closure_events = db.scalars(select(Activity).where(
            Activity.tenant_id == tenant.id,
            Activity.kind == "stage_change",
            Activity.opportunity_id.in_(closed_dates),
        ))
        for event in closure_events:
            event_data = event.metadata_json or {}
            if (
                event_data.get("target_stage") == "won"
                and "representative_at_closure" in event_data
                and closed_dates[event.opportunity_id] == _ensure_utc(event.occurred_at)
            ):
                closure_owner[event.opportunity_id] = event_data["representative_at_closure"]

    assign_durations_hrs = []
    for op in filtered_opps:
        fa = first_asgn_by_opp.get(op.id)
        if fa:
            delta_h = (_ensure_utc(fa.started_at) - _ensure_utc(op.opened_at)).total_seconds() / 3600.0
            assign_durations_hrs.append(max(0.0, delta_h))
    mean_assignment_hours = (
        round(sum(assign_durations_hrs) / len(assign_durations_hrs), 2) if assign_durations_hrs else None
    )

    uncovered_open_opps = [op for op in open_opps if op.id not in active_asgn_by_opp]
    stalled_opps = [op for op in open_opps if op.sla_status in {"overdue", "escalated"}]
    due_soon_opps = [op for op in open_opps if op.sla_status == "due"]

    # Lead-to-opportunity duration
    l2o_hours = []
    for op in filtered_opps:
        ld = lead_by_id.get(op.originating_lead_id)
        if ld:
            delta_h = (_ensure_utc(op.opened_at) - _ensure_utc(ld.origin_time)).total_seconds() / 3600.0
            l2o_hours.append(max(0.0, delta_h))
    mean_lead_to_opp_hours = round(sum(l2o_hours) / len(l2o_hours), 2) if l2o_hours else None

    # Illustrative 60-day estimated pipeline value grouped by currency
    pipeline_by_currency: dict[str, dict[str, Any]] = {}
    for op in open_opps:
        cur = op.currency or "INR"
        bucket = pipeline_by_currency.setdefault(
            cur,
            {
                "currency": cur,
                "illustrative_expected_value": 0.0,
                "total_nominal_amount": 0.0,
                "included_count": 0,
                "excluded_missing_amount_or_pred": 0,
                "label": "Illustrative 60-day estimate (synthetic training model)",
            },
        )
        pred = op.prediction_json or {}
        prob = pred.get("probability") if pred.get("available") else None
        if op.amount is not None:
            bucket["total_nominal_amount"] = round(bucket["total_nominal_amount"] + float(op.amount), 2)
        predicted_on = pred.get("predicted_at")
        if predicted_on:
            try:
                prediction_age = now - _ensure_utc(datetime.fromisoformat(predicted_on))
                if not 0 <= prediction_age.total_seconds() < int(pred.get("horizon_days", 60)) * 86400:
                    prob = None
            except (TypeError, ValueError):
                prob = None
        else:
            prob = None
        if op.amount is not None and op.amount > 0 and prob is not None:
            bucket["illustrative_expected_value"] = round(
                bucket["illustrative_expected_value"] + float(op.amount) * float(prob), 2
            )
            bucket["included_count"] += 1
        else:
            bucket["excluded_missing_amount_or_pred"] += 1

    # Source breakdown (canonical leads grouped by first-touch source)
    source_stats: dict[str, dict[str, Any]] = {}
    for ld in canonical_leads:
        s = ld.source
        row = source_stats.setdefault(s, {"source": s, "canonical_leads": 0, "qualified": 0, "rate": None})
        row["canonical_leads"] += 1
        if ld.status == "qualified":
            row["qualified"] += 1
    for row in source_stats.values():
        row["rate"] = round(row["qualified"] / row["canonical_leads"], 4) if row["canonical_leads"] else None

    # Territory breakdown
    territory_stats: dict[str, dict[str, Any]] = {}
    for op in filtered_opps:
        t = op.territory
        row = territory_stats.setdefault(
            t, {"territory": t, "opportunities": 0, "open": 0, "stalled": 0, "won": 0, "lost": 0}
        )
        row["opportunities"] += 1
        if op.stage == "won":
            row["won"] += 1
        elif op.stage == "lost":
            row["lost"] += 1
        else:
            row["open"] += 1
            if op.sla_status in {"overdue", "escalated"}:
                row["stalled"] += 1

    # Rep workloads & closure outcomes
    rep_rows = []
    for rep in reps:
        if territory and territory.upper() not in (rep.territory_set or []):
            continue
        act_cnt = active_by_rep.get(rep.id, 0)
        cap = max(1, int(rep.capacity))
        rep_stalled = sum(
            1
            for op in stalled_opps
            if op.id in active_asgn_by_opp and active_asgn_by_opp[op.id].rep_membership_id == rep.id
        )
        rep_won = sum(owner == rep.id for owner in closure_owner.values())
        rep_rows.append(
            {
                "rep_membership_id": rep.id,
                "full_name": rep.full_name,
                "territory_set": rep.territory_set,
                "skills": rep.skills,
                "availability": rep.availability,
                "active_assignments": act_cnt,
                "capacity": rep.capacity,
                "workload_pct": round((act_cnt / cap) * 100.0, 1),
                "stalled_count": rep_stalled,
                "won_count": rep_won,
            }
        )

    rep_names = {rep.id: rep.full_name for rep in reps}

    def _opp_summary(op: Opportunity) -> dict[str, Any]:
        asgn = active_asgn_by_opp.get(op.id)
        owner = rep_names.get(asgn.rep_membership_id) if asgn else None
        org = orgs.get(op.organization_id) if op.organization_id else None
        return {
            "opportunity_id": op.id,
            "organization_name": org.canonical_name if org else "Direct HCP",
            "department": op.department,
            "product": op.product,
            "territory": op.territory,
            "stage": op.stage,
            "sla_status": op.sla_status,
            "priority_score": op.priority_score,
            "owner_name": owner,
            "followup_due_at": op.followup_due_at.isoformat() if op.followup_due_at else None,
        }

    return {
        "as_of": now.isoformat(),
        "filters_applied": {
            "territory": territory,
            "source": source,
            "date_from": date_from.isoformat() if date_from else None,
            "date_to": date_to.isoformat() if date_to else None,
        },
        "funnel": {
            "raw_submissions": raw_submissions,
            "repeat_duplicates": repeat_duplicates,
            "canonical_leads": canonical_count,
            "review_count": status_counts.get("review", 0),
            "ready_count": status_counts.get("ready", 0),
            "nurture_count": status_counts.get("nurture", 0),
            "qualified_count": qualified_from_cohort,
            "lead_to_opportunity_rate": lead_to_opp_rate,
            "lead_to_win_rate": round(cohort_wins / canonical_count, 4) if canonical_count else None,
            "qualification_rate": round(qualified_from_cohort / canonical_count, 4) if canonical_count else None,
            "duplicate_rate": round(repeat_duplicates / raw_submissions, 4) if raw_submissions else None,
        },
        "pipeline_health": {
            "open_opportunities": len(open_opps),
            "uncovered_opportunities": len(uncovered_open_opps),
            "stalled_opportunities": len(stalled_opps),
            "due_soon_opportunities": len(due_soon_opps),
            "won_count": len(won_opps),
            "lost_count": len(lost_opps),
            "closed_win_rate": closed_win_rate,
            "mean_assignment_hours": mean_assignment_hours,
            "median_assignment_hours": round(median(assign_durations_hrs), 2) if assign_durations_hrs else None,
            "assigned_cases_sample": len(assign_durations_hrs),
            "mean_lead_to_opp_hours": mean_lead_to_opp_hours,
        },
        "dashboard": {
            "acquisition": [{"date": day.isoformat(), "count": by_day[day]} for day in trend_days],
            "status_counts": status_counts,
            "opportunities_from_leads": len(cohort_opportunities),
            "won_from_leads": cohort_wins,
            "new_leads": sum(_ensure_utc(ld.created_at) >= now - timedelta(days=7) for ld in canonical_leads),
        },
        "estimated_pipeline_by_currency": list(pipeline_by_currency.values()),
        "source_breakdown": sorted(source_stats.values(), key=lambda x: x["canonical_leads"], reverse=True),
        "territory_breakdown": sorted(territory_stats.values(), key=lambda x: x["opportunities"], reverse=True),
        "rep_workloads": rep_rows,
        "drilldowns": {
            "stalled": [_opp_summary(o) for o in stalled_opps],
            "uncovered": [_opp_summary(o) for o in uncovered_open_opps],
            "open": [_opp_summary(o) for o in open_opps],
        },
        "ml_evaluation": load_metrics_report(),
    }
