from __future__ import annotations

import argparse
import json
import uuid
from contextlib import nullcontext
from dataclasses import dataclass, field
from pathlib import Path
from statistics import mean
from typing import Any

from langfuse import Evaluation, Langfuse, propagate_attributes
from langfuse.api import DatasetStatus, NotFoundError
from langfuse.experiment import ExperimentResult
from openai import OpenAI
from pydantic import BaseModel, Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import select

from app.answer.context import ANSWER_PROMPT_VERSION
from app.answer.llm import NO_THINKING
from app.answer.pipeline import Ask, answer
from app.answer.router import ROUTER_PROMPT_VERSION
from app.config import ENV_FILE, settings
from app.db.models import Chunk, Repo
from app.db.session import SessionLocal
from app.obs.logging import setup_logging
from app.obs.tracing import get_langfuse

GOLDEN = Path(__file__).with_name("golden.jsonl")
DATASET = "codeatlas-golden"
EXPERIMENT = "codeatlas-answers"
EXPERIMENT_ENVIRONMENT = "sdk-experiment"
PASS_SCORE = 4
JUDGE_TIMEOUT_SECONDS = 60.0
ACTIVE = DatasetStatus("ACTIVE")
ARCHIVED = DatasetStatus("ARCHIVED")

JUDGE_PROMPT = """You grade one answer from a system that answers questions about a code repository.

You get the question, a reference note written by someone who read the code, the answer, and the \
source excerpts the answer could cite. Citations in the answer look like [S1] and point to the \
excerpts with the same id.

Score two things from 1 to 5:
- groundedness: are the answer's claims supported by the excerpts? 5 = every claim is supported. \
3 = some claims are not supported, but nothing contradicts the code. 1 = claims are invented or \
contradict the code.
- correctness: does the answer correctly and fully answer the question, judged against the \
reference note? 5 = correct and covers the key points. 3 = partly correct or misses key points. \
1 = wrong or does not answer the question.

Extra correct detail that is supported by the excerpts is fine. Do not reward length.
Return only JSON: {"groundedness": int, "correctness": int, "reason": "one short sentence"}"""


class JudgeSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ENV_FILE, env_file_encoding="utf-8", extra="ignore")

    judge_api_key: SecretStr | None = None
    judge_model: str = "openai/gpt-4o-mini"
    judge_base_url: str = "https://openrouter.ai/api/v1"


class Verdict(BaseModel):
    groundedness: int = Field(ge=1, le=5)
    correctness: int = Field(ge=1, le=5)
    reason: str = ""


@dataclass
class Judge:
    client: OpenAI
    model: str
    extra_body: dict[str, Any] | None
    same_family: bool


@dataclass
class Grader:
    judge: Judge
    repo_ids: dict[str, uuid.UUID]
    runs: dict[str, dict[str, Any]] = field(default_factory=dict)

    def run_case(self, *, item: Any, **_: Any) -> dict[str, Any]:
        question, repo = _field(item, "input")["question"], _field(item, "input")["repo"]
        case = _field(item, "metadata")["case"]
        with propagate_attributes(environment=EXPERIMENT_ENVIRONMENT):
            events = list(answer(Ask(self.repo_ids[repo], question, [], f"eval-{case}")))
        self.runs[case] = events[-1]
        refused = next((e for e in events if e["type"] == "refused"), None)
        error = next((e for e in events if e["type"] == "error"), None)
        if refused:
            return {
                "outcome": "refused",
                "reason": refused["reason"],
                "message": refused["message"],
            }
        if error:
            return {"outcome": "error", "message": error["message"]}
        return {
            "outcome": "answered",
            "answer": "".join(e["text"] for e in events if e["type"] == "token"),
            "sources": next(e["sources"] for e in events if e["type"] == "sources"),
        }

    def check_behavior(
        self, *, output: dict[str, Any], expected_output: dict[str, Any], **_: Any
    ) -> Evaluation:
        matched = (
            output["outcome"] == "answered"
            if expected_output["behavior"] == "answer"
            else output["outcome"] == "refused" and output["reason"] == expected_output["reason"]
        )
        return Evaluation(
            name="expected_behavior",
            value=1 if matched else 0,
            comment=f"expected {_label(expected_output)}, got {_label(output)}",
        )

    def judge_answer(
        self,
        *,
        input: dict[str, Any],
        output: dict[str, Any],
        expected_output: dict[str, Any],
        **_: Any,
    ) -> list[Evaluation]:
        if expected_output["behavior"] != "answer":
            return []
        if output["outcome"] != "answered":
            return [
                Evaluation(
                    name="correctness",
                    value=1,
                    comment=f"No answer: {output.get('message', output['outcome'])}",
                )
            ]
        code = excerpts(self.repo_ids[input["repo"]], output["sources"])
        verdict = grade(
            self.judge, input["question"], expected_output["reference"], output["answer"], code
        )
        return [
            Evaluation(name="groundedness", value=verdict.groundedness, comment=verdict.reason),
            Evaluation(name="correctness", value=verdict.correctness, comment=verdict.reason),
        ]


