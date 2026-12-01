"""PharmaLead AI FastAPI application owning all commercial rules, auth, routing, SLA, and AI boundaries."""

from __future__ import annotations

import hashlib
import secrets
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Annotated, Any, Literal

from fastapi import Depends, FastAPI, File, Form, Header, Query, Response, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import AwareDatetime, BaseModel, Field, StringConstraints
from sqlalchemy import String, cast, func, or_, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from apps.api.auth import (
    ActorContext,
    api_error,
    create_access_token,
    get_current_actor,
    require_roles,
)
from apps.api.config import load_settings
from apps.api.company import published_products, router as company_router
from apps.api.db import begin_sqlite_write, get_db, init_db, session_scope, set_tenant_rls_context, verify_production_database
from apps.api.domain.analytics import compute_analytics_overview
from apps.api.domain.assistant import generate_grounded_recommendation
from apps.api.domain.audit import get_tenant_now, record_audit
from apps.api.domain.extraction import read_private_upload, save_private_upload
from apps.api.domain.identity import find_candidate_matches
from apps.api.domain.intake import (
    create_lead_with_evidence,
    process_extraction_job,
    qualify_lead_command,
    resolve_lead_command,
)
from apps.api.domain.routing import commit_routing_run, create_routing_preview, update_rep_availability
from apps.api.domain.scoring import KNOWN_PRODUCTS
from apps.api.domain.sla import run_sla_sweep
from apps.api.models import (
    Activity,
    Assignment,
    AuditLog,
    Contact,
    Job,
    Lead,
    LeadEvidence,
    Membership,
    Notification,
    Opportunity,
    Organization,
    PublicFormKey,
    PublicInquiryReceipt,
    Recommendation,
    RoutingRun,
    Tenant,
)
from apps.api.seed import TENANT_DEMO_ID, reset_seeded_demo_tenant, seed_database


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = load_settings()
    settings.storage_dir.mkdir(parents=True, exist_ok=True)
    if settings.demo_mode:
        init_db()
        with session_scope() as db:
            seed_database(db)
    else:
        verify_production_database()
    yield


app = FastAPI(
    title="PharmaLead AI API",
    version="1.0.0",
    description="Commercial lead capture, qualification, constrained assignment, SLA alerts, and grounded sales assistant.",
    lifespan=lifespan,
)
app.include_router(company_router)

settings = load_settings()
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.app_origin.split(",") if o.strip()]
    + (["http://localhost:3000", "http://127.0.0.1:3000"] if settings.demo_mode else []),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Request Schemas
# ---------------------------------------------------------------------------

class DemoLoginRequest(BaseModel):
    membership_id: str | None = None
    email: str | None = None


class PublicInquiryRequest(BaseModel):
    organization_name: str = Field(min_length=2, max_length=200)
    contact_name: str = Field(min_length=2, max_length=160)
    email: str | None = None
    phone: str | None = None
    city: str | None = None
    state: str | None = Field(default=None, max_length=80)
    department: str | None = None
    product: str | None = None
    segment: str | None = None
    territory: str | None = None
    intent: str | None = "product_inquiry"
    urgency: str | None = "this_quarter"
    notes: str | None = None
    consent_email: bool = False
    consent_phone: bool = False


class PublicTrackingRequest(BaseModel):
    tracking_code: str = Field(min_length=43, max_length=43, pattern=r"^[A-Za-z0-9_-]+$")


class LeadCreateRequest(BaseModel):
    source: str = Field(min_length=2, max_length=64)
    external_id: str | None = None
    organization_name: str | None = None
    contact_name: str | None = None
    email: str | None = None
    phone: str | None = None
    city: str | None = None
    department: str | None = None
    specialty: str | None = None
    product: str | None = None
    therapy_area: str | None = None
    segment: str | None = None
    territory: str | None = None
    intent: str | None = "product_inquiry"
    urgency: str | None = "this_quarter"
    estimated_value: float | None = Field(default=None, ge=0)
    currency: str = "INR"
    consent_email: bool = False
    consent_phone: bool = False
    notes: str | None = None


class CsvImportRequest(BaseModel):
    csv_text: str = Field(min_length=5)
    default_source: str = "crm_import"
    async_mode: bool = False


class LeadResolveRequest(BaseModel):
    expected_version: int = Field(ge=1)
    field_corrections: dict[str, Any] = Field(default_factory=dict)
    organization_id: str | None = None
    create_new_organization: bool = False
    duplicate_action: str | None = None  # link_duplicate | keep_separate | defer
    canonical_lead_id: str | None = None
    reason: str = Field(default="Reviewed and verified by team", min_length=2)


class LeadQualifyRequest(BaseModel):
    expected_version: int = Field(ge=1)
    override_decision: str | None = None
    override_reason: str | None = None


class RoutingPreviewRequest(BaseModel):
    opportunity_ids: list[str] = Field(min_length=1, max_length=50)
    mode: str = "compare"
    allow_adjacent_territory: bool = False


class RepAvailabilityRequest(BaseModel):
    availability: str = Field(pattern="^(available|unavailable)$")
    requeue_open_deals: bool = True


class RoutingCommitRequest(BaseModel):
    expected_version: int = Field(ge=1)
    selected_mode: str = "optimized"  # optimized | greedy | manual
    selected_proposals: list[dict[str, str]] | None = None
    override_reason: str | None = None


class RejectRoutingPlanRequest(BaseModel):
    expected_version: int = Field(ge=1)
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=300)]


class ActivityCreateRequest(BaseModel):
    kind: str  # call | meeting | email | note | task
    is_completed_interaction: bool = False
    occurred_at: AwareDatetime | None = None
    note: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=2000)]
    next_due_at: AwareDatetime | None = None
    next_followup_days: int | None = Field(default=None, ge=1, le=90)


class ClosureEvidenceRequest(BaseModel):
    kind: Literal["purchase_order", "accepted_agreement", "order_confirmation", "authorized_attestation"]
    reference: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=240)]


class OpportunityTransitionRequest(BaseModel):
    target_stage: str
    expected_version: int = Field(ge=1)
    close_reason: str | None = None
    reopen_reason: str | None = None
    closure_evidence: ClosureEvidenceRequest | None = None


class AssistantQueryRequest(BaseModel):
    opportunity_id: str
    intent: str = "next_action"  # summary | next_action


class RecommendationDecisionRequest(BaseModel):
    expected_version: int = Field(ge=1)


class ConsentDecisionRequest(BaseModel):
    channel: Literal["email", "phone"]
    granted: bool
    evidence_reference: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=240)]


class NotificationPatchRequest(BaseModel):
    read: bool = True


class PolicyUpdateRequest(BaseModel):
    expected_policy_version: int = Field(ge=1)
    segment_weights: dict[str, dict[str, float]] | None = None
    thresholds: dict[str, float] | None = None
    routing: dict[str, Any] | None = None


class DemoClockAdvanceRequest(BaseModel):
    advance_hours: float = Field(gt=0, le=720)


# ---------------------------------------------------------------------------
# Serialization Helpers
# ---------------------------------------------------------------------------

def _serialize_lead(db: Session, lead: Lead) -> dict[str, Any]:
    org = db.execute(select(Organization).where(Organization.id == lead.organization_id)).scalar_one_or_none() if lead.organization_id else None
    contact = db.execute(select(Contact).where(Contact.id == lead.contact_id)).scalar_one_or_none() if lead.contact_id else None
    opp = db.execute(select(Opportunity).where(Opportunity.originating_lead_id == lead.id)).scalar_one_or_none()
    return {
        "id": lead.id,
        "source": lead.source,
        "external_id": lead.external_id,
        "origin_time": lead.origin_time.isoformat(),
        "organization_id": lead.organization_id,
        "organization_name": org.canonical_name if org else lead.raw_organization_name,
        "raw_organization_name": lead.raw_organization_name,
        "contact_id": lead.contact_id,
        "contact_name": contact.full_name if contact else lead.raw_contact_name,
        "city": org.city if org else lead.raw_city,
        "department": lead.department,
        "specialty": lead.specialty or (contact.specialty if contact else None),
        "product": lead.product,
        "therapy_area": lead.therapy_area,
        "segment": lead.segment,
        "territory": lead.territory,
        "intent": lead.intent,
        "urgency": lead.urgency,
        "estimated_value": lead.estimated_value,
        "currency": lead.currency,
        "notes": lead.notes,
        "status": lead.status,
        "canonical_lead_id": lead.canonical_lead_id,
        "priority_score": lead.priority_score,
        "priority_band": lead.priority_band,
        "confidence_score": lead.confidence_score,
        "score_breakdown": lead.score_breakdown_json,
        "confidence_breakdown": lead.confidence_breakdown_json,
        "candidate_matches": lead.candidate_matches_json or [],
        "opportunity_id": opp.id if opp else None,
        "version": lead.version,
        "created_at": lead.created_at.isoformat(),
        "updated_at": lead.updated_at.isoformat(),
    }


