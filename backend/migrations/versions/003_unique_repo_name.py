from __future__ import annotations

from alembic import op

revision: str = "003"
down_revision: str | None = "002"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.execute("CREATE UNIQUE INDEX uq_repos_full_name ON repos (lower(full_name))")


def downgrade() -> None:
    op.drop_index("uq_repos_full_name", table_name="repos")
