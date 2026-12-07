from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import structlog
from fastapi import FastAPI

from app.api import health
from app.config import settings
from app.db.session import engine
from app.obs.logging import setup_logging

log = structlog.get_logger()


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    setup_logging(settings.log_level)
    log.info("api_started")
    yield
    engine.dispose()
    log.info("api_stopped")


def create_app() -> FastAPI:
    app = FastAPI(title="CodeAtlas", version="0.1.0", lifespan=lifespan, redoc_url=None)
    app.include_router(health.router)
    return app


app = create_app()
