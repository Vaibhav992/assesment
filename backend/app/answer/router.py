from __future__ import annotations

import re
from pathlib import Path
from typing import Literal

import openai
import structlog
from pydantic import BaseModel, Field, ValidationError

from app.answer.llm import LLMClient, Messages, Usage
from app.config import settings

PROMPT_DIR = Path(__file__).parent / "prompts"
ROUTER_PROMPT_VERSION = "router.v1"
ROUTER_PROMPT = (PROMPT_DIR / f"{ROUTER_PROMPT_VERSION}.md").read_text(encoding="utf-8")
HISTORY_TURNS = 4
HISTORY_CHARS = 600

Intent = Literal[
    "list_endpoints", "list_dependencies", "overview", "locate", "explain", "out_of_scope"
]

LIST_WORDS = r"\b(?:list|all|which|what|show|enumerate)\b"
FALLBACK_RULES: tuple[tuple[re.Pattern[str], Intent], ...] = (
    (re.compile(rf"(?i){LIST_WORDS}.*\b(?:endpoints?|routes?)\b"), "list_endpoints"),
    (
        re.compile(rf"(?i){LIST_WORDS}.*\b(?:dependenc(?:y|ies)|librar(?:y|ies)|packages)\b"),
        "list_dependencies",
    ),
    (
        re.compile(
            r"(?i)\b(?:overview|summar|architecture|what does (?:this|the) (?:repo|project))"
        ),
        "overview",
    ),
    (re.compile(r"(?i)^\s*where\b"), "locate"),
)

log = structlog.get_logger()


class HistoryTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=20_000)


class Route(BaseModel):
    standalone_query: str = Field(min_length=1, max_length=4000)
    intent: Intent
    in_scope: bool


def route(
    llm: LLMClient, repo_name: str, question: str, history: list[HistoryTurn], usage: Usage
) -> tuple[Route, bool]:
    try:
        raw = llm.complete_json(
            settings.llm_router_model, router_messages(repo_name, question, history), usage
        )
        return Route.model_validate_json(raw), True
    except (openai.OpenAIError, ValidationError) as exc:
        log.warning("router_fallback", error=type(exc).__name__)
        return fallback_route(question), False


def fallback_route(question: str) -> Route:
    intent: Intent = "explain"
    for pattern, candidate in FALLBACK_RULES:
        if pattern.search(question):
            intent = candidate
            break
    return Route(standalone_query=question, intent=intent, in_scope=True)


def router_messages(repo_name: str, question: str, history: list[HistoryTurn]) -> Messages:
    turns = "\n".join(
        f"{turn.role}: {turn.content[:HISTORY_CHARS]}" for turn in history[-HISTORY_TURNS * 2 :]
    )
    return [
        {"role": "system", "content": ROUTER_PROMPT.replace("{repo}", repo_name)},
        {
            "role": "user",
            "content": f"<history>\n{turns}\n</history>\n<question>\n{question}\n</question>",
        },
    ]