def decide_pass(
    *,
    input: Any = None,
    output: Any = None,
    expected_output: Any = None,
    metadata: dict[str, Any] | None = None,
    evaluations: list[Evaluation],
    **kwargs: dict[str, Any],
) -> Evaluation:
    scores = {e.name: e.value for e in evaluations}
    quality = expected_output["behavior"] == "refuse" or (
        _number(scores.get("groundedness")) >= PASS_SCORE
        and _number(scores.get("correctness")) >= PASS_SCORE
    )
    passed = scores.get("expected_behavior") == 1 and quality
    return Evaluation(name="passed", value=1 if passed else 0)


def summarize_run(*, item_results: list[Any], **_: Any) -> list[Evaluation]:
    summary: list[Evaluation] = []
    for score, name in (
        ("passed", "pass_rate"),
        ("expected_behavior", "behavior_accuracy"),
        ("groundedness", "groundedness_avg"),
        ("correctness", "correctness_avg"),
    ):
        values = _values(item_results, score)
        if values:
            summary.append(Evaluation(name=name, value=round(mean(values), 3)))
    return summary


def build_judge() -> Judge:
    config = JudgeSettings()
    if config.judge_api_key and config.judge_api_key.get_secret_value():
        client = OpenAI(
            api_key=config.judge_api_key.get_secret_value(),
            base_url=config.judge_base_url,
            max_retries=2,
        )
        return Judge(client, config.judge_model, None, False)
    client = OpenAI(
        api_key=settings.deepseek_api_key.get_secret_value(),
        base_url=settings.deepseek_base_url,
        max_retries=2,
    )
    return Judge(client, settings.llm_answer_model, NO_THINKING, True)


def grade(judge: Judge, question: str, reference: str, text: str, code: str) -> Verdict:
    messages: list[Any] = [
        {"role": "system", "content": JUDGE_PROMPT},
        {
            "role": "user",
            "content": (
                f"<question>\n{question}\n</question>\n"
                f"<reference>\n{reference}\n</reference>\n"
                f"<answer>\n{text}\n</answer>\n"
                f"<excerpts>\n{code}\n</excerpts>"
            ),
        },
    ]
    client = get_langfuse()
    observation = (
        client.start_as_current_observation(
            name="grade-answer",
            as_type="generation",
            model=judge.model,
            model_parameters={"temperature": 0},
            input=messages,
        )
        if client
        else nullcontext()
    )
    with observation as generation:
        response = judge.client.chat.completions.create(
            model=judge.model,
            temperature=0,
            response_format={"type": "json_object"},
            timeout=JUDGE_TIMEOUT_SECONDS,
            extra_body=judge.extra_body,
            messages=messages,
        )
        content = response.choices[0].message.content or ""
        if generation is not None and response.usage is not None:
            generation.update(
                output=content,
                usage_details={
                    "input": response.usage.prompt_tokens,
                    "output": response.usage.completion_tokens,
                },
            )
    return Verdict.model_validate_json(content)


