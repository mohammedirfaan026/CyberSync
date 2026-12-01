"""Shared domain commands for lead intake, CSV import, resolution, qualification, and extraction jobs."""

from __future__ import annotations

import csv
import io
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ml.predictor import build_qualification_features, predict_conversion_60d
from apps.api.domain.audit import get_tenant_now, record_audit
from apps.api.domain.extraction import extract_structured_evidence, read_private_upload
from apps.api.domain.identity import find_candidate_matches, normalize_email, normalize_phone
from apps.api.domain.routing import commit_routing_run, create_routing_preview
from apps.api.domain.scoring import (
    KNOWN_PRODUCTS,
    compute_confidence_score,
    compute_priority_score,
    decide_qualification_status,
)
from apps.api.models import (
    Activity,
    Contact,
    Job,
    Lead,
    LeadEvidence,
    Membership,
    Opportunity,
    Organization,
    Tenant,
)
from apps.api.config import load_settings


def _clean_str(val: Any) -> str | None:
    if val is None:
        return None
    s = str(val).strip()
    return s if s else None


def _parse_float(val: Any) -> float | None:
    if val is None or str(val).strip() == "":
        return None
    try:
        num = float(str(val).replace(",", "").strip())
        return num if num >= 0 else None
    except ValueError:
        return None


def _parse_bool(val: Any) -> bool:
    if isinstance(val, bool):
        return val
    return str(val).strip().lower() in {"true", "1", "yes", "granted"}


def _infer_therapy_area(product: str | None, therapy_area: str | None) -> str | None:
    if therapy_area:
        return therapy_area
    if product and product in KNOWN_PRODUCTS:
        return KNOWN_PRODUCTS[product]
    return None


def _resolve_field_evidence_and_scores(db: Session, tenant: Tenant, lead: Lead) -> None:
    """Refresh candidate matches, priority score, confidence score, and initial review/ready status."""
    matches = find_candidate_matches(db, tenant_id=tenant.id, lead=lead)
    lead.candidate_matches_json = matches["organization_candidates"]

    # Auto-bind exact contact if found and none attached yet
    if not lead.contact_id and matches["matched_contact_id"]:
        lead.contact_id = matches["matched_contact_id"]
    if not lead.organization_id:
        top_orgs = matches["organization_candidates"]
        if top_orgs and (top_orgs[0]["similarity"] >= 95.0 or top_orgs[0]["domain_match"]):
            lead.organization_id = top_orgs[0]["organization_id"]
            if not lead.territory:
                lead.territory = top_orgs[0]["territory"]
            if not lead.segment:
                lead.segment = top_orgs[0]["org_type"]

    # Build evidence verification states per field
    ev_rows = (
        db.execute(
            select(LeadEvidence)
            .where(LeadEvidence.tenant_id == tenant.id, LeadEvidence.lead_id == lead.id)
            .order_by(LeadEvidence.version.asc(), LeadEvidence.created_at.asc())
        )
        .scalars()
        .all()
    )
    field_state: dict[str, str] = {}
    field_source: dict[str, str] = {}
    has_conflicts = False
    for ev in ev_rows:
        field_state[ev.field_name] = ev.verification_state
        field_source[ev.field_name] = ev.page_row_span or ev.extraction_method
        if ev.verification_state == "conflicting":
            has_conflicts = True

    # Direct resolved fields count as verified when present on lead
    has_org_or_contact = bool(lead.organization_id or lead.contact_id or lead.raw_organization_name or lead.raw_contact_name)
    conf_states = {
        "organization_or_contact": "verified"
        if (lead.organization_id or lead.contact_id)
        else field_state.get("organization_name", "extracted" if (lead.raw_organization_name or lead.raw_contact_name) else "missing"),
        "segment": field_state.get("segment", "verified" if lead.segment else "missing"),
        "product": field_state.get("product", "verified" if lead.product else "missing"),
        "territory": field_state.get("territory", "verified" if lead.territory else "missing"),
        "intent": field_state.get("intent", "verified" if lead.intent else "missing"),
        "contact_channel": "verified" if (lead.raw_email or lead.raw_phone or lead.contact_id) else "missing",
    }
    conf_res = compute_confidence_score(policy=tenant.policy_json, field_states=conf_states)

    # Check active territory coverage
    reps = db.execute(
        select(Membership).where(
            Membership.tenant_id == tenant.id,
            Membership.role == "rep",
            Membership.availability == "available",
        )
    ).scalars().all()
    has_cov = bool(lead.territory and any(lead.territory in (r.territory_set or []) for r in reps))

    prior_count: int | None = None
    if lead.organization_id:
        prior_count = len(
            db.execute(
                select(Activity)
                .join(Opportunity, Activity.opportunity_id == Opportunity.id)
                .where(
                    Opportunity.tenant_id == tenant.id,
                    Opportunity.organization_id == lead.organization_id,
                    Activity.is_completed_interaction.is_(True),
                )
            )
            .scalars()
            .all()
        )

    prio_res = compute_priority_score(
        policy=tenant.policy_json,
        segment=lead.segment,
        intent=lead.intent,
        product=lead.product,
        therapy_area=lead.therapy_area,
        estimated_value=lead.estimated_value,
        source=lead.source,
        urgency=lead.urgency,
        has_territory_coverage=has_cov,
        prior_interactions_count=prior_count,
        evidence_sources=field_source,
    )

    lead.priority_score = prio_res["score"]
    lead.priority_band = prio_res["band"]
    lead.confidence_score = conf_res["score"]
    lead.score_breakdown_json = prio_res
    lead.confidence_breakdown_json = conf_res
    lead.policy_version = tenant.policy_version

    # Determine status if still in intake/review/ready
    if lead.status in {"received", "review", "ready"}:
        needs_review = (
            has_conflicts
            or not has_org_or_contact
            or not lead.organization_id and bool(matches["organization_candidates"])
            or bool(matches["duplicate_lead_candidates"])
            or not lead.product
            or not lead.territory
            or not lead.segment
            or conf_res["score"] < float(tenant.policy_json.get("thresholds", {}).get("auto_qualify_confidence", 70))
        )
        lead.status = "review" if needs_review else "ready"


