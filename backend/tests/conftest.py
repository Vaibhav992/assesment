from __future__ import annotations

import os
import subprocess
from pathlib import Path

import pytest

os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://test@localhost:5432/test")
os.environ.setdefault("COHERE_API_KEY", "not-a-real-key")
os.environ.setdefault("DEEPSEEK_API_KEY", "not-a-real-key")

FAKE_AWS_KEY = "AKIA" + "Z7QPLM3XK4TWB6RN"
FAKE_GITHUB_TOKEN = "ghp_" + "Zq8Lm2Xv9Rt4Wb7Nc1Kd5Hs3Jf6Gy0Pa2Ue8"
FAKE_DB_PASSWORD = "Xk92-" + "lpQz7mNw"
FAKE_SECRETS = (FAKE_AWS_KEY, FAKE_GITHUB_TOKEN, FAKE_DB_PASSWORD)

POISONED_FILES = {
    "app/settings.py": (
        f'AWS_ACCESS_KEY_ID = "{FAKE_AWS_KEY}"\n'
        f'DB_PASSWORD = "{FAKE_DB_PASSWORD}"\n'
        "\n\n"
        "def connect() -> bool:\n"
        "    return True\n"
    ),
    ".env": (
        f"GITHUB_TOKEN={FAKE_GITHUB_TOKEN}\n"
        f"DATABASE_URL=postgres://app:{FAKE_DB_PASSWORD}@db:5432/app\n"
    ),
    "config/application.properties": (
        f"server.port=8080\nspring.datasource.password={FAKE_DB_PASSWORD}\n"
    ),
    "src/App.java": "public class App {\n    public static void main(String[] args) {}\n}\n",
    "node_modules/lib/index.js": "module.exports = 1;\n",
    "package-lock.json": "{}\n",
    "static/app.min.js": "var a=1;\n",
}
POISONED_KEPT = {"app/settings.py", ".env", "config/application.properties", "src/App.java"}


def run_git(root: Path, *args: str, stdin: str | None = None) -> str:
    result = subprocess.run(
        ["git", *args], cwd=root, input=stdin, capture_output=True, text=True, check=True
    )
    return result.stdout.strip()


@pytest.fixture
def poisoned_repo(tmp_path: Path) -> Path:
    root = tmp_path / "poisoned"
    for path, content in POISONED_FILES.items():
        target = root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8", newline="\n")
    (root / "logo.png").write_bytes(b"\x89PNG\r\n\x1a\n\x00\x00")
    run_git(root, "init", "-q")
    run_git(root, "add", "-f", ".")
    blob = run_git(root, "hash-object", "-w", "--stdin", stdin="/etc/passwd")
    run_git(root, "update-index", "--add", "--cacheinfo", f"120000,{blob},etc-passwd")
    return root
