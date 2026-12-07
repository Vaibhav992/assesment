from __future__ import annotations

import uuid
from typing import Any
from unittest.mock import ANY

import pytest
from fastapi.testclient import TestClient

from app.db import queries
from app.ingest.pipeline import STEP_NAMES
from app.main import app

PETCLINIC = "https://github.com/spring-projects/spring-petclinic"

client = TestClient(app)


def create(url: str) -> dict[str, Any]:
    response = client.post("/api/repos", json={"url": url})
    assert response.status_code == 202
    body: dict[str, Any] = response.json()
    return body


def test_create_repo_queues_an_ingest_job() -> None:
    body = create(PETCLINIC)

    assert body["repo"] == {
        "id": ANY,
        "url": PETCLINIC,
        "fullName": "spring-projects/spring-petclinic",
        "commitSha": "",
        "status": "indexing",
        "fileCount": 0,
    }
    assert body["job"] == {
        "id": ANY,
        "repoId": body["repo"]["id"],
        "steps": [{"name": name, "state": "pending"} for name in STEP_NAMES],
    }
    assert client.get(f"/api/repos/{body['repo']['id']}").json() == body["repo"]
    assert client.get(f"/api/jobs/{body['job']['id']}").json() == body["job"]


def test_the_same_repo_is_not_queued_twice() -> None:
    first = create("https://github.com/Spring-Projects/Spring-Petclinic")
    again = create(f"  {PETCLINIC}.git/ ")
    assert again == first


def test_a_failed_repo_can_be_queued_again() -> None:
    first = create(PETCLINIC)
    queries.fail_job(uuid.UUID(first["job"]["id"]), "Could not clone.")

    retry = create(PETCLINIC)

    assert retry["repo"]["id"] == first["repo"]["id"]
    assert retry["repo"]["status"] == "indexing"
    assert retry["job"]["id"] != first["job"]["id"]


@pytest.mark.parametrize(
    "payload",
    [
        {"url": "https://gitlab.com/acme/widgets"},
        {"url": "file:///etc/passwd"},
        {"url": "https://github.com/acme/widgets/tree/main"},
        {"url": "https://github.com/" + "a" * 300},
        {},
    ],
)
def test_bad_input_gets_a_message_and_request_id(payload: dict[str, str]) -> None:
    response = client.post("/api/repos", json=payload)
    assert response.status_code == 422
    body = response.json()
    assert set(body) == {"message", "requestId"}
    assert body["message"]
    assert body["requestId"] == response.headers["X-Request-ID"]


@pytest.mark.parametrize(
    ("path", "message"),
    [("/api/repos/{}", "Repository not found."), ("/api/jobs/{}", "Job not found.")],
)
def test_unknown_ids_are_not_found(path: str, message: str) -> None:
    response = client.get(path.format(uuid.uuid4()))
    assert response.status_code == 404
    assert response.json() == {"message": message, "requestId": response.headers["X-Request-ID"]}
