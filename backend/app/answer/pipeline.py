from __future__ import annotations

import time
import uuid
from collections import defaultdict
from collections.abc import Generator, Iterator
from contextlib import closing
from dataclasses import dataclass
from typing import Any

import openai
import structlog
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.answer.context import (
    ANSWER_PROMPT_VERSION,
    Source,
    build_messages,
    select_sources,
)
from app.answer.llm import Usage, cost_usd, get_llm
from app.answer.router import (
    ROUTER_PROMPT_VERSION,
    HistoryTurn,
    Route,
    route,
    router_messages,
)
from app.answer.verify import MarkerFilter, verify
from app.config import settings
from app.db.models import Chunk, Dependency, Endpoint, Repo
from app.db.session import SessionLocal
from app.guard.input import UNSAFE_MESSAGE, is_secret_fishing
from app.guard.output import leaks_secret
from app.ingest.embed import get_query_embedder
from app.ingest.errors import IngestError
from app.obs.tracing import Trace, content, in_one_context
from app.retrieval.hybrid import Hit, search
from app.retrieval.rerank import get_reranker, try_rerank

Event = dict[str, Any]
Outcome = Generator[Event, None, str]

NEAREST = 3
LIST_LIMIT = 300
README_NAMES = ("readme.md", "readme.rst", "readme.txt", "readme")
README_CHUNKS = 2
LEAK_MESSAGE = "The answer was withheld because it looked like it contained a secret value."
TIMEOUT_MESSAGE = "The answer model did not respond in time. Try again."
LLM_MESSAGE = "The answer model is unavailable right now. Try again in a moment."
FAILED_MESSAGE = "Something went wrong while answering. Quote the request id if it keeps happening."

log = structlog.get_logger()


@dataclass(frozen=True)
class Ask:
    repo_id: uuid.UUID
    question: str
    history: list[HistoryTurn]
    request_id: str
    session_id: str | None = None


@dataclass
class Reply:
    text: str = ""
    refusal: Event | None = None

    def relay(self, steps: Outcome) -> Outcome:
        while True:
            try:
                event = next(steps)
            except StopIteration as stop:
                return str(stop.value)
            if event["type"] == "token":
                self.text += event["text"]
            elif event["type"] == "refused":
                self.refusal = event
            yield event


def answer(ask: Ask) -> Iterator[Event]:
    return in_one_context(_traced_answer(ask))


def _traced_answer(ask: Ask) -> Generator[Event, None, None]:
    started = time.monotonic()
    usage = Usage()
    trace = Trace(
        "answer-question",
        input=content(ask.question),
        session_id=ask.session_id,
        metadata={"repo_id": str(ask.repo_id), "request_id": ask.request_id},
    )
    reply = Reply()
    outcome = "error"
    failure: str | None = None
    try:
        with SessionLocal() as db:
            repo = db.get(Repo, ask.repo_id)
            if repo is None:
                raise LookupError("repository disappeared")
            with closing(_answer(db, repo, ask, usage, trace)) as steps:
                outcome = yield from reply.relay(steps)
    except Exception as exc:
        log.exception("ask_failed")
        failure = type(exc).__name__
        yield {"type": "error", "message": _error_message(exc), "requestId": ask.request_id}
    finally:
        refusal = reply.refusal or {}
        trace.score("refused", 1.0 if outcome == "refused" else 0.0)
        trace.end(
            output=refusal.get("message") or content(reply.text),
            metadata={"outcome": outcome, "refusal_reason": refusal.get("reason")},
            level="ERROR" if failure else None,
            status_message=failure,
        )
    yield {
        "type": "done",
        "traceId": trace.id,
        "tokensIn": usage.tokens_in,
        "tokensOut": usage.tokens_out,
        "costUsd": round(cost_usd(usage), 6),
        "latencyMs": int((time.monotonic() - started) * 1000),
    }


