from __future__ import annotations

import uuid
from collections.abc import Iterator
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.schemas import (
    CreateRepoIn,
    CreateRepoOut,
    DependencyOut,
    EndpointOut,
    JobOut,
    RepoOut,
)
from app.db import queries
from app.db.models import Dependency, Endpoint, IngestJob, Repo
from app.db.session import SessionLocal
from app.ingest.pipeline import STEP_NAMES
from app.ingest.validate import InvalidRepoUrl, parse_repo_url

ACTIVE_STATUSES = ("indexing", "indexed")

router = APIRouter(prefix="/api")


def get_db() -> Iterator[Session]:
    with SessionLocal() as db:
        yield db


Db = Annotated[Session, Depends(get_db)]


@router.post(
    "/repos", status_code=202, response_model=CreateRepoOut, response_model_exclude_none=True
)
def create_repo(body: CreateRepoIn, db: Db) -> CreateRepoOut:
    try:
        ref = parse_repo_url(body.url)
    except InvalidRepoUrl as exc:
        raise HTTPException(422, str(exc)) from exc

    repo = db.scalars(
        select(Repo)
        .where(func.lower(Repo.full_name) == ref.full_name.lower())
        .order_by(Repo.created_at.desc())
        .limit(1)
    ).first()
    if repo is not None and repo.status in ACTIVE_STATUSES:
        existing = queries.latest_job(db, repo.id)
        if existing is not None:
            return CreateRepoOut(repo=RepoOut.of(repo), job=JobOut.of(existing))

    if repo is None:
        repo = Repo(url=ref.url, full_name=ref.full_name, status="indexing", file_count=0)
        db.add(repo)
        db.flush()
    else:
        repo.status = "indexing"
    job = IngestJob(
        repo_id=repo.id, state="pending", steps=queries.new_steps(STEP_NAMES), attempts=0
    )
    db.add(job)
    db.commit()
    return CreateRepoOut(repo=RepoOut.of(repo), job=JobOut.of(job))


def _repo_or_404(db: Session, repo_id: uuid.UUID) -> Repo:
    repo = db.get(Repo, repo_id)
    if repo is None:
        raise HTTPException(404, "Repository not found.")
    return repo


@router.get("/repos/{repo_id}", response_model=RepoOut)
def get_repo(repo_id: uuid.UUID, db: Db) -> RepoOut:
    return RepoOut.of(_repo_or_404(db, repo_id))


@router.get("/repos/{repo_id}/endpoints", response_model=list[EndpointOut])
def list_endpoints(repo_id: uuid.UUID, db: Db) -> list[EndpointOut]:
    _repo_or_404(db, repo_id)
    rows = db.scalars(
        select(Endpoint).where(Endpoint.repo_id == repo_id).order_by(Endpoint.file, Endpoint.line)
    )
    return [EndpointOut.model_validate(row) for row in rows]


@router.get(
    "/repos/{repo_id}/dependencies",
    response_model=list[DependencyOut],
    response_model_exclude_none=True,
)
def list_dependencies(repo_id: uuid.UUID, db: Db) -> list[DependencyOut]:
    _repo_or_404(db, repo_id)
    rows = db.scalars(
        select(Dependency)
        .where(Dependency.repo_id == repo_id)
        .order_by(Dependency.ecosystem, Dependency.name)
    )
    return [DependencyOut.model_validate(row) for row in rows]


@router.get("/jobs/{job_id}", response_model=JobOut, response_model_exclude_none=True)
def get_job(job_id: uuid.UUID, db: Db) -> JobOut:
    job = db.get(IngestJob, job_id)
    if job is None:
        raise HTTPException(404, "Job not found.")
    return JobOut.of(job)