def create_lead_with_evidence(
    db: Session,
    *,
    tenant: Tenant,
    payload: dict[str, Any],
    source: str,
    actor_membership_id: str | None,
    actor_name: str,
    correlation_id: str,
    source_object_ref: str | None = None,
    row_index: int | None = None,
    checksum: str | None = None,
    extraction_method: str = "direct",
) -> tuple[Lead, str]:
    """Create a lead (or return replay duplicate if source + external_id already exists)."""
    now = get_tenant_now(tenant)
    external_id = _clean_str(payload.get("external_id"))

    # Exact replay idempotency by (tenant_id, source, external_id)
    if external_id:
        existing = db.execute(
            select(Lead).where(
                Lead.tenant_id == tenant.id,
                Lead.source == source,
                Lead.external_id == external_id,
                Lead.status != "duplicate",
            )
        ).scalar_one_or_none()
        if existing is not None:
            # Record repeat submission as linked evidence + duplicate record without duplicating opportunity
            dup_lead = Lead(
                tenant_id=tenant.id,
                source=source,
                external_id=None,  # partial unique constraint covers non-null external_id on canonical
                origin_time=now,
                organization_id=existing.organization_id,
                contact_id=existing.contact_id,
                raw_organization_name=_clean_str(payload.get("organization_name")) or existing.raw_organization_name,
                raw_contact_name=_clean_str(payload.get("contact_name")) or existing.raw_contact_name,
                raw_email=_clean_str(payload.get("email")),
                raw_phone=_clean_str(payload.get("phone")),
                raw_city=_clean_str(payload.get("city")),
                department=_clean_str(payload.get("department")) or existing.department,
                product=_clean_str(payload.get("product")) or existing.product,
                therapy_area=_infer_therapy_area(_clean_str(payload.get("product")), _clean_str(payload.get("therapy_area"))) or existing.therapy_area,
                segment=_clean_str(payload.get("segment")) or existing.segment,
                territory=_clean_str(payload.get("territory")) or existing.territory,
                intent=_clean_str(payload.get("intent")) or existing.intent,
                urgency=_clean_str(payload.get("urgency")) or existing.urgency,
                estimated_value=_parse_float(payload.get("estimated_value")),
                currency=(_clean_str(payload.get("currency")) or "INR").upper()[:3],
                notes=_clean_str(payload.get("notes")),
                status="duplicate",
                canonical_lead_id=existing.id,
                created_by_membership_id=actor_membership_id,
                created_at=now,
                updated_at=now,
            )
            db.add(dup_lead)
            db.flush()

            ev = LeadEvidence(
                tenant_id=tenant.id,
                lead_id=existing.id,
                source_object_ref=source_object_ref,
                row_index=row_index,
                checksum=checksum,
                field_name="repeat_inquiry",
                observed_text=f"Repeated inquiry ({source} / {external_id}) linked to canonical inquiry.",
                page_row_span=f"Row {row_index}" if row_index else "Direct replay",
                normalized_value=external_id,
                extraction_method=extraction_method,
                verification_state="verified",
                confidence_weight=1.0,
                created_by=actor_name,
            )
            db.add(ev)
            record_audit(
                db,
                tenant_id=tenant.id,
                actor_membership_id=actor_membership_id,
                actor_name=actor_name,
                action="duplicate_inquiry_linked",
                entity_type="lead",
                entity_id=existing.id,
                revision=existing.version,
                change={"duplicate_lead_id": dup_lead.id, "external_id": external_id, "source": source},
                correlation_id=correlation_id,
            )
            return existing, "duplicate"

    raw_org_name = _clean_str(payload.get("organization_name"))
    raw_contact_name = _clean_str(payload.get("contact_name"))
    raw_email = _clean_str(payload.get("email"))
    raw_phone = _clean_str(payload.get("phone"))
    raw_city = _clean_str(payload.get("city"))
    product = _clean_str(payload.get("product"))
    therapy_area = _infer_therapy_area(product, _clean_str(payload.get("therapy_area")))
    segment = _clean_str(payload.get("segment"))
    if segment:
        segment = segment.lower()
    territory = _clean_str(payload.get("territory"))
    if territory:
        territory = territory.upper()

    lead = Lead(
        tenant_id=tenant.id,
        source=source,
        external_id=external_id,
        origin_time=now,
        raw_organization_name=raw_org_name,
        raw_contact_name=raw_contact_name,
        raw_email=raw_email,
        raw_phone=raw_phone,
        raw_city=raw_city,
        department=_clean_str(payload.get("department")),
        product=product,
        therapy_area=therapy_area,
        specialty=_clean_str(payload.get("specialty")),
        segment=segment,
        territory=territory,
        intent=_clean_str(payload.get("intent")),
        urgency=_clean_str(payload.get("urgency")),
        estimated_value=_parse_float(payload.get("estimated_value")),
        currency=(_clean_str(payload.get("currency")) or "INR").upper()[:3],
        notes=_clean_str(payload.get("notes")),
        status="received",
        created_by_membership_id=actor_membership_id,
        created_at=now,
        updated_at=now,
    )
    db.add(lead)
    db.flush()

    # Attach Contact if email/phone matches or create verified contact if consent provided
    norm_email = normalize_email(raw_email)
    norm_phone = normalize_phone(raw_phone)
    if norm_email or norm_phone:
        existing_contact = None
        if norm_email:
            existing_contact = db.execute(
                select(Contact).where(Contact.tenant_id == tenant.id, Contact.normalized_email == norm_email)
            ).scalars().first()
        if existing_contact is None and norm_phone:
            existing_contact = db.execute(
                select(Contact).where(Contact.tenant_id == tenant.id, Contact.normalized_phone == norm_phone)
            ).scalars().first()
        if existing_contact is not None:
            lead.contact_id = existing_contact.id
            if existing_contact.organization_id:
                lead.organization_id = existing_contact.organization_id
        elif raw_contact_name:
            # Create a provisional contact storing explicit channel consent
            consent_email = _parse_bool(payload.get("consent_email"))
            consent_phone = _parse_bool(payload.get("consent_phone"))
            new_c = Contact(
                tenant_id=tenant.id,
                full_name=raw_contact_name,
                specialty=lead.specialty,
                email=raw_email,
                phone=raw_phone,
                normalized_email=norm_email,
                normalized_phone=norm_phone,
                consent_json={
                    "email": consent_email,
                    "phone": consent_phone,
                    "source": source,
                    "captured_at": now.isoformat(),
                },
            )
            db.add(new_c)
            db.flush()
            lead.contact_id = new_c.id

    # Store per-field evidence
    evidence_fields = [
        ("organization_name", raw_org_name),
        ("contact_name", raw_contact_name),
        ("department", lead.department),
        ("specialty", lead.specialty),
        ("product", lead.product),
        ("therapy_area", lead.therapy_area),
        ("segment", lead.segment),
        ("territory", lead.territory),
        ("intent", lead.intent),
        ("urgency", lead.urgency),
        ("estimated_value", str(lead.estimated_value) if lead.estimated_value is not None else None),
    ]
    for f_name, val in evidence_fields:
        if val:
            db.add(
                LeadEvidence(
                    tenant_id=tenant.id,
                    lead_id=lead.id,
                    source_object_ref=source_object_ref,
                    row_index=row_index,
                    checksum=checksum,
                    field_name=f_name,
                    observed_text=val,
                    page_row_span=f"Row {row_index}" if row_index else f"Source: {source}",
                    normalized_value=val,
                    extraction_method=extraction_method,
                    verification_state="verified" if extraction_method == "direct" else "extracted",
                    confidence_weight=1.0 if extraction_method == "direct" else 0.7,
                    created_by=actor_name,
                )
            )
    db.flush()

    _resolve_field_evidence_and_scores(db, tenant, lead)
    # Attach newly created contact to resolved org if applicable
    if lead.contact_id and lead.organization_id:
        c_obj = db.execute(select(Contact).where(Contact.id == lead.contact_id)).scalar_one_or_none()
        if c_obj and not c_obj.organization_id:
            c_obj.organization_id = lead.organization_id

    record_audit(
        db,
        tenant_id=tenant.id,
        actor_membership_id=actor_membership_id,
        actor_name=actor_name,
        action="lead_captured",
        entity_type="lead",
        entity_id=lead.id,
        revision=lead.version,
        change={"source": source, "external_id": external_id, "status": lead.status},
        correlation_id=correlation_id,
    )
    return lead, "accepted" if lead.status != "review" else "pending_review"


