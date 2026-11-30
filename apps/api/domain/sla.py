"""SLA deadline sweep, overdue marking, escalation creation, and idempotent notifications."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from apps.api.domain.audit import get_tenant_now, record_audit
from apps.api.models import Activity, Assignment, Membership, Notification, Opportunity, Organization, Tenant


def _ensure_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _create_notification_idempotent(
    db: Session,
    *,
    tenant_id: str,
    event_key: str,
    recipient_membership_id: str,
    opportunity_id: str,
    notification_type: str,
    title: str,
    message: str,
    due_at: datetime | None,
    due_version: int,
    severity: str,
    created_at: datetime,
) -> bool:
    existing = db.execute(
        select(Notification).where(
            Notification.tenant_id == tenant_id,
            Notification.event_key == event_key,
            Notification.recipient_membership_id == recipient_membership_id,
        )
    ).scalar_one_or_none()
    if existing is not None:
        return False

    notif = Notification(
        tenant_id=tenant_id,
        event_key=event_key,
        recipient_membership_id=recipient_membership_id,
        opportunity_id=opportunity_id,
        notification_type=notification_type,
        title=title,
        message=message,
        due_at=due_at,
        due_version=due_version,
        severity=severity,
        created_at=created_at,
    )
    db.add(notif)
    try:
        db.flush()
        return True
    except IntegrityError:
        db.rollback()
        return False


def _create_sla_activity_if_missing(
    db: Session,
    *,
    tenant_id: str,
    opportunity_id: str,
    kind: str,
    due_version: int,
    occurred_at: datetime,
    note: str,
) -> bool:
    existing_acts = (
        db.execute(
            select(Activity).where(
                Activity.tenant_id == tenant_id,
                Activity.opportunity_id == opportunity_id,
                Activity.kind == kind,
            )
        )
        .scalars()
        .all()
    )
    for act in existing_acts:
        if (act.metadata_json or {}).get("due_version") == due_version:
            return False

    act = Activity(
        tenant_id=tenant_id,
        opportunity_id=opportunity_id,
        actor_membership_id=None,
        kind=kind,
        is_completed_interaction=False,
        occurred_at=occurred_at,
        note=note,
        metadata_json={"due_version": due_version, "automated_sla": True},
    )
    db.add(act)
    db.flush()
    return True


def run_sla_sweep(
    db: Session,
    *,
    tenant: Tenant,
    correlation_id: str,
    now_override: datetime | None = None,
) -> dict[str, Any]:
    """Evaluate all open assigned opportunities against SLA thresholds in chronological milestone order."""
    now = _ensure_utc(now_override or get_tenant_now(tenant))
    assert now is not None

    routing_cfg = tenant.policy_json.get("routing", {})
    escalation_hours = float(routing_cfg.get("sla_escalation_hours", 96))

    open_opps = (
        db.execute(
            select(Opportunity).where(
                Opportunity.tenant_id == tenant.id,
                Opportunity.stage.notin_(["won", "lost"]),
                Opportunity.followup_due_at.is_not(None),
            )
            .order_by(Opportunity.id)
            .with_for_update()
        )
        .scalars()
        .all()
    )

    managers = (
        db.execute(
            select(Membership).where(
                Membership.tenant_id == tenant.id,
                Membership.role == "manager",
            )
        )
        .scalars()
        .all()
    )

    counts = {"due_events": 0, "overdue_events": 0, "escalation_events": 0, "notifications_created": 0}

    for opp in open_opps:
        asgn = db.execute(
            select(Assignment).where(
                Assignment.tenant_id == tenant.id,
                Assignment.opportunity_id == opp.id,
                Assignment.ended_at.is_(None),
            )
        ).scalar_one_or_none()
        if asgn is None:
            continue

        rep = db.execute(select(Membership).where(Membership.id == asgn.rep_membership_id)).scalar_one_or_none()
        if rep is None:
            continue

        org_name = opp.product
        if opp.organization_id:
            org = db.execute(select(Organization).where(Organization.id == opp.organization_id)).scalar_one_or_none()
            if org:
                org_name = org.canonical_name

        due_at = _ensure_utc(opp.followup_due_at)
        assert due_at is not None
        started_at = _ensure_utc(asgn.started_at)
        last_engaged = _ensure_utc(opp.last_engaged_at)
        anchor = max(d for d in (started_at, last_engaged) if d is not None)
        escalation_at = anchor + timedelta(hours=escalation_hours)

        # Milestone 1: Follow-up due deadline reached
        if now >= due_at:
            if _create_sla_activity_if_missing(
                db,
                tenant_id=tenant.id,
                opportunity_id=opp.id,
                kind="due",
                due_version=opp.due_version,
                occurred_at=due_at,
                note=f"Follow-up deadline reached for {rep.full_name}.",
            ):
                counts["due_events"] += 1
            if _create_notification_idempotent(
                db,
                tenant_id=tenant.id,
                event_key=f"sla:{opp.id}:v{opp.due_version}:due",
                recipient_membership_id=rep.id,
                opportunity_id=opp.id,
                notification_type="sla_due",
                title=f"Follow-up due: {org_name}",
                message=f"Your follow-up for {opp.product} ({opp.department or opp.therapy_area}) is due now.",
                due_at=due_at,
                due_version=opp.due_version,
                severity="warning",
                created_at=due_at,
            ):
                counts["notifications_created"] += 1
            if opp.sla_status == "on_track":
                opp.sla_status = "due"

        # Milestone 2: Overdue (deadline passed without logged customer interaction)
        if now > due_at:
            if _create_sla_activity_if_missing(
                db,
                tenant_id=tenant.id,
                opportunity_id=opp.id,
                kind="overdue",
                due_version=opp.due_version,
                occurred_at=due_at + timedelta(minutes=1),
                note=f"Follow-up is overdue (no completed customer outreach recorded since deadline).",
            ):
                counts["overdue_events"] += 1
            if _create_notification_idempotent(
                db,
                tenant_id=tenant.id,
                event_key=f"sla:{opp.id}:v{opp.due_version}:overdue",
                recipient_membership_id=rep.id,
                opportunity_id=opp.id,
                notification_type="sla_overdue",
                title=f"Overdue follow-up: {org_name}",
                message=f"Follow-up for {opp.product} passed its deadline. Please log a call or update the schedule.",
                due_at=due_at,
                due_version=opp.due_version,
                severity="high",
                created_at=due_at + timedelta(minutes=1),
            ):
                counts["notifications_created"] += 1
            if opp.sla_status in {"on_track", "due"}:
                opp.sla_status = "overdue"

        # Milestone 3: 96h manager escalation when still overdue and untouched
        if now >= escalation_at and now > due_at:
            if _create_sla_activity_if_missing(
                db,
                tenant_id=tenant.id,
                opportunity_id=opp.id,
                kind="escalation",
                due_version=opp.due_version,
                occurred_at=escalation_at,
                note=f"Escalated to sales manager after {int(escalation_hours)}h without completed customer contact.",
            ):
                counts["escalation_events"] += 1

            recipient_managers = [m for m in managers if m.id == rep.manager_id] or managers
            for mgr in recipient_managers:
                if _create_notification_idempotent(
                    db,
                    tenant_id=tenant.id,
                    event_key=f"sla:{opp.id}:v{opp.due_version}:escalation",
                    recipient_membership_id=mgr.id,
                    opportunity_id=opp.id,
                    notification_type="sla_escalation",
                    title=f"Needs manager check: {org_name}",
                    message=(
                        f"{rep.full_name} has not logged a completed follow-up for {opp.product} "
                        f"after {int(escalation_hours)} hours."
                    ),
                    due_at=due_at,
                    due_version=opp.due_version,
                    severity="urgent",
                    created_at=escalation_at,
                ):
                    counts["notifications_created"] += 1

            opp.sla_status = "escalated"

    if any(counts.values()):
        record_audit(
            db,
            tenant_id=tenant.id,
            actor_membership_id=None,
            actor_name="SLA Monitor",
            action="sla_sweep_executed",
            entity_type="tenant",
            entity_id=tenant.id,
            revision=None,
            change=counts | {"business_time": now.isoformat()},
            correlation_id=correlation_id,
        )

    return counts | {"business_time": now.isoformat()}
