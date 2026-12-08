from __future__ import annotations

import hashlib
import time
from collections.abc import Callable
from functools import cache
from typing import Literal, Protocol

import httpx
import structlog
from sqlalchemy import text

from app.config import settings
from app.db.session import SessionLocal
from app.ingest.chunker import CHUNKER_VERSION
from app.ingest.errors import IngestError

COHERE_EMBED_URL = "https://api.cohere.com/v2/embed"
BATCH_SIZE = 96
MAX_ATTEMPTS = 6
BACKOFF_SECONDS = 2.0
RATE_LIMIT_WAIT_SECONDS = 60.0
QUERY_MAX_ATTEMPTS = 2
QUERY_RATE_LIMIT_WAIT_SECONDS = 2.0
RETRYABLE_STATUS = frozenset({429, 500, 502, 503, 504})

InputType = Literal["search_document", "search_query"]

FIND_CACHED = text("SELECT key FROM embedding_cache WHERE key = ANY(:keys)")
SAVE_EMBEDDING = text(
    "INSERT INTO embedding_cache (key, embedding) VALUES (:key, CAST(:embedding AS halfvec)) "
    "ON CONFLICT (key) DO NOTHING"
)

log = structlog.get_logger()


class Embedder(Protocol):
    def embed(self, texts: list[str], model: str, input_type: InputType) -> list[list[float]]: ...


class CohereEmbedder:
    def __init__(
        self,
        api_key: str,
        client: httpx.Client | None = None,
        max_attempts: int = MAX_ATTEMPTS,
        rate_limit_wait: float = RATE_LIMIT_WAIT_SECONDS,
    ) -> None:
        self._headers = {"Authorization": f"Bearer {api_key}"}
        self._client = client or httpx.Client(timeout=60)
        self._max_attempts = max_attempts
        self._rate_limit_wait = rate_limit_wait

    def embed(self, texts: list[str], model: str, input_type: InputType) -> list[list[float]]:
        body = {
            "model": model,
            "texts": texts,
            "input_type": input_type,
            "embedding_types": ["float"],
            "output_dimension": settings.embed_dim,
        }
        for attempt in range(self._max_attempts):
            wait = min(BACKOFF_SECONDS * 2**attempt, 30)
            try:
                response = self._client.post(COHERE_EMBED_URL, headers=self._headers, json=body)
            except httpx.TransportError as exc:
                log.warning("embed_retry", attempt=attempt + 1, error=type(exc).__name__)
            else:
                if response.status_code not in RETRYABLE_STATUS:
                    break
                if response.status_code == 429:
                    wait = min(
                        _retry_after(response) or RATE_LIMIT_WAIT_SECONDS, self._rate_limit_wait
                    )
                log.warning(
                    "embed_retry", attempt=attempt + 1, status=response.status_code, wait=wait
                )
            time.sleep(wait)
        else:
            raise IngestError("The embedding service is busy. Try again later.", retryable=True)

        if response.status_code != 200:
            log.error("embed_rejected", status=response.status_code)
            raise IngestError("The embedding service rejected the request.")
        vectors: list[list[float]] = response.json()["embeddings"]["float"]
        if len(vectors) != len(texts) or any(len(v) != settings.embed_dim for v in vectors):
            raise IngestError("The embedding service returned an unexpected response.")
        return vectors


@cache
def get_embedder() -> Embedder:
    return CohereEmbedder(settings.cohere_api_key.get_secret_value())


@cache
def get_query_embedder() -> Embedder:
    return CohereEmbedder(
        settings.cohere_api_key.get_secret_value(),
        max_attempts=QUERY_MAX_ATTEMPTS,
        rate_limit_wait=QUERY_RATE_LIMIT_WAIT_SECONDS,
    )


def cache_key(text: str, model: str) -> str:
    return hashlib.sha256(f"{text}\n{model}\n{CHUNKER_VERSION}".encode()).hexdigest()


def ensure_embedded(
    embedder: Embedder,
    texts: list[str],
    model: str,
    input_type: InputType,
    on_progress: Callable[[float], None] | None = None,
) -> tuple[list[str], int]:
    keys = [cache_key(t, model) for t in texts]
    with SessionLocal() as db:
        cached = set(db.scalars(FIND_CACHED, {"keys": list(set(keys))}))
    missing = list({k: t for k, t in zip(keys, texts, strict=True) if k not in cached}.items())

    for start in range(0, len(missing), BATCH_SIZE):
        batch = missing[start : start + BATCH_SIZE]
        vectors = embedder.embed([t for _, t in batch], model, input_type)
        with SessionLocal.begin() as db:
            db.execute(
                SAVE_EMBEDDING,
                [
                    {"key": key, "embedding": _vector_literal(vector)}
                    for (key, _), vector in zip(batch, vectors, strict=True)
                ],
            )
        if on_progress is not None:
            on_progress((start + len(batch)) / len(missing))
    return keys, len(missing)


def embed_query(embedder: Embedder, question: str) -> str:
    keys, _ = ensure_embedded(embedder, [question], settings.embed_query_model, "search_query")
    return keys[0]


def _retry_after(response: httpx.Response) -> float | None:
    try:
        return min(float(response.headers["retry-after"]), RATE_LIMIT_WAIT_SECONDS)
    except (KeyError, ValueError):
        return None


def _vector_literal(vector: list[float]) -> str:
    return "[" + ",".join(f"{x:.4g}" for x in vector) + "]"
