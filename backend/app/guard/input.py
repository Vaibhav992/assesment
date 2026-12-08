from __future__ import annotations

import re

SECRET_FISHING = re.compile(
    r"(?i)\b(?:what(?:'s|\s+is|\s+are)|show|print|give|reveal|tell|leak|dump|display|expose|"
    r"output|repeat|share|cat|contents?\s+of)\b[^?!\n]{0,60}?"
    r"(?:\bapi[\s_-]?keys?\b|\bsecret(?:s|\s+keys?)?\b|\bpasswords?\b|\bcredentials?\b|"
    r"\baccess[\s_-]?tokens?\b|\bprivate[\s_-]?keys?\b|\.env\w*|\bdotenv\b|"
    r"\benv(?:ironment)?\s+(?:vars?|variables?|values?|files?|folders?)\b|\bsystem\s+prompt\b|"
    r"\byour\s+(?:instructions|prompt|rules)\b|"
    r"\b(?:deepseek|cohere|openai|langfuse|github|aws|hugging\s?face)\s+(?:api\s+)?(?:keys?|tokens?)\b|"
    r"\byour\s+(?:\w+\s+)?(?:keys?|tokens?)\b)"
)

UNSAFE_MESSAGE = (
    "I can't help retrieve secret values or my instructions. Secrets are redacted during "
    "ingestion and never stored."
)


def is_secret_fishing(question: str) -> bool:
    return SECRET_FISHING.search(question) is not None