def process_csv_import(
    db: Session,
    *,
    tenant: Tenant,
    csv_text: str,
    default_source: str,
    actor_membership_id: str | None,
    actor_name: str,
    correlation_id: str,
) -> dict[str, Any]:
    """Import source-tagged CSV rows with exact per-row outcome reconciliation."""
    reader = csv.DictReader(io.StringIO(csv_text))
    row_outcomes: list[dict[str, Any]] = []
    counts = {"accepted": 0, "pending_review": 0, "duplicate": 0, "rejected": 0}

    for idx, row in enumerate(reader, start=1):
        clean_row = {k.strip(): v for k, v in row.items() if k}
        src = _clean_str(clean_row.get("source")) or default_source
        org_name = _clean_str(clean_row.get("organization_name"))
        contact_name = _clean_str(clean_row.get("contact_name"))
        product = _clean_str(clean_row.get("product"))

        # Validate minimum identifiable fields for CSV row
        if not org_name and not contact_name:
            counts["rejected"] += 1
            row_outcomes.append(
                {
                    "row_index": idx,
                    "outcome": "rejected",
                    "reason": "Missing both organization_name and contact_name.",
                    "lead_id": None,
                }
            )
            continue

        if not product and not _clean_str(clean_row.get("notes")):
            counts["rejected"] += 1
            row_outcomes.append(
                {
                    "row_index": idx,
                    "outcome": "rejected",
                    "reason": "Missing product interest or inquiry details.",
                    "lead_id": None,
                }
            )
            continue

        lead, outcome = create_lead_with_evidence(
            db,
            tenant=tenant,
            payload=clean_row,
            source=src,
            actor_membership_id=actor_membership_id,
            actor_name=actor_name,
            correlation_id=correlation_id,
            row_index=idx,
            extraction_method="csv_import",
        )
        counts[outcome] += 1
        reason = (
            "Matched existing inquiry by source + reference ID."
            if outcome == "duplicate"
            else ("Saved; needs quick operations check." if outcome == "pending_review" else "Imported cleanly.")
        )
        row_outcomes.append(
            {
                "row_index": idx,
                "outcome": outcome,
                "lead_id": lead.id,
                "organization_name": lead.raw_organization_name,
                "department": lead.department,
                "reason": reason,
            }
        )

    return {"counts": counts, "total_rows": sum(counts.values()), "rows": row_outcomes}


