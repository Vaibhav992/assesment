from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import func, select, text, update
from sqlalchemy.orm import Session

from app.db.models import IngestJob, Repo
from app.db.session import SessionLocal

CLAIM_NEXT_JOB = text(
    """
    UPDATE ingest_jobs
    SET state = 'running', locked_at = now(), attempts = attempts + 1
    WHERE id = (
        SELECT id FROM ingest_jobs
        WHERE state = 'pending'
           OR (state = 'running' AND locked_at < now() - make_interval(secs => :stale_seconds))
        ORDER BY created_at
        FOR UPDATE SKIP LOCKED
        LIMIT 1
    )
    RETURNING id, attempts
    """
)


INSERT_CHUNK = text(
    """
    INSERT INTO chunks (id, repo_id, file_id, path, kind, symbol, start_line, end_line,
                        header, content, content_hash, search_tsv, embedding)
    VALUES (:id, :repo_id, :file_id, :path, :kind, :symbol, :start_line, :end_line,
            :header, :content, :content_hash, to_tsvector('simple', :terms),
            (SELECT embedding FROM embedding_cache WHERE key = :embedding_key))
    """
)


def claim_next_job(stale_seconds: int) -> tuple[uuid.UUID, int] | None:
    with SessionLocal.begin() as db:
        row = db.execute(CLAIM_NEXT_JOB, {"stale_seconds": stale_seconds}).first()
    return (row.id, row.attempts) if row else None


def new_steps(names: list[str]) -> list[dict[str, Any]]:
    return [{"name": name, "state": "pending"} for name in names]


def reset_steps(job_id: uuid.UUID, names: list[str]) -> None:
    with SessionLocal.begin() as db:
        job = db.get_one(IngestJob, job_id, with_for_update=True)
        job.steps = new_steps(names)
        job.error = None


def update_step(job_id: uuid.UUID, name: str, changes: dict[str, Any]) -> None:
    with SessionLocal.begin() as db:
        job = db.get_one(IngestJob, job_id, with_for_update=True)
        job.steps = [{**step, **changes} if step["name"] == name else step for step in job.steps]
        job.locked_at = func.now()


def heartbeat(job_id: uuid.UUID) -> None:
    with SessionLocal.begin() as db:
        db.execute(update(IngestJob).where(IngestJob.id == job_id).values(locked_at=func.now()))


def fail_job(job_id: uuid.UUID, message: str) -> None:
    with SessionLocal.begin() as db:
        job = db.get_one(IngestJob, job_id, with_for_update=True)
        job.steps = [
            {**step, "state": "failed"} if step["state"] == "running" else step
            for step in job.steps
        ]
        job.state = "failed"
        job.error = message
        job.locked_at = None
        db.get_one(Repo, job.repo_id).status = "failed"


def finish_job(job_id: uuid.UUID) -> None:
    with SessionLocal.begin() as db:
        job = db.get_one(IngestJob, job_id, with_for_update=True)
        job.state = "done"
        job.locked_at = None


def latest_job(db: Session, repo_id: uuid.UUID) -> IngestJob | None:
    return db.scalars(
        select(IngestJob)
        .where(IngestJob.repo_id == repo_id)
        .order_by(IngestJob.created_at.desc())
        .limit(1)
    ).first()
