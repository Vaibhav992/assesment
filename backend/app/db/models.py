from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    pass


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Repo(Base):
    __tablename__ = "repos"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    url = Column(String(2048), nullable=False)
    full_name = Column(String(512), nullable=False)
    commit_sha = Column(String(40), nullable=True)
    status = Column(String(20), nullable=False, default="indexing")
    file_count = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)


class IngestJob(Base):
    __tablename__ = "ingest_jobs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    repo_id = Column(UUID(as_uuid=True), ForeignKey("repos.id"), nullable=False, index=True)
    state = Column(String(20), nullable=False, default="pending")
    steps = Column(JSONB, nullable=False, default=list)
    error = Column(Text, nullable=True)
    locked_at = Column(DateTime(timezone=True), nullable=True)
    attempts = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)


class File(Base):
    __tablename__ = "files"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    repo_id = Column(UUID(as_uuid=True), ForeignKey("repos.id"), nullable=False, index=True)
    path = Column(String(2048), nullable=False)
    language = Column(String(50), nullable=True)
    blob_sha = Column(String(40), nullable=True)
    size = Column(Integer, nullable=False, default=0)


class Chunk(Base):
    __tablename__ = "chunks"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    repo_id = Column(UUID(as_uuid=True), ForeignKey("repos.id"), nullable=False)
    file_id = Column(UUID(as_uuid=True), ForeignKey("files.id"), nullable=False)
    path = Column(String(2048), nullable=False)
    kind = Column(String(50), nullable=False)
    symbol = Column(String(512), nullable=True)
    start_line = Column(Integer, nullable=False)
    end_line = Column(Integer, nullable=False)
    header = Column(Text, nullable=False)
    content = Column(Text, nullable=False)
    content_hash = Column(String(64), nullable=False)
    injection_score = Column(Integer, nullable=True)
    # embedding and search_tsv added via raw SQL in migration (pgvector/tsvector)

    __table_args__ = (
        Index("ix_chunks_repo_id", "repo_id"),
    )


class Endpoint(Base):
    __tablename__ = "endpoints"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    repo_id = Column(UUID(as_uuid=True), ForeignKey("repos.id"), nullable=False, index=True)
    method = Column(String(10), nullable=False)
    path = Column(String(2048), nullable=False)
    handler = Column(String(512), nullable=False)
    file = Column(String(2048), nullable=False)
    line = Column(Integer, nullable=False)


class Dependency(Base):
    __tablename__ = "dependencies"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    repo_id = Column(UUID(as_uuid=True), ForeignKey("repos.id"), nullable=False, index=True)
    ecosystem = Column(String(50), nullable=False)
    name = Column(String(512), nullable=False)
    version = Column(String(100), nullable=True)
    scope = Column(String(50), nullable=True)
    file = Column(String(2048), nullable=False)