def _serialize_opportunity(db: Session, opp: Opportunity) -> dict[str, Any]:
    org = db.execute(select(Organization).where(Organization.id == opp.organization_id)).scalar_one_or_none() if opp.organization_id else None
    contact = db.execute(select(Contact).where(Contact.id == opp.contact_id)).scalar_one_or_none() if opp.contact_id else None
    lead = db.execute(select(Lead).where(Lead.id == opp.originating_lead_id)).scalar_one_or_none()
    active_asgn = db.execute(
        select(Assignment).where(
            Assignment.tenant_id == opp.tenant_id,
            Assignment.opportunity_id == opp.id,
            Assignment.ended_at.is_(None),
        )
    ).scalar_one_or_none()
    owner = (
        db.execute(select(Membership).where(Membership.id == active_asgn.rep_membership_id)).scalar_one_or_none()
        if active_asgn
        else None
    )
    reassignment_reason = None
    previous_owner = None
    if active_asgn is None and opp.stage not in {"won", "lost"}:
        last_ended = (
            db.execute(
                select(Assignment)
                .where(
                    Assignment.tenant_id == opp.tenant_id,
                    Assignment.opportunity_id == opp.id,
                    Assignment.ended_at.is_not(None),
                )
                .order_by(Assignment.ended_at.desc())
            )
            .scalars()
            .first()
        )
        if last_ended and (last_ended.score_breakdown_json or {}).get("end_reason") == "reassigned_on_leave":
            prev_rep = db.execute(
                select(Membership).where(Membership.id == last_ended.rep_membership_id)
            ).scalar_one_or_none()
            reassignment_reason = "reassigned_on_leave"
            if prev_rep:
                previous_owner = {
                    "membership_id": prev_rep.id,
                    "full_name": prev_rep.full_name,
                    "ended_at": last_ended.ended_at.isoformat() if last_ended.ended_at else None,
                }
    return {
        "id": opp.id,
        "originating_lead_id": opp.originating_lead_id,
        "lead_source": lead.source if lead else None,
        "organization_id": opp.organization_id,
        "organization_name": org.canonical_name if org else (lead.raw_organization_name if lead else "Direct HCP"),
        "city": org.city if org else None,
        "contact_id": opp.contact_id,
        "contact_name": contact.full_name if contact else None,
        "contact_consent": contact.consent_json if contact else {},
        "department": opp.department,
        "product": opp.product,
        "therapy_area": opp.therapy_area,
        "segment": opp.segment,
        "territory": opp.territory,
        "stage": opp.stage,
        "close_reason": opp.close_reason,
        "amount": opp.amount,
        "currency": opp.currency,
        "priority_score": opp.priority_score,
        "opened_at": opp.opened_at.isoformat(),
        "closed_at": opp.closed_at.isoformat() if opp.closed_at else None,
        "last_engaged_at": opp.last_engaged_at.isoformat() if opp.last_engaged_at else None,
        "followup_due_at": opp.followup_due_at.isoformat() if opp.followup_due_at else None,
        "due_version": opp.due_version,
        "sla_status": opp.sla_status,
        "prediction": opp.prediction_json if opp.stage not in {"won", "lost"} else None,
        "owner": {
            "assignment_id": active_asgn.id,
            "rep_membership_id": owner.id,
            "rep_name": owner.full_name,
            "match_score": active_asgn.match_score,
            "decision_mode": active_asgn.decision_mode,
            "started_at": active_asgn.started_at.isoformat(),
        }
        if active_asgn and owner
        else None,
        "reassignment_reason": reassignment_reason,
        "previous_owner": previous_owner,
        "version": opp.version,
    }


# ---------------------------------------------------------------------------
# Health & Auth Routes
# ---------------------------------------------------------------------------

@app.get("/health")
def health_check():
    return {"status": "ok", "service": "pharmalead-api"}


@app.get("/ready")
def readiness_check(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
    except SQLAlchemyError as exc:
        raise api_error(503, "database_unavailable", "The database is currently unavailable.") from exc
    return {"status": "ready"}


@app.get("/v1/auth/demo-profiles")
def list_demo_profiles(response: Response, db: Session = Depends(get_db)):
    cfg = load_settings()
    if not cfg.demo_mode:
        raise api_error(status.HTTP_404_NOT_FOUND, "demo_disabled", "Demo login profiles are disabled.")
    # These are fictional, non-sensitive demo profiles and change only when
    # the demo seed is reset. Cache them so a normal page reload does not
    # block on a Render round-trip or cold start.
    response.headers["Cache-Control"] = "public, max-age=300, stale-while-revalidate=3600"
    members = (
        db.execute(
            select(Membership, Tenant)
            .join(Tenant, Membership.tenant_id == Tenant.id)
            .where(Tenant.is_demo.is_(True), Tenant.id == TENANT_DEMO_ID)
            .order_by(Membership.role.asc(), Membership.full_name.asc())
        )
        .all()
    )
    return {
        "profiles": [
            {
                "membership_id": m.id,
                "full_name": m.full_name,
                "email": m.email,
                "role": m.role,
                "tenant_id": t.id,
                "tenant_name": t.name,
                "skills": m.skills,
                "territory_set": m.territory_set,
                "availability": m.availability,
                "capacity": m.capacity,
            }
            for m, t in members
        ]
    }


@app.post("/v1/auth/login")
def login(req: DemoLoginRequest, db: Session = Depends(get_db)):
    if not load_settings().demo_mode:
        raise api_error(status.HTTP_404_NOT_FOUND, "demo_disabled", "Use the configured identity provider to sign in.")
    stmt = select(Membership).join(Tenant, Membership.tenant_id == Tenant.id).where(Tenant.is_demo.is_(True))
    if req.membership_id:
        stmt = stmt.where(Membership.id == req.membership_id)
    elif req.email:
        stmt = stmt.where(Membership.email == req.email.strip().lower())
    else:
        raise api_error(status.HTTP_422_UNPROCESSABLE_ENTITY, "missing_credentials", "Provide membership_id or email.")

    members = db.scalars(stmt.limit(2)).all()
    if len(members) != 1:
        raise api_error(status.HTTP_401_UNAUTHORIZED, "invalid_credentials", "Account not found.")
    member = members[0]
    tenant = db.execute(select(Tenant).where(Tenant.id == member.tenant_id)).scalar_one()
    token = create_access_token(member)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "membership_id": member.id,
            "full_name": member.full_name,
            "email": member.email,
            "role": member.role,
            "tenant_id": tenant.id,
            "tenant_name": tenant.name,
            "is_demo": tenant.is_demo,
            "business_time": get_tenant_now(tenant).isoformat(),
            "policy_version": tenant.policy_version,
        },
    }


@app.get("/v1/auth/me")
def get_me(actor: ActorContext = Depends(get_current_actor)):
    return {
        "membership_id": actor.membership.id,
        "full_name": actor.membership.full_name,
        "email": actor.membership.email,
        "role": actor.role,
        "tenant_id": actor.tenant.id,
        "tenant_name": actor.tenant.name,
        "is_demo": actor.tenant.is_demo,
        "business_time": get_tenant_now(actor.tenant).isoformat(),
        "policy": actor.tenant.policy_json,
        "policy_version": actor.tenant.policy_version,
    }


# ---------------------------------------------------------------------------
# Public Intake & Lead Capture / Import / Upload
# ---------------------------------------------------------------------------

def _public_form(db: Session, form_key: str) -> PublicFormKey:
    key_row = db.execute(
        select(PublicFormKey).where(PublicFormKey.form_key == form_key, PublicFormKey.active.is_(True))
    ).scalar_one_or_none()
    if key_row is None:
        # Neutral error without leaking tenant details
        raise api_error(status.HTTP_404_NOT_FOUND, "form_not_found", "This inquiry form link is not active.")

    set_tenant_rls_context(db, key_row.tenant_id)
    return key_row


@app.get("/v1/public/forms/{form_key}/catalog")
def public_catalog(form_key: str, db: Session = Depends(get_db)):
    form = _public_form(db, form_key)
    tenant = db.get(Tenant, form.tenant_id)
    return {
        "company_name": tenant.name,
        "products": [{"name": name, "therapy": KNOWN_PRODUCTS[name]} for name in sorted(published_products(tenant))],
    }


@app.post("/v1/public/forms/{form_key}/inquiries", status_code=status.HTTP_202_ACCEPTED)
def submit_public_form(form_key: str, req: PublicInquiryRequest, response: Response, db: Session = Depends(get_db)):
    key_row = _public_form(db, form_key)
    tenant = db.execute(select(Tenant).where(Tenant.id == key_row.tenant_id)).scalar_one()
    if "published_products" in (tenant.policy_json or {}) and req.product and req.product not in published_products(tenant):
        raise api_error(422, "product_unavailable", "This product is no longer listed for public inquiries.")
    corr_id = str(uuid.uuid4())
    payload = req.model_dump(exclude={"state"})
    if req.state:
        payload["notes"] = f"{req.notes or ''}\nState: {req.state.strip()}".strip()
    lead, _outcome = create_lead_with_evidence(
        db,
        tenant=tenant,
        payload=payload,
        source=key_row.channel_label or "website",
        actor_membership_id=None,
        actor_name="Public Web Form",
        correlation_id=corr_id,
        extraction_method="public_form",
    )
    tracking_code = secrets.token_urlsafe(32)
    db.add(PublicInquiryReceipt(
        token_digest=hashlib.sha256(tracking_code.encode()).hexdigest(),
        tenant_id=tenant.id,
        lead_id=lead.id,
        submitted_at=get_tenant_now(tenant),
    ))
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    return {
        "receipt_id": f"RCP-{lead.id[:8].upper()}",
        "tracking_code": tracking_code,
        "message": "Thank you. Your inquiry has been received by our medical commercial team.",
    }


