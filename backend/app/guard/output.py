from __future__ import annotations

import re
from functools import cache

from app.config import settings
from app.ingest.secrets import TOKEN_PATTERNS
from app.obs.logging import SECRET_VALUE

MIN_KEY_CHARS = 8
REDACTION_MARK = re.compile(r"\[REDACTED(?::[a-z_]+)?\]")


@cache
def own_keys() -> tuple[str, ...]:
    values = [settings.deepseek_api_key, settings.cohere_api_key, settings.langfuse_secret_key]
    return tuple(
        key
        for key in (value.get_secret_value() for value in values if value is not None)
        if len(key) >= MIN_KEY_CHARS
    )


def leaks_secret(text: str) -> bool:
    if any(key in text for key in own_keys()):
        return True
    text = REDACTION_MARK.sub("", text)
    if SECRET_VALUE.search(text):
        return True
    return any(pattern.search(text) for _, pattern in TOKEN_PATTERNS)