def _answer(db: Session, repo: Repo, ask: Ask, usage: Usage, trace: Trace) -> Outcome:
    with trace.span("check-question", as_type="guardrail", input=content(ask.question)) as span:
        blocked = is_secret_fishing(ask.question)
        span.update(output={"blocked": blocked})
    if blocked:
        return (yield from _refuse("unsafe", UNSAFE_MESSAGE))

    with trace.span(
        "route-question",
        as_type="generation",
        model=settings.llm_router_model,
        version=ROUTER_PROMPT_VERSION,
        model_parameters={"temperature": 0},
        input=content(router_messages(repo.full_name, ask.question, ask.history)),
    ) as span:
        before = Usage(usage.tokens_in, usage.tokens_out)
        decision, used_llm = route(get_llm(), repo.full_name, ask.question, ask.history, usage)
        spent = _delta(before, usage)
        span.update(
            output=content(decision.model_dump()),
            metadata={"intent": decision.intent, "in_scope": decision.in_scope},
            level="DEFAULT" if used_llm else "WARNING",
            status_message=None if used_llm else "router fell back to rules",
            usage_details=spent,
            cost_details=_cost(spent),
        )

    if not decision.in_scope or decision.intent == "out_of_scope":
        return (
            yield from _refuse(
                "out_of_scope",
                f"This question isn't about {repo.full_name}. Ask about its code: "
                "a class, a flow, an endpoint or a dependency.",
            )
        )
    if decision.intent == "list_endpoints":
        with trace.span("list-endpoints", as_type="retriever"):
            return (yield from _list_endpoints(db, repo))
    if decision.intent == "list_dependencies":
        with trace.span("list-dependencies", as_type="retriever"):
            return (yield from _list_dependencies(db, repo))
    return (yield from _grounded(db, repo, decision, usage, trace))


def _grounded(db: Session, repo: Repo, decision: Route, usage: Usage, trace: Trace) -> Outcome:
    query = decision.standalone_query
    with trace.span(
        "retrieve-context",
        as_type="retriever",
        input=content(query),
        metadata={"embed_model": settings.embed_query_model, "intent": decision.intent},
    ) as span:
        hits = search(db, repo.id, query, get_query_embedder())
        if decision.intent == "overview":
            hits = _readme(db, repo.id) + hits
        span.update(output=[_location(h) for h in hits])
    db.close()

    with trace.span(
        "rerank-context",
        as_type="retriever",
        input=content(query),
        metadata={"model": settings.rerank_model, "top_n": settings.rerank_top_n},
    ) as span:
        ranked = try_rerank(
            get_reranker(), query, [f"{h.header}\n{h.content}" for h in hits], settings.rerank_top_n
        )
        best = ranked[0][1] if ranked else None
        top = [hits[i] for i, _ in ranked] if ranked else hits[: settings.rerank_top_n]
        span.update(
            output=[{"source": _location(hits[i]), "score": round(score, 3)} for i, score in ranked]
            if ranked
            else [_location(h) for h in top],
            metadata={"skipped": ranked is None, "best_score": best},
            level="DEFAULT" if ranked else "WARNING",
            status_message=None if ranked else "rerank unavailable, kept search order",
        )

    if not top or (best is not None and best < settings.not_found_threshold):
        return (
            yield from _refuse(
                "not_found",
                f"Nothing in {repo.full_name} answers this with enough confidence. "
                "These parts of the code came closest.",
                _nearest(select_sources(top)),
            )
        )

    sources = select_sources(top)
    yield {"type": "sources", "sources": [s.ref() for s in sources]}

    messages = build_messages(repo.full_name, sources, query)
    markers = MarkerFilter({s.id for s in sources})
    text = ""
    with trace.span(
        "generate-answer",
        as_type="generation",
        model=settings.llm_answer_model,
        version=ANSWER_PROMPT_VERSION,
        model_parameters={"temperature": 0.1},
        input=content(messages),
    ) as span:
        before = Usage(usage.tokens_in, usage.tokens_out)
        for piece in get_llm().stream(settings.llm_answer_model, messages, usage):
            clean = markers.feed(piece)
            if not clean:
                continue
            text += clean
            if leaks_secret(text):
                span.update(level="WARNING", status_message="output withheld")
                return (yield from _refuse("unsafe", LEAK_MESSAGE, include_sources=False))
            yield {"type": "token", "text": clean}
        tail = markers.flush()
        if tail:
            text += tail
            yield {"type": "token", "text": tail}
        spent = _delta(before, usage)
        span.update(output=content(text), usage_details=spent, cost_details=_cost(spent))

    with trace.span("check-answer", as_type="guardrail", input=content(text)) as span:
        leaked = leaks_secret(text)
        span.update(output={"blocked": leaked})
    if leaked:
        return (yield from _refuse("unsafe", LEAK_MESSAGE, include_sources=False))

    with trace.span("verify-citations", as_type="evaluator") as span:
        citations = verify(text, sources, repo.commit_sha or "")
        verified = sum(1 for c in citations if c["verified"])
        span.update(
            output=[
                {
                    "source": f"{c['path']}:{c['startLine']}-{c['endLine']}",
                    "verified": c["verified"],
                    "claim": content(c["claim"]),
                }
                for c in citations
            ],
            metadata={"citations": len(citations), "verified": verified},
        )
    if not citations:
        return (
            yield from _refuse(
                "not_found",
                f"The answer could not be tied to cited lines in {repo.full_name}, so it was "
                "withheld. These parts of the code came closest.",
                _nearest(sources),
                include_sources=False,
            )
        )
    trace.score("citation_validity", verified / len(citations))
    yield {"type": "citations", "citations": citations}
    return "answered"


