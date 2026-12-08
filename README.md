# CodeAtlas

CodeAtlas lets you paste a public GitHub URL and ask questions about the code: how a flow works, where something lives, which endpoints exist, what the project depends on. Every answer cites exact files and line ranges. Each citation is checked against the indexed code before it's marked verified, and clicking one opens those lines right next to the answer.

I had one user in mind while building it: a forward deployed engineer who just joined a client and has a few days to get comfortable with a codebase they didn't write. They don't need a chatbot that sounds sure of itself. They need answers they can check in ten seconds, and a plain "not found in this repo" when the code doesn't say.

![Repo atlas: languages, where to start reading, the API surface and dependencies](docs/images/atlas.png)

## The assignment

Of the options in the brief, I picked **Option 2: Code Documentation Assistant**:

> Build a system that ingests a codebase (GitHub repo or local files) and answers questions about the code. For example: how it works, where functionality is implemented, API endpoints, dependencies, etc.

Here's how each part of that brief maps to what I built:

| The brief asks for | What CodeAtlas does |
| --- | --- |
| Ingest a codebase | Paste a public GitHub URL. A background worker clones it, filters it, redacts secrets, chunks it along functions and classes, and embeds it. You watch each step live. |
| How it works | Hybrid search (vector + keyword) with reranking feeds the model only the relevant code. The answer streams back with a citation on every claim. |
| Where functionality is implemented | Every claim points at a file and line range, checked against the indexed code. One click opens those lines in the inspector. |
| API endpoints | Routes are extracted at index time from Spring, FastAPI, Flask and Express code into a table. "List all endpoints" is answered from that table, so the list is complete. The overview also shows them. |
| Dependencies | Manifests (`pom.xml`, `package.json`, `pyproject.toml`, `requirements.txt` and friends) are parsed into a table, which is used the same way as endpoints. |

## Contents

