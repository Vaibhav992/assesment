from __future__ import annotations

import time
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

import structlog
from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded
from starlette.exceptions import HTTPException

from app.api import ask, feedback, health, repos
from app.config import settings
from app.db.session import engine
from app.obs.logging import setup_logging
from app.obs.tracing import get_langfuse, shutdown_tracing

QUIET_PATHS = frozenset({"/healthz"})

log = structlog.get_logger()


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    setup_logging(settings.log_level)
    log.info("api_started", tracing=get_langfuse() is not None)
    yield
    shutdown_tracing()
    engine.dispose()
    log.info("api_stopped")


def error_response(request: Request, status: int, message: str) -> JSONResponse:
    request_id = getattr(request.state, "request_id", None)
    return JSONResponse({"message": message, "requestId": request_id}, status_code=status)


def create_app() -> FastAPI:
    app = FastAPI(
        title="CodeAtlas",
        version="0.1.0",
        lifespan=lifespan,
        redoc_url=None,
        telemetry={"tracing": False},
    )
    app.state.limiter = ask.limiter

    @app.middleware("http")
    async def request_context(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        request_id = uuid.uuid4().hex
        request.state.request_id = request_id
        structlog.contextvars.clear_contextvars()
        structlog.contextvars.bind_contextvars(request_id=request_id)
        started = time.monotonic()
        response = await call_next(request)
        response.headers["X-Request-ID"] = request_id
        if request.url.path not in QUIET_PATHS:
            log.info(
                "request",
                method=request.method,
                path=request.url.path,
                status=response.status_code,
                duration_ms=int((time.monotonic() - started) * 1000),
            )
        return response

    @app.exception_handler(HTTPException)
    async def http_error(request: Request, exc: HTTPException) -> JSONResponse:
        return error_response(request, exc.status_code, str(exc.detail))

    @app.exception_handler(RateLimitExceeded)
    async def rate_limited(request: Request, exc: RateLimitExceeded) -> JSONResponse:
        return error_response(request, 429, "Too many questions. Wait a minute and try again.")

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
        first = exc.errors()[0]
        field = ".".join(str(part) for part in first["loc"][1:])
        message = f"{field}: {first['msg']}" if field else str(first["msg"])
        return error_response(request, 422, message)

    @app.exception_handler(Exception)
    async def unhandled_error(request: Request, exc: Exception) -> JSONResponse:
        log.exception("unhandled_error")
        return error_response(
            request, 500, "Something went wrong. Quote the request id if it keeps happening."
        )

    app.include_router(health.router)
    app.include_router(repos.router)
    app.include_router(ask.router)
    app.include_router(feedback.router)
    return app


app = create_app()
