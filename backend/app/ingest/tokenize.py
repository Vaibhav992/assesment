from __future__ import annotations

import re

IDENTIFIER = re.compile(r"[A-Za-z_$][A-Za-z0-9_$]*")
WORD_PART = re.compile(r"[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+")


def search_terms(text: str) -> str:
    terms: list[str] = []
    for word in IDENTIFIER.findall(text):
        terms.append(word.lower())
        parts = WORD_PART.findall(word)
        if len(parts) > 1:
            terms.extend(part.lower() for part in parts)
    return " ".join(terms)
