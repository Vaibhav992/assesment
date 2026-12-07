from __future__ import annotations

import re
from typing import Any

import structlog

SENSITIVE_KEY_PATTERN = re.compile(r"(key|token|secret|password|credential|authorization)", re.IGNORECASE)

SECRET_VALUE_PATTERNS = [
    re.compile(r"AKIA[0-9A-Z]{16}"),                          # AWS access key
    re.compile(r"ghp_[A-Za-z0-9]{36}"),                        # GitHub PAT
    re.compile(r"gho_[A-Za-z0-9]{36}"),                        # GitHub OAuth
    re.compile(r"sk-[A-Za-z0-9]{20,}"),                        # OpenAI / DeepSeek key
    re.compile(r"-----BEGIN (?:RSA |EC |DSA )?PRIVATE KEY-----"),  # private key
    re.compile(r"(?:^|['\"])(?:[A-Za-z0-9+/]{40,})={0,2}(?:['\"]|$)"),  # high-entropy base64
]

REDACTED = "[REDACTED]"


def _redact_value(value: Any) -> Any:
    if not isinstance(value, str):
        return value
    for pattern in SECRET_VALUE_PATTERNS:
        if pattern.search(value):
            return REDACTED
    return value


def redact_sensitive_processor(
    logger: Any, method: str, event_dict: dict[str, Any]
) -> dict[str, Any]:
    for key in list(event_dict.keys()):
        if SENSITIVE_KEY_PATTERN.search(key):
            event_dict[key] = REDACTED
        else:
            event_dict[key] = _redact_value(event_dict[key])
    return event_dict


def setup_logging() -> None:
    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.stdlib.add_log_level,
            structlog.stdlib.add_logger_name,
            structlog.processors.TimeStamper(fmt="iso"),
            redact_sensitive_processor,
            structlog.processors.StackInfoRenderer(),
            structlog.processors.format_exc_info,
            structlog.processors.JSONRenderer(),
        ],
        wrapper_class=structlog.stdlib.BoundLogger,
        context_class=dict,
        logger_factory=structlog.PrintLoggerFactory(),
        cache_logger_on_first_use=True,
    )
