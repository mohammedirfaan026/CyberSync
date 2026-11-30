"""Persistent background worker for durable extraction jobs, retries, and SLA monitoring."""

from __future__ import annotations

import logging
import time
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from apps.api.config import load_settings
from apps.api.db import init_db, session_scope
from apps.api.domain.audit import get_tenant_now
from apps.api.domain.intake import process_extraction_job
from apps.api.domain.sla import run_sla_sweep
from apps.api.models import Job, Tenant

logging.basicConfig(level=logging.INFO, format="%(asctime)s [worker] %(levelname)s %(message)s")
logger = logging.getLogger("pharmalead.worker")


def claim_and_run_next_job(db: Session, *, lease_seconds: int = 45) -> str | None:
    """Acquire one queued or lease-expired job, execute it, and persist bounded retry state."""
    now = datetime.now(timezone.utc)
    job = (
        db.execute(
            select(Job)
            .where(
                or_(
                    Job.status == "queued",
                    (Job.status == "leased") & (Job.lease_deadline < now),
                ),
                Job.attempts < Job.max_attempts,
            )
            .order_by(Job.created_at.asc())
            .limit(1)
        )
        .scalars()
        .first()
    )
    if job is None:
        return None

    job.status = "leased"
    job.attempts += 1
    job.lease_deadline = now + timedelta(seconds=lease_seconds)
    job.updated_at = now
    db.flush()

    try:
        result = process_extraction_job(db, job, load_settings())
        job.status = "completed"
        job.result_json = result
        job.error_text = None
        job.lease_deadline = None
        job.updated_at = datetime.now(timezone.utc)
    except Exception as exc:
        logger.exception("Job %s failed (attempt %s/%s)", job.id, job.attempts, job.max_attempts)
        job.error_text = str(exc)
        job.lease_deadline = None
        job.status = "failed" if job.attempts >= job.max_attempts else "queued"
        job.updated_at = datetime.now(timezone.utc)

    db.flush()
    return job.id


def run_worker_tick(db: Session) -> dict[str, int]:
    """Run all available queued jobs once and execute SLA sweeps across tenants."""
    processed_jobs = 0
    while claim_and_run_next_job(db) is not None:
        processed_jobs += 1

    tenants = db.execute(select(Tenant)).scalars().all()
    swept = 0
    for tenant in tenants:
        run_sla_sweep(db, tenant=tenant, correlation_id=str(uuid.uuid4()), now_override=get_tenant_now(tenant))
        swept += 1

    return {"jobs_processed": processed_jobs, "tenants_swept": swept}


def main_loop(poll_interval_seconds: float = 5.0) -> None:
    init_db()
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
