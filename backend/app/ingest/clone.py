from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

import structlog

from app.config import settings
from app.ingest.errors import IngestError
from app.ingest.validate import RepoRef

GIT_ENV = {
    **os.environ,
    "GIT_TERMINAL_PROMPT": "0",
    "GIT_LFS_SKIP_SMUDGE": "1",
    "GIT_CONFIG_NOSYSTEM": "1",
}
GIT_SAFE_CONFIG = (
    "-c",
    "core.symlinks=false",
    "-c",
    "protocol.allow=never",
    "-c",
    "protocol.https.allow=always",
)
PERMANENT_CLONE_ERRORS = (
    "not found",
    "terminal prompts disabled",
    "authentication failed",
    "could not read username",
)

log = structlog.get_logger()


def git(*args: str, cwd: Path | None = None, timeout: float = 60) -> str:
    result = subprocess.run(
        ["git", *GIT_SAFE_CONFIG, *args],
        cwd=cwd,
        env=GIT_ENV,
        capture_output=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
        check=True,
    )
    return result.stdout


def shallow_clone(repo: RepoRef, dest: Path) -> str:
    shutil.rmtree(dest, ignore_errors=True)
    try:
        git(
            "clone",
            "--depth",
            "1",
            "--single-branch",
            "--no-tags",
            repo.clone_url,
            str(dest),
            timeout=settings.clone_timeout_seconds,
        )
    except subprocess.TimeoutExpired as exc:
        raise IngestError(
            f"Cloning took longer than {settings.clone_timeout_seconds}s. "
            "The repository is probably too large."
        ) from exc
    except subprocess.CalledProcessError as exc:
        stderr = (exc.stderr or "").strip()
        log.warning("clone_failed", repo=repo.full_name, stderr=stderr[-500:])
        if any(marker in stderr.lower() for marker in PERMANENT_CLONE_ERRORS):
            raise IngestError(
                f"Could not clone {repo.full_name}. Check that it exists and is public."
            ) from exc
        raise IngestError(
            f"Could not clone {repo.full_name}. Try again in a moment.", retryable=True
        ) from exc

    size_mb = directory_size_mb(dest)
    if size_mb > settings.max_repo_mb:
        raise IngestError(
            f"Repository is {size_mb:.0f} MB; the limit is {settings.max_repo_mb} MB."
        )
    return git("rev-parse", "HEAD", cwd=dest).strip()


def directory_size_mb(root: Path) -> float:
    total = sum(p.lstat().st_size for p in root.rglob("*") if not p.is_symlink() and p.is_file())
    return total / 1_000_000
