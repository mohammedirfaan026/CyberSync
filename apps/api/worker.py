"""Persistent background worker for durable extraction jobs, retries, and SLA monitoring."""

from __future__ import annotations

import logging
import time
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import or_, select, update
from sqlalchemy.orm import Session

from apps.api.config import load_settings
from apps.api.db import begin_sqlite_write, init_db, session_scope, set_tenant_rls_context, verify_production_database
from apps.api.domain.audit import get_tenant_now
from apps.api.domain.intake import process_extraction_job
from apps.api.domain.sla import run_sla_sweep
from apps.api.models import Job, Tenant

logging.basicConfig(level=logging.INFO, format="%(asctime)s [worker] %(levelname)s %(message)s")
logger = logging.getLogger("pharmalead.worker")


def claim_and_run_next_job(db: Session, *, tenant_id: str, lease_seconds: int = 45) -> str | None:
    """Acquire one queued or lease-expired job, execute it, and persist bounded retry state."""
    now = datetime.now(timezone.utc)
    eligible = or_(
        Job.status == "queued",
        (Job.status == "leased") & (Job.lease_deadline <= now),
    )
    candidate = (
        select(Job.id)
        .where(Job.tenant_id == tenant_id, eligible, Job.attempts < Job.max_attempts)
        .order_by(Job.created_at, Job.id)
        .limit(1)
        .with_for_update(skip_locked=True)
    )
    lease = db.execute(
        update(Job)
        .where(Job.tenant_id == tenant_id, Job.id == candidate.scalar_subquery(), eligible)
        .values(
            status="leased",
            attempts=Job.attempts + 1,
            lease_deadline=now + timedelta(seconds=lease_seconds),
            updated_at=now,
        )
        .returning(Job.id, Job.attempts)
    ).one_or_none()
    db.commit()
    if lease is None:
        return None

    job_id, attempt = lease
    begin_sqlite_write(db)
    job = db.scalar(select(Job).where(
        Job.id == job_id, Job.tenant_id == tenant_id,
        Job.status == "leased", Job.attempts == attempt,
    ).with_for_update())
    if job is None:
        return None

    try:
        with db.begin_nested():
            result = process_extraction_job(db, job, load_settings())
            db.flush()
        job.status = "completed"
        job.result_json = result
        job.error_text = None
        job.lease_deadline = None
        job.updated_at = datetime.now(timezone.utc)
    except Exception as exc:
        logger.warning("Job %s failed with %s (attempt %s/%s)", job.id, type(exc).__name__, job.attempts, job.max_attempts)
        job.error_text = "Job could not be processed."
        job.lease_deadline = None
        job.status = "failed" if job.attempts >= job.max_attempts else "queued"
        job.updated_at = datetime.now(timezone.utc)

    db.flush()
    return job.id


def run_worker_tick(db: Session, *, max_jobs_per_tenant: int = 25) -> dict[str, int]:
    """Commit jobs and sweeps independently so one failure cannot undo prior work."""
    processed_jobs = 0
    tenant_ids = db.scalars(select(Tenant.id).order_by(Tenant.id)).all()
    db.commit()
    swept = 0
    for tenant_id in tenant_ids:
        try:
            set_tenant_rls_context(db, tenant_id)
            now = datetime.now(timezone.utc)
            db.execute(update(Job).where(
                Job.tenant_id == tenant_id, Job.status == "leased",
                Job.lease_deadline <= now, Job.attempts >= Job.max_attempts,
            ).values(status="failed", error_text="Job exhausted its lease attempts.", lease_deadline=None, updated_at=now))
            db.commit()
            for _ in range(max_jobs_per_tenant):
                job_id = claim_and_run_next_job(db, tenant_id=tenant_id)
                db.commit()
                if job_id is None:
                    break
                processed_jobs += 1
            begin_sqlite_write(db)
            tenant = db.get(Tenant, tenant_id)
            if tenant is not None:
                run_sla_sweep(db, tenant=tenant, correlation_id=str(uuid.uuid4()), now_override=get_tenant_now(tenant))
                swept += 1
            db.commit()
        except Exception:
            db.rollback()
            logger.exception("Worker could not process workspace %s", tenant_id)

    return {"jobs_processed": processed_jobs, "tenants_swept": swept}


def main_loop(poll_interval_seconds: float = 5.0) -> None:
    if load_settings().demo_mode:
        init_db()
    else:
        verify_production_database()
    logger.info("PharmaLead worker started (poll every %.1fs)", poll_interval_seconds)
    while True:
        try:
            with session_scope() as db:
                stats = run_worker_tick(db)
                if stats["jobs_processed"]:
                    logger.info("Worker tick completed: %s", stats)
        except Exception:
            logger.exception("Unhandled error in worker tick")
        time.sleep(poll_interval_seconds)


if __name__ == "__main__":
    main_loop()
