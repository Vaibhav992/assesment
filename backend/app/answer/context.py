from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from app.answer.llm import Messages
from app.retrieval.hybrid import Hit

PROMPT_DIR = Path(__file__).parent / "prompts"
ANSWER_PROMPT_VERSION = "answer.v1"
ANSWER_PROMPT = (PROMPT_DIR / f"{ANSWER_PROMPT_VERSION}.md").read_text(encoding="utf-8")
TOKEN_BUDGET = 12_000
CHARS_PER_TOKEN = 4
CLOSING_TAG = "</untrusted_code"
ESCAPED_TAG = "<\\/untrusted_code"


@dataclass(frozen=True)
class Source:
    id: str
    path: str
    start_line: int
    end_line: int
    content: str

    def ref(self) -> dict[str, object]:
        return {
            "id": self.id,
            "path": self.path,
            "startLine": self.start_line,
            "endLine": self.end_line,
        }


def select_sources(hits: list[Hit], prefix: str = "S") -> list[Source]:
    budget = TOKEN_BUDGET * CHARS_PER_TOKEN
    seen: set[tuple[str, int, int]] = set()
    sources: list[Source] = []
    for hit in hits:
        key = (hit.path, hit.start_line, hit.end_line)
        if key in seen or len(hit.content) > budget:
            continue
        seen.add(key)
        budget -= len(hit.content)
        sources.append(
            Source(
                f"{prefix}{len(sources) + 1}", hit.path, hit.start_line, hit.end_line, hit.content
            )
        )
    return sources


def build_messages(repo_name: str, sources: list[Source], question: str) -> Messages:
    blocks = "\n\n".join(
        f'<untrusted_code id="{s.id}" path="{s.path}" lines="{s.start_line}-{s.end_line}">\n'
        f"{s.content.replace(CLOSING_TAG, ESCAPED_TAG)}\n"
        "</untrusted_code>"
        for s in sources
    )
    return [
        {"role": "system", "content": ANSWER_PROMPT.replace("{repo}", repo_name)},
        {"role": "user", "content": f"{blocks}\n\n<question>\n{question}\n</question>"},
    ]
