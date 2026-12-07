"""Initial schema

Revision ID: 001
Revises: None
Create Date: 2024-01-01
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision: str = "001"
down_revision: str | None = None
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")

    op.create_table(
        "repos",
        sa.Column("id", UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column("url", sa.String(2048), nullable=False),
        sa.Column("full_name", sa.String(512), nullable=False),
        sa.Column("commit_sha", sa.String(40), nullable=True),
        sa.Column("status", sa.String(20), nullable=False, server_default="indexing"),
        sa.Column("file_count", sa.Integer, nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
    )

    op.create_table(
        "ingest_jobs",
        sa.Column("id", UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column("repo_id", UUID(as_uuid=True), sa.ForeignKey("repos.id"), nullable=False),
        sa.Column("state", sa.String(20), nullable=False, server_default="pending"),
        sa.Column("steps", JSONB, nullable=False, server_default="'[]'::jsonb"),
        sa.Column("error", sa.Text, nullable=True),
        sa.Column("locked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("attempts", sa.Integer, nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
    )
    op.create_index("ix_ingest_jobs_repo_id", "ingest_jobs", ["repo_id"])

    op.create_table(
        "files",
        sa.Column("id", UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column("repo_id", UUID(as_uuid=True), sa.ForeignKey("repos.id"), nullable=False),
        sa.Column("path", sa.String(2048), nullable=False),
        sa.Column("language", sa.String(50), nullable=True),
        sa.Column("blob_sha", sa.String(40), nullable=True),
        sa.Column("size", sa.Integer, nullable=False, server_default="0"),
    )
    op.create_index("ix_files_repo_id", "files", ["repo_id"])

    op.create_table(
        "chunks",
        sa.Column("id", UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column("repo_id", UUID(as_uuid=True), sa.ForeignKey("repos.id"), nullable=False),
        sa.Column("file_id", UUID(as_uuid=True), sa.ForeignKey("files.id"), nullable=False),
        sa.Column("path", sa.String(2048), nullable=False),
        sa.Column("kind", sa.String(50), nullable=False),
        sa.Column("symbol", sa.String(512), nullable=True),
        sa.Column("start_line", sa.Integer, nullable=False),
        sa.Column("end_line", sa.Integer, nullable=False),
        sa.Column("header", sa.Text, nullable=False),
        sa.Column("content", sa.Text, nullable=False),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("injection_score", sa.Integer, nullable=True),
    )
    op.create_index("ix_chunks_repo_id", "chunks", ["repo_id"])

    op.execute("ALTER TABLE chunks ADD COLUMN embedding halfvec(1024)")
    op.execute("ALTER TABLE chunks ADD COLUMN search_tsv tsvector")
    op.execute(
        "CREATE INDEX ix_chunks_embedding ON chunks USING hnsw (embedding halfvec_cosine_ops)"
    )
    op.execute("CREATE INDEX ix_chunks_search_tsv ON chunks USING gin (search_tsv)")

    op.create_table(
        "endpoints",
        sa.Column("id", UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column("repo_id", UUID(as_uuid=True), sa.ForeignKey("repos.id"), nullable=False),
        sa.Column("method", sa.String(10), nullable=False),
        sa.Column("path", sa.String(2048), nullable=False),
        sa.Column("handler", sa.String(512), nullable=False),
        sa.Column("file", sa.String(2048), nullable=False),
        sa.Column("line", sa.Integer, nullable=False),
    )
    op.create_index("ix_endpoints_repo_id", "endpoints", ["repo_id"])

    op.create_table(
        "dependencies",
        sa.Column("id", UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column("repo_id", UUID(as_uuid=True), sa.ForeignKey("repos.id"), nullable=False),
        sa.Column("ecosystem", sa.String(50), nullable=False),
        sa.Column("name", sa.String(512), nullable=False),
        sa.Column("version", sa.String(100), nullable=True),
        sa.Column("scope", sa.String(50), nullable=True),
        sa.Column("file", sa.String(2048), nullable=False),
    )
    op.create_index("ix_dependencies_repo_id", "dependencies", ["repo_id"])


def downgrade() -> None:
    op.drop_table("dependencies")
    op.drop_table("endpoints")
    op.drop_index("ix_chunks_search_tsv")
    op.drop_index("ix_chunks_embedding")
    op.drop_table("chunks")
    op.drop_table("files")
    op.drop_table("ingest_jobs")
    op.drop_table("repos")
    op.execute("DROP EXTENSION IF EXISTS vector")
