"""Audit logging and tenant business clock helpers."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy.orm import Session

from apps.api.models import AuditLog, Tenant


def get_tenant_now(tenant: Tenant, real_now: datetime | None = None) -> datetime:
    """Return the business clock for this tenant (real UTC + monotonic demo offset when demo)."""
    base = real_now or datetime.now(timezone.utc)
    if base.tzinfo is None:
        base = base.replace(tzinfo=timezone.utc)
    if tenant.is_demo and tenant.demo_clock_offset_hours:
        return base + timedelta(hours=float(tenant.demo_clock_offset_hours))
    return base


def record_audit(
    db: Session,
    *,
    tenant_id: str,
    actor_membership_id: str | None,
    actor_name: str,
    action: str,
    entity_type: str,
    entity_id: str,
    revision: int | None,
    change: dict[str, Any],
    correlation_id: str,
) -> AuditLog:
    entry = AuditLog(
        tenant_id=tenant_id,
        actor_membership_id=actor_membership_id,
        actor_name=actor_name,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id),
        revision=revision,
        redacted_change_json=change,
        correlation_id=correlation_id,
    )
    db.add(entry)
    return entry
