from __future__ import annotations

import pytest

from app.obs.logging import redact_sensitive_processor, REDACTED


class TestRedactSensitiveProcessor:
    def _run(self, event_dict: dict) -> dict:
        return redact_sensitive_processor(None, "info", event_dict)

    def test_redacts_key_matching_sensitive_pattern(self) -> None:
        result = self._run({"api_key": "sk-abc123", "event": "test"})
        assert result["api_key"] == REDACTED
        assert result["event"] == "test"

    def test_redacts_token_in_key_name(self) -> None:
        result = self._run({"auth_token": "ghp_abcdefghijklmnopqrstuvwxyz1234567890"})
        assert result["auth_token"] == REDACTED

    def test_redacts_password_in_key_name(self) -> None:
        result = self._run({"db_password": "super-secret"})
        assert result["db_password"] == REDACTED

    def test_redacts_aws_key_in_value(self) -> None:
        result = self._run({"data": "found AKIAIOSFODNN7EXAMPLE in config"})
        assert result["data"] == REDACTED

    def test_redacts_github_pat_in_value(self) -> None:
        result = self._run({"message": "token ghp_aBcDeFgHiJkLmNoPqRsTuVwXyZ1234567890"})
        assert result["message"] == REDACTED

    def test_redacts_deepseek_key_in_value(self) -> None:
        result = self._run({"info": "key is sk-abcdefghij1234567890extra"})
        assert result["info"] == REDACTED

    def test_redacts_private_key_header(self) -> None:
        result = self._run({"content": "-----BEGIN RSA PRIVATE KEY-----\nMIIE..."})
        assert result["content"] == REDACTED

    def test_preserves_safe_values(self) -> None:
        result = self._run({"event": "user_query", "repo_id": "abc-123", "latency_ms": 42})
        assert result["event"] == "user_query"
        assert result["repo_id"] == "abc-123"
        assert result["latency_ms"] == 42

    def test_handles_non_string_values(self) -> None:
        result = self._run({"count": 5, "flag": True, "items": [1, 2]})
        assert result["count"] == 5
        assert result["flag"] is True
        assert result["items"] == [1, 2]

    def test_redacts_secret_key_name_regardless_of_value(self) -> None:
        result = self._run({"secret": "harmless-looking-string"})
        assert result["secret"] == REDACTED
