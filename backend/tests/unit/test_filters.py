from __future__ import annotations

import os
from pathlib import Path

import pytest

from app.config import settings
from app.ingest.filters import (
    SYMLINK_MODE,
    SkipFile,
    language_of,
    read_source,
    skip_reason,
    tracked_files,
)


@pytest.mark.parametrize(
    ("path", "mode", "reason"),
    [
        ("node_modules/react/index.js", "100644", "vendored_or_build"),
        ("web/dist/app.js", "100644", "vendored_or_build"),
        ("vendor/github.com/x/y.go", "100644", "vendored_or_build"),
        ("package-lock.json", "100644", "lockfile"),
        ("backend/uv.lock", "100644", "lockfile"),
        ("static/app.min.js", "100644", "minified"),
        ("static/app.js.map", "100644", "minified"),
        ("docs/logo.PNG", "100644", "binary"),
        ("lib/tool.jar", "100644", "binary"),
        ("link-to-passwd", SYMLINK_MODE, "symlink"),
        ("third-party-module", "160000", "submodule"),
        ("src/main/java/App.java", "100644", None),
        ("build.gradle", "100644", None),
        (".github/workflows/ci.yml", "100755", None),
    ],
)
def test_skip_rules(path: str, mode: str, reason: str | None) -> None:
    assert skip_reason(path, mode) == reason


def test_reads_plain_text(tmp_path: Path) -> None:
    (tmp_path / "ok.py").write_bytes(b"print('hi')\n")
    assert read_source(tmp_path, "ok.py") == "print('hi')\n"


@pytest.mark.parametrize(
    ("name", "content", "reason"),
    [
        ("blob.dat", b"abc\x00def", "binary"),
        ("bundle.js", b"var a=1;" * 1000, "minified"),
        ("big.txt", b"x\n" * 6000, "too_large"),
    ],
)
def test_refuses_unreadable_files(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, name: str, content: bytes, reason: str
) -> None:
    monkeypatch.setattr(settings, "max_file_bytes", 10_000)
    (tmp_path / name).write_bytes(content)
    with pytest.raises(SkipFile) as skipped:
        read_source(tmp_path, name)
    assert skipped.value.reason == reason


def test_refuses_symlinks_on_disk(tmp_path: Path) -> None:
    outside = tmp_path / "outside.txt"
    outside.write_text("secret", encoding="utf-8")
    repo = tmp_path / "repo"
    repo.mkdir()
    try:
        os.symlink(outside, repo / "link.txt")
    except OSError:
        pytest.skip("this machine does not allow creating symlinks")
    with pytest.raises(SkipFile) as skipped:
        read_source(repo, "link.txt")
    assert skipped.value.reason == "symlink"


def test_lists_symlinks_from_git_index_with_their_mode(poisoned_repo: Path) -> None:
    modes = {f.path: f.mode for f in tracked_files(poisoned_repo)}
    assert modes["etc-passwd"] == SYMLINK_MODE
    assert modes["src/App.java"] == "100644"


@pytest.mark.parametrize(
    ("path", "language"),
    [("a/B.java", "java"), ("x.tsx", "typescript"), ("Dockerfile", "dockerfile"), ("x.bin", None)],
)
def test_language_of(path: str, language: str | None) -> None:
    assert language_of(path) == language