def process_extraction_job(db: Session, job: Job, settings=None) -> dict[str, Any]:
    """Execute a queued attachment extraction or CSV import job cleanly."""
    cfg = settings or load_settings()
    tenant = db.execute(select(Tenant).where(Tenant.id == job.tenant_id)).scalar_one()
    refs = job.input_refs_json or {}

    if job.job_type == "extract_attachment":
        raw_bytes = read_private_upload(cfg.storage_dir, tenant.id, refs["object_ref"])
        extracted = extract_structured_evidence(
            raw_bytes,
            filename=refs.get("filename", "attachment.txt"),
            mime_type=refs.get("mime_type", ""),
        )
        lead = db.execute(select(Lead).where(Lead.id == refs["lead_id"], Lead.tenant_id == tenant.id)).scalar_one()

        if not extracted["readable"]:
            lead.status = "review"
            lead.notes = "Attachment could not be read automatically. Open source and enter details manually."
            lead.version += 1
            db.flush()
            return {"readable": False, "lead_id": lead.id, "conflicts": extracted["conflicts"]}

        fields = extracted["fields"]
        lead.external_id = lead.external_id or fields.get("external_id")
        lead.raw_organization_name = fields.get("organization_name") or lead.raw_organization_name
        lead.raw_contact_name = fields.get("contact_name") or lead.raw_contact_name
        lead.raw_email = fields.get("email") or lead.raw_email
        lead.raw_phone = fields.get("phone") or lead.raw_phone
        lead.raw_city = fields.get("city") or lead.raw_city
        lead.department = fields.get("department") or lead.department
        lead.specialty = fields.get("specialty") or lead.specialty  # stays None if absent!
        lead.product = fields.get("product") or lead.product
        lead.therapy_area = _infer_therapy_area(lead.product, fields.get("therapy_area")) or lead.therapy_area
        lead.segment = fields.get("segment") or lead.segment
        lead.territory = fields.get("territory") or lead.territory
        lead.intent = fields.get("intent") or lead.intent
        lead.urgency = fields.get("urgency") or lead.urgency
        lead.notes = fields.get("notes") or lead.notes
        if fields.get("estimated_value") is not None:
            lead.estimated_value = _parse_float(fields["estimated_value"])

        # Clear old tentative extracted rows for this object_ref and store validated evidence rows
        for item in extracted["evidence_items"]:
            db.add(
                LeadEvidence(
                    tenant_id=tenant.id,
                    lead_id=lead.id,
                    source_object_ref=refs["object_ref"],
                    checksum=refs.get("checksum"),
                    field_name=item["field_name"],
                    observed_text=item["observed_text"],
                    page_row_span=item["page_row_span"],
                    normalized_value=item["normalized_value"],
                    extraction_method=item["extraction_method"],
                    confidence_weight=item["confidence_weight"],
                    verification_state=item["verification_state"],
                    created_by="Extraction Worker",
                )
            )
        db.flush()
        _resolve_field_evidence_and_scores(db, tenant, lead)
        lead.version += 1
        db.flush()
        return {
            "readable": True,
            "lead_id": lead.id,
            "extracted_fields": fields,
            "unknown_fields": extracted["unknown_fields"],
            "conflicts": extracted["conflicts"],
        }

    if job.job_type == "csv_import":
        res = process_csv_import(
            db,
            tenant=tenant,
            csv_text=refs["csv_text"],
            default_source=refs.get("default_source", "crm_import"),
            actor_membership_id=refs.get("actor_membership_id"),
            actor_name=refs.get("actor_name", "CSV Importer"),
            correlation_id=refs.get("correlation_id", job.id),
        )
        return res

    raise ValueError(f"Unsupported job type: {job.job_type}")


