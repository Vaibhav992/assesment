from __future__ import annotations

from contextlib import asynccontextmanager
from typing import AsyncIterator

import structlog
from fastapi import FastAPI
from sqlalchemy import create_engine, Engine

from app.config import settings
from app.obs.logging import setup_logging

_db_engine: Engine | None = None


def get_db_engine() -> Engine:
    if _db_engine is None:
        raise RuntimeError("Database engine not initialized")
    return _db_engine


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    global _db_engine
    setup_logging()
    log = structlog.get_logger()
    log.info("starting", version="0.1.0")

    _db_engine = create_engine(settings.database_url_sync, pool_pre_ping=True)

    yield

    if _db_engine is not None:
        _db_engine.dispose()
        log.info("shutdown_complete")


def create_app() -> FastAPI:
    app = FastAPI(
        title="CodeAtlas",
        version="0.1.0",
        lifespan=lifespan,
        docs_url="/docs",
        redoc_url=None,
    )

    from app.api.health import router as health_router
    app.include_router(health_router)

    return app


app = create_app()
