from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, Float, ForeignKey, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


def _pk() -> Mapped[uuid.UUID]:
    return mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)


def _repo_fk() -> Mapped[uuid.UUID]:
    return mapped_column(
        UUID(as_uuid=True), ForeignKey("repos.id", ondelete="CASCADE"), nullable=False, index=True
    )


class Repo(Base):
    __tablename__ = "repos"

    id: Mapped[uuid.UUID] = _pk()
    url: Mapped[str] = mapped_column(String(2048))
    full_name: Mapped[str] = mapped_column(String(512))
    commit_sha: Mapped[str | None] = mapped_column(String(40))
    status: Mapped[str] = mapped_column(String(20), default="indexing")
    file_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class IngestJob(Base):
    __tablename__ = "ingest_jobs"

    id: Mapped[uuid.UUID] = _pk()
    repo_id: Mapped[uuid.UUID] = _repo_fk()
    state: Mapped[str] = mapped_column(String(20), default="pending")
    steps: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list)
    error: Mapped[str | None] = mapped_column(Text)
    locked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class File(Base):
    __tablename__ = "files"

    id: Mapped[uuid.UUID] = _pk()
    repo_id: Mapped[uuid.UUID] = _repo_fk()
    path: Mapped[str] = mapped_column(String(2048))
    language: Mapped[str | None] = mapped_column(String(50))
    blob_sha: Mapped[str | None] = mapped_column(String(40))
    size: Mapped[int] = mapped_column(Integer, default=0)


class Chunk(Base):
    __tablename__ = "chunks"

    id: Mapped[uuid.UUID] = _pk()
    repo_id: Mapped[uuid.UUID] = _repo_fk()
    file_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("files.id", ondelete="CASCADE")
    )
    path: Mapped[str] = mapped_column(String(2048))
    kind: Mapped[str] = mapped_column(String(50))
    symbol: Mapped[str | None] = mapped_column(String(512))
    start_line: Mapped[int] = mapped_column(Integer)
    end_line: Mapped[int] = mapped_column(Integer)
    header: Mapped[str] = mapped_column(Text)
    content: Mapped[str] = mapped_column(Text)
    content_hash: Mapped[str] = mapped_column(String(64))
    injection_score: Mapped[float | None] = mapped_column(Float)


class Endpoint(Base):
    __tablename__ = "endpoints"

    id: Mapped[uuid.UUID] = _pk()
    repo_id: Mapped[uuid.UUID] = _repo_fk()
    method: Mapped[str] = mapped_column(String(10))
    path: Mapped[str] = mapped_column(String(2048))
    handler: Mapped[str] = mapped_column(String(512))
    file: Mapped[str] = mapped_column(String(2048))
    line: Mapped[int] = mapped_column(Integer)


class Dependency(Base):
    __tablename__ = "dependencies"

    id: Mapped[uuid.UUID] = _pk()
    repo_id: Mapped[uuid.UUID] = _repo_fk()
    ecosystem: Mapped[str] = mapped_column(String(50))
    name: Mapped[str] = mapped_column(String(512))
    version: Mapped[str | None] = mapped_column(String(100))
    scope: Mapped[str | None] = mapped_column(String(50))
    file: Mapped[str] = mapped_column(String(2048))