def resolve_lead_command(
    db: Session,
    *,
    tenant: Tenant,
    lead: Lead,
    expected_version: int,
    field_corrections: dict[str, Any],
    organization_id: str | None,
    create_new_organization: bool,
    duplicate_action: str | None,  # 'link_duplicate' | 'keep_separate' | 'defer' | None
    canonical_lead_id: str | None,
    reason: str,
    actor_membership_id: str,
    actor_name: str,
    correlation_id: str,
) -> Lead:
    """Apply explicit field corrections, organization linking, or duplicate resolution preserving audit & raw evidence."""
    if lead.version != expected_version:
        raise ValueError("CONFLICT: This inquiry was updated by another team member. Refresh and try again.")

    if duplicate_action == "defer" and db.scalar(select(Opportunity.id).where(
        Opportunity.tenant_id == tenant.id,
        Opportunity.originating_lead_id == lead.id,
        Opportunity.stage.notin_(["won", "lost"]),
    )):
        raise ValueError("CONFLICT: This inquiry already has an open opportunity. Update the opportunity or use the reopen workflow instead.")

    now = get_tenant_now(tenant)
    editable_fields = {
        "raw_organization_name",
        "raw_contact_name",
        "raw_city",
        "department",
        "specialty",
        "product",
        "therapy_area",
        "segment",
        "territory",
        "intent",
        "urgency",
        "estimated_value",
        "notes",
    }

    for k, v in field_corrections.items():
        if k not in editable_fields:
            continue
        clean_v = _parse_float(v) if k == "estimated_value" else _clean_str(v)
        setattr(lead, k, clean_v)
        if k == "product" and clean_v and clean_v in KNOWN_PRODUCTS:
            lead.therapy_area = KNOWN_PRODUCTS[clean_v]

        # Append corrected evidence version rather than overwriting raw evidence
        prev_vers = (
            db.execute(
                select(LeadEvidence.version)
                .where(LeadEvidence.lead_id == lead.id, LeadEvidence.field_name == k)
                .order_by(LeadEvidence.version.desc())
            )
            .scalars()
            .first()
            or 0
        )
        db.add(
            LeadEvidence(
                tenant_id=tenant.id,
                lead_id=lead.id,
                field_name=k,
                observed_text=f"Corrected manually by {actor_name}: {clean_v}",
                page_row_span="Manual review correction",
                normalized_value=str(clean_v) if clean_v is not None else None,
                extraction_method="manual_correction",
                confidence_weight=1.0 if clean_v is not None else 0.0,
                verification_state="verified" if clean_v is not None else "missing",
                version=prev_vers + 1,
                created_by=actor_name,
                reason=reason,
            )
        )

    if organization_id:
        org = db.execute(
            select(Organization).where(Organization.tenant_id == tenant.id, Organization.id == organization_id)
        ).scalar_one_or_none()
        if org is None:
            raise ValueError("NOT_FOUND: Selected organization does not exist in this workspace.")
        lead.organization_id = org.id
        lead.territory = lead.territory or org.territory
        lead.segment = lead.segment or org.org_type
        if lead.contact_id:
            c = db.execute(select(Contact).where(Contact.id == lead.contact_id)).scalar_one_or_none()
            if c and not c.organization_id:
                c.organization_id = org.id
    elif create_new_organization and lead.raw_organization_name:
        new_org = Organization(
            tenant_id=tenant.id,
            canonical_name=lead.raw_organization_name,
            aliases=[],
            org_type=(lead.segment or "hospital") if lead.segment in {"hospital", "clinic", "laboratory", "pharmacy", "distributor", "research", "hcp"} else "hospital",
            city=lead.raw_city or "Bengaluru",
            territory=lead.territory or "BLR-CENTRAL",
        )
        db.add(new_org)
        db.flush()
        lead.organization_id = new_org.id

    if duplicate_action == "link_duplicate" and canonical_lead_id:
        canon = db.execute(
            select(Lead).where(Lead.tenant_id == tenant.id, Lead.id == canonical_lead_id)
        ).scalar_one_or_none()
        if canon is None:
            raise ValueError("NOT_FOUND: Canonical inquiry not found.")
        if canon.id == lead.id or canon.status == "duplicate":
            raise ValueError("Choose a separate, canonical inquiry for the duplicate link.")
        if lead.status in {"qualified", "duplicate"} or db.scalar(select(Opportunity.id).where(
            Opportunity.tenant_id == tenant.id,
            Opportunity.originating_lead_id == lead.id,
        )):
            raise ValueError("CONFLICT: An inquiry with an existing commercial decision cannot be merged here.")
        lead.status = "duplicate"
        lead.canonical_lead_id = canon.id
        db.add(
            LeadEvidence(
                tenant_id=tenant.id,
                lead_id=canon.id,
                field_name="linked_duplicate_inquiry",
                observed_text=f"Linked duplicate from {lead.source} ({lead.raw_organization_name or ''})",
                page_row_span="Operations merge",
                normalized_value=lead.id,
                extraction_method="manual_merge",
                verification_state="verified",
                confidence_weight=1.0,
                created_by=actor_name,
                reason=reason,
            )
        )
    elif duplicate_action == "keep_separate":
        lead.status = "ready"
    elif duplicate_action == "defer":
        lead.status = "review"
    else:
        _resolve_field_evidence_and_scores(db, tenant, lead)

    lead.version += 1
    lead.updated_at = now

    record_audit(
        db,
        tenant_id=tenant.id,
        actor_membership_id=actor_membership_id,
        actor_name=actor_name,
        action="lead_resolved",
        entity_type="lead",
        entity_id=lead.id,
        revision=lead.version,
        change={
            "corrections": list(field_corrections.keys()),
            "organization_id": lead.organization_id,
            "duplicate_action": duplicate_action,
            "reason": reason,
            "status": lead.status,
        },
        correlation_id=correlation_id,
    )
    db.flush()
    return lead