@app.post("/v1/public/forms/{form_key}/track")
def track_public_inquiry(form_key: str, req: PublicTrackingRequest, response: Response, db: Session = Depends(get_db)):
    form = _public_form(db, form_key)
    pair = db.execute(
        select(PublicInquiryReceipt, Lead)
        .join(Lead, (Lead.id == PublicInquiryReceipt.lead_id) & (Lead.tenant_id == PublicInquiryReceipt.tenant_id))
        .where(
            PublicInquiryReceipt.tenant_id == form.tenant_id,
            PublicInquiryReceipt.token_digest == hashlib.sha256(req.tracking_code.encode()).hexdigest(),
        )
    ).one_or_none()
    if pair is None:
        raise api_error(404, "inquiry_not_found", "No inquiry matches that tracking code.")
    receipt, lead = pair
    # A receipt can belong to a repeat submission. Customer tracking always
    # follows the primary inquiry so it never reports a live deal as closed.
    effective_lead = lead
    if lead.status == "duplicate" and lead.canonical_lead_id:
        canonical = db.scalar(select(Lead).where(
            Lead.tenant_id == form.tenant_id,
            Lead.id == lead.canonical_lead_id,
        ))
        if canonical is not None:
            effective_lead = canonical
    opportunity = db.scalar(select(Opportunity).where(
        Opportunity.tenant_id == form.tenant_id, Opportunity.originating_lead_id == effective_lead.id,
    ))
    public_status = "submitted"
    if effective_lead.status in {"review", "ready", "nurture"}:
        public_status = "under_review"
    elif effective_lead.status == "disqualified":
        public_status = "closed"
    if opportunity is not None:
        owner = db.scalar(select(Assignment.id).where(
            Assignment.tenant_id == form.tenant_id, Assignment.opportunity_id == opportunity.id, Assignment.ended_at.is_(None),
        ))
        public_status = "qualified"
        if owner:
            public_status = "representative_assigned"
        if opportunity.stage in {"contacted", "evaluation", "proposal", "negotiation"} or opportunity.last_engaged_at:
            public_status = "followup_in_progress"
        if opportunity.stage in {"won", "lost"}:
            public_status = "closed"
    response.headers["Cache-Control"] = "no-store"
    return {
        "receipt_id": f"RCP-{lead.id[:8].upper()}",
        "status": public_status,
        "submitted_at": receipt.submitted_at.isoformat(),
    }


