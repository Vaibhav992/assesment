from __future__ import annotations

import uuid
from dataclasses import dataclass

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.ingest.embed import Embedder, embed_query
from app.ingest.tokenize import query_terms
from app.retrieval.fusion import rrf

CANDIDATES = 50

SEARCH = text(
    """
    WITH dense AS (
        SELECT id, row_number() OVER (ORDER BY distance) AS rank
        FROM (
            SELECT c.id,
                   c.embedding <=> (SELECT embedding FROM embedding_cache WHERE key = :query_key)
                       AS distance
            FROM chunks c
            WHERE c.repo_id = :repo_id AND c.embedding IS NOT NULL
            ORDER BY distance
            LIMIT :candidates
        ) nearest
    ),
    lexical AS (
        SELECT id, row_number() OVER (ORDER BY score DESC, id) AS rank
        FROM (
            SELECT c.id, ts_rank_cd(c.search_tsv, query) AS score
            FROM chunks c, to_tsquery('simple', :tsquery) AS query
            WHERE c.repo_id = :repo_id AND c.search_tsv @@ query
            ORDER BY score DESC, c.id
            LIMIT :candidates
        ) matched
    )
    SELECT c.id, c.path, c.start_line, c.end_line, c.header, c.content,
           dense.rank AS dense_rank, lexical.rank AS lexical_rank
    FROM chunks c
    LEFT JOIN dense ON dense.id = c.id
    LEFT JOIN lexical ON lexical.id = c.id
    WHERE c.repo_id = :repo_id AND (dense.id IS NOT NULL OR lexical.id IS NOT NULL)
    """
)
FILTERED_VECTOR_SCAN = text(
    "SELECT set_config('hnsw.iterative_scan', 'strict_order', true), "
    "set_config('hnsw.ef_search', '200', true)"
)


@dataclass(frozen=True)
class Hit:
    chunk_id: uuid.UUID
    path: str
    start_line: int
    end_line: int
    header: str
    content: str
    score: float


def search(
    db: Session, repo_id: uuid.UUID, question: str, embedder: Embedder, limit: int = CANDIDATES
) -> list[Hit]:
    params = {
        "repo_id": repo_id,
        "query_key": embed_query(embedder, question),
        "tsquery": " | ".join(query_terms(question)),
        "candidates": CANDIDATES,
    }
    db.execute(FILTERED_VECTOR_SCAN)
    rows = db.execute(SEARCH, params).all()

    dense = {row.id: row.dense_rank for row in rows if row.dense_rank is not None}
    lexical = {row.id: row.lexical_rank for row in rows if row.lexical_rank is not None}
    scores = rrf(dense, lexical)
    hits = [
        Hit(row.id, row.path, row.start_line, row.end_line, row.header, row.content, scores[row.id])
        for row in rows
    ]
    hits.sort(key=lambda hit: hit.score, reverse=True)
    return hits[:limit]
