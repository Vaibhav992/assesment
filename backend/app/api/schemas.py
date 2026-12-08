from __future__ import annotations

import uuid
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from app.db.models import IngestJob, Repo

RepoStatus = Literal["indexing", "indexed", "stale", "failed"]
StepName = Literal["clone", "filter_redact", "chunk_extract", "embed", "ready"]
StepState = Literal["pending", "running", "done", "failed"]


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class CreateRepoIn(CamelModel):
    url: str = Field(min_length=1, max_length=300)


class RepoOut(CamelModel):
    id: uuid.UUID
    url: str
    full_name: str
    commit_sha: str
    status: RepoStatus
    file_count: int

    @classmethod
    def of(cls, repo: Repo) -> RepoOut:
        return cls.model_validate(
            {
                "id": repo.id,
                "url": repo.url,
                "full_name": repo.full_name,
                "commit_sha": repo.commit_sha or "",
                "status": repo.status,
                "file_count": repo.file_count,
            }
        )


class StepOut(CamelModel):
    name: StepName
    state: StepState
    detail: str | None = None
    duration_ms: int | None = None
    progress: float | None = None


class JobOut(CamelModel):
    id: uuid.UUID
    repo_id: uuid.UUID
    steps: list[StepOut]
    error: str | None = None

    @classmethod
    def of(cls, job: IngestJob) -> JobOut:
        return cls.model_validate(
            {"id": job.id, "repo_id": job.repo_id, "steps": job.steps, "error": job.error}
        )


class EndpointOut(CamelModel):
    model_config = ConfigDict(from_attributes=True)

    method: str
    path: str
    handler: str
    file: str
    line: int


class DependencyOut(CamelModel):
    model_config = ConfigDict(from_attributes=True)

    ecosystem: str
    name: str
    version: str | None = None
    file: str


class FileSliceOut(CamelModel):
    path: str
    start_line: int
    lines: list[str]


class CreateRepoOut(CamelModel):
    repo: RepoOut
    job: JobOut


class ErrorOut(CamelModel):
    message: str
    request_id: str | None
