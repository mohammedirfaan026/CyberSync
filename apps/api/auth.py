"""Authentication, JWT validation, RBAC, and standardized API errors."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from typing import Any

import jwt
from fastapi import Depends, Header, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from apps.api.config import load_settings
from apps.api.db import get_db, set_tenant_rls_context
from apps.api.models import Membership, Tenant


@dataclass(frozen=True)
class ActorContext:
    membership: Membership
    tenant: Tenant
    correlation_id: str

    @property
    def role(self) -> str:
        return self.membership.role

    @property
    def tenant_id(self) -> str:
        return self.tenant.id

    @property
    def membership_id(self) -> str:
        return self.membership.id


def api_error(
    status_code: int,
    code: str,
    message: str,
    *,
    field_errors: dict[str, str] | None = None,
    correlation_id: str | None = None,
) -> HTTPException:
    return HTTPException(
        status_code=status_code,
        detail={
            "code": code,
            "message": message,
            "field_errors": field_errors or {},
            "correlation_id": correlation_id or str(uuid.uuid4()),
        },
    )


def create_access_token(membership: Membership, hours: int = 2) -> str:
    settings = load_settings()
    if not settings.demo_mode:
        raise RuntimeError("Local tokens may only be issued in demo mode.")
    now = datetime.now(timezone.utc)
    payload = {
        "sub": membership.auth_user_id,
        "membership_id": membership.id,
        "tenant_id": membership.tenant_id,
        "role": membership.role,
        "email": membership.email,
        "iss": settings.jwt_issuer,
        "aud": settings.jwt_audience,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=hours)).timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


@lru_cache(maxsize=4)
def _signing_keys(url: str) -> jwt.PyJWKClient:
    return jwt.PyJWKClient(url, timeout=3)


def decode_access_token(token: str) -> dict[str, Any]:
    settings = load_settings()
    try:
        if settings.demo_mode:
            key = settings.jwt_secret
            algorithms = ["HS256"]
        else:
            key = _signing_keys(settings.jwks_url).get_signing_key_from_jwt(token).key
            algorithms = ["RS256", "ES256"]
        return jwt.decode(
            token,
            key,
            algorithms=algorithms,
            issuer=settings.jwt_issuer,
            audience=settings.jwt_audience,
            options={"require": ["exp", "sub", "iss", "aud"]},
        )
    except jwt.PyJWTError as exc:
        raise api_error(
            status.HTTP_401_UNAUTHORIZED,
            "invalid_session",
            "Your session has expired or is invalid. Please sign in again.",
        ) from exc


def get_current_actor(
    authorization: str | None = Header(default=None),
    x_correlation_id: str | None = Header(default=None),
    x_tenant_id: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ActorContext:
    correlation_id = x_correlation_id or str(uuid.uuid4())
    if not authorization or not authorization.lower().startswith("bearer "):
        raise api_error(
            status.HTTP_401_UNAUTHORIZED,
            "missing_token",
            "Sign in required to access this workspace.",
            correlation_id=correlation_id,
        )

    token = authorization.split(" ", 1)[1].strip()
    claims = decode_access_token(token)
    demo_mode = load_settings().demo_mode
    tenant_selector = claims.get("tenant_id") if demo_mode else x_tenant_id
    try:
        tenant_id = str(uuid.UUID(str(tenant_selector)))
    except ValueError as exc:
        raise api_error(
            status.HTTP_401_UNAUTHORIZED,
            "tenant_required",
            "Select a valid workspace to continue.",
            correlation_id=correlation_id,
        ) from exc

    set_tenant_rls_context(db, tenant_id)
    membership_query = select(Membership).where(
        Membership.tenant_id == tenant_id,
        Membership.auth_user_id == claims["sub"],
    )
    if demo_mode:
        membership_query = membership_query.where(Membership.id == claims.get("membership_id"))

    membership = db.execute(membership_query).scalar_one_or_none()
    tenant = db.execute(select(Tenant).where(Tenant.id == tenant_id)).scalar_one_or_none()
    if membership is None or tenant is None or tenant.is_demo != demo_mode:
        raise api_error(
            status.HTTP_401_UNAUTHORIZED,
            "membership_not_found",
            "This user no longer belongs to the requested workspace.",
            correlation_id=correlation_id,
        )

    return ActorContext(membership=membership, tenant=tenant, correlation_id=correlation_id)


def require_roles(actor: ActorContext, allowed_roles: set[str], action_label: str = "perform this action") -> None:
    if actor.role not in allowed_roles:
        raise api_error(
            status.HTTP_403_FORBIDDEN,
            "forbidden_role",
            f"Your current role ({actor.role}) cannot {action_label}.",
            correlation_id=actor.correlation_id,
        )
