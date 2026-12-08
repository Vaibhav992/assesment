from __future__ import annotations

import re

from app.answer.context import Source
from app.ingest.tokenize import PLAIN_WORD, query_terms, search_terms

MARKER = re.compile(r"\[(S\d+)\]")
CODE_SPAN = re.compile(r"`([^`\n]+)`")
PARTIAL_MARKER_CHARS = 8
CLAIM_WINDOW = 400
CLAIM_CHARS = 300
MIN_TERM_CHARS = 3
CONTEXT_LINES = 2


class MarkerFilter:
    def __init__(self, valid_ids: set[str]) -> None:
        self._valid = valid_ids
        self._pending = ""

    def feed(self, text: str) -> str:
        text = self._pending + text
        cut = text.rfind("[")
        if cut != -1 and "]" not in text[cut:] and len(text) - cut < PARTIAL_MARKER_CHARS:
            text, self._pending = text[:cut], text[cut:]
        else:
            self._pending = ""
        return self._clean(text)

    def flush(self) -> str:
        text, self._pending = self._pending, ""
        return self._clean(text)

    def _clean(self, text: str) -> str:
        return MARKER.sub(lambda m: m.group(0) if m.group(1) in self._valid else "", text)


def verify(text: str, sources: list[Source], sha: str) -> list[dict[str, object]]:
    by_id = {source.id: source for source in sources}
    citations: dict[str, dict[str, object]] = {}
    for match in MARKER.finditer(text):
        source = by_id.get(match.group(1))
        if source is None or source.id in citations:
            continue
        citations[source.id] = _check(source, _claim_before(text, match.start()), sha)
    return list(citations.values())


def _claim_before(text: str, position: int) -> str:
    window = MARKER.sub("", text[max(0, position - CLAIM_WINDOW) : position])
    window = window.rstrip(" .!?:;,\t\n")
    cut = max(window.rfind(". "), window.rfind("\n"), window.rfind("! "), window.rfind("? "))
    return window[cut + 1 :].strip()[-CLAIM_CHARS:]


def _claim_terms(claim: str) -> set[str]:
    spans = " ".join(CODE_SPAN.findall(claim))
    terms = query_terms(spans) if spans else query_terms(claim)
    return {term for term in terms if len(term) >= MIN_TERM_CHARS}


def _check(source: Source, claim: str, sha: str) -> dict[str, object]:
    terms = _claim_terms(claim)
    lines = source.content.split("\n")
    hits = [
        index
        for index, line in enumerate(lines)
        if terms & set(PLAIN_WORD.findall(search_terms(line)))
    ]
    start, end = source.start_line, source.end_line
    if hits:
        start = max(source.start_line, source.start_line + hits[0] - CONTEXT_LINES)
        end = min(source.end_line, source.start_line + hits[-1] + CONTEXT_LINES)
    return {
        **source.ref(),
        "startLine": start,
        "endLine": end,
        "sha": sha,
        "verified": bool(hits) or not terms,
        "trimmed": (start, end) != (source.start_line, source.end_line),
        "claim": claim.replace("`", ""),
    }
