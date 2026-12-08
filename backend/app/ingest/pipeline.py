from __future__ import annotations

import tempfile
import time
import uuid
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import structlog
from sqlalchemy import delete

from app.config import settings
from app.db import queries
from app.db.models import Dependency as DependencyRow
from app.db.models import Endpoint, File, IngestJob, Repo
from app.db.session import SessionLocal
from app.ingest import secrets
from app.ingest.chunker import Chunk, chunk_file
from app.ingest.clone import shallow_clone
from app.ingest.embed import ensure_embedded, get_embedder
from app.ingest.errors import IngestError
from app.ingest.extractors.dependencies import Dependency, extract_dependencies
from app.ingest.extractors.routes import Mount, Route, apply_mounts, extract_mounts, extract_routes
from app.ingest.filters import SkipFile, language_of, read_source, skip_reason, tracked_files
from app.ingest.syntax import parse
from app.ingest.tokenize import search_terms
from app.ingest.validate import parse_repo_url
from app.obs.tracing import Trace

STEP_RETRIES = 2
RETRY_BACKOFF_SECONDS = 2.0

log = structlog.get_logger()


@dataclass(frozen=True)
class SourceFile:
    path: str
    language: str | None
    blob_sha: str
    size: int
    text: str


@dataclass
class ScanResult:
    files: list[SourceFile] = field(default_factory=list)
    skipped: Counter[str] = field(default_factory=Counter)
    redacted: Counter[str] = field(default_factory=Counter)


@dataclass
class Workspace:
    job_id: uuid.UUID
    repo_id: uuid.UUID
    repo_url: str
    root: Path
    commit_sha: str = ""
    scan: ScanResult = field(default_factory=ScanResult)
    chunks: list[Chunk] = field(default_factory=list)
    routes: list[Route] = field(default_factory=list)
    dependencies: list[Dependency] = field(default_factory=list)
    embedding_keys: list[str] = field(default_factory=list)


def scan_repo(root: Path) -> ScanResult:
    result = ScanResult()
    for tracked in tracked_files(root):
        try:
            reason = skip_reason(tracked.path, tracked.mode)
            if reason:
                raise SkipFile(reason)
            text = read_source(root, tracked.path)
        except SkipFile as skip:
            result.skipped[skip.reason] += 1
            continue
        clean, found = secrets.redact(tracked.path, text, root / tracked.path)
        result.redacted.update(found)
        result.files.append(
            SourceFile(
                path=tracked.path,
                language=language_of(tracked.path),
                blob_sha=tracked.blob_sha,
                size=len(text.encode("utf-8")),
                text=clean,
            )
        )
    return result


def step_clone(ws: Workspace) -> str:
    ws.commit_sha = shallow_clone(parse_repo_url(ws.repo_url), ws.root)
    return f"Commit {ws.commit_sha[:7]}"


def step_filter_redact(ws: Workspace) -> str:
    ws.scan = scan_repo(ws.root)
    kept = len(ws.scan.files)
    if kept == 0:
        raise IngestError("No source files left to index after filtering.")
    if kept > settings.max_repo_files:
        raise IngestError(
            f"Repository has {kept} source files; the limit is {settings.max_repo_files}."
        )
    return (
        f"{kept} files kept, {ws.scan.skipped.total()} skipped, "
        f"{ws.scan.redacted.total()} secrets redacted"
    )


def step_chunk_extract(ws: Workspace) -> str:
    mounts: list[Mount] = []
    for f in ws.scan.files:
        tree = parse(f.path, f.language, f.text)
        ws.chunks += chunk_file(f.path, f.text, tree)
        ws.routes += extract_routes(f.path, f.language, tree)
        mounts += extract_mounts(f.language, tree)
        ws.dependencies += extract_dependencies(f.path, f.text)
    ws.routes = apply_mounts(ws.routes, mounts)
    return (
        f"{len(ws.chunks)} chunks, {len(ws.routes)} endpoints, {len(ws.dependencies)} dependencies"
    )


def step_embed(ws: Workspace) -> str:
    def progress(done: float) -> None:
        queries.update_step(ws.job_id, "embed", {"progress": round(done, 2)})

    texts = [f"{c.header}\n{c.content}" for c in ws.chunks]
    ws.embedding_keys, fresh = ensure_embedded(
        get_embedder(), texts, settings.embed_doc_model, "search_document", progress
    )
    return f"{len(texts)} chunks embedded, {len(texts) - fresh} from cache"


