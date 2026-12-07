from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision: str = "001"
down_revision: str | None = None
branch_labels: str | None = None
depends_on: str | None = None


def _id() -> sa.Column[object]:
    return sa.Column(
        "id", UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")
    )


def _repo_id() -> sa.Column[object]:
    return sa.Column(
        "repo_id",
        UUID(as_uuid=True),
        sa.ForeignKey("repos.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )


def _created_at() -> sa.Column[object]:
    return sa.Column(
        "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")
    )


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")

    op.create_table(
        "repos",
        _id(),
        sa.Column("url", sa.String(2048), nullable=False),
        sa.Column("full_name", sa.String(512), nullable=False),
        sa.Column("commit_sha", sa.String(40)),
        sa.Column("status", sa.String(20), nullable=False, server_default="indexing"),
        sa.Column("file_count", sa.Integer, nullable=False, server_default="0"),
        _created_at(),
    )

    op.create_table(
        "ingest_jobs",
        _id(),
        _repo_id(),
        sa.Column("state", sa.String(20), nullable=False, server_default="pending"),
        sa.Column("steps", JSONB, nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("error", sa.Text),
        sa.Column("locked_at", sa.DateTime(timezone=True)),
        sa.Column("attempts", sa.Integer, nullable=False, server_default="0"),
        _created_at(),
    )

    op.create_table(
        "files",
        _id(),
        _repo_id(),
        sa.Column("path", sa.String(2048), nullable=False),
        sa.Column("language", sa.String(50)),
        sa.Column("blob_sha", sa.String(40)),
        sa.Column("size", sa.Integer, nullable=False, server_default="0"),
    )

    op.create_table(
        "chunks",
        _id(),
        _repo_id(),
        sa.Column(
            "file_id",
            UUID(as_uuid=True),
            sa.ForeignKey("files.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("path", sa.String(2048), nullable=False),
        sa.Column("kind", sa.String(50), nullable=False),
        sa.Column("symbol", sa.String(512)),
        sa.Column("start_line", sa.Integer, nullable=False),
        sa.Column("end_line", sa.Integer, nullable=False),
        sa.Column("header", sa.Text, nullable=False),
        sa.Column("content", sa.Text, nullable=False),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("injection_score", sa.Float),
    )
    op.execute("ALTER TABLE chunks ADD COLUMN embedding halfvec(1024)")
    op.execute("ALTER TABLE chunks ADD COLUMN search_tsv tsvector")
    op.execute(
        "CREATE INDEX ix_chunks_embedding ON chunks USING hnsw (embedding halfvec_cosine_ops)"
    )
    op.execute("CREATE INDEX ix_chunks_search_tsv ON chunks USING gin (search_tsv)")

    op.create_table(
        "endpoints",
        _id(),
        _repo_id(),
        sa.Column("method", sa.String(10), nullable=False),
        sa.Column("path", sa.String(2048), nullable=False),
        sa.Column("handler", sa.String(512), nullable=False),
        sa.Column("file", sa.String(2048), nullable=False),
        sa.Column("line", sa.Integer, nullable=False),
    )

    op.create_table(
        "dependencies",
        _id(),
        _repo_id(),
        sa.Column("ecosystem", sa.String(50), nullable=False),
        sa.Column("name", sa.String(512), nullable=False),
        sa.Column("version", sa.String(100)),
        sa.Column("scope", sa.String(50)),
        sa.Column("file", sa.String(2048), nullable=False),
    )


def downgrade() -> None:
    for table in ("dependencies", "endpoints", "chunks", "files", "ingest_jobs", "repos"):
        op.drop_table(table)