def _list_endpoints(db: Session, repo: Repo) -> Outcome:
    total = db.scalar(select(func.count()).where(Endpoint.repo_id == repo.id)) or 0
    rows = db.scalars(
        select(Endpoint)
        .where(Endpoint.repo_id == repo.id)
        .order_by(Endpoint.file, Endpoint.line)
        .limit(LIST_LIMIT)
    ).all()
    if not rows:
        return (
            yield from _refuse(
                "not_found",
                f"No HTTP endpoints were found in {repo.full_name}. Route extraction covers "
                "Spring, FastAPI, Flask and Express.",
            )
        )
    groups: dict[str, list[Endpoint]] = defaultdict(list)
    for row in rows:
        groups[row.file].append(row)
    sources = [
        Source(f"S{i}", file, items[0].line, items[-1].line, "")
        for i, (file, items) in enumerate(groups.items(), start=1)
    ]
    shown = f", showing the first {len(rows)}" if total > len(rows) else ""
    lines = [f"`{repo.full_name}` exposes {total} HTTP {_plural(total, 'endpoint')}{shown}."]
    for source, items in zip(sources, groups.values(), strict=True):
        lines.append(f"\n**`{source.path}`** [{source.id}]\n")
        lines.extend(f"- `{e.method} {e.path}` → `{e.handler}` (line {e.line})" for e in items)
    claims = {
        s.id: f"{len(items)} {_plural(len(items), 'endpoint')} declared in {s.path}."
        for s, items in zip(sources, groups.values(), strict=True)
    }
    return (yield from _listed(repo, sources, lines, claims))


