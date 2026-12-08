from __future__ import annotations

import json
import uuid
from collections.abc import Iterator

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import Field
from slowapi import Limiter
from slowapi.util import get_remote_address

from app.answer.pipeline import Ask, Event, answer
from app.answer.router import HistoryTurn
from app.api.schemas import CamelModel
from app.config import settings
from app.db.models import Repo
from app.db.session import SessionLocal

ASKABLE_STATUSES = ("indexed", "stale")
MAX_HISTORY = 20

router = APIRouter(prefix="/api")
limiter = Limiter(key_func=get_remote_address)


class AskIn(CamelModel):
    repo_id: uuid.UUID
    question: str = Field(min_length=1, max_length=20_000)
    history: list[HistoryTurn] = Field(default_factory=list, max_length=MAX_HISTORY)
    session_id: str | None = Field(default=None, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")


@router.post("/ask")
@limiter.limit(f"{settings.rate_limit_per_minute}/minute")
def ask(request: Request, body: AskIn) -> StreamingResponse:
    question = body.question.strip()
    if not question:
        raise HTTPException(422, "Ask a question about the repository.")
    if len(question) > settings.max_question_chars:
        raise HTTPException(
            422, f"Questions are limited to {settings.max_question_chars} characters."
        )
    with SessionLocal() as db:
        repo = db.get(Repo, body.repo_id)
        status = repo.status if repo is not None else None
    if status is None:
        raise HTTPException(404, "Repository not found.")
    if status not in ASKABLE_STATUSES:
        raise HTTPException(409, "This repository isn't indexed yet. Wait for indexing to finish.")
    events = answer(
        Ask(body.repo_id, question, body.history, request.state.request_id, body.session_id)
    )
    return StreamingResponse(
        _sse(events),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )


def _sse(events: Iterator[Event]) -> Iterator[str]:
    for event in events:
        yield f"event: {event['type']}\ndata: {json.dumps(event)}\n\n"