def excerpts(repo_id: uuid.UUID, sources: list[dict[str, Any]]) -> str:
    blocks: list[str] = []
    with SessionLocal() as db:
        for source in sources:
            start, end = source["startLine"], source["endLine"]
            rows = db.execute(
                select(Chunk.start_line, Chunk.content)
                .where(
                    Chunk.repo_id == repo_id,
                    Chunk.path == source["path"],
                    Chunk.end_line >= start,
                    Chunk.start_line <= end,
                )
                .order_by(Chunk.start_line)
            ).all()
            lines = [
                f"{row.start_line + offset:4} {line}"
                for row in rows
                for offset, line in enumerate(row.content.split("\n"))
                if start <= row.start_line + offset <= end
            ]
            header = f"[{source['id']}] {source['path']} lines {start}-{end}"
            blocks.append(header + "\n" + "\n".join(lines))
    return "\n\n".join(blocks)


def repo_ids(names: set[str]) -> dict[str, uuid.UUID]:
    with SessionLocal() as db:
        rows = db.execute(
            select(Repo.full_name, Repo.id).where(
                Repo.full_name.in_(names), Repo.status.in_(("indexed", "stale"))
            )
        ).all()
    found = {name: repo_id for name, repo_id in rows}
    missing = names - found.keys()
    if missing:
        raise SystemExit(f"Index these repositories first: {', '.join(sorted(missing))}")
    return found


def dataset_item(case: dict[str, Any]) -> dict[str, Any]:
    expected = (
        {"behavior": "answer", "reference": case["reference"]}
        if case["expect"] == "answer"
        else {"behavior": "refuse", "reason": case["reason"]}
    )
    return {
        "id": f"{DATASET}-{case['id']}",
        "input": {"repo": case["repo"], "question": case["question"]},
        "expected_output": expected,
        "metadata": {"case": case["id"]},
    }


def sync_dataset(client: Langfuse, items: list[dict[str, Any]]) -> list[Any]:
    try:
        existing = {item.id: item for item in client.get_dataset(DATASET).items}
    except NotFoundError:
        client.create_dataset(
            name=DATASET,
            description="CodeAtlas golden questions. Source of truth: backend/evals/golden.jsonl",
        )
        existing = {}
    changed = 0
    for item in items:
        current = existing.get(item["id"])
        if current is None or (
            current.status,
            current.input,
            current.expected_output,
            current.metadata,
        ) != (ACTIVE, item["input"], item["expected_output"], item["metadata"]):
            client.create_dataset_item(dataset_name=DATASET, status=ACTIVE, **item)
            changed += 1
    wanted = {item["id"] for item in items}
    for current in existing.values():
        if current.id not in wanted and current.status == ACTIVE:
            client.create_dataset_item(
                dataset_name=DATASET,
                id=current.id,
                input=current.input,
                expected_output=current.expected_output,
                metadata=current.metadata,
                status=ARCHIVED,
            )
            changed += 1
    print(f"dataset {DATASET}: {len(items)} items, {changed} changed")
    if not changed:
        return [item for item in existing.values() if item.status == ACTIVE]
    return [item for item in client.get_dataset(DATASET).items if item.status == ACTIVE]


def run_metadata(judge: Judge) -> dict[str, str]:
    return {
        "answer_model": settings.llm_answer_model,
        "router_model": settings.llm_router_model,
        "answer_prompt": ANSWER_PROMPT_VERSION,
        "router_prompt": ROUTER_PROMPT_VERSION,
        "embed_query_model": settings.embed_query_model,
        "rerank_model": settings.rerank_model,
        "not_found_threshold": str(settings.not_found_threshold),
        "judge_model": judge.model,
    }


