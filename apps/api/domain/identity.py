"""Identity resolution, RapidFuzz organization matching, and duplicate inquiry detection."""

from __future__ import annotations

import re
from typing import Any

from rapidfuzz import fuzz
from sqlalchemy import select
from sqlalchemy.orm import Session

from apps.api.models import Contact, Lead, Opportunity, Organization


def normalize_email(email: str | None) -> str | None:
    if not email:
        return None
    cleaned = email.strip().lower()
    return cleaned if "@" in cleaned else None


def normalize_phone(phone: str | None) -> str | None:
    if not phone:
        return None
    digits = re.sub(r"\D+", "", phone)
    return digits[-10:] if len(digits) >= 10 else (digits or None)


def extract_email_domain(email: str | None) -> str | None:
    norm = normalize_email(email)
    if not norm or "@" not in norm:
        return None
    domain = norm.split("@", 1)[1]
    if domain in {"gmail.com", "yahoo.com", "outlook.com", "hotmail.com"}:
        return None
    return domain


def find_candidate_matches(
    db: Session,
    *,
    tenant_id: str,
    lead: Lead,
) -> dict[str, Any]:
    """Identify matching organizations, contacts, and potential duplicate inquiries in the same tenant."""
    org_candidates: list[dict[str, Any]] = []
    dup_lead_candidates: list[dict[str, Any]] = []

    raw_name = (lead.raw_organization_name or "").strip()
    raw_city = (lead.raw_city or "").strip().lower()
    norm_email = normalize_email(lead.raw_email)
    norm_phone = normalize_phone(lead.raw_phone)
    email_domain = extract_email_domain(lead.raw_email)

    # 1. Exact contact lookup by normalized email/phone
    matched_contact: Contact | None = None
    if norm_email:
        matched_contact = db.execute(
            select(Contact).where(Contact.tenant_id == tenant_id, Contact.normalized_email == norm_email)
        ).scalars().first()
    if matched_contact is None and norm_phone:
        matched_contact = db.execute(
            select(Contact).where(Contact.tenant_id == tenant_id, Contact.normalized_phone == norm_phone)
        ).scalars().first()

    # 2. Organization blocking by tenant + city (fallback all tenant orgs if city missing)
    orgs = db.execute(select(Organization).where(Organization.tenant_id == tenant_id)).scalars().all()
    for org in orgs:
        city_match = (not raw_city) or (org.city.strip().lower() == raw_city)
        domain_match = bool(email_domain and org.domain and org.domain.lower() == email_domain)
        if not city_match and not domain_match:
            continue

        names_to_check = [org.canonical_name] + list(org.aliases or [])
        best_sim = 0.0
        if raw_name:
            best_sim = max(fuzz.token_sort_ratio(raw_name.lower(), n.lower()) for n in names_to_check)

        if domain_match and best_sim < 95.0:
            best_sim = max(best_sim, 92.0)

        if best_sim >= 68.0 or (matched_contact and matched_contact.organization_id == org.id):
            reason_parts = []
            if domain_match:
                reason_parts.append(f"matching domain ({org.domain})")
            if best_sim >= 95.0:
                reason_parts.append("exact hospital/org name match")
            elif best_sim >= 68.0:
                reason_parts.append(f"{best_sim:.0f}% similar name in {org.city}")
            if matched_contact and matched_contact.organization_id == org.id:
                reason_parts.append("known contact at this organization")

            org_candidates.append(
                {
                    "organization_id": org.id,
                    "canonical_name": org.canonical_name,
                    "city": org.city,
                    "territory": org.territory,
                    "org_type": org.org_type,
                    "similarity": round(best_sim, 1),
                    "domain_match": domain_match,
                    "reason": "; ".join(reason_parts) or "city match",
                }
            )

    org_candidates.sort(key=lambda item: (item["domain_match"], item["similarity"]), reverse=True)

    # 3. Compare with open/canonical leads in the same tenant to find duplicate inquiries
    # IMPORTANT: Different departments at the SAME hospital are kept SEPARATE!
    target_org_ids = {lead.organization_id} if lead.organization_id else {c["organization_id"] for c in org_candidates[:2]}
    if target_org_ids:
        existing_leads = db.execute(
            select(Lead).where(
                Lead.tenant_id == tenant_id,
                Lead.id != lead.id,
                Lead.status != "duplicate",
            )
        ).scalars().all()

        for cand in existing_leads:
            same_org = (cand.organization_id in target_org_ids) or (
                cand.raw_organization_name
                and raw_name
                and fuzz.token_sort_ratio(cand.raw_organization_name.lower(), raw_name.lower()) >= 85.0
            )
            if not same_org:
                continue

            same_ext = bool(lead.external_id and cand.external_id and lead.external_id == cand.external_id)
            dept_a = (lead.department or "").strip().lower()
            dept_b = (cand.department or "").strip().lower()
            same_dept = bool(dept_a and dept_b and dept_a == dept_b)
            different_dept = bool(dept_a and dept_b and dept_a != dept_b)
            same_product = bool(
                lead.product and cand.product and lead.product.strip().lower() == cand.product.strip().lower()
            )

            if different_dept and not same_ext:
                # Explicitly surface that this is a SEPARATE department inquiry, not a duplicate!
                continue

            if same_ext or (same_dept and same_product) or (same_product and (not dept_a or not dept_b)):
                reason = (
                    f"Matching event/request ID ({lead.external_id})"
                    if same_ext
                    else f"Same organization, department ({cand.department or 'unspecified'}), and product ({cand.product})"
                )
                dup_lead_candidates.append(
                    {
                        "lead_id": cand.id,
                        "source": cand.source,
                        "external_id": cand.external_id,
                        "department": cand.department,
                        "product": cand.product,
                        "status": cand.status,
                        "reason": reason,
                        "auto_link_recommended": same_ext,
                    }
                )

    # Also summarize any existing open opportunities at the matched organization (for multi-department visibility)
    existing_opps = []
    if target_org_ids:
        opps = db.execute(
            select(Opportunity).where(
                Opportunity.tenant_id == tenant_id,
                Opportunity.organization_id.in_(list(target_org_ids)),
                Opportunity.stage.notin_(["won", "lost"]),
            )
        ).scalars().all()
        existing_opps = [
            {
                "opportunity_id": o.id,
                "department": o.department,
                "product": o.product,
                "stage": o.stage,
                "same_department": bool(
                    lead.department and o.department and lead.department.strip().lower() == o.department.strip().lower()
                ),
            }
            for o in opps
        ]

    return {
        "matched_contact_id": matched_contact.id if matched_contact else None,
        "matched_contact_name": matched_contact.full_name if matched_contact else None,
        "organization_candidates": org_candidates,
        "duplicate_lead_candidates": dup_lead_candidates,
        "existing_open_opportunities": existing_opps,
    }
