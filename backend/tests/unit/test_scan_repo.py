from __future__ import annotations

from collections import Counter
from pathlib import Path

from app.ingest.pipeline import scan_repo
from tests.conftest import FAKE_SECRETS, POISONED_FILES, POISONED_KEPT


def test_poisoned_repo_keeps_no_secret_and_skips_the_symlink(poisoned_repo: Path) -> None:
    result = scan_repo(poisoned_repo)

    assert {f.path for f in result.files} == POISONED_KEPT
    assert result.skipped == Counter(
        {"symlink": 1, "vendored_or_build": 1, "lockfile": 1, "minified": 1, "binary": 1}
    )
    everything = "\n".join(f.text for f in result.files)
    for secret in FAKE_SECRETS:
        assert secret not in everything
    assert "/etc/passwd" not in everything
    assert result.redacted.total() >= 5


def test_redaction_keeps_code_and_line_numbers(poisoned_repo: Path) -> None:
    settings_py = next(f for f in scan_repo(poisoned_repo).files if f.path == "app/settings.py")
    original = POISONED_FILES["app/settings.py"]
    assert settings_py.text.count("\n") == original.count("\n")
    assert settings_py.text.splitlines()[4] == "def connect() -> bool:"
    assert settings_py.language == "python"