def step_ready(ws: Workspace) -> str:
    file_ids = {f.path: uuid.uuid4() for f in ws.scan.files}
    with SessionLocal.begin() as db:
        for table in (File, Endpoint, DependencyRow):
            db.execute(delete(table).where(table.repo_id == ws.repo_id))
        db.add_all(
            File(
                id=file_ids[f.path],
                repo_id=ws.repo_id,
                path=f.path,
                language=f.language,
                blob_sha=f.blob_sha,
                size=f.size,
            )
            for f in ws.scan.files
        )
        db.flush()
        if ws.chunks:
            db.execute(
                queries.INSERT_CHUNK,
                [
                    {
                        "id": uuid.uuid4(),
                        "repo_id": ws.repo_id,
                        "file_id": file_ids[c.path],
                        "path": c.path,
                        "kind": c.kind,
                        "symbol": c.symbol and c.symbol[:512],
                        "start_line": c.start_line,
                        "end_line": c.end_line,
                        "header": c.header,
                        "content": c.content,
                        "content_hash": c.content_hash,
                        "terms": search_terms(f"{c.header}\n{c.content}"),
                        "embedding_key": key,
                    }
                    for c, key in zip(ws.chunks, ws.embedding_keys, strict=True)
                ],
            )
        db.add_all(
            Endpoint(
                repo_id=ws.repo_id,
                method=r.method[:10],
                path=r.path[:2048],
                handler=r.handler[:512],
                file=r.file,
                line=r.line,
            )
            for r in ws.routes
        )
        db.add_all(
            DependencyRow(
                repo_id=ws.repo_id,
                ecosystem=d.ecosystem,
                name=d.name[:512],
                version=d.version and d.version[:100],
                scope=d.scope and d.scope[:50],
                file=d.file,
            )
            for d in ws.dependencies
        )
        repo = db.get_one(Repo, ws.repo_id)
        repo.commit_sha = ws.commit_sha
        repo.file_count = len(ws.scan.files)
        repo.status = "indexed"
    return f"{len(ws.scan.files)} files, {len(ws.chunks)} chunks indexed"


STEPS: list[tuple[str, Callable[[Workspace], str]]] = [
    ("clone", step_clone),
    ("filter_redact", step_filter_redact),
    ("chunk_extract", step_chunk_extract),
    ("embed", step_embed),
    ("ready", step_ready),
]
STEP_NAMES = [name for name, _ in STEPS]
STEP_TRACE: dict[str, dict[str, Any]] = {
    "clone": {"name": "clone-repository", "as_type": "tool"},
    "filter_redact": {"name": "redact-secrets", "as_type": "guardrail"},
    "chunk_extract": {"name": "chunk-and-extract", "as_type": "span"},
    "embed": {"name": "embed-chunks", "as_type": "embedding", "model": settings.embed_doc_model},
    "ready": {"name": "store-index", "as_type": "span"},
}
CRASHED_MESSAGE = "Indexing failed unexpectedly. Please try again later."


def run_job(job_id: uuid.UUID) -> None:
    with SessionLocal() as db:
        repo = db.get_one(Repo, db.get_one(IngestJob, job_id).repo_id)
        repo_id, repo_url = repo.id, repo.url
    job_log = log.bind(job_id=str(job_id), repo=repo_url)
    job_log.info("ingest_started")
    queries.reset_steps(job_id, STEP_NAMES)
    trace = Trace(
        "index-repository",
        input={"repo": repo_url},
        metadata={"job_id": str(job_id), "repo_id": str(repo_id)},
    )
    failure: str | None = None

    with tempfile.TemporaryDirectory(prefix="codeatlas-", ignore_cleanup_errors=True) as tmp:
        ws = Workspace(job_id, repo_id, repo_url, Path(tmp) / "repo")
        for name, step in STEPS:
            queries.update_step(job_id, name, {"state": "running"})
            started = time.monotonic()
            with trace.span(**STEP_TRACE[name]) as span:
                try:
                    detail = _run_with_retries(name, step, ws, job_log)
                    span.update(output=detail)
                except IngestError as exc:
                    job_log.warning("ingest_failed", step=name, error=exc.message)
                    failure = exc.message
                except Exception:
                    job_log.exception("ingest_crashed", step=name)
                    failure = CRASHED_MESSAGE
                if failure:
                    span.update(level="ERROR", status_message=failure)
            if failure:
                queries.fail_job(job_id, failure)
                trace.end(level="ERROR", status_message=failure)
                return
            duration_ms = int((time.monotonic() - started) * 1000)
            queries.update_step(
                job_id, name, {"state": "done", "detail": detail, "durationMs": duration_ms}
            )
            job_log.info("ingest_step_done", step=name, detail=detail, duration_ms=duration_ms)

    queries.finish_job(job_id)
    trace.end(
        output={
            "files": len(ws.scan.files),
            "chunks": len(ws.chunks),
            "skipped": dict(ws.scan.skipped),
            "secrets_redacted": sum(ws.scan.redacted.values()),
        }
    )
    job_log.info(
        "ingest_finished",
        files=len(ws.scan.files),
        skipped=dict(ws.scan.skipped),
        redacted=dict(ws.scan.redacted),
    )


def _run_with_retries(
    name: str, step: Callable[[Workspace], str], ws: Workspace, job_log: Any
) -> str:
    for attempt in range(STEP_RETRIES + 1):
        last = attempt == STEP_RETRIES
        try:
            return step(ws)
        except IngestError as exc:
            if not exc.retryable or last:
                raise
            job_log.warning("ingest_step_retry", step=name, attempt=attempt + 1, error=exc.message)
        except Exception:
            if last:
                raise
            job_log.warning("ingest_step_retry", step=name, attempt=attempt + 1, exc_info=True)
        time.sleep(RETRY_BACKOFF_SECONDS * (attempt + 1))
        queries.heartbeat(ws.job_id)
    raise AssertionError("unreachable")
