from __future__ import annotations

from functools import cache
from typing import Protocol

import httpx
import structlog

from app.config import settings

COHERE_RERANK_URL = "https://api.cohere.com/v2/rerank"
RERANK_TIMEOUT_SECONDS = 15.0

log = structlog.get_logger()


class Reranker(Protocol):
    def rerank(self, query: str, documents: list[str], top_n: int) -> list[tuple[int, float]]: ...


class CohereReranker:
    def __init__(self, api_key: str, client: httpx.Client | None = None) -> None:
        self._headers = {"Authorization": f"Bearer {api_key}"}
        self._client = client or httpx.Client(timeout=RERANK_TIMEOUT_SECONDS)

    def rerank(self, query: str, documents: list[str], top_n: int) -> list[tuple[int, float]]:
        response = self._client.post(
            COHERE_RERANK_URL,
            headers=self._headers,
            json={
                "model": settings.rerank_model,
                "query": query,
                "documents": documents,
                "top_n": top_n,
            },
        )
        response.raise_for_status()
        return [
            (item["index"], float(item["relevance_score"])) for item in response.json()["results"]
        ]


@cache
def get_reranker() -> Reranker:
    return CohereReranker(settings.cohere_api_key.get_secret_value())


def try_rerank(
    reranker: Reranker, query: str, documents: list[str], top_n: int
) -> list[tuple[int, float]] | None:
    if not settings.rerank_enabled or not documents:
        return None
    try:
        return reranker.rerank(query, documents, top_n)
    except httpx.HTTPStatusError as exc:
        log.warning("rerank_skipped", status=exc.response.status_code)
        return None
    except (httpx.HTTPError, KeyError, ValueError) as exc:
        log.warning("rerank_skipped", error=type(exc).__name__)
        return None
