from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
from functools import cache
from typing import Protocol

from openai import OpenAI
from openai.types.chat import ChatCompletionMessageParam

from app.config import settings

ROUTER_TIMEOUT_SECONDS = 15.0
ANSWER_TIMEOUT_SECONDS = 120.0
NO_THINKING = {"thinking": {"type": "disabled"}}

Messages = list[ChatCompletionMessageParam]


@dataclass
class Usage:
    tokens_in: int = 0
    tokens_out: int = 0

    def add(self, tokens_in: int, tokens_out: int) -> None:
        self.tokens_in += tokens_in
        self.tokens_out += tokens_out


class LLMClient(Protocol):
    def complete_json(self, model: str, messages: Messages, usage: Usage) -> str: ...

    def stream(self, model: str, messages: Messages, usage: Usage) -> Iterator[str]: ...


class DeepSeekClient:
    def __init__(self, api_key: str, base_url: str) -> None:
        self._client = OpenAI(api_key=api_key, base_url=base_url, max_retries=1)

    def complete_json(self, model: str, messages: Messages, usage: Usage) -> str:
        response = self._client.chat.completions.create(
            model=model,
            messages=messages,
            temperature=0,
            response_format={"type": "json_object"},
            timeout=ROUTER_TIMEOUT_SECONDS,
            extra_body=NO_THINKING,
        )
        if response.usage is not None:
            usage.add(response.usage.prompt_tokens, response.usage.completion_tokens)
        return response.choices[0].message.content or ""

    def stream(self, model: str, messages: Messages, usage: Usage) -> Iterator[str]:
        chunks = self._client.chat.completions.create(
            model=model,
            messages=messages,
            temperature=0.1,
            stream=True,
            stream_options={"include_usage": True},
            timeout=ANSWER_TIMEOUT_SECONDS,
            extra_body=NO_THINKING,
        )
        for chunk in chunks:
            if chunk.usage is not None:
                usage.add(chunk.usage.prompt_tokens, chunk.usage.completion_tokens)
            if chunk.choices and chunk.choices[0].delta.content:
                yield chunk.choices[0].delta.content


@cache
def get_llm() -> LLMClient:
    return DeepSeekClient(settings.deepseek_api_key.get_secret_value(), settings.deepseek_base_url)


def cost_usd(usage: Usage) -> float:
    return (
        usage.tokens_in * settings.llm_usd_per_mtok_in
        + usage.tokens_out * settings.llm_usd_per_mtok_out
    ) / 1_000_000