@app.post("/v1/leads", status_code=status.HTTP_201_CREATED)
def create_lead(
    req: LeadCreateRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    require_roles(actor, {"rep", "operations", "manager", "admin"}, "capture leads")
    payload = req.model_dump()
    if idempotency_key and not payload.get("external_id"):
        payload["external_id"] = idempotency_key

    lead, outcome = create_lead_with_evidence(
        db,
        tenant=actor.tenant,
        payload=payload,
        source=req.source,
        actor_membership_id=actor.membership_id,
        actor_name=actor.membership.full_name,
        correlation_id=actor.correlation_id,
        extraction_method="direct",
    )
    db.commit()
    return {
        "lead_id": lead.id,
        "status": lead.status,
        "outcome": outcome,
        "lead": _serialize_lead(db, lead),
    }


@app.post("/v1/imports", status_code=status.HTTP_202_ACCEPTED)
def import_csv_leads(
    req: CsvImportRequest,
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    require_roles(actor, {"operations", "manager", "admin"}, "import CSV batches")
    job = Job(
        tenant_id=actor.tenant_id,
        job_type="csv_import",
        input_refs_json={
            "csv_text": req.csv_text,
            "default_source": req.default_source,
            "actor_membership_id": actor.membership_id,
            "actor_name": actor.membership.full_name,
            "correlation_id": actor.correlation_id,
        },
        status="queued",
    )
    db.add(job)
    db.flush()

    if not req.async_mode:
        job.status = "leased"
        job.attempts = 1
        res = process_extraction_job(db, job)
        job.status = "completed"
        job.result_json = res

    db.commit()
    return {
        "job_id": job.id,
        "status": job.status,
        "result": job.result_json,
    }


@app.post("/v1/evidence/uploads", status_code=status.HTTP_202_ACCEPTED)
async def upload_lead_evidence(
    file: UploadFile = File(...),
    source: str = Form("conference"),
    async_mode: bool = Form(False),
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    require_roles(actor, {"rep", "operations", "manager", "admin"}, "upload registration documents")
    byte_limit = 5 * 1024 * 1024
    raw_bytes = await file.read(byte_limit + 1)
    if len(raw_bytes) == 0:
        raise api_error(status.HTTP_422_UNPROCESSABLE_ENTITY, "empty_file", "Uploaded file is empty.")
    if len(raw_bytes) > byte_limit:
        raise api_error(status.HTTP_422_UNPROCESSABLE_ENTITY, "file_too_large", "File exceeds 5 MB limit.")

    filename = file.filename or "upload.txt"
    lower_name = filename.lower()
    if lower_name.endswith(".pdf") and raw_bytes.startswith(b"%PDF-"):
        mime = "application/pdf"
    elif lower_name.endswith((".txt", ".csv")) and b"\x00" not in raw_bytes and not raw_bytes.startswith(b"%PDF-"):
        mime = "text/plain"
    else:
        raise api_error(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "unsupported_file_type",
            "Please upload a .txt or text .pdf file.",
        )

    cfg = load_settings()
    object_ref, checksum = save_private_upload(cfg.storage_dir, actor.tenant_id, filename, raw_bytes)

    now = get_tenant_now(actor.tenant)
    lead = Lead(
        tenant_id=actor.tenant_id,
        source=source,
        origin_time=now,
        status="received",
        created_by_membership_id=actor.membership_id,
        created_at=now,
        updated_at=now,
    )
    db.add(lead)
    db.flush()

    job = Job(
        tenant_id=actor.tenant_id,
        job_type="extract_attachment",
        input_refs_json={
            "lead_id": lead.id,
            "object_ref": object_ref,
            "filename": file.filename or "upload.txt",
            "mime_type": mime,
            "checksum": checksum,
        },
        status="queued",
    )
    db.add(job)
    db.flush()

    if not async_mode:
        job.status = "leased"
        job.attempts = 1
        res = process_extraction_job(db, job, cfg)
        job.status = "completed"
        job.result_json = res

    record_audit(
        db,
        tenant_id=actor.tenant_id,
        actor_membership_id=actor.membership_id,
        actor_name=actor.membership.full_name,
        action="evidence_uploaded",
        entity_type="lead",
        entity_id=lead.id,
        revision=lead.version,
        change={"filename": file.filename, "object_ref": object_ref, "checksum": checksum},
        correlation_id=actor.correlation_id,
    )
    db.commit()
    db.refresh(lead)

    return {
        "job_id": job.id,
        "lead_id": lead.id,
        "object_ref": object_ref,
        "status": job.status,
        "extraction": job.result_json,
        "lead": _serialize_lead(db, lead),
    }


@app.get("/v1/jobs/{job_id}")
def get_job_status(job_id: str, actor: ActorContext = Depends(get_current_actor), db: Session = Depends(get_db)):
    require_roles(actor, {"rep", "operations", "manager", "admin"}, "view job results")
    job = db.execute(select(Job).where(Job.id == job_id, Job.tenant_id == actor.tenant_id)).scalar_one_or_none()
    if job is None:
        raise api_error(status.HTTP_404_NOT_FOUND, "job_not_found", "Job was not found.")
    if actor.role == "rep" and not db.scalar(select(Lead.id).where(
        Lead.tenant_id == actor.tenant_id,
        Lead.id == (job.input_refs_json or {}).get("lead_id"),
        Lead.created_by_membership_id == actor.membership_id,
    )):
        raise api_error(status.HTTP_404_NOT_FOUND, "job_not_found", "Job was not found.")
    return {
        "job_id": job.id,
        "job_type": job.job_type,
        "status": job.status,
        "attempts": job.attempts,
        "result": job.result_json,
        "error": job.error_text,
        "created_at": job.created_at.isoformat(),
    }


# ---------------------------------------------------------------------------
# Leads Inbox, Evidence Inspection, Resolution & Qualification
# ---------------------------------------------------------------------------

@app.get("/v1/leads")
def list_leads(
    status_filter: str | None = Query(default=None, alias="status"),
    source: str | None = None,
    segment: str | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    q: str | None = Query(default=None, max_length=120),
    sort: Literal["priority", "confidence", "newest", "oldest"] = "priority",
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    if actor.role == "leadership":
        raise api_error(status.HTTP_403_FORBIDDEN, "aggregate_only", "Leadership accounts have aggregate analytics access only.")

    stmt = select(Lead).where(Lead.tenant_id == actor.tenant_id)
    if actor.role == "rep":
        # Reps only see leads they captured or leads behind their assigned deals
        assigned_lead_ids = select(Opportunity.originating_lead_id).join(
            Assignment, Assignment.opportunity_id == Opportunity.id
        ).where(
            Assignment.tenant_id == actor.tenant_id,
            Assignment.rep_membership_id == actor.membership_id,
            Assignment.ended_at.is_(None),
        )
        stmt = stmt.where(
            (Lead.created_by_membership_id == actor.membership_id) | (Lead.id.in_(assigned_lead_ids))
        )

    if status_filter == "pending":
        stmt = stmt.where(Lead.status.in_(["received", "review", "ready"]))
    elif status_filter == "canonical":
        stmt = stmt.where(Lead.status != "duplicate")
    elif status_filter == "new":
        stmt = stmt.where(Lead.status != "duplicate", Lead.created_at >= get_tenant_now(actor.tenant) - timedelta(days=7))
    elif status_filter == "converted":
        stmt = stmt.where(Lead.id.in_(select(Opportunity.originating_lead_id).where(Opportunity.tenant_id == actor.tenant_id)))
    elif status_filter:
        stmt = stmt.where(Lead.status == status_filter)
    if source:
        stmt = stmt.where(Lead.source == source)
    if segment:
        stmt = stmt.where(Lead.segment == segment)

    if q and q.strip():
        query = q.strip()
        stmt = stmt.where(or_(
            cast(Lead.id, String).icontains(query, autoescape=True),
            Lead.external_id.icontains(query, autoescape=True),
            Lead.raw_organization_name.icontains(query, autoescape=True),
            Lead.raw_contact_name.icontains(query, autoescape=True),
            Lead.department.icontains(query, autoescape=True),
            Lead.product.icontains(query, autoescape=True),
            Lead.organization_id.in_(select(Organization.id).where(
                Organization.tenant_id == actor.tenant_id,
                Organization.canonical_name.icontains(query, autoescape=True),
            )),
            Lead.contact_id.in_(select(Contact.id).where(
                Contact.tenant_id == actor.tenant_id, Contact.full_name.icontains(query, autoescape=True),
            )),
        ))

    order = {
        "priority": (Lead.priority_score.desc().nullslast(), Lead.created_at.desc()),
        "confidence": (Lead.confidence_score.desc().nullslast(), Lead.created_at.desc()),
        "newest": (Lead.created_at.desc(),),
        "oldest": (Lead.created_at.asc(),),
    }
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    stmt = stmt.order_by(*order[sort], Lead.id).offset(offset).limit(limit)
    rows = db.execute(stmt).scalars().all()
    owners = dict(db.execute(
        select(Opportunity.originating_lead_id, Membership.full_name)
        .join(Assignment, (Assignment.tenant_id == Opportunity.tenant_id) & (Assignment.opportunity_id == Opportunity.id))
        .join(Membership, (Membership.tenant_id == Assignment.tenant_id) & (Membership.id == Assignment.rep_membership_id))
        .where(
            Opportunity.tenant_id == actor.tenant_id, Opportunity.originating_lead_id.in_([lead.id for lead in rows]),
            Assignment.ended_at.is_(None),
        )
    ).all()) if rows else {}
    return {
        "items": [dict(_serialize_lead(db, lead), assigned_representative=owners.get(lead.id)) for lead in rows],
        "total": total,
        "next_cursor": offset + len(rows) if offset + len(rows) < total else None,
    }


@app.get("/v1/leads/{lead_id}")
def get_lead_detail(lead_id: str, actor: ActorContext = Depends(get_current_actor), db: Session = Depends(get_db)):
    if actor.role == "leadership":
        raise api_error(status.HTTP_403_FORBIDDEN, "aggregate_only", "Leadership accounts have aggregate analytics access only.")

    lead = db.execute(select(Lead).where(Lead.id == lead_id, Lead.tenant_id == actor.tenant_id)).scalar_one_or_none()
    if lead is None:
        raise api_error(status.HTTP_404_NOT_FOUND, "lead_not_found", "Lead record not found.")

    if actor.role == "rep":
        opp = db.execute(select(Opportunity).where(Opportunity.originating_lead_id == lead.id)).scalar_one_or_none()
        assigned_to_me = False
        if opp:
            asgn = db.execute(
                select(Assignment).where(
                    Assignment.tenant_id == actor.tenant_id,
                    Assignment.opportunity_id == opp.id,
                    Assignment.rep_membership_id == actor.membership_id,
                    Assignment.ended_at.is_(None),
                )
            ).scalar_one_or_none()
            assigned_to_me = asgn is not None
        if lead.created_by_membership_id != actor.membership_id and not assigned_to_me:
            raise api_error(status.HTTP_403_FORBIDDEN, "forbidden_lead", "You can only open inquiries you captured or own.")

    evidence = (
        db.execute(
            select(LeadEvidence)
            .where(LeadEvidence.tenant_id == actor.tenant_id, LeadEvidence.lead_id == lead.id)
            .order_by(LeadEvidence.created_at.asc())
        )
        .scalars()
        .all()
    )
    matches = find_candidate_matches(db, tenant_id=actor.tenant_id, lead=lead) if actor.role != "rep" else {
        "organization_candidates": [], "duplicate_lead_candidates": [], "existing_open_opportunities": [],
    }

    # Check if an uploaded text file exists so UI can display side-by-side raw text
    raw_source_preview = None
    for ev in evidence:
        if ev.source_object_ref:
            try:
                raw_bytes = read_private_upload(load_settings().storage_dir, actor.tenant_id, ev.source_object_ref)
                from apps.api.domain.extraction import extract_text_pages
                pages, readable = extract_text_pages(raw_bytes, ev.source_object_ref)
                if readable:
                    raw_source_preview = "\n".join(txt for _, txt in pages)
            except Exception:
                pass
            break

    data = _serialize_lead(db, lead)
    data["evidence"] = [
        {
            "id": ev.id,
            "field_name": ev.field_name,
            "observed_text": ev.observed_text,
            "page_row_span": ev.page_row_span,
            "normalized_value": ev.normalized_value,
            "extraction_method": ev.extraction_method,
            "verification_state": ev.verification_state,
            "confidence_weight": ev.confidence_weight,
            "version": ev.version,
            "created_by": ev.created_by,
            "reason": ev.reason,
        }
        for ev in evidence
    ]
    data["identity_check"] = matches
    data["raw_source_preview"] = raw_source_preview
    return data


@app.post("/v1/leads/{lead_id}/resolve")
def resolve_lead(
    lead_id: str,
    req: LeadResolveRequest,
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    begin_sqlite_write(db)
    lead_ids = [lead_id]
    if req.duplicate_action == "link_duplicate" and req.canonical_lead_id:
        lead_ids.append(req.canonical_lead_id)
    locked = db.scalars(
        select(Lead).where(Lead.id.in_(lead_ids), Lead.tenant_id == actor.tenant_id).order_by(Lead.id).with_for_update()
    ).all()
    lead = next((item for item in locked if item.id == lead_id), None)
    if lead is None:
        raise api_error(status.HTTP_404_NOT_FOUND, "lead_not_found", "Lead record not found.")

    if actor.role == "rep":
        if lead.created_by_membership_id != actor.membership_id or lead.status not in {"received", "review", "ready"}:
            raise api_error(status.HTTP_403_FORBIDDEN, "forbidden_resolve", "Reps may only update their own pending intake.")
        if req.duplicate_action == "link_duplicate" or req.organization_id:
            raise api_error(status.HTTP_403_FORBIDDEN, "forbidden_link", "Commercial operations must resolve cross-record identity links.")
    else:
        require_roles(actor, {"operations", "manager", "admin"}, "resolve lead identity and fields")

    try:
        updated = resolve_lead_command(
            db,
            tenant=actor.tenant,
            lead=lead,
            expected_version=req.expected_version,
            field_corrections=req.field_corrections,
            organization_id=req.organization_id,
            create_new_organization=req.create_new_organization,
            duplicate_action=req.duplicate_action,
            canonical_lead_id=req.canonical_lead_id,
            reason=req.reason,
            actor_membership_id=actor.membership_id,
            actor_name=actor.membership.full_name,
            correlation_id=actor.correlation_id,
        )
        db.commit()
    except ValueError as exc:
        msg = str(exc)
        if msg.startswith("CONFLICT:"):
            raise api_error(status.HTTP_409_CONFLICT, "stale_version", msg.replace("CONFLICT:", "").strip())
        if msg.startswith("NOT_FOUND:"):
            raise api_error(status.HTTP_404_NOT_FOUND, "target_not_found", msg.replace("NOT_FOUND:", "").strip())
        raise api_error(status.HTTP_422_UNPROCESSABLE_ENTITY, "validation_error", msg)

    return _serialize_lead(db, updated)


@app.post("/v1/leads/{lead_id}/qualify")
def qualify_lead(
    lead_id: str,
    req: LeadQualifyRequest,
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    require_roles(actor, {"operations", "manager", "admin"}, "qualify leads")
    begin_sqlite_write(db)
    lead = db.execute(
        select(Lead).where(Lead.id == lead_id, Lead.tenant_id == actor.tenant_id).with_for_update()
    ).scalar_one_or_none()
    if lead is None:
        raise api_error(status.HTTP_404_NOT_FOUND, "lead_not_found", "Lead record not found.")

    try:
        res = qualify_lead_command(
            db,
            tenant=actor.tenant,
            lead=lead,
            expected_version=req.expected_version,
            override_decision=req.override_decision,
            override_reason=req.override_reason,
            actor_membership_id=actor.membership_id,
            actor_name=actor.membership.full_name,
            correlation_id=actor.correlation_id,
        )
        db.commit()
    except ValueError as exc:
        msg = str(exc)
        if msg.startswith("CONFLICT:"):
            raise api_error(status.HTTP_409_CONFLICT, "stale_version", msg.replace("CONFLICT:", "").strip())
        raise api_error(status.HTTP_422_UNPROCESSABLE_ENTITY, "qualification_error", msg.replace("VALIDATION:", "").strip())

    return res


# ---------------------------------------------------------------------------
# Routing Preview & Atomic Batch Commit
# ---------------------------------------------------------------------------

@app.get("/v1/team")
def list_team_capacity(actor: ActorContext = Depends(get_current_actor), db: Session = Depends(get_db)):
    require_roles(actor, {"operations", "manager", "admin", "rep"}, "view team roster")
    reps = db.execute(
        select(Membership).where(Membership.tenant_id == actor.tenant_id, Membership.role == "rep")
    ).scalars().all()
    counts = dict(db.execute(
        select(Assignment.rep_membership_id, func.count(Assignment.id))
        .where(Assignment.tenant_id == actor.tenant_id, Assignment.ended_at.is_(None))
        .group_by(Assignment.rep_membership_id)
    ).all())
    return {
        "reps": [
            {
                "membership_id": r.id,
                "full_name": r.full_name,
                "email": r.email,
                "territory_set": r.territory_set,
                "skills": r.skills,
                "segments": r.segments,
                "availability": r.availability,
                "capacity": r.capacity,
                "active_assignments": counts.get(r.id, 0),
                "free_slots": max(0, r.capacity - counts.get(r.id, 0)),
            }
            for r in reps
        ]
    }


@app.get("/v1/organizations")
def list_organizations(actor: ActorContext = Depends(get_current_actor), db: Session = Depends(get_db)):
    if actor.role == "leadership":
        raise api_error(status.HTTP_403_FORBIDDEN, "aggregate_only", "Leadership accounts have aggregate analytics access only.")
    orgs = db.execute(select(Organization).where(Organization.tenant_id == actor.tenant_id)).scalars().all()
    return {
        "organizations": [
            {
                "id": o.id,
                "canonical_name": o.canonical_name,
                "org_type": o.org_type,
                "city": o.city,
                "territory": o.territory,
                "domain": o.domain,
            }
            for o in orgs
        ]
    }


@app.patch("/v1/team/{membership_id}/availability")
def patch_rep_availability(
    membership_id: str,
    req: RepAvailabilityRequest,
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    require_roles(actor, {"operations", "manager", "admin"}, "update representative availability")
    try:
        res = update_rep_availability(
            db,
            tenant=actor.tenant,
            actor_membership_id=actor.membership_id,
            actor_name=actor.membership.full_name,
            target_membership_id=membership_id,
            availability=req.availability,
            requeue_open_deals=req.requeue_open_deals,
            correlation_id=actor.correlation_id,
        )
        db.commit()
        return res
    except ValueError as exc:
        msg = str(exc)
        if msg.startswith("NOT_FOUND:"):
            raise api_error(status.HTTP_404_NOT_FOUND, "rep_not_found", msg.replace("NOT_FOUND:", "").strip())
        raise api_error(status.HTTP_422_UNPROCESSABLE_ENTITY, "availability_invalid", msg)


@app.post("/v1/routing/previews")
def routing_preview(
    req: RoutingPreviewRequest,
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    require_roles(actor, {"operations", "manager", "admin"}, "preview lead assignment")
    try:
        run = create_routing_preview(
            db,
            tenant=actor.tenant,
            actor_membership_id=actor.membership_id,
            actor_name=actor.membership.full_name,
            opportunity_ids=req.opportunity_ids,
            mode=req.mode,
            allow_adjacent_territory=req.allow_adjacent_territory,
            correlation_id=actor.correlation_id,
        )
        db.commit()
    except ValueError as exc:
        raise api_error(status.HTTP_422_UNPROCESSABLE_ENTITY, "routing_preview_invalid", str(exc))

    return {
        "run_id": run.id,
        "version": run.version,
        "status": run.status,
        "solver_status": run.solver_status,
        "expires_at": run.expires_at.isoformat(),
        "candidates": run.candidates_json,
        "greedy": run.greedy_result_json,
        "optimized": run.optimized_result_json,
        "comparison": run.comparison_json,
    }


@app.post("/v1/routing/runs/{run_id}/commit")
def routing_commit(
    run_id: str,
    req: RoutingCommitRequest,
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    require_roles(actor, {"manager", "admin"}, "approve and commit lead assignments")
    if req.selected_proposals and not (req.override_reason or "").strip():
        raise api_error(422, "assignment_reason_required", "Explain why the proposed representative was changed.")
    run = db.execute(
        select(RoutingRun).where(RoutingRun.id == run_id, RoutingRun.tenant_id == actor.tenant_id)
    ).scalar_one_or_none()
    if run is None:
        raise api_error(status.HTTP_404_NOT_FOUND, "routing_run_not_found", "Routing preview run not found.")

    try:
        result = commit_routing_run(
            db,
            tenant=actor.tenant,
            run=run,
            expected_version=req.expected_version,
            selected_mode=req.selected_mode,
            selected_proposals=[
                {key: item[key] for key in ("opportunity_id", "rep_membership_id") if key in item}
                for item in req.selected_proposals
            ] if req.selected_proposals else None,
            override_reason=req.override_reason,
            actor_membership_id=actor.membership_id,
            actor_name=actor.membership.full_name,
            correlation_id=actor.correlation_id,
        )
        db.commit()
        return result
    except ValueError as exc:
        db.rollback()
        msg = str(exc)
        if msg.startswith("CONFLICT:"):
            raise api_error(status.HTTP_409_CONFLICT, "routing_conflict", msg.replace("CONFLICT:", "").strip())
        raise api_error(status.HTTP_422_UNPROCESSABLE_ENTITY, "routing_commit_invalid", msg)


# ---------------------------------------------------------------------------
# Opportunities, Timeline Activities & Stage Transitions
# ---------------------------------------------------------------------------

@app.post("/v1/routing/runs/{run_id}/reject")
def reject_routing_plan(run_id: str, req: RejectRoutingPlanRequest, actor: ActorContext = Depends(get_current_actor), db: Session = Depends(get_db)):
    require_roles(actor, {"manager", "admin"}, "reject a proposed assignment plan")
    begin_sqlite_write(db)
    run = db.scalar(select(RoutingRun).where(
        RoutingRun.id == run_id, RoutingRun.tenant_id == actor.tenant_id,
    ).with_for_update())
    if run is None:
        raise api_error(404, "routing_run_not_found", "Routing preview run not found.")
    if run.status != "preview" or run.version != req.expected_version:
        raise api_error(409, "stale_routing_preview", "The assignment plan changed before you could reject it.")
    run.status = "stale"
    run.version += 1
    record_audit(
        db, tenant_id=actor.tenant_id, actor_membership_id=actor.membership_id, actor_name=actor.membership.full_name,
        action="routing_plan_rejected", entity_type="routing_run", entity_id=run.id, revision=run.version,
        change={"reason": req.reason}, correlation_id=actor.correlation_id,
    )
    db.commit()
    return {"run_id": run.id, "status": "rejected"}


@app.get("/v1/opportunities")
def list_opportunities(
    unassigned_only: bool = False,
    sla_status: str | None = None,
    territory: str | None = None,
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    if actor.role == "leadership":
        raise api_error(status.HTTP_403_FORBIDDEN, "aggregate_only", "Leadership accounts have aggregate analytics access only.")

    stmt = select(Opportunity).where(Opportunity.tenant_id == actor.tenant_id)
    if actor.role == "rep":
        my_opp_ids = select(Assignment.opportunity_id).where(
            Assignment.tenant_id == actor.tenant_id,
            Assignment.rep_membership_id == actor.membership_id,
            Assignment.ended_at.is_(None),
        )
        stmt = stmt.where(Opportunity.id.in_(my_opp_ids))

    if sla_status:
        stmt = stmt.where(Opportunity.sla_status == sla_status)
    if territory:
        stmt = stmt.where(Opportunity.territory == territory.upper())

    opps = db.execute(stmt.order_by(Opportunity.priority_score.desc(), Opportunity.opened_at.desc())).scalars().all()
    serialized = [_serialize_opportunity(db, o) for o in opps]
    if unassigned_only:
        serialized = [o for o in serialized if o["owner"] is None and o["stage"] not in {"won", "lost"}]
    return {"items": serialized}


@app.get("/v1/opportunities/{opportunity_id}")
def get_opportunity_detail(
    opportunity_id: str,
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    if actor.role == "leadership":
        raise api_error(status.HTTP_403_FORBIDDEN, "aggregate_only", "Leadership accounts have aggregate analytics access only.")

    opp = db.execute(
        select(Opportunity).where(Opportunity.id == opportunity_id, Opportunity.tenant_id == actor.tenant_id)
    ).scalar_one_or_none()
    if opp is None:
        raise api_error(status.HTTP_404_NOT_FOUND, "opportunity_not_found", "Opportunity not found.")

    active_asgn = db.execute(
        select(Assignment).where(
            Assignment.tenant_id == actor.tenant_id,
            Assignment.opportunity_id == opp.id,
            Assignment.ended_at.is_(None),
        )
    ).scalar_one_or_none()
    if actor.role == "rep" and (active_asgn is None or active_asgn.rep_membership_id != actor.membership_id):
        raise api_error(status.HTTP_403_FORBIDDEN, "forbidden_opportunity", "You can only open opportunities assigned to you.")

    activities = (
        db.execute(
            select(Activity)
            .where(Activity.tenant_id == actor.tenant_id, Activity.opportunity_id == opp.id)
            .order_by(Activity.occurred_at.desc())
        )
        .scalars()
        .all()
    )
    recs = (
        db.execute(
            select(Recommendation)
            .where(Recommendation.tenant_id == actor.tenant_id, Recommendation.opportunity_id == opp.id)
            .order_by(Recommendation.created_at.desc())
        )
        .scalars()
        .all()
    )
    evidence = (
        db.execute(
            select(LeadEvidence).where(
                LeadEvidence.tenant_id == actor.tenant_id,
                LeadEvidence.lead_id == opp.originating_lead_id,
            )
        )
        .scalars()
        .all()
    )
    other_org_opps = []
    if opp.organization_id:
        peer_stmt = select(Opportunity).where(
            Opportunity.tenant_id == actor.tenant_id,
            Opportunity.organization_id == opp.organization_id,
            Opportunity.id != opp.id,
            Opportunity.stage.notin_(["won", "lost"]),
        )
        if actor.role == "rep":
            peer_stmt = peer_stmt.join(
                Assignment,
                (Assignment.opportunity_id == Opportunity.id)
                & (Assignment.tenant_id == actor.tenant_id)
                & (Assignment.ended_at.is_(None)),
            ).where(Assignment.rep_membership_id == actor.membership_id)
        peers = db.execute(peer_stmt).scalars().all()
        other_org_opps = [
            {"id": p.id, "department": p.department, "product": p.product, "stage": p.stage}
            for p in peers
        ]

    data = _serialize_opportunity(db, opp)
    if opp.stage == "won":
        closure = next((a for a in activities if (a.metadata_json or {}).get("target_stage") == "won"), None)
        if closure is not None:
            data["closure_evidence"] = closure.metadata_json.get("evidence")
    data["timeline"] = [
        {
            "id": a.id,
            "kind": a.kind,
            "is_completed_interaction": a.is_completed_interaction,
            "occurred_at": a.occurred_at.isoformat(),
            "note": a.note,
            "next_due_at": a.next_due_at.isoformat() if a.next_due_at else None,
        }
        for a in activities
    ]
    data["recommendations"] = [
        {
            "id": r.id,
            "intent": r.intent,
            "summary_text": r.summary_text,
            "action_type": r.action_type,
            "channel": r.channel,
            "rationale": r.rationale,
            "evidence_refs": r.evidence_refs_json,
            "suggested_due_at": r.suggested_due_at.isoformat() if r.suggested_due_at else None,
            "model_version": r.model_version,
            "generation_status": r.generation_status,
            "status": r.status,
            "version": r.version,
        }
        for r in recs
    ]
    data["evidence"] = [
        {
            "id": ev.id,
            "field_name": ev.field_name,
            "observed_text": ev.observed_text,
            "page_row_span": ev.page_row_span,
            "verification_state": ev.verification_state,
        }
        for ev in evidence
    ]
    data["other_department_opportunities"] = other_org_opps
    return data


@app.post("/v1/opportunities/{opportunity_id}/activities", status_code=status.HTTP_201_CREATED)
def log_opportunity_activity(
    opportunity_id: str,
    req: ActivityCreateRequest,
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    require_roles(actor, {"rep", "manager", "admin"}, "log deal interactions")
    begin_sqlite_write(db)
    opp = db.execute(
        select(Opportunity).where(Opportunity.id == opportunity_id, Opportunity.tenant_id == actor.tenant_id).with_for_update()
    ).scalar_one_or_none()
    if opp is None:
        raise api_error(status.HTTP_404_NOT_FOUND, "opportunity_not_found", "Opportunity not found.")

    active_asgn = db.execute(
        select(Assignment).where(
            Assignment.tenant_id == actor.tenant_id,
            Assignment.opportunity_id == opp.id,
            Assignment.ended_at.is_(None),
        )
    ).scalar_one_or_none()
    if actor.role == "rep" and (active_asgn is None or active_asgn.rep_membership_id != actor.membership_id):
        raise api_error(status.HTTP_403_FORBIDDEN, "forbidden_opportunity", "Only the assigned rep or manager can log activity.")

    if req.kind not in {"call", "meeting", "email", "note", "task"}:
        raise api_error(status.HTTP_422_UNPROCESSABLE_ENTITY, "invalid_activity_kind", "Invalid activity type.")
    if opp.stage in {"won", "lost"}:
        raise api_error(status.HTTP_422_UNPROCESSABLE_ENTITY, "opportunity_closed", "Reopen the deal before logging activity.")
    if req.is_completed_interaction and req.kind not in {"call", "meeting", "email"}:
        raise api_error(status.HTTP_422_UNPROCESSABLE_ENTITY, "invalid_interaction", "Only a call, meeting or email can be a completed customer interaction.")

    now = get_tenant_now(actor.tenant)
    occurred = (req.occurred_at or now).astimezone(timezone.utc)
    opened = opp.opened_at if opp.opened_at.tzinfo else opp.opened_at.replace(tzinfo=timezone.utc)
    if occurred < opened or occurred > now:
        raise api_error(status.HTTP_422_UNPROCESSABLE_ENTITY, "invalid_activity_time", "Activity time must be between deal opening and the current business time.")
    if req.next_due_at is not None and req.next_due_at <= now:
        raise api_error(status.HTTP_422_UNPROCESSABLE_ENTITY, "invalid_due_time", "The new follow-up must be in the future.")
    requested_due_at = req.next_due_at
    if requested_due_at is None and req.next_followup_days is not None:
        requested_due_at = now + timedelta(days=req.next_followup_days)
    last_engaged = opp.last_engaged_at
    if last_engaged is not None and last_engaged.tzinfo is None:
        last_engaged = last_engaged.replace(tzinfo=timezone.utc)
    advances_engagement = req.is_completed_interaction and (last_engaged is None or occurred > last_engaged)
    act = Activity(
        tenant_id=actor.tenant_id,
        opportunity_id=opp.id,
        actor_membership_id=actor.membership_id,
        kind=req.kind,
        is_completed_interaction=req.is_completed_interaction,
        occurred_at=occurred,
        note=req.note,
        next_due_at=requested_due_at,
    )
    db.add(act)

    # ONLY completed customer interactions reset the SLA timer & bump due_version!
    if advances_engagement:
        opp.last_engaged_at = occurred
        opp.due_version += 1
        opp.sla_status = "on_track"
        if requested_due_at:
            opp.followup_due_at = requested_due_at
        else:
            due_hours = float(actor.tenant.policy_json.get("routing", {}).get("sla_due_hours", 48))
            opp.followup_due_at = occurred + timedelta(hours=due_hours)

    opp.version += 1
    opp.updated_at = now

    record_audit(
        db,
        tenant_id=actor.tenant_id,
        actor_membership_id=actor.membership_id,
        actor_name=actor.membership.full_name,
        action="activity_logged",
        entity_type="opportunity",
        entity_id=opp.id,
        revision=opp.version,
        change={
            "kind": req.kind,
            "completed_interaction": req.is_completed_interaction,
            "next_due_at": opp.followup_due_at.isoformat() if opp.followup_due_at else None,
        },
        correlation_id=actor.correlation_id,
    )
    db.commit()
    return _serialize_opportunity(db, opp)


ALLOWED_STAGE_TRANSITIONS = {
    "qualified": {"contacted", "evaluation", "proposal", "won", "lost"},
    "contacted": {"evaluation", "proposal", "won", "lost"},
    "evaluation": {"proposal", "won", "lost"},
    "proposal": {"won", "lost", "evaluation"},
    "won": {"evaluation"},  # reopen requires manager + capacity check
    "lost": {"qualified", "evaluation"},
}


@app.post("/v1/opportunities/{opportunity_id}/transition")
def transition_opportunity_stage(
    opportunity_id: str,
    req: OpportunityTransitionRequest,
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    require_roles(actor, {"rep", "manager", "admin"}, "advance opportunity stage")
    begin_sqlite_write(db)
    opp = db.execute(
        select(Opportunity).where(Opportunity.id == opportunity_id, Opportunity.tenant_id == actor.tenant_id).with_for_update()
    ).scalar_one_or_none()
    if opp is None:
        raise api_error(status.HTTP_404_NOT_FOUND, "opportunity_not_found", "Opportunity not found.")
    if opp.version != req.expected_version:
        raise api_error(status.HTTP_409_CONFLICT, "stale_version", "Opportunity changed elsewhere. Refresh and retry.")

    active_asgn = db.execute(
        select(Assignment).where(
            Assignment.tenant_id == actor.tenant_id,
            Assignment.opportunity_id == opp.id,
            Assignment.ended_at.is_(None),
        )
    ).scalar_one_or_none()
    if actor.role == "rep" and (active_asgn is None or active_asgn.rep_membership_id != actor.membership_id):
        raise api_error(status.HTTP_403_FORBIDDEN, "forbidden_opportunity", "Only the deal owner or manager can update stages.")

    target = req.target_stage.lower()
    if target not in ALLOWED_STAGE_TRANSITIONS.get(opp.stage, set()):
        raise api_error(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "invalid_stage_transition",
            f"Cannot move directly from {opp.stage} to {target}.",
        )

    now = get_tenant_now(actor.tenant)
    reopening = opp.stage in {"won", "lost"} and target not in {"won", "lost"}
    if reopening:
        require_roles(actor, {"manager", "admin"}, "reopen a closed opportunity")
        if not req.reopen_reason:
            raise api_error(status.HTTP_422_UNPROCESSABLE_ENTITY, "reopen_reason_required", "Provide a reason to reopen a closed deal.")
        opp.closed_at = None
        opp.close_reason = None
        opp.sla_status = "on_track"
        opp.followup_due_at = None
        opp.due_version += 1

    closure_metadata: dict[str, Any] = {}
    if target in {"won", "lost"}:
        if target == "won" and req.closure_evidence is None:
            raise api_error(status.HTTP_422_UNPROCESSABLE_ENTITY, "closure_evidence_required", "Provide a purchase order, accepted agreement, order confirmation or authorized attestation.")
        if target == "lost" and not (req.close_reason and req.close_reason.strip()):
            raise api_error(status.HTTP_422_UNPROCESSABLE_ENTITY, "close_reason_required", "Please enter a brief reason when marking a deal lost.")
        opp.closed_at = now
        opp.followup_due_at = None
        opp.due_version += 1
        if req.closure_evidence is not None and target == "won":
            closure_metadata["evidence"] = {
                "kind": req.closure_evidence.kind,
                "reference": req.closure_evidence.reference.strip(),
            }
        closure_metadata["representative_at_closure"] = active_asgn.rep_membership_id if active_asgn else None
        opp.close_reason = req.close_reason or "Business outcome confirmed."
        opp.sla_status = "closed"
        if active_asgn is not None:
            active_asgn.ended_at = now

    prev_stage = opp.stage
    opp.stage = target
    opp.version += 1
    opp.updated_at = now

    db.add(
        Activity(
            tenant_id=actor.tenant_id,
            opportunity_id=opp.id,
            actor_membership_id=actor.membership_id,
            kind="stage_change",
            is_completed_interaction=False,
            occurred_at=now,
            note=f"Stage changed: {prev_stage} -> {target}." + (f" Note: {req.close_reason or req.reopen_reason}" if (req.close_reason or req.reopen_reason) else ""),
            metadata_json={"from_stage": prev_stage, "target_stage": target, **closure_metadata},
        )
    )
    record_audit(
        db,
        tenant_id=actor.tenant_id,
        actor_membership_id=actor.membership_id,
        actor_name=actor.membership.full_name,
        action="opportunity_stage_changed",
        entity_type="opportunity",
        entity_id=opp.id,
        revision=opp.version,
        change={"from": prev_stage, "to": target, "closure_evidence_type": closure_metadata.get("evidence", {}).get("kind"), "representative_at_closure": closure_metadata.get("representative_at_closure")},
        correlation_id=actor.correlation_id,
    )
    db.commit()
    return _serialize_opportunity(db, opp)


# ---------------------------------------------------------------------------
# Grounded Sales Assistant & Recommendations
# ---------------------------------------------------------------------------

@app.post("/v1/assistant/recommendations")
def ask_assistant(
    req: AssistantQueryRequest,
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    require_roles(actor, {"rep", "operations", "manager", "admin"}, "use the sales assistant")
    if req.intent not in {"summary", "next_action"}:
        raise api_error(status.HTTP_422_UNPROCESSABLE_ENTITY, "invalid_intent", "Intent must be summary or next_action.")

    try:
        generated = generate_grounded_recommendation(
            db,
            actor=actor,
            opportunity_id=req.opportunity_id,
            intent=req.intent,
        )
    except PermissionError as exc:
        raise api_error(status.HTTP_403_FORBIDDEN, "assistant_forbidden", str(exc))

    now = get_tenant_now(actor.tenant)
    rec = Recommendation(
        tenant_id=actor.tenant_id,
        opportunity_id=req.opportunity_id,
        intent=req.intent,
        summary_text=generated["summary_text"],
        action_type=generated["action_type"],
        channel=generated["channel"],
        rationale=generated["rationale"],
        evidence_refs_json=generated["evidence_refs"],
        suggested_due_at=datetime.fromisoformat(generated["suggested_due_at"]),
        model_version=generated["model_version"],
        generation_status=generated["generation_status"],
        status="generated",
        created_at=now,
        updated_at=now,
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)

    return {
        "id": rec.id,
        "opportunity_id": rec.opportunity_id,
        "intent": rec.intent,
        "summary_text": rec.summary_text,
        "action_type": rec.action_type,
        "channel": rec.channel,
        "consent_ok": generated["consent_ok"],
        "allowed_channels": generated["allowed_channels"],
        "rationale": rec.rationale,
        "evidence_refs": rec.evidence_refs_json,
        "suggested_due_at": rec.suggested_due_at.isoformat() if rec.suggested_due_at else None,
        "model_version": rec.model_version,
        "generation_status": rec.generation_status,
        "status": rec.status,
        "version": rec.version,
    }


@app.post("/v1/recommendations/{rec_id}/accept")
def accept_recommendation(
    rec_id: str,
    req: RecommendationDecisionRequest,
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    require_roles(actor, {"rep", "manager", "admin"}, "accept a suggested next step")
    begin_sqlite_write(db)
    rec = db.execute(
        select(Recommendation).where(Recommendation.id == rec_id, Recommendation.tenant_id == actor.tenant_id).with_for_update()
    ).scalar_one_or_none()
    if rec is None:
        raise api_error(status.HTTP_404_NOT_FOUND, "recommendation_not_found", "Recommendation not found.")
    opp = db.execute(
        select(Opportunity).where(Opportunity.id == rec.opportunity_id, Opportunity.tenant_id == actor.tenant_id).with_for_update()
    ).scalar_one()
    if actor.role == "rep":
        owner = db.scalar(select(Assignment.rep_membership_id).where(
            Assignment.tenant_id == actor.tenant_id,
            Assignment.opportunity_id == opp.id,
            Assignment.ended_at.is_(None),
        ))
        if owner != actor.membership_id:
            raise api_error(status.HTTP_403_FORBIDDEN, "forbidden_opportunity", "Only the assigned rep can accept this task.")
    if rec.version != req.expected_version or rec.status != "generated":
        raise api_error(status.HTTP_409_CONFLICT, "stale_version", "Recommendation was already updated.")
    if opp.stage in {"won", "lost"}:
        raise api_error(status.HTTP_422_UNPROCESSABLE_ENTITY, "opportunity_closed", "Cannot accept tasks on a closed deal.")

    # Re-check live contact consent at acceptance time!
    contact = (
        db.execute(select(Contact).where(Contact.id == opp.contact_id, Contact.tenant_id == actor.tenant_id).with_for_update()).scalar_one_or_none()
        if opp.contact_id
        else None
    )
    consent = (contact.consent_json or {}) if contact else {}
    if rec.channel in {"email", "phone"} and consent.get(rec.channel) is not True:
        raise api_error(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "consent_withdrawn",
            f"Contact permission for {rec.channel} was withdrawn or missing. Generate a fresh internal task instead.",
        )

    now = get_tenant_now(actor.tenant)
    task = Activity(
        tenant_id=actor.tenant_id,
        opportunity_id=opp.id,
        actor_membership_id=actor.membership_id,
        kind="task",
        is_completed_interaction=False,  # Accepting a suggestion NEVER resets the customer SLA timer!
        occurred_at=now,
        note=f"Planned task ({rec.channel}): {rec.rationale}",
        next_due_at=rec.suggested_due_at,
        metadata_json={"recommendation_id": rec.id},
    )
    db.add(task)
    db.flush()

    rec.status = "accepted"
    rec.accepted_task_id = task.id
    rec.version += 1
    rec.updated_at = now
    record_audit(
        db, tenant_id=actor.tenant_id, actor_membership_id=actor.membership_id,
        actor_name=actor.membership.full_name, action="recommendation_accepted",
        entity_type="recommendation", entity_id=rec.id, revision=rec.version,
        change={"task_id": task.id}, correlation_id=actor.correlation_id,
    )
    db.commit()
    return {"recommendation_id": rec.id, "task_id": task.id, "status": rec.status, "actor": actor.membership.full_name}


@app.post("/v1/contacts/{contact_id}/consent")
def update_contact_consent(
    contact_id: str,
    req: ConsentDecisionRequest,
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    require_roles(actor, {"rep", "operations", "manager", "admin"}, "record a consent decision")
    begin_sqlite_write(db)
    contact = db.scalar(select(Contact).where(Contact.id == contact_id, Contact.tenant_id == actor.tenant_id).with_for_update())
    if contact is None:
        raise api_error(404, "contact_not_found", "Contact not found.")
    if actor.role == "rep":
        assigned_case = db.scalar(select(Assignment.id).join(
            Opportunity, (Opportunity.id == Assignment.opportunity_id) & (Opportunity.tenant_id == Assignment.tenant_id)
        ).where(
            Opportunity.contact_id == contact.id, Assignment.tenant_id == actor.tenant_id,
            Assignment.rep_membership_id == actor.membership_id, Assignment.ended_at.is_(None),
        ).limit(1))
        if assigned_case is None:
            raise api_error(404, "contact_not_found", "Contact not found.")

    now = get_tenant_now(actor.tenant)
    previous = contact.consent_json or {}
    provenance = dict(previous.get("channel_evidence") or {})
    provenance[req.channel] = {
        "recorded_at": now.isoformat(), "recorded_by": actor.membership_id, "reference": req.evidence_reference,
    }
    contact.consent_json = {**previous, req.channel: req.granted, "channel_evidence": provenance}
    event = record_audit(
        db, tenant_id=actor.tenant_id, actor_membership_id=actor.membership_id, actor_name=actor.membership.full_name,
        action="contact_consent_changed", entity_type="contact", entity_id=contact.id, revision=None,
        change={
            "channel": req.channel, "from": previous.get(req.channel), "to": req.granted,
            "evidence_reference": req.evidence_reference, "effective_at": now.isoformat(),
        },
        correlation_id=actor.correlation_id,
    )
    db.commit()
    return {"contact_id": contact.id, "channel": req.channel, "granted": req.granted, "audit_id": event.id}


# ---------------------------------------------------------------------------
# Notifications, Analytics, Settings, Audit & Demo Clock
# ---------------------------------------------------------------------------

@app.get("/v1/notifications")
def list_notifications(
    unread_only: bool = False,
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    stmt = select(Notification).where(
        Notification.tenant_id == actor.tenant_id,
        Notification.recipient_membership_id == actor.membership_id,
    )
    if unread_only:
        stmt = stmt.where(Notification.read_at.is_(None))
    rows = db.execute(stmt.order_by(Notification.read_at.is_(None).desc(), Notification.created_at.desc())).scalars().all()
    return {
        "unread_count": sum(1 for r in rows if r.read_at is None),
        "items": [
            {
                "id": r.id,
                "event_key": r.event_key,
                "opportunity_id": r.opportunity_id,
                "lead_id": r.lead_id,
                "type": r.notification_type,
                "title": r.title,
                "message": r.message,
                "due_at": r.due_at.isoformat() if r.due_at else None,
                "due_version": r.due_version,
                "severity": r.severity,
                "created_at": r.created_at.isoformat(),
                "read_at": r.read_at.isoformat() if r.read_at else None,
            }
            for r in rows
        ],
    }


@app.patch("/v1/notifications/{notification_id}")
def update_notification(
    notification_id: str,
    req: NotificationPatchRequest,
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    notif = db.execute(
        select(Notification).where(
            Notification.id == notification_id,
            Notification.tenant_id == actor.tenant_id,
        )
    ).scalar_one_or_none()
    if notif is None:
        raise api_error(status.HTTP_404_NOT_FOUND, "notification_not_found", "Notification not found.")
    if notif.recipient_membership_id != actor.membership_id:
        raise api_error(status.HTTP_403_FORBIDDEN, "forbidden_notification", "Only the recipient can update this alert.")

    if req.read and notif.read_at is None:
        notif.read_at = get_tenant_now(actor.tenant)
    elif not req.read:
        notif.read_at = None
    db.commit()
    return {"id": notif.id, "read_at": notif.read_at.isoformat() if notif.read_at else None}


@app.get("/v1/analytics/overview")
def get_analytics_overview(
    territory: str | None = None,
    source: str | None = None,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    require_roles(actor, {"manager", "leadership", "operations", "admin"}, "view management analytics")
    effective_territory = territory
    return compute_analytics_overview(
        db,
        tenant=actor.tenant,
        territory=effective_territory,
        source=source,
        date_from=date_from,
        date_to=date_to,
    )


@app.put("/v1/settings/policies")
def update_policies(
    req: PolicyUpdateRequest,
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    require_roles(actor, {"admin", "operations"}, "update scoring and routing policies")
    begin_sqlite_write(db)
    tenant = db.scalar(select(Tenant).where(Tenant.id == actor.tenant_id).with_for_update().execution_options(populate_existing=True))
    if tenant.policy_version != req.expected_policy_version:
        raise api_error(status.HTTP_409_CONFLICT, "stale_policy_version", "Policy settings were updated elsewhere. Refresh first.")

    new_policy = dict(tenant.policy_json or {})
    if req.segment_weights:
        seg_map = dict(new_policy.get("segment_weights", {}))
        for seg, weights in req.segment_weights.items():
            total = sum(float(v) for v in weights.values())
            if abs(total - 100.0) > 0.01:
                raise api_error(
                    status.HTTP_422_UNPROCESSABLE_ENTITY,
                    "invalid_weight_sum",
                    f"Weights for {seg} must add up to 100 (got {total:.1f}).",
                    field_errors={seg: "Must sum to 100"},
                )
            seg_map[seg] = {k: float(v) for k, v in weights.items()}
        new_policy["segment_weights"] = seg_map

    if req.thresholds:
        new_policy["thresholds"] = dict(new_policy.get("thresholds", {})) | req.thresholds
    if req.routing:
        new_policy["routing"] = dict(new_policy.get("routing", {})) | req.routing

    before_ver = tenant.policy_version
    tenant.policy_json = new_policy
    tenant.policy_version += 1

    record_audit(
        db,
        tenant_id=tenant.id,
        actor_membership_id=actor.membership_id,
        actor_name=actor.membership.full_name,
        action="policy_published",
        entity_type="tenant_policy",
        entity_id=tenant.id,
        revision=tenant.policy_version,
        change={"previous_version": before_ver, "new_version": tenant.policy_version},
        correlation_id=actor.correlation_id,
    )
    db.commit()
    return {"policy_version": tenant.policy_version, "policy": tenant.policy_json}


@app.get("/v1/audit")
def list_audit_logs(
    entity_id: str | None = None,
    limit: int = Query(default=40, ge=1, le=200),
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    require_roles(actor, {"operations", "manager", "admin"}, "view audit logs")
    stmt = select(AuditLog).where(AuditLog.tenant_id == actor.tenant_id)
    if entity_id:
        stmt = stmt.where(AuditLog.entity_id == entity_id)
    rows = db.execute(stmt.order_by(AuditLog.recorded_at.desc()).limit(limit)).scalars().all()
    return {
        "items": [
            {
                "id": r.id,
                "actor_name": r.actor_name,
                "action": r.action,
                "entity_type": r.entity_type,
                "entity_id": r.entity_id,
                "revision": r.revision,
                "change": r.redacted_change_json,
                "correlation_id": r.correlation_id,
                "recorded_at": r.recorded_at.isoformat(),
            }
            for r in rows
        ]
    }


@app.post("/v1/demo/clock/advance")
def advance_demo_clock(
    req: DemoClockAdvanceRequest,
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    cfg = load_settings()
    if not cfg.demo_mode or not actor.tenant.is_demo:
        raise api_error(status.HTTP_403_FORBIDDEN, "clock_disabled", "Time simulation is only available in a demo workspace.")
    require_roles(actor, {"admin"}, "advance the demo time simulator")

    begin_sqlite_write(db)
    db.refresh(actor.tenant)
    actor.tenant.demo_clock_offset_hours = float(actor.tenant.demo_clock_offset_hours) + float(req.advance_hours)
    new_now = get_tenant_now(actor.tenant)
    sweep_res = run_sla_sweep(db, tenant=actor.tenant, correlation_id=actor.correlation_id, now_override=new_now)

    record_audit(
        db,
        tenant_id=actor.tenant_id,
        actor_membership_id=actor.membership_id,
        actor_name=actor.membership.full_name,
        action="demo_clock_advanced",
        entity_type="tenant",
        entity_id=actor.tenant_id,
        revision=None,
        change={"advance_hours": req.advance_hours, "new_business_time": new_now.isoformat(), "sweep": sweep_res},
        correlation_id=actor.correlation_id,
    )
    db.commit()
    return {
        "business_time": new_now.isoformat(),
        "total_offset_hours": actor.tenant.demo_clock_offset_hours,
        "sweep": sweep_res,
    }


@app.post("/v1/sla/sweep")
def manual_sla_sweep(
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    require_roles(actor, {"admin", "manager", "operations"}, "run follow-up check")
    begin_sqlite_write(db)
    res = run_sla_sweep(db, tenant=actor.tenant, correlation_id=actor.correlation_id)
    db.commit()
    return res


@app.post("/v1/demo/reset")
def reset_demo_workspace(
    actor: ActorContext = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    cfg = load_settings()
    if not cfg.demo_mode or not actor.tenant.is_demo or actor.tenant_id != TENANT_DEMO_ID:
        raise api_error(status.HTTP_403_FORBIDDEN, "demo_disabled", "Reset is only available in demo mode.")
    require_roles(actor, {"admin", "manager"}, "reset the demo workspace")

    begin_sqlite_write(db)
    reset_seeded_demo_tenant(db)
    db.commit()
    return {"reset": True, "message": "Demo workspace restored to its starting state."}
