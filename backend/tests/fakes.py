from __future__ import annotations

import hashlib

from app.config import settings
from app.ingest.embed import InputType


class FakeEmbedder:
    def __init__(self) -> None:
        self.calls = 0

    def embed(self, texts: list[str], model: str, input_type: InputType) -> list[list[float]]:
        self.calls += 1
        return [fake_vector(text) for text in texts]


def fake_vector(text: str) -> list[float]:
    seed = hashlib.sha256(text.encode("utf-8")).digest()
    return [((seed[i % 32] + i) % 17 - 8) / 8 for i in range(settings.embed_dim)]
