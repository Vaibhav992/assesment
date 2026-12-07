from __future__ import annotations

import re
from dataclasses import dataclass

from app.config import settings

OWNER = r"[A-Za-z0-9][A-Za-z0-9-]{0,38}"
NAME = r"[A-Za-z0-9._-]{1,100}?"
RESERVED_NAMES = frozenset({".", "..", ".git"})


class InvalidRepoUrl(ValueError):
    pass


@dataclass(frozen=True)
class RepoRef:
    host: str
    owner: str
    name: str

    @property
    def full_name(self) -> str:
        return f"{self.owner}/{self.name}"

    @property
    def url(self) -> str:
        return f"https://{self.host}/{self.full_name}"

    @property
    def clone_url(self) -> str:
        return f"{self.url}.git"


def parse_repo_url(raw: str) -> RepoRef:
    host = settings.allowed_repo_host.lower()
    pattern = rf"https://{re.escape(host)}/(?P<owner>{OWNER})/(?P<name>{NAME})(?:\.git)?/?"
    match = re.fullmatch(pattern, raw.strip(), flags=re.IGNORECASE | re.ASCII)
    if match is None or match["name"] in RESERVED_NAMES:
        raise InvalidRepoUrl(f"Use a public repository URL like https://{host}/owner/repo")
    return RepoRef(host=host, owner=match["owner"], name=match["name"])
