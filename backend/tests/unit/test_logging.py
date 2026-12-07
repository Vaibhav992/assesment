from __future__ import annotations

import json
from typing import Any

import pytest
import structlog

from app.obs.logging import REDACTED, redact_sensitive_processor, setup_logging

FAKE_DEEPSEEK = "sk-" + "a1B2c3D4e5F6g7H8i9J0k1L2"
FAKE_AWS = "AKIA" + "IOSFODNN7EXAMPLE"
FAKE_GITHUB = "ghp_" + "aBcDeFgHiJkLmNoPqRsTuVwXyZ1234567890"


def run(event: dict[str, Any]) -> dict[str, Any]:
    return dict(redact_sensitive_processor(None, "info", event))


@pytest.mark.parametrize(
    "key",
    [
        "api_key",
        "COHERE_API_KEY",
        "apiKey",
        "access_token",
        "db_password",
        "secret",
        "authorization",
    ],
)
def test_drops_values_of_sensitive_keys(key: str) -> None:
    assert run({key: "anything"})[key] == REDACTED


@pytest.mark.parametrize(
    "key", ["tokens_in", "tokens_out", "keyword", "monkey", "event", "repo_id"]
)
def test_keeps_values_of_ordinary_keys(key: str) -> None:
    assert run({key: "value"})[key] == "value"


@pytest.mark.parametrize("secret", [FAKE_DEEPSEEK, FAKE_AWS, FAKE_GITHUB])
def test_masks_secret_inside_text_and_keeps_the_rest(secret: str) -> None:
    result = run({"message": f"failed with {secret} while cloning"})["message"]
    assert secret not in result
    assert result == f"failed with {REDACTED} while cloning"


def test_masks_password_in_database_url() -> None:
    result = run({"error": "could not connect to postgresql://app:hunter22@db:5432/codeatlas"})
    assert "hunter22" not in result["error"]
    assert "db:5432/codeatlas" in result["error"]


def test_masks_nested_values_and_private_keys() -> None:
    result = run(
        {
            "extra": {"headers": {"authorization": "Bearer x"}, "items": [FAKE_AWS]},
            "content": "-----BEGIN RSA PRIVATE KEY-----\nMIIE\n-----END RSA PRIVATE KEY-----",
        }
    )
    assert result["extra"] == {"headers": {"authorization": REDACTED}, "items": [REDACTED]}
    assert result["content"] == REDACTED


def test_keeps_non_string_values_and_commit_shas() -> None:
    sha = "3f786850e387550fdab836ed7e6dc881de23001b"
    result = run({"count": 5, "flag": True, "commit_sha": sha})
    assert result == {"count": 5, "flag": True, "commit_sha": sha}


def test_configured_logger_writes_json_without_the_fake_key(
    capsys: pytest.CaptureFixture[str],
) -> None:
    setup_logging("INFO")
    structlog.get_logger().info(
        "provider_call", api_key=FAKE_DEEPSEEK, detail=f"using {FAKE_DEEPSEEK}"
    )
    line = json.loads(capsys.readouterr().out.strip().splitlines()[-1])
    assert FAKE_DEEPSEEK not in json.dumps(line)
    assert line["event"] == "provider_call"
    assert line["level"] == "info"