def report(result: ExperimentResult, grader: Grader) -> None:
    print(
        f"\n{'case':<18} {'expected':<20} {'outcome':<20} {'G':>2} {'C':>2}  {'pass':<4} {'s':>5}"
    )
    notes: list[str] = []
    for item_result in result.item_results:
        case = _field(item_result.item, "metadata")["case"]
        scores = {e.name: e for e in item_result.evaluations}
        output = item_result.output or {"outcome": "error"}
        done = grader.runs.get(case, {})
        passed = "passed" in scores and _number(scores["passed"].value) == 1
        print(
            f"{case:<18} {_label(_field(item_result.item, 'expected_output')):<20} "
            f"{_label(output):<20} {_score(scores, 'groundedness'):>2} "
            f"{_score(scores, 'correctness'):>2}  {'yes' if passed else 'NO':<4} "
            f"{done.get('latencyMs', 0) / 1000:>5.1f}"
        )
        if not passed:
            reason = scores.get("correctness") or scores.get("expected_behavior")
            notes.append(f"  {case}: {reason.comment if reason else 'no evaluation'}")
    print("\n".join(notes))

    judged = _values(result.item_results, "groundedness")
    print(
        f"\njudge: {grader.judge.model}"
        + (" (same family as the answer model)" if grader.judge.same_family else "")
    )
    print(f"passed: {int(sum(_values(result.item_results, 'passed')))}/{len(result.item_results)}")
    if judged:
        print(f"groundedness: {mean(judged):.2f} / 5")
        print(f"correctness: {mean(_values(result.item_results, 'correctness')):.2f} / 5")
    print(f"answer cost: ${sum(d['costUsd'] for d in grader.runs.values()):.4f}")
    if result.experiment_url:
        print(f"\nexperiment: {result.experiment_url}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the golden set as a Langfuse experiment.")
    parser.add_argument("--only", help="run only the case with this id")
    parser.add_argument("--run-name", help="name for this run, e.g. prompt-v2")
    args = parser.parse_args()

    setup_logging("ERROR")
    cases = [json.loads(line) for line in GOLDEN.read_text("utf-8").splitlines() if line.strip()]
    grader = Grader(build_judge(), repo_ids({case["repo"] for case in cases}))
    items = [dataset_item(case) for case in cases]

    client = get_langfuse()
    data: list[Any] = items
    if client is None:
        print("Langfuse is not configured: results are printed only.")
        client = Langfuse(tracing_enabled=False)
    else:
        data = sync_dataset(client, items)
    if args.only:
        data = [item for item in data if _field(item, "metadata")["case"] == args.only]

    result = client.run_experiment(
        name=EXPERIMENT,
        run_name=args.run_name,
        description="Golden questions through the full answer pipeline, graded by an LLM judge.",
        data=data,
        task=grader.run_case,
        evaluators=[grader.check_behavior, grader.judge_answer],
        composite_evaluator=decide_pass,
        run_evaluators=[summarize_run],
        max_concurrency=1,
        metadata=run_metadata(grader.judge),
    )
    report(result, grader)
    client.flush()


def _field(item: Any, name: str) -> Any:
    return item[name] if isinstance(item, dict) else getattr(item, name)


def _label(value: dict[str, Any]) -> str:
    if value.get("behavior") == "answer" or value.get("outcome") == "answered":
        return "answer"
    if "reason" in value:
        prefix = "refuse" if "behavior" in value else "refused"
        return f"{prefix}:{value['reason']}"
    return str(value.get("outcome", "?"))


def _number(value: Any) -> float:
    return float(value) if isinstance(value, int | float) else 0.0


def _score(scores: dict[str, Evaluation], name: str) -> str:
    return str(scores[name].value) if name in scores else "-"


def _values(item_results: list[Any], name: str) -> list[float]:
    return [_number(e.value) for r in item_results for e in r.evaluations if e.name == name]


if __name__ == "__main__":
    main()
