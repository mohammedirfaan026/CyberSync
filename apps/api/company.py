"""Tenant-scoped company directories and administrative actions."""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from apps.api.auth import ActorContext, api_error, get_current_actor, require_roles
from apps.api.db import begin_sqlite_write, get_db
from apps.api.domain.audit import record_audit
from apps.api.domain.scoring import KNOWN_PRODUCTS, KNOWN_TERRITORIES
from apps.api.models import Assignment, Membership, Organization, Tenant

router = APIRouter(prefix="/v1/company", tags=["Company"])


class OrganizationChange(BaseModel):
    canonical_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=200)]
    city: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=80)]
    org_type: Literal["hospital", "clinic", "laboratory", "pharmacy", "distributor", "research", "hcp"]
    territory: str


class RepresentativeChange(BaseModel):
    capacity: int = Field(ge=0, le=1000)
    availability: Literal["available", "unavailable"]
    territories: list[str] = Field(max_length=20)


class UserRoleChange(BaseModel):
    role: Literal["rep", "operations", "manager", "leadership"]


class PortfolioChange(BaseModel):
    expected_policy_version: int = Field(ge=1)
    published_products: list[str] = Field(max_length=len(KNOWN_PRODUCTS))


def published_products(tenant: Tenant) -> set[str]:
    return set((tenant.policy_json or {}).get("published_products", KNOWN_PRODUCTS)) & KNOWN_PRODUCTS.keys()


def _record(db: Session, actor: ActorContext, action: str, entity: str, key: str, change: dict) -> None:
    record_audit(
        db, tenant_id=actor.tenant_id, actor_membership_id=actor.membership_id, actor_name=actor.membership.full_name,
        action=action, entity_type=entity, entity_id=key, revision=None, change=change, correlation_id=actor.correlation_id,
    )


def _active_count(db: Session, actor: ActorContext, member_id: str) -> int:
    return db.scalar(select(func.count(Assignment.id)).where(
        Assignment.tenant_id == actor.tenant_id,
        Assignment.rep_membership_id == member_id,
        Assignment.ended_at.is_(None),
    )) or 0


def _member_for_update(db: Session, actor: ActorContext, member_id: str) -> Membership:
    begin_sqlite_write(db)
    member = db.scalar(select(Membership).where(
        Membership.tenant_id == actor.tenant_id, Membership.id == member_id,
    ).with_for_update())
    if not member:
        raise api_error(404, "member_not_found", "Workspace user not found.")
    return member


@router.get("/catalog")
def catalog(actor: ActorContext = Depends(get_current_actor)):
    require_roles(actor, {"admin", "manager", "operations", "leadership"}, "view the commercial catalog")
    published = published_products(actor.tenant)
    return {
        "products": [{"name": product, "therapy": therapy, "published": product in published} for product, therapy in sorted(KNOWN_PRODUCTS.items())],
        "territories": sorted(KNOWN_TERRITORIES),
        "policy_version": actor.tenant.policy_version,
    }


@router.put("/catalog/products")
def update_product_portfolio(req: PortfolioChange, actor: ActorContext = Depends(get_current_actor), db: Session = Depends(get_db)):
    require_roles(actor, {"admin", "operations"}, "manage the published product portfolio")
    selected = set(req.published_products)
    if selected - KNOWN_PRODUCTS.keys():
        raise api_error(422, "unknown_product", "Select products from the configured portfolio.")
    begin_sqlite_write(db)
    tenant = db.scalar(select(Tenant).where(Tenant.id == actor.tenant_id).with_for_update().execution_options(populate_existing=True))
    if req.expected_policy_version != tenant.policy_version:
        raise api_error(409, "stale_policy_version", "The portfolio changed elsewhere. Refresh and try again.")
    tenant.policy_json = {**(tenant.policy_json or {}), "published_products": sorted(selected)}
    tenant.policy_version += 1
    _record(db, actor, "public_portfolio_updated", "tenant", tenant.id, {"published_products": sorted(selected)})
    db.commit()
    return {"policy_version": tenant.policy_version}


@router.put("/organizations/{organization_id}")
def update_organization(organization_id: str, req: OrganizationChange, actor: ActorContext = Depends(get_current_actor), db: Session = Depends(get_db)):
    require_roles(actor, {"admin", "operations"}, "edit company organizations")
    if req.territory not in KNOWN_TERRITORIES:
        raise api_error(422, "unknown_territory", "Select a configured territory.")
    begin_sqlite_write(db)
    entry = db.scalar(select(Organization).where(
        Organization.id == organization_id, Organization.tenant_id == actor.tenant_id,
    ).with_for_update())
    if not entry:
        raise api_error(404, "organization_not_found", "Organization not found.")
    changes = req.model_dump()
    before = {field: getattr(entry, field) for field in changes}
    if entry.canonical_name.casefold() != req.canonical_name.casefold() and entry.canonical_name not in entry.aliases:
        entry.aliases = [*entry.aliases, entry.canonical_name]
    for field, value in changes.items():
        setattr(entry, field, value)
    _record(db, actor, "organization_profile_updated", "organization", entry.id, {"before": before, "after": changes})
    db.commit()
    return {"id": entry.id, **changes}


@router.put("/representatives/{member_id}")
def update_representative(member_id: str, req: RepresentativeChange, actor: ActorContext = Depends(get_current_actor), db: Session = Depends(get_db)):
    require_roles(actor, {"manager", "admin"}, "manage representatives")
    if set(req.territories) - KNOWN_TERRITORIES:
        raise api_error(422, "unknown_territory", "Select configured territories.")
    member = _member_for_update(db, actor, member_id)
    if member.role != "rep":
        raise api_error(404, "rep_not_found", "Representative not found.")
    active = _active_count(db, actor, member.id)
    if req.capacity < active:
        raise api_error(409, "capacity_below_workload", f"Capacity cannot be below the {active} active assignments.")
    member.capacity = req.capacity
    member.availability = req.availability
    member.territory_set = list(dict.fromkeys(req.territories))
    _record(db, actor, "representative_profile_updated", "membership", member.id, req.model_dump())
    db.commit()
    return {"id": member.id, "capacity": member.capacity, "availability": member.availability, "territories": member.territory_set}


@router.get("/users")
def list_users(actor: ActorContext = Depends(get_current_actor), db: Session = Depends(get_db)):
    require_roles(actor, {"admin"}, "view workspace users")
    members = db.scalars(select(Membership).where(Membership.tenant_id == actor.tenant_id).order_by(Membership.full_name)).all()
    return {"users": [{"id": m.id, "name": m.full_name, "email": m.email, "role": m.role} for m in members]}


@router.put("/users/{member_id}/role")
def update_user_role(member_id: str, req: UserRoleChange, actor: ActorContext = Depends(get_current_actor), db: Session = Depends(get_db)):
    require_roles(actor, {"admin"}, "manage workspace roles")
    member = _member_for_update(db, actor, member_id)
    if member.role == "admin" or member.id == actor.membership_id:
        raise api_error(403, "admin_role_protected", "Manage administrator access through your identity administrator.")
    if member.role == "rep" and req.role != "rep" and _active_count(db, actor, member.id):
        raise api_error(409, "active_assignments", "Resolve this representative's active assignments before changing their role.")
    previous = member.role
    member.role = req.role
    _record(db, actor, "workspace_role_updated", "membership", member.id, {"from_role": previous, "to_role": req.role})
    db.commit()
    return {"id": member.id, "role": member.role}