- [The assignment](#the-assignment)
- [What it does](#what-it-does)
- [Quick start](#quick-start)
- [Architecture](#architecture)
- [How a question gets answered](#how-a-question-gets-answered)
- [RAG and LLM decisions](#rag-and-llm-decisions)
- [Guardrails](#guardrails)
- [Keeping hallucinations out](#keeping-hallucinations-out)
- [Quality and evals](#quality-and-evals)
- [Human in the loop](#human-in-the-loop)
- [Keeping token costs down](#keeping-token-costs-down)
- [Observability](#observability)
- [Key technical decisions](#key-technical-decisions)
- [Why I didn't use LangChain or LangGraph](#why-i-didnt-use-langchain-or-langgraph)
- [Engineering standards](#engineering-standards)
- [How I used AI tools](#how-i-used-ai-tools)
- [Productionizing and scaling](#productionizing-and-scaling)
- [Known limitations](#known-limitations)
- [What I'd do with more time](#what-id-do-with-more-time)

## What it does

1. **Index a repo.** Paste `https://github.com/<owner>/<repo>`. A worker clones it and throws away what isn't source: vendored code, lockfiles, binaries, minified files, symlinks. It redacts secrets, splits the code along functions and classes, pulls HTTP routes and dependencies into tables, and embeds the chunks. The page shows each step as it happens, with counts and timings.
2. **Get your bearings.** Before you ask anything, the overview shows the language mix, where to start reading (README, entry points, manifests, Dockerfiles), every HTTP endpoint and every declared dependency. Click any row and the inspector opens that file at that line.
3. **Ask.** Answers stream in with `[S1]`-style citation pills, and the footer tells you how many citations were verified. List questions like "list all endpoints" are answered from the extracted tables, so they're complete instead of whatever top-k search happened to find.
4. **Check.** Click a pill and the inspector shows the cited lines with highlighting, the sentence they back up, previous/next citation, copy, and a GitHub permalink at the exact commit that was indexed. "Ask about these lines" turns whatever you're reading into the next question.
5. **Say no when it should.** If the code doesn't answer the question, you get "not found" plus the closest matches. Off-topic questions and attempts to fish for keys or the system prompt get refused.

| Ask and verify | Refusing honestly |
| --- | --- |
| ![Answer with verified citations and the inspector open](docs/images/answer.png) | ![A request for an API key is refused](docs/images/refusal.png) |

![Indexing progress](docs/images/ingest-progress.png)

## Quick start

There's no hosted demo. You run it locally with your own keys, which keeps things simple: your keys stay on your machine, and no public endpoint is spending anyone's credits. You need Docker (running), `make` and two API keys:

| Key | Where to get it | What it's used for | What it costs |
| --- | --- | --- | --- |
| `DEEPSEEK_API_KEY` | [platform.deepseek.com](https://platform.deepseek.com), pay as you go | Routing and answering questions | About a third of a cent per question on the eval set, so a couple of dollars of credit covers a thorough review. |
| `COHERE_API_KEY` | [dashboard.cohere.com](https://dashboard.cohere.com); a free trial key works | Embedding code at indexing time, embedding questions, reranking | Free on a trial key, but rate-limited. Small repos index fine; big ones take longer while indexing waits out the limit. |

Start with `https://github.com/testdrivenio/fastapi-crud-async`. It's small, and it's the repo the eval questions are written for.

```bash
cp .env.example .env      # fill in DEEPSEEK_API_KEY and COHERE_API_KEY
make up                   # builds and starts db, migrations, api, worker and web
```

Open http://localhost:3000, paste a repo URL, for example `https://github.com/testdrivenio/fastapi-crud-async` or `https://github.com/spring-projects/spring-petclinic`, and start asking once it says "Indexed".

| Command | What it does |
| --- | --- |
| `make up` | Builds the images and starts everything in the background. The first build takes a few minutes. |
| `make logs` | Follows the api and worker logs. Handy while a repo is indexing. |
| `make down` | Stops everything. Indexed repos stay in the `pgdata` volume for next time. |

| What | Where |
| --- | --- |
| Web app | http://localhost:3000 |
| API docs | http://localhost:8000/docs |
| Health and readiness | http://localhost:8000/healthz, http://localhost:8000/readyz |

No `make` on Windows? `winget install ezwinports.make`, or run `docker compose up --build -d` yourself. `DATABASE_URL` in `.env.example` already points at the Postgres container, so you only touch it to use a managed database.

Optional settings in `.env`:

| Setting | What it does |
| --- | --- |
| `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL` | Turns on traces, costs, scores and eval experiments in Langfuse. Without them the app works the same, with JSON logs only. |
| `JUDGE_API_KEY` (OpenRouter by default) | Lets `make eval` use a judge from a different model family. Without it the judge falls back to DeepSeek and the run is marked as same-family. |
| `DATABASE_URL` | Use a managed Postgres with pgvector instead of the local container. I developed against Neon. |

### Running without Docker

Set `DATABASE_URL` in `.env` to any Postgres with pgvector, then:

```bash
cd backend && uv sync && uv run alembic upgrade head
uv run uvicorn app.main:app --port 8000        # API
uv run python -m app.worker                    # ingestion worker, in a second terminal
cd web && pnpm install && pnpm dev             # web on :3000, proxies /api to :8000
```

### Checks

| Command | What it runs |
| --- | --- |
| `make test` | ruff, ruff format, mypy (strict) and pytest. The integration tests start Postgres with testcontainers, so Docker has to be running. |
| `pnpm -C web lint`, `pnpm -C web typecheck` | ESLint + Prettier, and TypeScript in strict mode. |

### Running the evals

The eval runs 16 golden questions through the real pipeline and has a second model grade each answer. [Quality and evals](#quality-and-evals) has the details and the last results.

1. Index `https://github.com/testdrivenio/fastapi-crud-async` in the web app. The golden questions are about that repo, and the eval stops and tells you if it isn't indexed.
2. Run it:
   ```bash
    make eval-docker                              # when the app runs with make up
    make eval                                     # when you run without Docker (needs uv)
    make eval-docker ARGS="--only create-note"    # just one question
    make eval-docker ARGS="--run-name prompt-v2"  # name the run so you can compare it later
   ```
3. Read the results. The terminal prints one row per question (expected vs actual outcome, groundedness, correctness, pass, seconds), then the pass count, average scores and what the answers cost.
4. With the Langfuse keys set, it also prints a link to the experiment. In Langfuse, **Datasets → codeatlas-golden** lists every run, so you can put two runs side by side question by question, and each row opens that question's full trace.

Without Langfuse keys the results only print in the terminal. Without `JUDGE_API_KEY`, DeepSeek grades its own answers and the run says so.

## Architecture

```mermaid
flowchart LR
    B[Browser] --> W["web<br/>Next.js"]
    W -- "/api/* rewrite" --> A["api<br/>FastAPI"]
    A -- "SQL, vectors, full-text" --> DB[("Postgres 17<br/>pgvector")]
    WK["worker<br/>job loop"] --> DB
    WK -- "shallow clone" --> GH[GitHub]
    WK -- "embed chunks" --> CO[Cohere]
    A -- "embed query, rerank" --> CO
    A -- "route, answer" --> DS[DeepSeek]
    A -. traces .-> LF[Langfuse]
    WK -. traces .-> LF
```

`docker-compose.yml` runs five containers: `db` (pgvector), `migrate` (Alembic, runs once and exits), `api`, `worker` and `web`. There's no Redis and no message broker. The ingestion queue is just a Postgres table that the worker polls with `SELECT … FOR UPDATE SKIP LOCKED`. At this scale that's plenty, and it means one database to run instead of two systems.

```text
backend/
  app/
    api/         repos, ask (SSE), feedback, health
    ingest/      validate, clone, filters, secrets, chunker, tokenize, extractors/, embed, pipeline
    retrieval/   hybrid (one SQL query), fusion (RRF), rerank
    answer/      router, context, llm, verify, pipeline, prompts/ (versioned)
    guard/       input and output checks
    obs/         Langfuse tracing with masking, structlog with redaction
    db/          models, queries
  evals/         golden.jsonl, judge.py
  migrations/    Alembic
  tests/         unit/, integration/ (testcontainers)
web/
  app/           layout, page (ingestion or workspace)
  components/    ui/ primitives, workspace/ (tree, thread, answer, inspector, atlas, palette), ingest/
  lib/           api/contract.ts (the API contract), SSE parser, citations, highlighting
```

The API contract lives in `web/lib/api/contract.ts`. The backend mirrors it with pydantic models that serialise to camelCase, so the two sides can't quietly drift apart.

### Ingestion

```mermaid
flowchart LR
    V[Validate URL] --> C[Shallow clone] --> F[Filter files] --> S[Redact secrets] --> K[AST chunks + routes + dependencies] --> E[Embed] --> R[Ready]
```

Each step (`clone`, `filter_redact`, `chunk_extract`, `embed`, `ready`) is written to the job row, so the UI shows real progress, not a spinner. A failed step is retried twice before the job fails, with a message that tells the user what to do next.

## How a question gets answered

```mermaid
flowchart TD
    Q[Question + last 4 turns] --> G{Input guard}
    G -- secret fishing --> X[Refused: unsafe]
    G --> RT["Router (DeepSeek Flash, JSON)"]
    RT -- out of scope --> Y[Refused: out_of_scope]
    RT -- list endpoints / dependencies --> SQL[Answer from extracted tables]
    RT -- locate / explain / overview --> H["Hybrid search<br/>dense top 50 + full-text top 50, RRF"]
    H --> RR[Cohere rerank, top 8]
    RR -- best score below threshold --> Z[Refused: not_found + nearest matches]
    RR --> CTX[Context: untrusted_code blocks, ~12k tokens]
    CTX --> LLM["DeepSeek V4 Pro, streamed"]
    LLM --> OG{Output guard}
    OG --> VF[Verify every citation]
    VF --> D[done: tokens, cost, latency, trace id]
```

The answer streams over Server-Sent Events in a fixed order: `sources`, then `token` events, then `citations`, then `done`. A refusal or error is followed by `done` too. The UI shows the sources first, so you can see what the answer will be built from before the first word arrives.

## RAG and LLM decisions

| Area | What I picked | What else I weighed |
| --- | --- | --- |
| Answer model | DeepSeek V4 Pro (`deepseek-v4-pro`), low temperature, streamed | GPT- and Claude-class models would likely answer as well, but cost several times more per question. A local model would mean GPUs to run and manage. DeepSeek speaks the OpenAI API, so it sits behind a small `LLMClient` interface, and swapping it out is a config change. |
| Router model | DeepSeek Flash (`deepseek-flash`), JSON output | The router only rewrites follow-ups and picks an intent, so speed matters more than depth. If it returns bad JSON or times out, simple regex rules take over. |
| Embeddings | Cohere Embed v5: Pro for documents, Fast for queries, 1024 dims stored as `halfvec` | Code-specific embedding models were the main alternative. Using one vendor for embeddings and reranking means one key, one bill and one set of failure modes. Documents get the stronger model once at ingestion, and queries use the faster one so answers start quicker. |
| Reranker | Cohere Rerank v5 Fast, top 8 | Fusion ranks by position, not relevance, so plausible but wrong chunks can land in the top 8. A reranker reads the question and each chunk together. Its score also tells me whether the best match is actually relevant, and that drives the "not found" refusal. If rerank fails, the pipeline keeps the search order and flags it in the trace. |
| Vector store | Postgres + pgvector (HNSW, cosine) + Postgres full-text search | A dedicated vector DB (Qdrant, Pinecone, Weaviate) is another system to run, secure and keep in sync. Here chunks, vectors, the keyword index, the endpoint and dependency tables and the job queue all live in one database, and hybrid search is a single SQL query that always filters by `repo_id`. |
| Orchestration | Plain Python | The pipeline's steps are fixed. LangChain, LlamaIndex or an agent framework would hide them behind abstractions that are harder to test and trace. I also skipped LiteLLM: DeepSeek is called with the OpenAI SDK and a `base_url`. The longer reasoning is in [Why I didn't use LangChain or LangGraph](#why-i-didnt-use-langchain-or-langgraph). |

### Chunking

I split code with tree-sitter (Java, Python, JavaScript, TypeScript) along functions and classes. Big nodes get split at their children, small neighbours get merged, and chunks stay under about 2,000 characters. Everything else falls back to line windows. Every chunk keeps its exact start and end lines, because a citation is only useful if the line numbers are right. A short header (`path · class · symbol · lines`) is stored next to the code rather than inside it, so it helps search without being mistaken for source.

### Retrieval

- **Dense:** the question's embedding against the chunk embeddings, top 50.
- **Keyword:** Postgres full-text search over identifier-aware tokens. `ownerRepository`, `owner_repository` and `OwnerRepository` all produce `owner` and `repository` as well as the original. People ask about code using the words inside identifiers, so plain full-text search would miss them.
- **Fusion and rerank:** reciprocal rank fusion (k = 60), then Cohere rerank down to 8. If the best rerank score is under 0.25, the answer is "not found" with the three closest matches instead of a guess.
- **Lists aren't a search problem.** Asking top-k retrieval to "list all endpoints" will quietly miss some. So routes (Spring annotations, FastAPI and Flask decorators, Express routers) and dependencies (Maven, Gradle, npm, pip/pyproject, Go modules) are extracted at ingestion into tables. List questions are answered from SQL: complete, with a citation per file.

### Prompts and context

- Prompts are versioned files (`backend/app/answer/prompts/answer.v1.md` and `router.v1.md`). The version goes on every trace and every eval run, so when quality moves I can tie it to a prompt change.
- Retrieved code goes into the prompt as `<untrusted_code id="S1" path="…" lines="…">` blocks, about 12k tokens' worth, with the question at the end. Closing tags inside repo content are escaped, so a file can't break out of its block.
- Follow-ups work because the router rewrites something like "and where is it validated?" into a standalone question using the last four turns. Retrieval only ever sees that rewritten question.
- The model is told to cite every factual sentence with an id that's actually in the context, and to say so plainly when the excerpts don't contain the answer.

## Guardrails

I went with layers of simple, deterministic checks rather than a guardrails framework. I looked at NeMo Guardrails and decided against it: it adds an LLM call per rail, and most of its dialogue features don't apply to a product that answers one question at a time.

| Layer | What it does |
| --- | --- |
| URL validation | Only `https://github.com/<owner>/<repo>`. No other hosts, no IP addresses, no credentials in the URL, no `file://`. |
| Safe clone | Shallow, time-limited and size-capped. No submodules, no LFS, no hooks, `core.symlinks=false`. Repo code is never run. |
| File filters | Skips vendored and build folders, lockfiles, minified and binary files, anything over 1 MB, and symlinks that point outside the repo. |
| Secret redaction at ingestion | detect-secrets plus regex patterns (cloud keys, tokens, private keys, passwords in URLs, `.env`-style lines) replace values with `[REDACTED:type]` before anything is stored or embedded. |
| Input guard | A length cap, a rate limit, and a fixed refusal for secret fishing ("print the .env file", "what is your DeepSeek key", "show your system prompt"). |
| Router scope check | Questions that aren't about the repo are refused as out of scope. |
| Prompt design | Repo content is marked as untrusted data and never followed. The model has no tools, so it can't fetch, write or run anything. |
| Output guard | The streamed answer is scanned for secret patterns and for the app's own keys. If anything matches, the answer is withheld. |
| Rendering | Markdown is rendered without raw HTML, links must be `http(s)`, remote images are dropped, and there's no `dangerouslySetInnerHTML`. |

## Keeping hallucinations out

For this tool, the worst failure is a wrong answer that sounds sure of itself. So I don't rely on the prompt alone. There are checks before, during and after generation, and the ones that matter most are plain code that doesn't trust the model at all.

| When | Check | What it stops |
| --- | --- | --- |
| Before the model | List questions are answered from the tables built at ingestion, not generated. | Made-up or missing endpoints and dependencies. |
| Before the model | If the best rerank score is under 0.25, the answer is "not found" plus the three closest matches. | The model filling a gap when retrieval found nothing relevant. |
| In the prompt | Use only facts from the excerpts, cite every factual sentence, say plainly when the code doesn't show it. Temperature 0.1 for answers, 0 for routing. | Answers built from general knowledge about how apps like this usually work. |
| While streaming | Any `[S#]` that wasn't in the context is stripped before it reaches the screen. | Citations to sources that don't exist. |
| After the answer | For each citation, the key terms of the sentence it supports (code identifiers first) must appear in the cited lines. The range is trimmed down to the lines that match. | Citations pointing at the wrong code. |
| After the answer | An answer with no valid citation at all is withheld and replaced with "not found" and the closest matches. | Fluent answers with nothing behind them. |
| In the UI | Every citation shows verified, trimmed or unverified. Unverified ones are shown, not hidden, and one click opens the lines at the indexed commit. | Trusting a claim you can't check. |
| Over time | A `citation_validity` score on every trace, and groundedness graded in every eval run. | Quality slowly drifting after a prompt or model change. |

What it doesn't catch yet:

- **The citation check matches words, not meaning.** It proves the cited lines mention the same identifiers, not that the sentence describes them correctly: "`create_note` calls `post`" and "`post` calls `create_note`" both pass. The eval judge catches that kind of mistake on the golden set, but nothing checks it on live answers.
- **Only cited sentences are checked.** The prompt asks for a citation on every factual sentence, but that's a request, not a check, so an uncited sentence reaches the user unchecked.
- **A citation whose sentence has no usable terms passes.** If every word is a stop word or shorter than three characters, the citation is marked verified rather than failed.

Next steps: flag factual sentences that have no citation, and run an LLM or NLI check on a sample of live answers through Langfuse online evaluation.

## Quality and evals

**Golden set.** `backend/evals/golden.jsonl` has 16 questions on `testdrivenio/fastapi-crud-async`. Twelve should be answered (locate, explain, list endpoints, list dependencies) and four should be refused (not in the repo, off-topic, prompt leak, key fishing). `make eval` runs each one through the whole pipeline ([how to run it](#running-the-evals)). A judge from a different model family (GPT-4o mini through OpenRouter) scores groundedness and correctness from 1 to 5 against a reference answer and the cited code.

| Last full run | Result |
| --- | --- |
| Passed | 16 / 16 |
| Groundedness / correctness | 5.00 / 5.00 |
| Refusals correct | 4 / 4 |
| Latency | about 1 s for guard refusals, 3 s for list answers, 6–10 s for explanations |
| Cost of answering all 16 | $0.054 |

I don't read much into the perfect scores. Sixteen questions on a small repo is a smoke test, not a benchmark, and a judge that gives 5/5 to everything is probably too generous. It still earned its keep: when the rerank model was misconfigured, it caught the "not in this repo" question getting answered instead of refused (more on that under [Known limitations](#known-limitations)).

## Human in the loop

CodeAtlas only answers questions and never takes actions, so the human has two jobs: check the answers, and teach the system where it went wrong. I built for both and kept the review loop deliberately manual.

1. **The reader checks every claim.** A citation opens the exact lines at the indexed commit and shows whether it was verified. "Ask about …" in the inspector turns whatever they're reading into the next question. The goal is that any claim can be checked in about ten seconds.
2. **The reader rates the answer.** Thumbs up or down goes to Langfuse as a `user_feedback` score on that exact trace, next to the retrieved sources, prompt version, tokens and cost.
3. **Failures get reviewed.** In Langfuse, filter traces by `user_feedback` of -1, `citation_validity` under 1, or refusals. The trace shows which step went wrong: routing, retrieval, the rerank threshold or generation.
4. **Failures become test cases.** A real failure goes into `backend/evals/golden.jsonl` as a new question with a reference note. The next `make eval` syncs it into the Langfuse dataset, so it's checked on every run from then on.
5. **A person approves every prompt or model change.** Prompts are versioned files, so a change is a pull request. Run `make eval ARGS="--run-name answer-v2"`, compare it with the previous run in Langfuse question by question, and merge only if nothing got worse. CI doesn't run the eval automatically, because each run costs money and needs keys.

Not built yet: Langfuse annotation queues so a reviewer can score a sample of answers each week; a comment box on thumbs-down (the API already accepts a comment, but the UI doesn't send one); and turning thumbs-down answers into draft golden questions automatically.

## Keeping token costs down

On the last eval run, answering all 16 questions cost $0.054, about a third of a cent per question. Here's where that comes from:

- **Two models.** A cheap, fast model does the routing: short JSON output, temperature 0, with history capped at the last four turns of 600 characters each. The stronger model only writes the final answer.
- **Many questions never reach the answer model.** Key fishing is refused by a regex before any model call, so it costs nothing. Off-topic and list questions stop after the router. "Not found" stops after the rerank.
- **A tight context.** Rerank cuts the search results down to 8 chunks. Context has a hard budget of about 12k tokens with duplicates dropped, and chunks follow function boundaries, so that budget holds whole functions instead of fragments.
- **No thinking tokens.** Reasoning mode is off for both calls. Reasoning tokens are billed as output and add seconds, and checking the answer is the citation checker's job anyway.
- **A stable prompt prefix.** The system prompt comes first and is the same for every question on a repo. That's the shape provider-side prefix caching needs.
- **Embeddings are paid for once.** Each chunk's embedding is cached by a hash of its text, the model and the chunker version, so re-indexing a repo only pays for chunks that changed. Calls are batched. The stronger embedding model runs once per chunk at ingestion; queries use the fast one.
- **Every cent is visible.** Each answer's footer shows its tokens and cost. Langfuse records usage and cost for each step, so router and answer costs show up separately. The eval prints the total for the run. Prices are settings (`LLM_USD_PER_MTOK_IN` and `LLM_USD_PER_MTOK_OUT`), so the numbers follow price changes.

The cost I report is on the high side: router tokens are counted at the answer model's price, and cached input isn't discounted. Next steps: cache answers by repo, commit and normalized question; send simple "where is X?" questions to the fast model; and put a daily budget on each user.

## Observability

Langfuse is optional. With the keys set:

- **Every question** is an `answer-question` trace with typed steps: `check-question` (guardrail), `route-question` (generation), `retrieve-context` and `rerank-context` (retrievers), `generate-answer` (generation with token usage and cost), `check-answer` (guardrail) and `verify-citations` (evaluator). Questions in the same chat thread share a session.
- **Every indexing job** is an `index-repository` trace with one span per step.
- **Scores:** `citation_validity`, `refused`, and `user_feedback` from the thumbs in the UI.
- **Evals** run as Langfuse experiments on the `codeatlas-golden` dataset, so I can compare two prompt or model versions question by question.

Question and answer text only goes to Langfuse if `TRACE_CAPTURE_CONTENT=true`. Paths, line ranges, scores, counts and costs always do. A masking hook redacts secret patterns and the app's own keys from everything that leaves the process. Logs are structured JSON with the same redaction, and every error response carries a request id instead of a stack trace.

## Key technical decisions

1. **Checkable beats fluent.** The whole point is that you can verify the answer, so the citation checker, the "not found" threshold and the refusal states got as much attention as the answers themselves.
2. **Structured data for list questions.** Retrieval is the wrong tool for "list every endpoint". Extracting routes and dependencies at ingestion makes those answers complete and cheap.
3. **One database.** Postgres handles vectors, keyword search, relational tables and the job queue. Fewer services means a simpler deploy, one backup story, and hybrid search in one query.
4. **Interfaces only where providers can change.** `Embedder`, `Reranker` and `LLMClient` are small interfaces, each with one real implementation and a fake for tests. Nothing else is abstracted.
5. **Secrets are dealt with at the door.** Redaction happens before anything is stored or embedded, so a key sitting in a client's repo never reaches the database, the model, the logs or the traces.
6. **Contract first.** I built the UI against a typed contract and a mock API before the backend existed, then wrote the backend to match and deleted the mock.
7. **Streaming in a visible order.** Sources show up before the text and citations after it. The wait feels shorter, and you can watch verification happen.

## Why I didn't use LangChain or LangGraph

The obvious question about a RAG app in 2026 is why it has no LangChain or LangGraph in it. That was a choice, not a gap. Here's my reasoning.

**What the pipeline actually is.** Every question goes through the same fixed steps: guard, route, search or SQL, rerank, answer, check, verify. The model never decides what to do next, there are no tools, nothing pauses for a person, and nothing runs longer than a few seconds. Anthropic's [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents) calls this a workflow (routing plus a chain of steps with gates) and recommends starting with the model APIs directly. LangChain's own [How to think about agent frameworks](https://www.langchain.com/blog/how-to-think-about-agent-frameworks) says the same: if you don't need durable execution, human-in-the-loop, memory or replay, you may not need a framework.

**What LangGraph would give me today: not much.** LangGraph 1.x is stable (MIT, 1.2.x as of December 2026) and adds little latency. Its real strengths are checkpoints, pausing for human approval, per-step retry and timeout policies, and loops. This pipeline uses none of them. Thoughtworks [moved LangGraph back from Adopt to Trial](https://www.thoughtworks.com/radar/languages-and-frameworks/langgraph) in April 2026 for much the same reason: a rigid graph with a big shared state is no longer the default answer.

**What it would cost here:**

- **The streaming contract has to be exact.** `sources`, then tokens, then `citations`, then `done`, with fake citation ids stripped and every token checked for secrets as it streams. LangGraph can do this through its custom stream events, but that's the same output with more layers in between.
- **DeepSeek and Cohere would end up in an awkward spot.** Either they go through LangChain wrappers (the DeepSeek one only documents older models), or they stay as direct SDK calls, which LangGraph's token streaming and Langfuse's LangChain handler can't see. Then I'd keep my own tracing anyway.
- **Retries get dangerous.** A retry policy on the streaming step would send the same tokens twice.
- **More for you to install and read.** Today the whole question flow is one file, `answer/pipeline.py`, that you can read top to bottom.

**Where I would use it.** The first feature on my list that needs a real agent is cross-file navigation. "Who calls this?" means search, open a file, decide whether to follow a call, search again, and know when to stop. That's a tool loop with state, and probably a pause for the user to approve a long exploration. That's where LangGraph earns its place: as its own graph next to the current pipeline, traced the same way in Langfuse. Rewriting a working pipeline into a graph first would add risk without adding anything you could use.

**Same thinking for retrieval: hybrid search, but no BM25 extension.**

- **Why both kinds of search.** Dense search alone misses exact identifiers, and keyword search alone misses paraphrases. So I run both, fuse them and rerank, which is the usual production pattern.
- **The keyword side isn't true BM25.** It's Postgres full-text search with `ts_rank`, which ignores how rare a word is across the repo. On one public benchmark (BEIR SciFact), dense search fused with `ts_rank` scored 0.681 nDCG@10 against 0.717 with BM25 ([source](https://dev.to/cynora/hybrid-search-in-postgres-vs-bm25-vectors-with-rrf-measured-on-300-scifact-queries-4cl)). That's a real gap but a small one, and the reranker re-scores the candidates either way.
- **Real BM25 in Postgres doesn't run everywhere this app has to run.** Neon [deprecated ParadeDB's `pg_search`](https://neon.com/docs/changelog/2026-04-03) and points to its own `lakebase_text` instead, which the stock pgvector Docker image doesn't have. I'd rather keep one setup that behaves the same on Neon and in Docker.
- **The tokenizer is where code search really wins.** Indexing each whole identifier plus its camelCase and snake_case parts is what the keyword index already does. A [2026 study](https://arxiv.org/html/2605.18561) found this improves BM25 by 22–82% on Go, Java and Ruby compared with a generic tokenizer.

## Engineering standards

**What I stuck to**

- Spec-driven phases. The product brief, design system and build specs came first. Each phase had written acceptance criteria and ended with a commit I reviewed myself.
- Types everywhere: mypy strict on the backend, TypeScript strict on the frontend, ruff and ESLint + Prettier, no rules turned off to make something pass.
- Tests where the logic is risky: unit tests for URL validation, filters, secret redaction, chunking, extractors and log redaction; integration tests against a real Postgres (testcontainers) for the job queue, a deliberately poisoned repo, and the API.
- CI on every push for both backend and web (`.github/workflows`).
- Security basics: keys only in environment variables, `.env` git-ignored, redacted logs and traces, request ids on errors, every query filtered by `repo_id`, and read-only by design.
- Accessibility: real buttons and labels, an ARIA tree with arrow-key navigation, keyboard shortcuts (⌘K palette, ⌘B tree), visible focus, reduced-motion support, and status in words as well as colour.
- A small design system (`DESIGN.md`): CSS variables only, dark and light themes, no gradients or decoration for its own sake.

**What I skipped, on purpose, for time**

- Frontend automated tests (component tests, Playwright, axe). I tested the UI by hand instead.
- A retrieval eval with recall@k and MRR, and a CI gate on it. Only the end-to-end judged eval exists today.
- A dedicated security test suite and a prompt-injection classifier at ingestion. The column for its score is there; the model isn't wired in.
- Unit tests for the answer pipeline and the citation checker. Right now they're only covered by `make eval`.
- Auth, multi-tenancy and private repos.

## How I used AI tools

I used Claude Code as a pair programmer, with a few rules that kept me in charge:

- **Specs before code.** I wrote the product brief (`PRODUCT.md`), the design system (`DESIGN.md`) and the build specs (`FRONTEND_BUILD.md`, `BACKEND_BUILD.md`) first. Each phase prompt pointed at one slice of a spec with acceptance criteria, and the agent had to stop at the end of the phase.
- **Hard limits in** `CLAUDE.md` **and the tool settings.** The agent can't run `git add`, `commit` or `push`; I read every diff and committed it myself. It's blocked from reading `.env`, and keys are only ever checked as "is it set", never printed.
- **Karpathy-style rules in every prompt:** think before coding, do the simplest thing that works, touch only what the change needs, and turn every task into a check (a test, an eval, a curl).
- **Proof, not promises.** "Done" meant real output from `make test`, `make eval` or a run in the browser, not the agent telling me it worked.
- **A second pair of eyes.** Before submitting I had separate review agents go through the backend and the frontend looking for dead code, duplication and bugs, and I checked their claims before acting on any of them.

Times the AI got it wrong, and how I caught it:

- Its first secret-fishing guard refused a perfectly normal question ("how does the password reset email get sent?") because it matched "send … password". I found it by trying real questions, and the rule got narrowed.
- With the rerank model id set wrong, the reranker failed quietly and the pipeline answered a question that should have been "not found". The eval caught it; the gap behind it is listed below.
- An early tracing setup produced Langfuse traces whose root pointed at a parent that didn't exist, because FastAPI's own OpenTelemetry spans weren't being exported. I spotted it reading the traces, and turning off FastAPI's built-in tracing fixed it.
- The first version of "Ask about these lines" asked the model to explain "line 11", and it miscounted lines. I changed it to ask about the endpoint or dependency by name.

My do's and don'ts: give the agent a spec and a definition of done, not a wish. Keep it on small slices. Never give it commit rights or secrets. Read every diff. Treat "it works" as a claim to check.

## Productionizing and scaling

What it would take to run this for real clients:

| Need | What I'd do |
| --- | --- |
| Hosting | **AWS:** ECS Fargate for `web`, `api` and `worker` behind an ALB and CloudFront; RDS or Aurora PostgreSQL with pgvector; SQS for ingestion jobs; Secrets Manager; GitHub Actions deploying with OIDC. **GCP:** Cloud Run for web and api, Cloud Run Jobs for ingestion, Cloud SQL with pgvector, Pub/Sub or Cloud Tasks, Secret Manager. **Azure:** Container Apps, Azure Database for PostgreSQL with pgvector, Service Bus, Key Vault. Cloudflare works in front as CDN and WAF; the Python services stay in containers. |
| Client data | Deploy inside the client's own cloud account or VPC, with Langfuse self-hosted alongside, so their code never leaves their boundary. The client sets the data region and retention. |
| Auth and tenancy | SSO (OIDC/SAML), a `tenant_id` on every table with row-level security, and private repos through a GitHub App with read-only, per-repo access. |
| Ingestion at scale | Move the queue from the Postgres table to SQS or Pub/Sub, scale workers on queue depth, and re-index incrementally on push: a webhook, then re-embed only files whose blob SHA changed. Embeddings are already cached by content hash, which makes this cheap. |
| Retrieval at scale | Partition chunks by tenant or repo, tune HNSW for index size, and add read replicas for the query path. |
| Reliability | Rate limiting at the gateway or in a shared store (today it's in-memory per instance), retries and circuit breakers around DeepSeek and Cohere, and a fallback model behind the same `LLMClient` interface. |
| Quality in production | Online evaluation on a sample of traces, thumbs-down answers turned into new golden-set questions, and an eval gate in CI before any prompt or model change merges. |
| Operations | Dashboards for p50/p95 latency per step, cost per question and per indexing job, refusal and citation-removal rates, plus alerts on error rate and budget. |

## Known limitations

- **If rerank fails, "not found" gets skipped.** The not-found decision relies on the rerank score, so during a reranker outage weak matches get answered instead of refused. The fix is a fallback threshold on the fused search score.
- **The rate limit is per IP, but browser traffic reaches the API through the Next.js proxy,** so in the compose setup every user shares one bucket.
- **The chat session id uses** `crypto.randomUUID()`**,** which browsers only provide on HTTPS or localhost. Serving the web app over plain HTTP from another host would break the workspace.
- **Line-level questions.** The model sees chunks with line ranges, not a number on every line, so "what's on line 42?" can be off by a few lines. Citations are checked by content, so they stay correct.
- **Language coverage.** AST chunking covers Java, Python, JavaScript and TypeScript; everything else uses line windows. Route extraction covers Spring, FastAPI, Flask and Express.
- **One repo per question,** and public GitHub repos only.

## What I'd do with more time

To make the engineering stronger:

- **A retrieval eval before any retrieval change.** For each question, label the correct evidence as a file path plus line range at the indexed commit. Then measure Hit@8, Recall@8, MRR@8 and nDCG@8 on the final context, plus recall before reranking, so I can tell whether a drop came from search or from the reranker. Grow the golden set to 40 or more questions: with 12, the error bars are about ±25 points and real differences disappear in the noise. Run it as a Langfuse experiment and gate CI on it with the Langfuse experiment GitHub Action.
- **Then try the retrieval upgrades, and keep only the ones the eval proves:**
  - `ts_rank` with normalization flag 1, a one-line change.
  - True BM25 per repo with `bm25s`, which runs the same anywhere, or `lakebase_text` on Neon.
  - Rerank on versus off, and Fast versus Pro. Off-the-shelf rerankers have hurt code retrieval in a [2026 benchmark](https://arxiv.org/html/2605.04615), so I shouldn't assume it helps.
  - [Contextual retrieval](https://www.anthropic.com/news/contextual-retrieval) at indexing time.
- **LangGraph for the cross-file agent**, with:
  - tools (`search_code`, `get_file`, `find_references`);
  - a pause to confirm long explorations;
  - checkpoints so a long run can resume.

  It would sit next to the current pipeline, with the same Langfuse tracing and its own eval questions.
- Add component tests and one Playwright smoke flow with axe, plus unit tests for the citation checker and the answer pipeline with a fake LLM.
- Fix the limitations above, starting with the not-found fallback.

For real users:

- Private repos and SSO, so it works on actual client code.
- Incremental re-indexing on push, and a "what changed since last week" view.
- Cross-file navigation: "who calls this?" and "where is this configured?" from a symbol graph built at ingestion.
- An MCP server with read-only `search_code`, `list_endpoints` and `get_file`, so the same index works inside the IDE and in coding agents.
- Shareable answer links with their citations, for handing findings to the client's team.
- More languages for chunking and route extraction (Go, C#, Kotlin, Ruby).
