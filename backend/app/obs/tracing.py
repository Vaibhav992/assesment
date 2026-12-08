from __future__ import annotations

import contextvars
from collections.abc import Generator, Iterator
from contextlib import ExitStack, contextmanager
from functools import cache
from typing import Any, Protocol

from langfuse import Langfuse, propagate_attributes

from app.config import settings
from app.guard.output import own_keys
from app.obs.logging import REDACTED, mask


class Observation(Protocol):
    def update(self, **kwargs: Any) -> object: ...


class _Noop:
    def update(self, **kwargs: Any) -> object:
        return self


NOOP = _Noop()


def scrub(value: Any) -> Any:
    if isinstance(value, str):
        for key in own_keys():
            value = value.replace(key, REDACTED)
        return mask(value)
    if isinstance(value, dict):
        return mask({k: scrub(v) for k, v in value.items()})
    if isinstance(value, list | tuple):
        return [scrub(v) for v in value]
    return value


def _mask_hook(*, data: Any, **_: Any) -> Any:
    return scrub(data)


@cache
def get_langfuse() -> Langfuse | None:
    if not settings.langfuse_public_key or settings.langfuse_secret_key is None:
        return None
    return Langfuse(
        public_key=settings.langfuse_public_key,
        secret_key=settings.langfuse_secret_key.get_secret_value(),
        base_url=settings.langfuse_base_url,
        environment=settings.langfuse_environment,
        sample_rate=settings.trace_sample_rate,
        mask=_mask_hook,
    )


def content(value: Any) -> Any:
    return value if settings.trace_capture_content else None


def in_one_context[T](items: Generator[T, None, None]) -> Iterator[T]:
    context = contextvars.copy_context()
    try:
        while True:
            try:
                item = context.run(next, items)
            except StopIteration:
                return
            yield item
    finally:
        context.run(items.close)


class Trace:
    def __init__(
        self,
        name: str,
        *,
        input: Any = None,
        session_id: str | None = None,
        metadata: dict[str, str] | None = None,
    ) -> None:
        self._scope = ExitStack()
        client = get_langfuse()
        if client is not None:
            self._scope.enter_context(
                propagate_attributes(trace_name=name, session_id=session_id, metadata=metadata)
            )
        self._root = client.start_observation(name=name, input=input) if client else None

    @property
    def id(self) -> str | None:
        return self._root.trace_id if self._root is not None else None

    @contextmanager
    def span(self, name: str, **fields: Any) -> Iterator[Observation]:
        if self._root is None:
            yield NOOP
            return
        child = self._root.start_observation(name=name, **fields)
        try:
            yield child
        finally:
            child.end()

    def score(self, name: str, value: float) -> None:
        if self._root is not None:
            self._root.score_trace(name=name, value=value)

    def end(self, **fields: Any) -> None:
        if self._root is not None:
            self._root.update(**fields)
            self._root.end()
        self._scope.close()


def record_feedback(trace_id: str, score: int, comment: str | None) -> None:
    client = get_langfuse()
    if client is not None:
        client.create_score(
            trace_id=trace_id, name="user_feedback", value=score, comment=scrub(comment)
        )


def shutdown_tracing() -> None:
    client = get_langfuse()
    if client is not None:
        client.shutdown()
