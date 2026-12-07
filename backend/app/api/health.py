from __future__ import annotations

import structlog
from fastapi import APIRouter, Response
from sqlalchemy import text

from app.db.session import SessionLocal

router = APIRouter()
log = structlog.get_logger()


@router.get("/healthz")
def healthz() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/readyz")
def readyz(response: Response) -> dict[str, str]:
    try:
        with SessionLocal() as db:
            db.execute(text("SELECT 1"))
    except Exception:
        log.warning("database_unreachable", exc_info=True)
        response.status_code = 503
        return {"status": "unavailable"}
    return {"status": "ready"}
