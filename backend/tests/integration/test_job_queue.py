from __future__ import annotations

import shutil
import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import Engine, select, text

from app import worker
from app.db import queries
from app.db.models import File, IngestJob, Repo
from app.db.session import SessionLocal
from app.ingest import pipeline
from app.ingest.errors import IngestError
from app.ingest.pipeline import STEP_NAMES, run_job
from app.ingest.validate import RepoRef
from tests.conftest import FAKE_SECRETS, POISONED_KEPT

FAKE_SHA = "a" * 40
STORED_TABLES = ("repos", "ingest_jobs", "files", "chunks", "endpoints", "dependencies")

Clone = Callable[[RepoRef, Path], str]


def add_job(
    *, state: str = "pending", attempts: int = 0, locked_ago: timedelta | None = None
) -> uuid.UUID:
    name = f"acme/widgets-{uuid.uuid4().hex[:8]}"
    with SessionLocal.begin() as db:
        repo = Repo(
            url=f"https://github.com/{name}",
            full_name=name,
            status="indexing",
            file_count=0,
        )
        db.add(repo)
        db.flush()
        job = IngestJob(
            repo_id=repo.id,
            state=state,
            attempts=attempts,
            steps=queries.new_steps(STEP_NAMES),
            locked_at=datetime.now(UTC) - locked_ago if locked_ago else None,
        )
        db.add(job)
        db.flush()
        return job.id


def load(job_id: uuid.UUID) -> tuple[IngestJob, Repo]:
    with SessionLocal() as db:
        job = db.get_one(IngestJob, job_id)
        return job, db.get_one(Repo, job.repo_id)


def copy_of(source: Path) -> Clone:
    def clone(repo: RepoRef, dest: Path) -> str:
        shutil.copytree(source, dest)
        return FAKE_SHA

    return clone


def everything_stored(engine: Engine) -> str:
    with engine.connect() as connection:
        return "\n".join(
            connection.scalar(text(f"SELECT coalesce(json_agg(t)::text, '') FROM {table} t"))
            for table in STORED_TABLES
        )


def test_claim_skips_a_job_another_worker_holds(engine: Engine) -> None:
    first = add_job()
    second = add_job()
    with engine.connect() as other_worker:
        other_worker.execute(
            text("SELECT id FROM ingest_jobs WHERE id = :id FOR UPDATE"), {"id": first}
        )
        assert queries.claim_next_job(600) == (second, 1)
    assert queries.claim_next_job(600) == (first, 1)
    assert queries.claim_next_job(600) is None


def test_only_stale_running_jobs_are_reclaimed() -> None:
    add_job(state="running", attempts=1, locked_ago=timedelta(seconds=30))
    stale = add_job(state="running", attempts=1, locked_ago=timedelta(hours=1))
    assert queries.claim_next_job(600) == (stale, 2)
    assert queries.claim_next_job(600) is None


def test_worker_gives_up_on_a_job_that_keeps_dying() -> None:
    job_id = add_job(
        state="running", attempts=worker.MAX_JOB_ATTEMPTS, locked_ago=timedelta(hours=1)
    )
    assert worker.process_next_job() is True
    job, repo = load(job_id)
    assert job.state == "failed"
    assert job.error == "Indexing stopped unexpectedly several times. Please try again."
    assert repo.status == "failed"
    assert worker.process_next_job() is False


def test_job_indexes_the_poisoned_repo_and_stores_no_secret(
    engine: Engine, poisoned_repo: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(pipeline, "shallow_clone", copy_of(poisoned_repo))
    job_id = add_job()

    assert worker.process_next_job() is True

    job, repo = load(job_id)
    assert job.state == "done"
    assert job.error is None
    assert job.locked_at is None
    assert [step["state"] for step in job.steps] == ["done"] * len(STEP_NAMES)
    assert job.steps[0]["detail"] == "Commit aaaaaaa"
    assert job.steps[1]["detail"].startswith("4 files kept, 5 skipped, ")
    assert all(step["durationMs"] >= 0 for step in job.steps)
    assert repo.status == "indexed"
    assert repo.commit_sha == FAKE_SHA
    assert repo.file_count == len(POISONED_KEPT)
    with SessionLocal() as db:
        paths = set(db.scalars(select(File.path).where(File.repo_id == repo.id)))
    assert paths == POISONED_KEPT
    stored = everything_stored(engine)
    assert "def connect() -> bool:" in stored
    for secret in FAKE_SECRETS:
        assert secret not in stored
    assert "/etc/passwd" not in stored


def test_retryable_errors_are_retried_then_succeed(
    poisoned_repo: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(pipeline, "RETRY_BACKOFF_SECONDS", 0)
    real_clone = copy_of(poisoned_repo)
    calls: list[Path] = []

    def flaky(repo: RepoRef, dest: Path) -> str:
        calls.append(dest)
        if len(calls) < 3:
            raise IngestError("Could not reach GitHub.", retryable=True)
        return real_clone(repo, dest)

    monkeypatch.setattr(pipeline, "shallow_clone", flaky)
    job_id = add_job(state="running", attempts=1)
    run_job(job_id)

    job, repo = load(job_id)
    assert len(calls) == 3
    assert job.state == "done"
    assert repo.status == "indexed"


def test_permanent_errors_fail_at_once_with_their_message(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[Path] = []

    def missing(repo: RepoRef, dest: Path) -> str:
        calls.append(dest)
        raise IngestError("Could not clone acme/widgets. Check that it exists and is public.")

    monkeypatch.setattr(pipeline, "shallow_clone", missing)
    job_id = add_job(state="running", attempts=1)
    run_job(job_id)

    job, repo = load(job_id)
    assert len(calls) == 1
    assert job.state == "failed"
    assert job.error == "Could not clone acme/widgets. Check that it exists and is public."
    assert [step["state"] for step in job.steps] == ["failed"] + ["pending"] * (len(STEP_NAMES) - 1)
    assert repo.status == "failed"


def test_unexpected_errors_never_reach_the_job_message(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(pipeline, "RETRY_BACKOFF_SECONDS", 0)

    def broken(repo: RepoRef, dest: Path) -> str:
        raise RuntimeError("disk full at /var/lib/internal")

    monkeypatch.setattr(pipeline, "shallow_clone", broken)
    job_id = add_job(state="running", attempts=1)
    run_job(job_id)

    job, _ = load(job_id)
    assert job.state == "failed"
    assert job.error == "Indexing failed unexpectedly. Please try again later."
