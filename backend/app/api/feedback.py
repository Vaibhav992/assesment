from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Response
from pydantic import Field

from app.api.schemas import CamelModel
from app.obs.tracing import record_feedback

router = APIRouter(prefix="/api")


class FeedbackIn(CamelModel):
    trace_id: str = Field(min_length=1, max_length=64)
    score: Literal[1, -1]
    comment: str | None = Field(default=None, max_length=2000)


@router.post("/feedback", status_code=204)
def feedback(body: FeedbackIn) -> Response:
    record_feedback(body.trace_id, body.score, body.comment)
    return Response(status_code=204)