def _list_dependencies(db: Session, repo: Repo) -> Outcome:
    total = db.scalar(select(func.count()).where(Dependency.repo_id == repo.id)) or 0
    rows = db.scalars(
        select(Dependency)
        .where(Dependency.repo_id == repo.id)
        .order_by(Dependency.file, Dependency.ecosystem, Dependency.name)
        .limit(LIST_LIMIT)
    ).all()
    if not rows:
        return (
            yield from _refuse(
                "not_found",
                f"No dependency manifests were found in {repo.full_name}.",
            )
        )
    groups: dict[str, list[Dependency]] = defaultdict(list)
    for row in rows:
        groups[row.file].append(row)
    ends = dict(
        db.execute(
            select(Chunk.path, func.max(Chunk.end_line))
            .where(Chunk.repo_id == repo.id, Chunk.path.in_(list(groups)))
            .group_by(Chunk.path)
        )
        .tuples()
        .all()
    )
    sources = [
        Source(f"S{i}", file, 1, ends.get(file) or 1, "") for i, file in enumerate(groups, start=1)
    ]
    shown = f", showing the first {len(rows)}" if total > len(rows) else ""
    lines = [f"`{repo.full_name}` declares {total} {_plural(total, 'dependency')}{shown}."]
    for source, items in zip(sources, groups.values(), strict=True):
        lines.append(f"\n**`{source.path}`** ({items[0].ecosystem}) [{source.id}]\n")
        lines.extend(
            f"- `{d.name}`"
            + (f" {d.version}" if d.version else "")
            + (f" ({d.scope})" if d.scope else "")
            for d in items
        )
    claims = {
        s.id: f"{len(items)} {_plural(len(items), 'dependency')} declared in {s.path}."
        for s, items in zip(sources, groups.values(), strict=True)
    }
    return (yield from _listed(repo, sources, lines, claims))


def _listed(repo: Repo, sources: list[Source], lines: list[str], claims: dict[str, str]) -> Outcome:
    yield {"type": "sources", "sources": [s.ref() for s in sources]}
    for line in lines:
        yield {"type": "token", "text": line + "\n"}
    citations = [
        {
            **s.ref(),
            "sha": repo.commit_sha or "",
            "verified": True,
            "trimmed": False,
            "claim": claims[s.id],
        }
        for s in sources
    ]
    yield {"type": "citations", "citations": citations}
    return "answered"


def _refuse(
    reason: str,
    message: str,
    nearest: list[dict[str, object]] | None = None,
    include_sources: bool = True,
) -> Outcome:
    if include_sources:
        yield {"type": "sources", "sources": []}
    event: Event = {"type": "refused", "reason": reason, "message": message}
    if nearest:
        event["nearest"] = nearest
    yield event
    return "refused"


def _nearest(sources: list[Source]) -> list[dict[str, object]]:
    return [{**s.ref(), "id": f"N{i}"} for i, s in enumerate(sources[:NEAREST], start=1)]


def _readme(db: Session, repo_id: uuid.UUID) -> list[Hit]:
    rows = db.scalars(
        select(Chunk)
        .where(Chunk.repo_id == repo_id, func.lower(Chunk.path).in_(README_NAMES))
        .order_by(Chunk.start_line)
        .limit(README_CHUNKS)
    ).all()
    return [Hit(c.id, c.path, c.start_line, c.end_line, c.header, c.content, 0.0) for c in rows]


def _delta(before: Usage, after: Usage) -> dict[str, int]:
    return {
        "input": after.tokens_in - before.tokens_in,
        "output": after.tokens_out - before.tokens_out,
    }


def _cost(spent: dict[str, int]) -> dict[str, float]:
    return {
        "input": spent["input"] * settings.llm_usd_per_mtok_in / 1_000_000,
        "output": spent["output"] * settings.llm_usd_per_mtok_out / 1_000_000,
    }


def _location(hit: Hit) -> str:
    return f"{hit.path}:{hit.start_line}-{hit.end_line}"


def _plural(count: int, word: str) -> str:
    if count == 1:
        return word
    return word[:-1] + "ies" if word.endswith("y") else word + "s"


def _error_message(exc: Exception) -> str:
    if isinstance(exc, IngestError):
        return str(exc)
    if isinstance(exc, openai.APITimeoutError):
        return TIMEOUT_MESSAGE
    if isinstance(exc, openai.OpenAIError):
        return LLM_MESSAGE
    return FAILED_MESSAGE
