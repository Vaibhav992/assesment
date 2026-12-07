from __future__ import annotations

import re

IDENTIFIER = re.compile(r"[A-Za-z_$][A-Za-z0-9_$]*")
WORD_PART = re.compile(r"[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+")
PLAIN_WORD = re.compile(r"[a-z0-9][a-z0-9_]*")
STOP_WORDS = frozenset(
    [
        "a",
        "about",
        "an",
        "and",
        "any",
        "are",
        "as",
        "at",
        "be",
        "by",
        "can",
        "could",
        "do",
        "does",
        "done",
        "for",
        "from",
        "get",
        "gets",
        "has",
        "have",
        "how",
        "i",
        "if",
        "in",
        "into",
        "is",
        "it",
        "its",
        "me",
        "my",
        "of",
        "on",
        "or",
        "our",
        "should",
        "show",
        "tell",
        "that",
        "the",
        "their",
        "there",
        "these",
        "this",
        "to",
        "under",
        "us",
        "use",
        "used",
        "uses",
        "using",
        "was",
        "we",
        "what",
        "when",
        "where",
        "which",
        "who",
        "why",
        "will",
        "with",
        "work",
        "works",
        "you",
        "your",
    ]
)


def search_terms(text: str) -> str:
    terms: list[str] = []
    for word in IDENTIFIER.findall(text):
        terms.append(word.lower())
        parts = WORD_PART.findall(word)
        if len(parts) > 1:
            terms.extend(part.lower() for part in parts)
    return " ".join(terms)


def query_terms(question: str) -> list[str]:
    terms = PLAIN_WORD.findall(search_terms(question))
    return list(dict.fromkeys(t for t in terms if t not in STOP_WORDS))
