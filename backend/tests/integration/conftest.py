from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, create_engine, text
from testcontainers.community.postgres import PostgresContainer

from app.db.session import SessionLocal

MIGRATIONS = Path(__file__).resolve().parents[2] / "migrations"


@pytest.fixture(scope="session")
def engine() -> Iterator[Engine]:
    with PostgresContainer("pgvector/pgvector:pg17", driver="psycopg") as postgres:
        test_engine = create_engine(postgres.get_connection_url())
        config = Config()
        config.set_main_option("script_location", str(MIGRATIONS))
        with test_engine.begin() as connection:
            config.attributes["connection"] = connection
            command.upgrade(config, "head")
        original = SessionLocal.kw["bind"]
        SessionLocal.configure(bind=test_engine)
        yield test_engine
        SessionLocal.configure(bind=original)
        test_engine.dispose()


@pytest.fixture(autouse=True)
def empty_tables(engine: Engine) -> None:
    with engine.begin() as connection:
        connection.execute(text("TRUNCATE repos CASCADE"))
