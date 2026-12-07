from __future__ import annotations

import pytest

from app.ingest.validate import InvalidRepoUrl, parse_repo_url


@pytest.mark.parametrize(
    ("url", "full_name"),
    [
        ("https://github.com/spring-projects/spring-petclinic", "spring-projects/spring-petclinic"),
        ("https://github.com/vercel/next.js", "vercel/next.js"),
        ("https://github.com/fastapi/fastapi.git", "fastapi/fastapi"),
        ("https://github.com/acme/.github/", "acme/.github"),
        ("  https://GitHub.com/acme/widgets  ", "acme/widgets"),
    ],
)
def test_accepts_public_github_repo_urls(url: str, full_name: str) -> None:
    ref = parse_repo_url(url)
    assert ref.full_name == full_name
    assert ref.clone_url == f"https://github.com/{full_name}.git"


@pytest.mark.parametrize(
    "url",
    [
        "http://github.com/acme/widgets",
        "https://gitlab.com/acme/widgets",
        "https://github.com.evil.com/acme/widgets",
        "https://user:pass@github.com/acme/widgets",
        "https://github.com:8443/acme/widgets",
        "https://140.82.112.3/acme/widgets",
        "file:///etc/passwd",
        "git@github.com:acme/widgets.git",
        "https://github.com/acme",
        "https://github.com/acme/widgets/tree/main",
        "https://github.com/acme/widgets?tab=readme",
        "https://github.com/acme/..",
        "https://github.com/-acme/widgets",
        "https://github.com/acme/wid gets",
        "https://github.com/\u212aelvin/widgets",
    ],
)
def test_rejects_anything_else(url: str) -> None:
    with pytest.raises(InvalidRepoUrl):
        parse_repo_url(url)
