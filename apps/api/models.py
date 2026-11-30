"""SQLAlchemy ORM models matching the PharmaLead PostgreSQL/SQLite schema."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


RECORD_ID = String(36).with_variant(UUID(as_uuid=False), "postgresql")
JSON_DATA = JSON().with_variant(JSONB(), "postgresql")


def new_uuid() -> str:
    return str(uuid.uuid4())


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class Tenant(Base):
    __tablename__ = "tenants"

    id: Mapped[str] = mapped_column(RECORD_ID, primary_key=True, default=new_uuid)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    is_demo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    policy_json: Mapped[dict[str, Any]] = mapped_column(JSON_DATA, nullable=False, default=dict)
    policy_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    demo_clock_offset_hours: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class PublicFormKey(Base):
    __tablename__ = "public_form_keys"

    form_key: Mapped[str] = mapped_column(String(120), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(RECORD_ID, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    channel_label: Mapped[str] = mapped_column(String(80), nullable=False, default="website")
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class Membership(Base):
    __tablename__ = "memberships"

    id: Mapped[str] = mapped_column(RECORD_ID, primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(RECORD_ID, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    auth_user_id: Mapped[str] = mapped_column(String(120), nullable=False)
    email: Mapped[str] = mapped_column(String(160), nullable=False)
    full_name: Mapped[str] = mapped_column(String(160), nullable=False)
    role: Mapped[str] = mapped_column(String(32), nullable=False)
    manager_id: Mapped[str | None] = mapped_column(RECORD_ID, nullable=True)
    territory_set: Mapped[list[str]] = mapped_column(JSON_DATA, nullable=False, default=list)
    skills: Mapped[list[str]] = mapped_column(JSON_DATA, nullable=False, default=list)
    segments: Mapped[list[str]] = mapped_column(JSON_DATA, nullable=False, default=list)
    availability: Mapped[str] = mapped_column(String(24), nullable=False, default="available")
    capacity: Mapped[int] = mapped_column(Integer, nullable=False, default=3)
    performance_score: Mapped[float] = mapped_column(Float, nullable=False, default=0.75)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    __table_args__ = (
        UniqueConstraint("tenant_id", "id", name="uq_membership_tenant_id"),
        UniqueConstraint("tenant_id", "auth_user_id", name="uq_membership_tenant_user"),
        CheckConstraint("role IN ('rep', 'operations', 'manager', 'leadership', 'admin')", name="ck_membership_role"),
        CheckConstraint("availability IN ('available', 'unavailable')", name="ck_membership_availability"),
        CheckConstraint("capacity >= 0", name="ck_membership_capacity_nonneg"),
    )


class Organization(Base):
    __tablename__ = "organizations"

    id: Mapped[str] = mapped_column(RECORD_ID, primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(RECORD_ID, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    canonical_name: Mapped[str] = mapped_column(String(200), nullable=False)
    aliases: Mapped[list[str]] = mapped_column(JSON_DATA, nullable=False, default=list)
    org_type: Mapped[str] = mapped_column(String(32), nullable=False)
    city: Mapped[str] = mapped_column(String(80), nullable=False)
    territory: Mapped[str] = mapped_column(String(40), nullable=False)
    domain: Mapped[str | None] = mapped_column(String(160), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    __table_args__ = (
        UniqueConstraint("tenant_id", "id", name="uq_org_tenant_id"),
        CheckConstraint(
            "org_type IN ('hospital', 'clinic', 'laboratory', 'pharmacy', 'distributor', 'research', 'hcp')",
            name="ck_org_type",
        ),
    )


class Contact(Base):
    __tablename__ = "contacts"

    id: Mapped[str] = mapped_column(RECORD_ID, primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(RECORD_ID, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    organization_id: Mapped[str | None] = mapped_column(RECORD_ID, nullable=True)
    full_name: Mapped[str] = mapped_column(String(160), nullable=False)
    role_title: Mapped[str | None] = mapped_column(String(120), nullable=True)
    specialty: Mapped[str | None] = mapped_column(String(120), nullable=True)
    email: Mapped[str | None] = mapped_column(String(160), nullable=True)
    phone: Mapped[str | None] = mapped_column(String(64), nullable=True)
    normalized_email: Mapped[str | None] = mapped_column(String(160), nullable=True)
    normalized_phone: Mapped[str | None] = mapped_column(String(32), nullable=True)
    consent_json: Mapped[dict[str, Any]] = mapped_column(JSON_DATA, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    __table_args__ = (
        UniqueConstraint("tenant_id", "id", name="uq_contact_tenant_id"),
        ForeignKeyConstraint(["tenant_id", "organization_id"], ["organizations.tenant_id", "organizations.id"]),
        Index("idx_contact_email", "tenant_id", "normalized_email"),
        Index("idx_contact_phone", "tenant_id", "normalized_phone"),
    )


class Lead(Base):
    __tablename__ = "leads"

    id: Mapped[str] = mapped_column(RECORD_ID, primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(RECORD_ID, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    source: Mapped[str] = mapped_column(String(64), nullable=False)
    external_id: Mapped[str | None] = mapped_column(String(160), nullable=True)
    origin_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    organization_id: Mapped[str | None] = mapped_column(RECORD_ID, nullable=True)
    contact_id: Mapped[str | None] = mapped_column(RECORD_ID, nullable=True)
    raw_organization_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    raw_contact_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    raw_email: Mapped[str | None] = mapped_column(String(160), nullable=True)
    raw_phone: Mapped[str | None] = mapped_column(String(64), nullable=True)
    raw_city: Mapped[str | None] = mapped_column(String(80), nullable=True)
    department: Mapped[str | None] = mapped_column(String(120), nullable=True)
    product: Mapped[str | None] = mapped_column(String(160), nullable=True)
    therapy_area: Mapped[str | None] = mapped_column(String(120), nullable=True)
    specialty: Mapped[str | None] = mapped_column(String(120), nullable=True)
    segment: Mapped[str | None] = mapped_column(String(32), nullable=True)
    territory: Mapped[str | None] = mapped_column(String(40), nullable=True)
    intent: Mapped[str | None] = mapped_column(String(64), nullable=True)
    urgency: Mapped[str | None] = mapped_column(String(32), nullable=True)
    estimated_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="INR")
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="received")
    canonical_lead_id: Mapped[str | None] = mapped_column(RECORD_ID, nullable=True)
    priority_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    priority_band: Mapped[str | None] = mapped_column(String(16), nullable=True)
    confidence_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    score_breakdown_json: Mapped[dict[str, Any] | None] = mapped_column(JSON_DATA, nullable=True)
    confidence_breakdown_json: Mapped[dict[str, Any] | None] = mapped_column(JSON_DATA, nullable=True)
    candidate_matches_json: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON_DATA, nullable=True)
    policy_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_by_membership_id: Mapped[str | None] = mapped_column(RECORD_ID, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    __table_args__ = (
        UniqueConstraint("tenant_id", "id", name="uq_lead_tenant_id"),
        ForeignKeyConstraint(["tenant_id", "organization_id"], ["organizations.tenant_id", "organizations.id"]),
        ForeignKeyConstraint(["tenant_id", "contact_id"], ["contacts.tenant_id", "contacts.id"]),
        ForeignKeyConstraint(["tenant_id", "canonical_lead_id"], ["leads.tenant_id", "leads.id"]),
        CheckConstraint(
            "status IN ('received', 'review', 'ready', 'qualified', 'nurture', 'disqualified', 'duplicate')",
            name="ck_lead_status",
        ),
        CheckConstraint("estimated_value IS NULL OR estimated_value >= 0", name="ck_lead_est_val_nonneg"),
        Index(
            "uq_lead_source_ext",
            "tenant_id",
            "source",
            "external_id",
            unique=True,
            sqlite_where=text("external_id IS NOT NULL"),
            postgresql_where=text("external_id IS NOT NULL"),
        ),
        Index("idx_leads_queue", "tenant_id", "status", "priority_score"),
    )


class PublicInquiryReceipt(Base):
    __tablename__ = "public_inquiry_receipts"

    token_digest: Mapped[str] = mapped_column(String(64), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(RECORD_ID, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    lead_id: Mapped[str] = mapped_column(RECORD_ID, nullable=False)
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    __table_args__ = (
        ForeignKeyConstraint(["tenant_id", "lead_id"], ["leads.tenant_id", "leads.id"], ondelete="CASCADE"),
        Index("idx_public_inquiry_receipt_lead", "tenant_id", "lead_id"),
    )


class LeadEvidence(Base):
    __tablename__ = "lead_evidence"

    id: Mapped[str] = mapped_column(RECORD_ID, primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(RECORD_ID, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    lead_id: Mapped[str] = mapped_column(RECORD_ID, nullable=False)
    source_object_ref: Mapped[str | None] = mapped_column(String(240), nullable=True)
    row_index: Mapped[int | None] = mapped_column(Integer, nullable=True)
    checksum: Mapped[str | None] = mapped_column(String(128), nullable=True)
    field_name: Mapped[str] = mapped_column(String(64), nullable=False)
    observed_text: Mapped[str] = mapped_column(Text, nullable=False)
    page_row_span: Mapped[str | None] = mapped_column(String(120), nullable=True)
    normalized_value: Mapped[str | None] = mapped_column(String(240), nullable=True)
    extraction_method: Mapped[str] = mapped_column(String(40), nullable=False, default="direct")
    confidence_weight: Mapped[float] = mapped_column(Float, nullable=False, default=1.0)
    verification_state: Mapped[str] = mapped_column(String(24), nullable=False, default="verified")
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    reason: Mapped[str | None] = mapped_column(String(240), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    __table_args__ = (
        ForeignKeyConstraint(["tenant_id", "lead_id"], ["leads.tenant_id", "leads.id"], ondelete="CASCADE"),
        CheckConstraint(
            "verification_state IN ('verified', 'extracted', 'conflicting', 'inferred', 'missing')",
            name="ck_evidence_state",
        ),
    )


class Opportunity(Base):
    __tablename__ = "opportunities"

    id: Mapped[str] = mapped_column(RECORD_ID, primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(RECORD_ID, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    originating_lead_id: Mapped[str] = mapped_column(RECORD_ID, nullable=False)
    organization_id: Mapped[str | None] = mapped_column(RECORD_ID, nullable=True)
    contact_id: Mapped[str | None] = mapped_column(RECORD_ID, nullable=True)
    department: Mapped[str | None] = mapped_column(String(120), nullable=True)
    product: Mapped[str] = mapped_column(String(160), nullable=False)
    therapy_area: Mapped[str] = mapped_column(String(120), nullable=False)
    segment: Mapped[str] = mapped_column(String(32), nullable=False)
    territory: Mapped[str] = mapped_column(String(40), nullable=False)
    stage: Mapped[str] = mapped_column(String(24), nullable=False, default="qualified")
    close_reason: Mapped[str | None] = mapped_column(String(240), nullable=True)
    amount: Mapped[float | None] = mapped_column(Float, nullable=True)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="INR")
    priority_score: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    opened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_engaged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    followup_due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    due_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    sla_status: Mapped[str] = mapped_column(String(24), nullable=False, default="on_track")
    prediction_json: Mapped[dict[str, Any] | None] = mapped_column(JSON_DATA, nullable=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    __table_args__ = (
        UniqueConstraint("tenant_id", "id", name="uq_opp_tenant_id"),
        UniqueConstraint("tenant_id", "originating_lead_id", name="uq_opp_originating_lead"),
        ForeignKeyConstraint(["tenant_id", "originating_lead_id"], ["leads.tenant_id", "leads.id"]),
        ForeignKeyConstraint(["tenant_id", "organization_id"], ["organizations.tenant_id", "organizations.id"]),
        ForeignKeyConstraint(["tenant_id", "contact_id"], ["contacts.tenant_id", "contacts.id"]),
        CheckConstraint(
            "stage IN ('qualified', 'contacted', 'evaluation', 'proposal', 'won', 'lost')",
            name="ck_opp_stage",
        ),
        CheckConstraint(
            "sla_status IN ('on_track', 'due', 'overdue', 'escalated', 'closed')",
            name="ck_opp_sla",
        ),
        CheckConstraint("amount IS NULL OR amount >= 0", name="ck_opp_amount_nonneg"),
    )


class RoutingRun(Base):
    __tablename__ = "routing_runs"

    id: Mapped[str] = mapped_column(RECORD_ID, primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(RECORD_ID, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    requested_by_membership_id: Mapped[str] = mapped_column(RECORD_ID, nullable=False)
    opportunity_ids_json: Mapped[list[str]] = mapped_column(JSON_DATA, nullable=False, default=list)
    mode: Mapped[str] = mapped_column(String(24), nullable=False, default="compare")
    snapshot_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    candidates_json: Mapped[dict[str, Any]] = mapped_column(JSON_DATA, nullable=False, default=dict)
    policy_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    solver_status: Mapped[str] = mapped_column(String(32), nullable=False)
    greedy_result_json: Mapped[dict[str, Any]] = mapped_column(JSON_DATA, nullable=False, default=dict)
    optimized_result_json: Mapped[dict[str, Any]] = mapped_column(JSON_DATA, nullable=False, default=dict)
    comparison_json: Mapped[dict[str, Any]] = mapped_column(JSON_DATA, nullable=False, default=dict)
    selected_mode: Mapped[str | None] = mapped_column(String(24), nullable=True)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="preview")
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    __table_args__ = (
        UniqueConstraint("tenant_id", "id", name="uq_routing_run_tenant_id"),
        CheckConstraint("status IN ('preview', 'committed', 'expired', 'stale')", name="ck_routing_status"),
    )


class Assignment(Base):
    __tablename__ = "assignments"

    id: Mapped[str] = mapped_column(RECORD_ID, primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(RECORD_ID, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    opportunity_id: Mapped[str] = mapped_column(RECORD_ID, nullable=False)
    rep_membership_id: Mapped[str] = mapped_column(RECORD_ID, nullable=False)
    routing_run_id: Mapped[str | None] = mapped_column(RECORD_ID, nullable=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    match_score: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    score_breakdown_json: Mapped[dict[str, Any]] = mapped_column(JSON_DATA, nullable=False, default=dict)
    policy_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    decision_mode: Mapped[str] = mapped_column(String(24), nullable=False, default="manual")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    __table_args__ = (
        ForeignKeyConstraint(["tenant_id", "opportunity_id"], ["opportunities.tenant_id", "opportunities.id"]),
        ForeignKeyConstraint(["tenant_id", "rep_membership_id"], ["memberships.tenant_id", "memberships.id"]),
        ForeignKeyConstraint(["tenant_id", "routing_run_id"], ["routing_runs.tenant_id", "routing_runs.id"]),
        Index(
            "uq_active_assignment_opp",
            "tenant_id",
            "opportunity_id",
            unique=True,
            sqlite_where=text("ended_at IS NULL"),
            postgresql_where=text("ended_at IS NULL"),
        ),
        Index(
            "idx_active_assignment_rep",
            "tenant_id",
            "rep_membership_id",
            sqlite_where=text("ended_at IS NULL"),
            postgresql_where=text("ended_at IS NULL"),
        ),
    )


class Activity(Base):
    __tablename__ = "activities"

    id: Mapped[str] = mapped_column(RECORD_ID, primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(RECORD_ID, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    opportunity_id: Mapped[str] = mapped_column(RECORD_ID, nullable=False)
    actor_membership_id: Mapped[str | None] = mapped_column(RECORD_ID, nullable=True)
    kind: Mapped[str] = mapped_column(String(32), nullable=False)
    is_completed_interaction: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    note: Mapped[str] = mapped_column(Text, nullable=False)
    next_due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    metadata_json: Mapped[dict[str, Any]] = mapped_column(JSON_DATA, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    __table_args__ = (
        ForeignKeyConstraint(["tenant_id", "opportunity_id"], ["opportunities.tenant_id", "opportunities.id"]),
        CheckConstraint(
            "kind IN ('stage_change', 'call', 'meeting', 'email', 'note', 'task', 'due', 'overdue', 'escalation', 'assignment')",
            name="ck_activity_kind",
        ),
    )


class Recommendation(Base):
    __tablename__ = "recommendations"

    id: Mapped[str] = mapped_column(RECORD_ID, primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(RECORD_ID, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    opportunity_id: Mapped[str] = mapped_column(RECORD_ID, nullable=False)
    intent: Mapped[str] = mapped_column(String(24), nullable=False)
    summary_text: Mapped[str] = mapped_column(Text, nullable=False)
    action_type: Mapped[str] = mapped_column(String(64), nullable=False)
    channel: Mapped[str] = mapped_column(String(32), nullable=False)
    rationale: Mapped[str] = mapped_column(Text, nullable=False)
    evidence_refs_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON_DATA, nullable=False, default=list)
    suggested_due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    model_version: Mapped[str] = mapped_column(String(80), nullable=False)
    generation_status: Mapped[str] = mapped_column(String(32), nullable=False, default="grounded")
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="generated")
    accepted_task_id: Mapped[str | None] = mapped_column(RECORD_ID, nullable=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    __table_args__ = (
        ForeignKeyConstraint(["tenant_id", "opportunity_id"], ["opportunities.tenant_id", "opportunities.id"]),
        CheckConstraint("intent IN ('summary', 'next_action')", name="ck_rec_intent"),
        CheckConstraint("status IN ('generated', 'accepted', 'dismissed')", name="ck_rec_status"),
    )


class Notification(Base):
    __tablename__ = "notifications"

    id: Mapped[str] = mapped_column(RECORD_ID, primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(RECORD_ID, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    event_key: Mapped[str] = mapped_column(String(160), nullable=False)
    recipient_membership_id: Mapped[str] = mapped_column(RECORD_ID, nullable=False)
    opportunity_id: Mapped[str | None] = mapped_column(RECORD_ID, nullable=True)
    lead_id: Mapped[str | None] = mapped_column(RECORD_ID, nullable=True)
    notification_type: Mapped[str] = mapped_column(String(40), nullable=False)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    due_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    severity: Mapped[str] = mapped_column(String(24), nullable=False, default="info")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        ForeignKeyConstraint(["tenant_id", "recipient_membership_id"], ["memberships.tenant_id", "memberships.id"]),
        ForeignKeyConstraint(["tenant_id", "opportunity_id"], ["opportunities.tenant_id", "opportunities.id"]),
        UniqueConstraint("tenant_id", "event_key", "recipient_membership_id", name="uq_notif_event_recipient"),
        Index("idx_notif_unread", "tenant_id", "recipient_membership_id", "read_at"),
    )


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[str] = mapped_column(RECORD_ID, primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(RECORD_ID, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    actor_membership_id: Mapped[str | None] = mapped_column(RECORD_ID, nullable=True)
    actor_name: Mapped[str] = mapped_column(String(160), nullable=False)
    action: Mapped[str] = mapped_column(String(80), nullable=False)
    entity_type: Mapped[str] = mapped_column(String(40), nullable=False)
    entity_id: Mapped[str] = mapped_column(String(64), nullable=False)
    revision: Mapped[int | None] = mapped_column(Integer, nullable=True)
    redacted_change_json: Mapped[dict[str, Any]] = mapped_column(JSON_DATA, nullable=False, default=dict)
    correlation_id: Mapped[str] = mapped_column(String(64), nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class Job(Base):
    __tablename__ = "jobs"

    id: Mapped[str] = mapped_column(RECORD_ID, primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(RECORD_ID, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    job_type: Mapped[str] = mapped_column(String(40), nullable=False)
    input_refs_json: Mapped[dict[str, Any]] = mapped_column(JSON_DATA, nullable=False, default=dict)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="queued")
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    max_attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=3)
    lease_deadline: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    idempotency_key: Mapped[str | None] = mapped_column(String(120), nullable=True)
    result_json: Mapped[dict[str, Any] | None] = mapped_column(JSON_DATA, nullable=True)
    error_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    __table_args__ = (
        CheckConstraint("status IN ('queued', 'leased', 'completed', 'failed')", name="ck_job_status"),
    )