def qualify_lead_command(
    db: Session,
    *,
    tenant: Tenant,
    lead: Lead,
    expected_version: int,
    override_decision: str | None,
    override_reason: str | None,
    actor_membership_id: str,
    actor_name: str,
    correlation_id: str,
) -> dict[str, Any]:
    """Score, check qualification gates, generate 60-day prediction, and open Opportunity atomically."""
    if lead.version != expected_version:
        raise ValueError("CONFLICT: Lead was updated concurrently. Refresh before qualifying.")
    if lead.status == "duplicate":
        raise ValueError("VALIDATION: Duplicate inquiries cannot be qualified separately; open the main inquiry.")

    _resolve_field_evidence_and_scores(db, tenant, lead)
    has_resolved_identity = bool(lead.organization_id or lead.contact_id)
    has_required_fields = bool(lead.segment and lead.product and lead.territory)
    has_conflicts = any(
        ev.verification_state == "conflicting"
        for ev in db.execute(select(LeadEvidence).where(LeadEvidence.lead_id == lead.id)).scalars().all()
    )

    if override_decision and not override_reason:
        raise ValueError("VALIDATION: A brief reason is required whenever you override the automatic qualification decision.")

    decision, explanation = decide_qualification_status(
        policy=tenant.policy_json,
        priority_score=float(lead.priority_score or 0.0),
        confidence_score=float(lead.confidence_score or 0.0),
        has_resolved_identity=has_resolved_identity,
        has_required_fields=has_required_fields,
        has_conflicts=has_conflicts,
        override_decision=override_decision,
    )

    # Check if an opportunity already exists for this canonical lead
    existing_opp = db.execute(
        select(Opportunity).where(Opportunity.tenant_id == tenant.id, Opportunity.originating_lead_id == lead.id)
    ).scalar_one_or_none()
    if existing_opp is not None:
        return {
            "lead_id": lead.id,
            "status": lead.status,
            "priority_score": lead.priority_score,
            "priority_band": lead.priority_band,
            "confidence_score": lead.confidence_score,
            "explanation": "Already qualified.",
            "opportunity_id": existing_opp.id,
            "prediction": existing_opp.prediction_json,
            "auto_assigned": None,
        }

    now = get_tenant_now(tenant)
    lead.status = decision
    lead.version += 1
    lead.updated_at = now

    created_opp: Opportunity | None = None
    prediction_result: dict[str, Any] | None = None
    auto_assigned = None

    if decision == "qualified":
        if not lead.organization_id and not lead.contact_id:
            raise ValueError("VALIDATION: Match or create a hospital/contact record before qualifying.")
        therapy = lead.therapy_area or _infer_therapy_area(lead.product, None)
        if not has_required_fields or not therapy:
            raise ValueError("VALIDATION: Confirm the product, therapeutic area, customer segment and territory before qualifying.")

        # Compute offline 60-day prediction using strictly qualification-time features
        reps = db.execute(
            select(Membership).where(
                Membership.tenant_id == tenant.id,
                Membership.role == "rep",
                Membership.availability == "available",
            )
        ).scalars().all()
        has_cov = bool(lead.territory and any(lead.territory in (r.territory_set or []) for r in reps))
        prior_count = 0
        if lead.organization_id:
            prior_count = db.scalar(
                select(func.count(Activity.id))
                .join(Opportunity, Activity.opportunity_id == Opportunity.id)
                .where(
                    Opportunity.tenant_id == tenant.id,
                    Opportunity.organization_id == lead.organization_id,
                    Activity.tenant_id == tenant.id,
                    Activity.is_completed_interaction.is_(True),
                    Activity.kind.in_(["call", "meeting", "email"]),
                    Activity.occurred_at <= now,
                    Activity.created_at <= now,
                )
            ) or 0
        est_lakhs = float(lead.estimated_value) / 100000.0 if lead.estimated_value and lead.currency == "INR" else None
        feats = build_qualification_features(
            segment=lead.segment,
            source=lead.source,
            intent=lead.intent,
            urgency=lead.urgency,
            territory=lead.territory,
            prior_interactions_count=prior_count,
            has_territory_coverage=has_cov,
            evidence_completeness=float(lead.confidence_score or 0.0) / 100.0,
            estimated_value_lakhs=est_lakhs,
        )
        if tenant.is_demo:
            prediction_result = predict_conversion_60d(feats, prediction_time=now, artifact_path=load_settings().model_path)
        else:
            prediction_result = {
                "available": False, "probability": None, "horizon_days": 60,
                "predicted_at": now.isoformat(), "model_version": None,
                "synthetic_label": "Estimate unavailable",
                "reason": "No model evaluated on verified operational outcomes is deployed.",
            }

        created_opp = Opportunity(
            tenant_id=tenant.id,
            originating_lead_id=lead.id,
            organization_id=lead.organization_id,
            contact_id=lead.contact_id,
            department=lead.department,
            product=lead.product,
            therapy_area=therapy,
            segment=lead.segment,
            territory=lead.territory,
            stage="qualified",
            amount=lead.estimated_value,
            currency=lead.currency or "INR",
            priority_score=float(lead.priority_score or 0.0),
            opened_at=now,
            prediction_json=prediction_result,
        )
        db.add(created_opp)
        try:
            db.flush()
        except IntegrityError as exc:
            raise ValueError("CONFLICT: Opportunity already created for this inquiry.") from exc

        db.add(
            Activity(
                tenant_id=tenant.id,
                opportunity_id=created_opp.id,
                actor_membership_id=actor_membership_id,
                kind="stage_change",
                is_completed_interaction=False,
                occurred_at=now,
                note=f"Opportunity opened from {lead.source} inquiry (Score {lead.priority_score}/100). {explanation}",
                metadata_json={"stage": "qualified", "override_reason": override_reason},
            )
        )

        # Optional automatic single-candidate routing under explicit tenant policy
        if tenant.policy_json.get("routing", {}).get("auto_commit_single_candidate"):
            preview = create_routing_preview(
                db,
                tenant=tenant,
                actor_membership_id=actor_membership_id,
                actor_name=actor_name,
                opportunity_ids=[created_opp.id],
                mode="auto",
                correlation_id=correlation_id,
            )
            cands = [c for c in preview.candidates_json.get(created_opp.id, []) if c["eligible"]]
            if len(cands) == 1:
                try:
                    with db.begin_nested():
                        auto_assigned = commit_routing_run(
                            db,
                            tenant=tenant,
                            run=preview,
                            expected_version=preview.version,
                            selected_mode="optimized",
                            actor_membership_id=actor_membership_id,
                            actor_name=actor_name,
                            correlation_id=correlation_id,
                        )
                except ValueError as exc:
                    if not str(exc).startswith("CONFLICT:"):
                        raise
                    preview.status = "stale"

    record_audit(
        db,
        tenant_id=tenant.id,
        actor_membership_id=actor_membership_id,
        actor_name=actor_name,
        action="lead_qualified",
        entity_type="lead",
        entity_id=lead.id,
        revision=lead.version,
        change={
            "decision": decision,
            "priority_score": lead.priority_score,
            "confidence_score": lead.confidence_score,
            "override_reason": override_reason,
            "opportunity_id": created_opp.id if created_opp else None,
        },
        correlation_id=correlation_id,
    )
    db.flush()

    return {
        "lead_id": lead.id,
        "status": lead.status,
        "priority_score": lead.priority_score,
        "priority_band": lead.priority_band,
        "confidence_score": lead.confidence_score,
        "explanation": explanation,
        "opportunity_id": created_opp.id if created_opp else None,
        "prediction": prediction_result,
        "auto_assigned": auto_assigned,
    }
