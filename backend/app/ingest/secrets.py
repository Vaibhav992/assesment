from __future__ import annotations

import re
from collections import Counter
from pathlib import Path, PurePosixPath

from detect_secrets.core.secrets_collection import SecretsCollection
from detect_secrets.settings import default_settings

SECRET_NAME = (
    r"[\w.-]*(?:password|passwd|pwd|secret|token|api[_.-]?key|apikey|access[_.-]?key"
    r"|private[_.-]?key|credentials?)[\w.-]*"
)
CONFIG_SUFFIXES = frozenset({".properties", ".yml", ".yaml", ".ini", ".cfg", ".conf", ".toml"})
IGNORED_DETECTOR_TYPES = frozenset({"Hex High Entropy String"})
MIN_SECRET_CHARS = 4

TOKEN_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "private_key",
        re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----"),
    ),
    ("aws_access_key", re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")),
    (
        "github_token",
        re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})\b"),
    ),
    ("api_key", re.compile(r"\bsk-[A-Za-z0-9_-]{20,}")),
    ("slack_token", re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}")),
    ("google_api_key", re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b")),
    ("jwt", re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}")),
    ("url_password", re.compile(r"://[^\s:/@'\"]+:(?P<secret>[^\s@/'\"]+)@")),
)

NOT_REDACTED = r"(?!\[REDACTED:)"
QUOTED_ASSIGNMENT = re.compile(
    rf"(?i)\b{SECRET_NAME}[ \t]*(?:=|:|:=|=>)[ \t]*(['\"])"
    rf"(?P<secret>{NOT_REDACTED}[^'\"\s]{{6,}})\1"
)
UNQUOTED_CONFIG = re.compile(
    rf"(?im)^[ \t]*-?[ \t]*{SECRET_NAME}[ \t]*[:=][ \t]*"
    rf"(?P<secret>{NOT_REDACTED}[^\s#'\"][^\s#]{{3,}})"
)
ENV_ASSIGNMENT = re.compile(
    rf"(?m)^[ \t]*(?:export[ \t]+)?[A-Za-z_][A-Za-z0-9_.]*[ \t]*=[ \t]*"
    rf"(?P<secret>{NOT_REDACTED}[^\s#].*?)[ \t]*$"
)


def redact(path: str, text: str, file_on_disk: Path | None = None) -> tuple[str, Counter[str]]:
    counts: Counter[str] = Counter()
    for kind, pattern in TOKEN_PATTERNS:
        text = _replace(pattern, kind, text, counts)

    name = PurePosixPath(path).name.lower()
    if name == ".env" or name.startswith(".env."):
        text = _replace(ENV_ASSIGNMENT, "env_value", text, counts)
    else:
        text = _replace(QUOTED_ASSIGNMENT, "assigned_secret", text, counts)
        if PurePosixPath(name).suffix in CONFIG_SUFFIXES:
            text = _replace(UNQUOTED_CONFIG, "config_secret", text, counts)

    if file_on_disk is not None:
        text = _redact_findings(text, _detector_findings(file_on_disk), counts)
    return text, counts


def _redact_findings(text: str, findings: list[tuple[str, int, str]], counts: Counter[str]) -> str:
    lines = text.split("\n")
    for kind, line_number, value in findings:
        index = line_number - 1
        if len(value) < MIN_SECRET_CHARS or not 0 <= index < len(lines):
            continue
        token = re.compile(rf"(?<!\w){re.escape(value)}(?!\w)")
        lines[index], replaced = token.subn(f"[REDACTED:{kind}]", lines[index])
        counts[kind] += replaced
    return "\n".join(lines)


def _replace(pattern: re.Pattern[str], kind: str, text: str, counts: Counter[str]) -> str:
    group: int | str = "secret" if "secret" in pattern.groupindex else 0

    def substitute(match: re.Match[str]) -> str:
        start, end = match.span(group)
        offset = match.start()
        whole = match.group(0)
        secret = whole[start - offset : end - offset]
        counts[kind] += 1
        marker = f"[REDACTED:{kind}]" + "\n" * secret.count("\n")
        return whole[: start - offset] + marker + whole[end - offset :]

    return pattern.sub(substitute, text)


def _detector_findings(file_on_disk: Path) -> list[tuple[str, int, str]]:
    collection = SecretsCollection()
    with default_settings():
        collection.scan_file(str(file_on_disk))
    return [
        (_slug(secret.type), secret.line_number, secret.secret_value)
        for _, secret in collection
        if secret.secret_value and secret.type not in IGNORED_DETECTOR_TYPES
    ]


def _slug(detector_type: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", detector_type.lower()).strip("_")
