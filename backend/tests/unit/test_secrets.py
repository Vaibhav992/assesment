from __future__ import annotations

from collections import Counter
from pathlib import Path

import pytest

from app.ingest.secrets import redact
from tests.conftest import FAKE_AWS_KEY, FAKE_DB_PASSWORD, FAKE_GITHUB_TOKEN

FAKE_SK = "sk-" + "a1B2c3D4e5F6g7H8i9J0k1L2"


@pytest.mark.parametrize(
    ("path", "text", "kind", "secret"),
    [
        ("aws.py", f'client = boto3.client(key="{FAKE_AWS_KEY}")', "aws_access_key", FAKE_AWS_KEY),
        ("ci.sh", f"export GH={FAKE_GITHUB_TOKEN}", "github_token", FAKE_GITHUB_TOKEN),
        ("llm.py", f'OpenAI(api_key="{FAKE_SK}")', "api_key", FAKE_SK),
        (
            "db.py",
            f'URL = "postgresql://app:{FAKE_DB_PASSWORD}@db:5432/app"',
            "url_password",
            FAKE_DB_PASSWORD,
        ),
        ("settings.py", f'DB_PASSWORD = "{FAKE_DB_PASSWORD}"', "assigned_secret", FAKE_DB_PASSWORD),
        ("app.ts", f"const apiKey = '{FAKE_DB_PASSWORD}'", "assigned_secret", FAKE_DB_PASSWORD),
        (
            "application.properties",
            f"spring.datasource.password={FAKE_DB_PASSWORD}",
            "config_secret",
            FAKE_DB_PASSWORD,
        ),
        ("app.yml", f"db:\n  password: {FAKE_DB_PASSWORD}\n", "config_secret", FAKE_DB_PASSWORD),
        (".env.local", f"STRIPE_KEY={FAKE_DB_PASSWORD}", "env_value", FAKE_DB_PASSWORD),
    ],
)
def test_redacts_secret_with_its_type(path: str, text: str, kind: str, secret: str) -> None:
    clean, counts = redact(path, text)
    assert secret not in clean
    assert f"[REDACTED:{kind}]" in clean
    assert counts == Counter({kind: 1})


def test_env_files_redact_every_value_but_keep_names() -> None:
    clean, counts = redact(".env", "PORT=8080\nEMPTY=\nexport TOKEN=abc123\n")
    assert clean == "PORT=[REDACTED:env_value]\nEMPTY=\nexport TOKEN=[REDACTED:env_value]\n"
    assert counts == Counter({"env_value": 2})


def test_private_key_block_keeps_line_numbers() -> None:
    text = (
        "before\n-----BEGIN RSA PRIVATE KEY-----\nMIIEow\nIBAAK\n"
        "-----END RSA PRIVATE KEY-----\nafter\n"
    )
    clean, counts = redact("key.pem", text)
    assert counts["private_key"] == 1
    assert "MIIEow" not in clean
    assert clean.count("\n") == text.count("\n")
    assert clean.splitlines()[-1] == "after"


def test_leaves_ordinary_code_untouched() -> None:
    code = (
        "def login(password: str, token: str) -> bool:\n"
        "    return check(password, token)\n"
        "\n"
        'headers = {"Authorization": f"Bearer {token}"}\n'
        'sha = "3f786850e387550fdab836ed7e6dc881de23001b"\n'
    )
    assert redact("auth.py", code, None) == (code, Counter())


def test_detector_finding_is_replaced_only_as_a_whole_token(tmp_path: Path) -> None:
    text = 'db:\n  username: "user"\n  password: "pass"\nsecretKeyRef:\n  key: password\n'
    path = tmp_path / "db.yml"
    path.write_text(text, encoding="utf-8")
    clean, counts = redact("k8s/db.yml", text, path)
    assert 'password: "[REDACTED:secret_keyword]"' in clean
    assert "  key: password" in clean
    assert counts["secret_keyword"] == 1
