"""Database engine, session lifecycle, and tenant-context helpers."""

from __future__ import annotations

from contextlib import contextmanager
from typing import Generator

from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import Session, sessionmaker

from apps.api.config import load_settings
from apps.api.models import Base


def build_engine(database_url: str | None = None):
    url = database_url or load_settings().database_url
    connect_args = {}
    if url.startswith("sqlite"):
        connect_args = {"check_same_thread": False, "timeout": 15}
    engine = create_engine(url, connect_args=connect_args, future=True)

    if url.startswith("sqlite"):
        @event.listens_for(engine, "connect")
        def _set_sqlite_pragmas(dbapi_connection, _connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON;")
            cursor.execute("PRAGMA journal_mode=WAL;")
            cursor.close()

    return engine


_engine = build_engine()
SessionLocal = sessionmaker(bind=_engine, autocommit=False, autoflush=False, expire_on_commit=False)


def get_engine():
    return _engine


def configure_database(database_url: str) -> None:
    """Rebind global engine/sessionmaker (used cleanly in isolated pytest runs)."""
    global _engine, SessionLocal
    _engine = build_engine(database_url)
    SessionLocal = sessionmaker(bind=_engine, autocommit=False, autoflush=False, expire_on_commit=False)


def init_db(target_engine=None) -> None:
    eng = target_engine or _engine
    Base.metadata.create_all(bind=eng)


def verify_production_database() -> None:
    """Fail startup if migrations are missing or the runtime account bypasses RLS."""
    with get_engine().connect() as connection:
        ready = connection.scalar(text(
            "SELECT row_security_active('memberships'::regclass) "
            "AND row_security_active('jobs'::regclass) "
            "AND row_security_active('public_inquiry_receipts'::regclass) "
            "AND EXISTS (SELECT 1 FROM schema_migrations WHERE name = '003_public_inquiry_receipts.sql')"
        ))
        if not ready:
            raise RuntimeError("Apply PostgreSQL migrations and use a non-owner runtime role subject to RLS.")


def begin_sqlite_write(session: Session) -> None:
    """Serialize a read-before-write command on the local demo database."""
    if session.get_bind().dialect.name == "sqlite":
        transaction = session.get_transaction()
        if transaction is not None and session.info.get("sqlite_write_transaction") is transaction:
            return
        session.execute(text("BEGIN IMMEDIATE"))
        session.info["sqlite_write_transaction"] = session.get_transaction()


def set_tenant_rls_context(session: Session, tenant_id: str) -> None:
    """Bind transaction-local tenant ID when connected to PostgreSQL with RLS enabled."""
    bind = session.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        session.execute(text("SELECT set_config('app.current_tenant_id', :tid, true)"), {"tid": tenant_id})
        session.info["tenant_id"] = tenant_id


@event.listens_for(Session, "after_begin")
def restore_tenant_context(session, transaction, connection) -> None:
    tenant_id = session.info.get("tenant_id")
    if tenant_id and not transaction.nested and connection.dialect.name == "postgresql":
        connection.execute(text("SELECT set_config('app.current_tenant_id', :tid, true)"), {"tid": tenant_id})


def get_db() -> Generator[Session, None, None]:
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


@contextmanager
def session_scope() -> Generator[Session, None, None]:
    session = SessionLocal()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()
