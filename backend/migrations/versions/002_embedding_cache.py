from __future__ import annotations

from alembic import op

revision: str = "002"
down_revision: str | None = "001"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.execute(
        "CREATE TABLE embedding_cache "
        "(key varchar(64) PRIMARY KEY, embedding halfvec(1024) NOT NULL)"
    )


def downgrade() -> None:
    op.drop_table("embedding_cache")
