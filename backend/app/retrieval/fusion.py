from __future__ import annotations

from collections import defaultdict
from collections.abc import Hashable, Mapping

RRF_K = 60


def rrf[Item: Hashable](*rankings: Mapping[Item, int], k: int = RRF_K) -> dict[Item, float]:
    scores: dict[Item, float] = defaultdict(float)
    for ranking in rankings:
        for item, rank in ranking.items():
            scores[item] += 1.0 / (k + rank)
    return dict(scores)
