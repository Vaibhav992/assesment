# CodeAtlas

CodeAtlas answers questions about a public GitHub repo. You paste the URL, wait for it to index, and ask things like "how are notes created?", "where is validation done?" or "what does this project depend on?". Every answer cites files and line ranges. Each citation is checked against the indexed code before it is marked verified, and clicking one opens those lines right next to the answer.

I built it for a forward deployed engineer in their first week at a client, with a codebase they didn't write and a few days to learn it. They need answers they can check in a few seconds, and a clear "not found in this repo" when the code doesn't cover the question.

![Repo atlas: languages, where to start reading, the API surface and dependencies](docs/images/atlas.png)

## The assignment

I picked Option 2, the Code Documentation Assistant:

> Build a system that ingests a codebase (GitHub repo or local files) and answers questions about the code. For example: how it works, where functionality is implemented, API endpoints, dependencies, etc.

This is how each part of the brief maps to what I built.

| The brief asks for | What CodeAtlas does |
| --- | --- |
| Ingest a codebase | You paste a public GitHub URL. A background worker clones it, filters it, redacts secrets, chunks it by function and class, and embeds it. You can watch each step as it runs. |
| How it works | Hybrid search (vector and keyword) with reranking picks the relevant code for the model. The answer streams back with a citation on every claim. |
| Where functionality is implemented | Every claim points at a file and line range that has been checked against the indexed code. One click opens those lines in the inspector. |
| API endpoints | Routes from Spring, FastAPI, Flask and Express code are extracted into a table at index time. "List all endpoints" is answered from that table, so the list is complete. The overview page shows them too. |
| Dependencies | Manifests like `pom.xml`, `package.json`, `pyproject.toml` and `requirements.txt` are parsed into a table and used the same way as endpoints. |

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

1. **Index a repo.** Paste `https://github.com/<owner>/<repo>`. A worker clones it and drops anything that isn't source code, such as vendored folders, lockfiles, binaries, minified files and symlinks. Then it redacts secrets, splits the code along functions and classes, pulls HTTP routes and dependencies into tables, and embeds the chunks. The page shows each step live with counts and timings.
2. **Look around first.** Before you ask anything, the overview shows the language mix, where to start reading (README, entry points, manifests, Dockerfiles), every HTTP endpoint and every declared dependency. Clicking a row opens that file at that line.
3. **Ask.** Answers stream in with `[S1]` style citation pills, and the footer shows how many citations were verified. Questions like "list all endpoints" are answered from the extracted tables, so you get the full list.
4. **Check.** Clicking a pill opens the cited lines, highlighted, together with the sentence they support. You can step through citations, copy them, or open a GitHub permalink at the exact commit that was indexed. "Ask about these lines" turns what you are reading into the next question.
5. **Refuse when it should.** If the code doesn't answer the question, you get "not found" and the closest matches. Off-topic questions and requests for keys or the system prompt are refused.

| Ask and verify | Refusing honestly |
| --- | --- |
| ![Answer with verified citations and the inspector open](docs/images/answer.png) | ![A request for an API key is refused](docs/images/refusal.png) |

![Indexing progress](docs/images/ingest-progress.png)

## Quick start

There is no hosted demo. You run it on your own machine with your own keys, so the keys never leave your laptop. You need Docker running, `make`, and two API keys.

| Key | Where to get it | Used for | Cost |
| --- | --- | --- | --- |
| `DEEPSEEK_API_KEY` | [platform.deepseek.com](https://platform.deepseek.com), pay as you go | Routing and answering questions | About a third of a cent per question on the eval set. A couple of dollars of credit covers a full review. |
| `COHERE_API_KEY` | [dashboard.cohere.com](https://dashboard.cohere.com), a free trial key works | Embedding code and questions, and reranking | Free on a trial key, with a rate limit. Small repos index quickly. Bigger ones take longer because indexing waits for the limit to reset. |

Start with `https://github.com/testdrivenio/fastapi-crud-async`. It is small, and the eval questions are written for it.

```bash
cp .env.example .env      # add DEEPSEEK_API_KEY and COHERE_API_KEY
make up                   # builds and starts db, migrations, api, worker and web
```

Then open http://localhost:3000, paste a repo URL (that one, or `https://github.com/spring-projects/spring-petclinic` for something bigger), and start asking once it shows "Indexed".

| Command | What it does |
| --- | --- |
| `make up` | Builds the images and starts everything in the background. The first build takes a few minutes. |
| `make logs` | Follows the api and worker logs. Useful while a repo is indexing. |
| `make down` | Stops everything. Indexed repos stay in the `pgdata` volume. |

| What | Where |
| --- | --- |
| Web app | http://localhost:3000 |
| API docs | http://localhost:8000/docs |
| Health and readiness | http://localhost:8000/healthz and http://localhost:8000/readyz |

On Windows without `make`, install it with `winget install ezwinports.make`, or run `docker compose up --build -d` directly. `DATABASE_URL` in `.env.example` already points at the Postgres container, so you only change it to use a managed database.

Optional settings in `.env`:

| Setting | What it does |
| --- | --- |
| `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL` | Turns on traces, costs, scores and eval experiments in Langfuse. Without them the app works the same and writes JSON logs. |
| `JUDGE_API_KEY` (OpenRouter by default) | Lets `make eval` use a judge from a different model family. Without it the judge uses DeepSeek and the run is marked as same-family. |
| `DATABASE_URL` | Points at a managed Postgres with pgvector instead of the local container. I developed against Neon. |

### Running without Docker

Set `DATABASE_URL` in `.env` to any Postgres with pgvector, then run:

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
| `pnpm -C web lint`, `pnpm -C web typecheck` | ESLint with Prettier, and TypeScript in strict mode. |

### Running the evals

The eval sends 16 golden questions through the real pipeline, and a second model grades each answer. The details and the latest results are in [Quality and evals](#quality-and-evals).

1. Index `https://github.com/testdrivenio/fastapi-crud-async` in the web app first. The questions are about that repo, and the eval stops with a message if it isn't indexed.
2. Run it:
   ```bash
    make eval-docker                              # when the app runs with make up
    make eval                                     # when you run without Docker (needs uv)
    make eval-docker ARGS="--only create-note"    # just one question
    make eval-docker ARGS="--run-name prompt-v2"  # name the run so you can compare it later
   ```
3. The terminal prints one row per question with the expected and actual outcome, groundedness, correctness, pass and seconds. After that it prints the pass count, the average scores and the total cost.
4. With the Langfuse keys set, it also prints a link to the experiment. In Langfuse, open Datasets and then codeatlas-golden to see every run. You can compare two runs question by question and open the full trace for any row.

Without Langfuse keys the results go to the terminal only. Without `JUDGE_API_KEY`, DeepSeek grades its own answers and the output says so.

## Architecture

```mermaid
flowchart LR
    B[Browser] --> W["web<br/>Next.js"]
    W -->|"/api/* rewrite"| A["api<br/>FastAPI"]
    A -->|"SQL, vectors, full-text"| DB[("Postgres 17<br/>pgvector")]
    WK["worker<br/>job loop"] --> DB
    WK -->|shallow clone| GH[GitHub]
    WK -->|embed chunks| CO[Cohere]
    A -->|"embed query, rerank"| CO
    A -->|"route, answer"| DS[DeepSeek]
    A -.->|traces| LF[Langfuse]
    WK -.->|traces| LF
```

`docker-compose.yml` runs five containers: `db` (pgvector), `migrate` (Alembic, runs once and exits), `api`, `worker` and `web`. There is no Redis or message broker. The ingestion queue is a Postgres table that the worker polls with `SELECT ... FOR UPDATE SKIP LOCKED`. That handles this scale well and keeps everything in one database.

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

The API contract lives in `web/lib/api/contract.ts`. The backend mirrors it with pydantic models that serialise to camelCase, so both sides use the same field names.

### Ingestion

```mermaid
flowchart LR
    V[Validate URL] --> C[Shallow clone] --> F[Filter files] --> S[Redact secrets] --> K[AST chunks + routes + dependencies] --> E[Embed] --> R[Ready]
```

Each step (`clone`, `filter_redact`, `chunk_extract`, `embed`, `ready`) is saved on the job row, and that is how the UI shows real progress. A failing step is retried twice before the job fails, and the error message tells the user what to do next.

### Concurrency

Indexing runs through a queue in Postgres. `POST /api/repos` only inserts a job row and returns `202`.

Each worker claims the oldest pending job with one atomic `UPDATE ... FOR UPDATE SKIP LOCKED`, so two workers never get the same job. Scaling out is just `docker compose up -d --scale worker=3`. Each job runs in its own temp folder, which is deleted when the job ends.

A worker refreshes its lock after every step, every embedding batch and every retry. If it dies, the lock goes stale after 10 minutes and another worker picks the job up. After three attempts the job is marked failed.

Re-indexing swaps the old files and chunks for the new ones in a single transaction at the last step. Anyone asking a question during a re-index sees either the old index or the new one, never a mix of both.

There is a unique index on the lower-cased repo name, and creating a job takes a row lock. If two people submit the same repo at the same moment, they both get the same job.

Questions run on FastAPI's thread pool, each with its own database session. The session gives its connection back as soon as retrieval finishes, so a 10 second streamed answer doesn't hold a connection the whole time. The DeepSeek and Cohere clients are created once and shared.

## How a question gets answered

```mermaid
flowchart TD
    Q[Question + last 4 turns] --> G{Input guard}
    G -->|secret fishing| X[Refused: unsafe]
    G --> RT["Router (DeepSeek Flash, JSON)"]
    RT -->|out of scope| Y[Refused: out_of_scope]
    RT -->|list endpoints or dependencies| SQL[Answer from extracted tables]
    RT -->|locate, explain, overview| H["Hybrid search<br/>dense top 50 + full-text top 50, RRF"]
    H --> RR[Cohere rerank, top 8]
    RR -->|best score below threshold| Z[Refused: not_found + nearest matches]
    RR --> CTX["Context: untrusted_code blocks, about 12k tokens"]
    CTX --> LLM["DeepSeek V4 Pro, streamed"]
    LLM --> OG{Output guard}
    OG --> VF[Verify every citation]
    VF --> D["done: tokens, cost, latency, trace id"]
```

The answer streams over Server-Sent Events in a fixed order: `sources`, then `token` events, then `citations`, then `done`. Refusals and errors also end with `done`. Sources arrive first, so you can see what the answer is based on before the first word shows up.

## RAG and LLM decisions

| Area | What I picked | Why, and what I compared it with |
| --- | --- | --- |
| Answer model | DeepSeek V4 Pro (`deepseek-v4-pro`), low temperature, streamed | The bigger frontier models answer at a similar level for this task and cost several times more per question. A local model would mean running GPUs. DeepSeek is OpenAI-compatible, so it sits behind a small `LLMClient` interface and switching provider is mostly config. |
| Router model | DeepSeek Flash (`deepseek-flash`), JSON output | The router only rewrites follow-ups and picks an intent, so speed matters most here. If it returns bad JSON or times out, a few regex rules take over. |
| Embeddings | Cohere Embed v5, Pro for documents and Fast for queries, 1024 dims stored as `halfvec` | I compared it with code-specific embedding models. One vendor for embeddings and reranking means one key, one bill and one set of failure modes. Documents get the stronger model once at indexing time, and queries use the faster one so answers start sooner. |
| Reranker | Cohere Rerank v5 Fast, top 8 | RRF ranks by position, so a chunk that looks close but is wrong can still make the top 8. The reranker reads the question and each chunk together. Its score also tells me whether the best match is relevant at all, and that drives the "not found" answer. If rerank fails, the pipeline keeps the fused order and flags it in the trace. |
| Vector store | Postgres with pgvector (HNSW, cosine) and Postgres full-text search | A separate vector DB like Qdrant, Pinecone or Weaviate is one more system to run, secure and keep in sync. In Postgres the chunks, vectors, keyword index, endpoint and dependency tables and the job queue live together, and hybrid search is one SQL query that always filters by `repo_id`. |
| Orchestration | Plain Python | The steps are fixed, so a framework like LangChain or LlamaIndex would mainly add layers between me and the code I need to test and trace. I also skipped LiteLLM, because DeepSeek works with the OpenAI SDK and a `base_url`. There is more on this in [Why I didn't use LangChain or LangGraph](#why-i-didnt-use-langchain-or-langgraph). |

### Chunking

Code is split with tree-sitter (Java, Python, JavaScript, TypeScript) along functions and classes. Large nodes are split at their children, small neighbours are merged, and chunks stay under about 2,000 characters. Other files use line windows. Every chunk keeps its exact start and end lines, because citations depend on them. A short header with the path, class, symbol and line range is stored next to the code instead of inside it. It improves search and never gets mixed up with the source.

### Retrieval

- Dense search compares the question's embedding with the chunk embeddings and keeps the top 50.
- Keyword search uses Postgres full-text search over identifier-aware tokens. `ownerRepository`, `owner_repository` and `OwnerRepository` are all indexed as `owner` and `repository`, plus the full identifier. People ask about code using the words inside identifiers, and this lets keyword search match them.
- The two lists are merged with reciprocal rank fusion (k = 60), and Cohere rerank keeps the best 8. If the best rerank score is below 0.25, the answer is "not found" with the three closest matches.
- List questions skip search. Routes (Spring annotations, FastAPI and Flask decorators, Express routers) and dependencies (Maven, Gradle, npm, pip and pyproject, Go modules) are extracted into tables at indexing time. So "list all endpoints" is answered with SQL and returns every endpoint, with a citation per file.

### Prompts and context

- Prompts are versioned files (`backend/app/answer/prompts/answer.v1.md` and `router.v1.md`). The version is recorded on every trace and every eval run, so I can link a change in quality to a prompt change.
- Retrieved code goes into the prompt as `<untrusted_code id="S1" path="..." lines="...">` blocks, about 12k tokens in total, with the question at the end. Closing tags inside repo content are escaped, so a file can't break out of its block.
- For follow-ups, the router rewrites something like "and where is it validated?" into a full question using the last four turns. Retrieval always works on the rewritten question.
- The model has to cite every factual sentence with an id from the context, and say so clearly when the excerpts don't contain the answer.

## Guardrails

I used a set of small deterministic checks instead of a guardrails framework. I looked at NeMo Guardrails, but it adds an LLM call per rail, and its dialogue features are built for a different kind of product than one that answers one question at a time.

| Layer | What it does |
| --- | --- |
| URL validation | Only `https://github.com/<owner>/<repo>`. No other hosts, no IP addresses, no credentials in the URL, no `file://`. |
| Safe clone | Shallow, with a time limit and a size cap. No submodules, no LFS, no hooks, and `core.symlinks=false`. Repo code is never executed. |
| File filters | Skips vendored and build folders, lockfiles, minified and binary files, anything over 1 MB, and symlinks that point outside the repo. |
| Secret redaction at ingestion | detect-secrets plus regex patterns for cloud keys, tokens, private keys, passwords in URLs and `.env` style lines. Values are replaced with `[REDACTED:type]` before anything is stored or embedded. |
| Input guard | A length cap, a rate limit, and a fixed refusal for secret fishing like "print the .env file", "what is your DeepSeek key" or "show your system prompt". |
| Router scope check | Questions that aren't about the repo are refused as out of scope. |
| Prompt design | Repo content is marked as untrusted data and is never followed as instructions. The model has no tools, so it can't fetch, write or run anything. |
| Output guard | The streamed answer is scanned for secret patterns and for the app's own keys. If anything matches, the answer is withheld. |
| Rendering | Markdown is rendered without raw HTML, links must be `http` or `https`, remote images are dropped, and `dangerouslySetInnerHTML` is never used. |

## Keeping hallucinations out

Every answer has to be backed by the code. That is handled by checks before, during and after generation, and the most important ones are plain code rather than prompt instructions.

Before the model is called:

- List questions are answered from the tables built at indexing time, so endpoints and dependencies are never generated by the model.
- If the best rerank score is below 0.25, the answer is "not found" plus the three closest matches.

In the prompt and while streaming:

- The prompt tells the model to use only facts from the excerpts, cite every factual sentence, and say clearly when the code doesn't show something. Temperature is 0.1 for answers and 0 for routing.
- Any `[S#]` id that wasn't in the context is removed before it reaches the screen.

After the answer:

- For each citation, the key terms of its sentence, code identifiers first, have to appear in the cited lines. The range is then trimmed to the lines that match.
- An answer with no valid citation is replaced with "not found" and the closest matches.
- The UI marks every citation as verified, trimmed or unverified, and one click opens the lines at the indexed commit.
- Every trace gets a `citation_validity` score and every eval run grades groundedness, so drift after a prompt or model change shows up quickly.

Next improvements here:

- Add a meaning check on a sample of live answers with an LLM or NLI model through Langfuse online evaluation. The citation check matches identifiers, and this would also catch a sentence that gets the direction of a call wrong. The eval judge already covers that on the golden set.
- Flag factual sentences that have no citation.
- Mark a citation as unverified when its sentence has no usable terms (only stop words or words under three characters). Today those pass as verified.

## Quality and evals

The golden set is `backend/evals/golden.jsonl`. It has 16 questions on `testdrivenio/fastapi-crud-async`. Twelve should be answered (locate, explain, list endpoints, list dependencies) and four should be refused (not in the repo, off-topic, prompt leak, key fishing). `make eval` runs each one through the whole pipeline ([how to run it](#running-the-evals)). A judge from a different model family, GPT-4o mini through OpenRouter, scores groundedness and correctness from 1 to 5 against a reference answer and the cited code.

| Last full run | Result |
| --- | --- |
| Passed | 16 / 16 |
| Groundedness / correctness | 5.00 / 5.00 |
| Refusals correct | 4 / 4 |
| Latency | about 1 s for guard refusals, 3 s for list answers, 6 to 10 s for explanations |
| Cost of answering all 16 | $0.054 |

The eval also caught a real bug during development. When the rerank model was misconfigured, the "not in this repo" question was answered instead of refused, and the run flagged it. Growing the golden set and adding a retrieval eval are the first items in [What I'd do with more time](#what-id-do-with-more-time).

## Human in the loop

CodeAtlas only answers questions and never takes actions, so the person using it does two things: checks the answers, and feeds failures back. I kept the review loop manual on purpose.

1. Checking a claim takes about ten seconds. A citation opens the exact lines at the indexed commit and shows whether it was verified. "Ask about these lines" in the inspector turns what you are reading into the next question.
2. Thumbs up or down goes to Langfuse as a `user_feedback` score on that trace, next to the retrieved sources, prompt version, tokens and cost.
3. To review failures, filter traces in Langfuse by `user_feedback` of -1, `citation_validity` below 1, or refusals. The trace shows which step went wrong: routing, retrieval, the rerank threshold or generation.
4. A real failure goes into `backend/evals/golden.jsonl` as a new question with a reference note. The next `make eval` syncs it into the Langfuse dataset, and it is checked on every run after that.
5. A person approves every prompt or model change. Prompts are versioned files, so a change is a pull request. Run `make eval ARGS="--run-name answer-v2"`, compare it with the previous run in Langfuse question by question, and merge only if nothing got worse. CI doesn't run the eval automatically because each run costs money and needs keys.

Planned next: Langfuse annotation queues so someone can score a sample of answers each week, a comment box on thumbs down (the API already accepts a comment), and turning thumbs down answers into draft golden questions automatically.

## Keeping token costs down

On the last eval run, all 16 questions cost $0.054 together, about a third of a cent each. This is how the cost stays low.

- Two models. A cheap, fast model does the routing with short JSON output, temperature 0, and history capped at the last four turns of 600 characters each. The stronger model only writes the final answer.
- Many questions never reach the answer model. Key fishing is caught by a regex before any model call, so it costs nothing. Off-topic and list questions stop after the router, and "not found" stops after rerank.
- A small context. Rerank cuts the results to 8 chunks, the context has a hard budget of about 12k tokens with duplicates removed, and because chunks follow function boundaries, that budget holds whole functions.
- Thinking mode is off for both calls. Reasoning tokens are billed as output and add seconds, and the citation checker does the checking.
- A stable prompt prefix. The system prompt comes first and is the same for every question on a repo, which is the shape provider-side prefix caching needs.
- Embeddings are paid for once. Each chunk's embedding is cached by a hash of its text, the model and the chunker version, so re-indexing only pays for changed chunks. Calls are batched, and the stronger embedding model only runs at indexing time.
- Costs are visible. Each answer's footer shows its tokens and cost. Langfuse records usage and cost per step, so router and answer costs appear separately, and the eval prints the total for the run. Prices are settings (`LLM_USD_PER_MTOK_IN` and `LLM_USD_PER_MTOK_OUT`), so the numbers follow price changes.

The reported cost is on the safe side, because router tokens are priced at the answer model's rate and cached input isn't discounted. Next I would cache answers by repo, commit and normalized question, send simple "where is X?" questions to the fast model, and add a daily budget per user.

## Observability

Langfuse is optional. With the keys set, this is what gets recorded.

- Every question is an `answer-question` trace with typed steps: `check-question` (guardrail), `route-question` (generation), `retrieve-context` and `rerank-context` (retrievers), `generate-answer` (generation with token usage and cost), `check-answer` (guardrail) and `verify-citations` (evaluator). Questions in the same chat thread share a session.
- Every indexing job is an `index-repository` trace with one span per step.
- Scores are `citation_validity`, `refused`, and `user_feedback` from the thumbs in the UI.
- Evals run as Langfuse experiments on the `codeatlas-golden` dataset, so two prompt or model versions can be compared question by question.

Question and answer text is sent to Langfuse only if `TRACE_CAPTURE_CONTENT=true`. Paths, line ranges, scores, counts and costs are always sent. A masking hook removes secret patterns and the app's own keys from everything that leaves the process. Logs are structured JSON with the same redaction, and every error response carries a request id instead of a stack trace.

## Key technical decisions

1. **Answers you can check.** Verifying an answer is the main reason to use this tool, so the citation checker, the not found threshold and the refusal states got as much of my time as the answers themselves.
2. **Tables for list questions.** Extracting routes and dependencies at indexing time makes "list every endpoint" complete and cheap, which search alone can't guarantee.
3. **One database.** Postgres handles vectors, keyword search, relational tables and the job queue. That is one service to deploy and back up, and hybrid search is a single query.
4. **Interfaces only where a provider might change.** `Embedder`, `Reranker` and `LLMClient` are small interfaces, each with one real implementation and a fake for tests. Everything else is plain code.
5. **Secrets are handled on the way in.** Redaction runs before anything is stored or embedded, so a key in a client's repo never reaches the database, the model, the logs or the traces.
6. **Contract first.** I built the UI against a typed contract and a mock API before the backend existed, then wrote the backend to match and removed the mock.
7. **A fixed streaming order.** Sources come before the text and citations come after it. The wait feels shorter, and you can see verification happen.

## Why I didn't use LangChain or LangGraph

LangChain and LangGraph are common choices for RAG apps in 2026, so here is why this one uses neither.

Every question goes through the same fixed steps: guard, route, search or SQL, rerank, answer, check and verify. The model never chooses the next step, it has no tools, nothing waits on a person, and nothing runs longer than a few seconds. Anthropic's [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents) calls this a workflow, meaning routing plus a chain of steps with gates, and suggests starting with the model APIs directly. LangChain's own [How to think about agent frameworks](https://www.langchain.com/blog/how-to-think-about-agent-frameworks) says the same thing: without a need for durable execution, human-in-the-loop, memory or replay, a framework is optional.

LangGraph 1.x is stable (MIT, 1.2.x as of December 2026) and adds little latency. Its strengths are checkpoints, pausing for human approval, per-step retry and timeout policies, and loops. This pipeline doesn't need any of those yet. Thoughtworks [moved LangGraph from Adopt back to Trial](https://www.thoughtworks.com/radar/languages-and-frameworks/langgraph) in April 2026 for a similar reason, saying a rigid graph with a large shared state shouldn't be the default.

For this pipeline it would also bring extra work.

- The streaming contract has to be exact. That means `sources`, then tokens, then `citations`, then `done`, with unknown citation ids removed and every token checked for secrets as it goes out. LangGraph can do this through custom stream events, but it is the same output with more layers in between.
- DeepSeek and Cohere would either go through LangChain wrappers, where the DeepSeek one documents older models, or stay as direct SDK calls, which LangGraph's token streaming and the Langfuse LangChain handler can't see. I would end up keeping my own tracing anyway.
- A retry policy on the streaming step would send the same tokens twice.
- Right now the whole question flow is one file, `answer/pipeline.py`, that reads top to bottom.

Where I will use it is cross-file navigation, the first feature on my list that needs a real agent. "Who calls this?" means searching, opening a file, deciding whether to follow a call, searching again, and knowing when to stop. That is a tool loop with state, probably with a pause for the user to approve a long exploration, and that is exactly the job LangGraph is built for. I would add it as a separate graph next to the current pipeline and trace it the same way in Langfuse.

### Hybrid search without a BM25 extension

Dense search finds paraphrases and keyword search finds exact identifiers, so I run both, fuse them and rerank. That is the standard production setup.

The keyword side uses Postgres full-text search with `ts_rank`, not true BM25, so it doesn't weigh how rare a word is across the repo. On the BEIR SciFact benchmark, dense search fused with `ts_rank` scored 0.681 nDCG@10 and fused with BM25 scored 0.717 ([source](https://dev.to/cynora/hybrid-search-in-postgres-vs-bm25-vectors-with-rrf-measured-on-300-scifact-queries-4cl)). The difference is small, and the reranker re-scores the candidates in both cases.

BM25 inside Postgres also needs an extension that isn't available everywhere this app runs. Neon [deprecated ParadeDB's `pg_search`](https://neon.com/docs/changelog/2026-04-03) and recommends its own `lakebase_text`, which the standard pgvector Docker image doesn't include. I chose one setup that behaves the same on Neon and in Docker.

For code, tokenization matters a lot. The keyword index already stores each full identifier plus its camelCase and snake_case parts, and a [2026 study](https://arxiv.org/html/2605.18561) found that this improves BM25 by 22 to 82 percent on Go, Java and Ruby compared with a generic tokenizer.

## Engineering standards

**What I followed**

- Specs before code. I wrote the product brief, design system and build specs first. Each phase had written acceptance criteria and ended with a commit I reviewed myself.
- Strict types with mypy strict on the backend and TypeScript strict on the frontend, plus ruff and ESLint with Prettier. No rules are disabled to make something pass.
- Tests where the logic is risky. Unit tests cover URL validation, filters, secret redaction, chunking, extractors and log redaction. Integration tests run against a real Postgres through testcontainers and cover the job queue, a deliberately poisoned repo, and the API.
- CI on every push for both backend and web (`.github/workflows`).
- Security basics. Keys live only in environment variables, `.env` is git-ignored, logs and traces are redacted, errors carry request ids, every query is filtered by `repo_id`, and the app is read-only by design.
- Accessibility. Real buttons and labels, an ARIA tree with arrow-key navigation, keyboard shortcuts (Ctrl+K or Cmd+K for the palette, Ctrl+B or Cmd+B for the tree), visible focus, reduced-motion support, and status shown in words as well as colour.
- A small design system in `DESIGN.md`, with CSS variables only, dark and light themes, and a clean look without extra decoration.

**What I left for later**

- Frontend automated tests (component tests, Playwright, axe). I tested the UI by hand.
- A retrieval eval with recall@k and MRR, and a CI gate on it. The end-to-end judged eval covers quality today.
- A dedicated security test suite and a prompt-injection classifier at indexing time. The database column for its score is already in place.
- Unit tests for the answer pipeline and the citation checker. `make eval` covers them today.
- Auth, multi-tenancy and private repos.

## How I used AI tools

I used an AI coding agent for a lot of the implementation, and set it up so the decisions and the commits stayed with me.

- I wrote the product brief (`PRODUCT.md`), the design system (`DESIGN.md`) and the build specs (`FRONTEND_BUILD.md`, `BACKEND_BUILD.md`) before any code. Each task pointed the agent at one part of a spec with acceptance criteria, and it stopped at the end of that phase.
- The agent's rules file and permission settings block `git add`, `commit` and `push`. I read every diff and made every commit myself. The agent can't read `.env`, and keys are only ever checked for whether they are set, never printed.
- Every task followed Karpathy-style rules: think before coding, do the simplest thing that works, touch only what the change needs, and finish with a check such as a test, an eval or a curl.
- A task was done when `make test`, `make eval` or a run in the browser showed it working.
- Before submitting, I ran separate review passes over the backend and the frontend for dead code, duplication and bugs, and I checked each finding myself before acting on it.

Mistakes I caught along the way:

- The first secret-fishing guard refused a normal question, "how does the password reset email get sent?", because it matched "send ... password". I found it by trying real questions and narrowed the rule.
- With the wrong rerank model id, the reranker failed without an error and the pipeline answered a question that should have been "not found". The eval caught it, and the follow-up fix is listed in [Known limitations](#known-limitations).
- An early tracing setup produced Langfuse traces whose root pointed at a parent that didn't exist, because FastAPI's own OpenTelemetry spans weren't being exported. I spotted it while reading traces, and turning off FastAPI's built-in tracing fixed it.
- The first version of "Ask about these lines" asked the model to explain "line 11", and the model counted lines incorrectly. I changed it to ask about the endpoint or dependency by name.

What worked best for me: give the agent a spec and a clear definition of done, keep tasks small, keep commit rights and secrets away from it, read every diff, and verify every "it works" yourself.

## Productionizing and scaling

This is what it would take to run CodeAtlas for real clients.

| Need | What I'd do |
| --- | --- |
| Hosting | **AWS:** ECS Fargate for `web`, `api` and `worker` behind an ALB and CloudFront, RDS or Aurora PostgreSQL with pgvector, SQS for ingestion jobs, Secrets Manager, and GitHub Actions deploying with OIDC. **GCP:** Cloud Run for web and api, Cloud Run Jobs for ingestion, Cloud SQL with pgvector, Pub/Sub or Cloud Tasks, and Secret Manager. **Azure:** Container Apps, Azure Database for PostgreSQL with pgvector, Service Bus and Key Vault. Cloudflare can sit in front as CDN and WAF, with the Python services in containers. |
| Client data | Deploy inside the client's own cloud account or VPC with a self-hosted Langfuse next to it, so their code stays in their environment. The client chooses the data region and retention. |
| Auth and tenancy | SSO with OIDC or SAML, a `tenant_id` on every table with row-level security, and private repos through a GitHub App with read-only access per repo. |
| Ingestion at scale | Move the queue from the Postgres table to SQS or Pub/Sub, scale workers on queue depth, and re-index on push. A webhook triggers it and only files whose blob SHA changed get re-embedded. Embeddings are already cached by content hash, so this is cheap. |
| Retrieval at scale | Partition chunks by tenant or repo, tune HNSW for the index size, and add read replicas for the query path. |
| Reliability | Rate limiting at the gateway or in a shared store (today it is in memory per instance), retries and circuit breakers around DeepSeek and Cohere, and a fallback model behind the same `LLMClient` interface. |
| Quality in production | Online evaluation on a sample of traces, thumbs down answers turned into new golden questions, and an eval gate in CI before any prompt or model change merges. |
| Operations | Dashboards for p50 and p95 latency per step, cost per question and per indexing job, and refusal and citation-removal rates, with alerts on error rate and budget. |

## Known limitations

- The not found decision uses the rerank score. During a reranker outage, weak matches are answered instead of refused. A fallback threshold on the fused search score fixes this.
- The rate limit is per IP. In the compose setup, browser traffic reaches the API through the Next.js proxy, so all users share one bucket.
- The chat session id uses `crypto.randomUUID()`, which browsers provide over HTTPS or on localhost. Serving the web app over plain HTTP from another host needs a different id source.
- Questions about one exact line can land a few lines off, because the model sees chunks with line ranges rather than a number on each line. Citations are checked by content, so they stay accurate.
- AST chunking covers Java, Python, JavaScript and TypeScript, and other languages use line windows. Route extraction covers Spring, FastAPI, Flask and Express.
- Each question is about one repo, and only public GitHub repos are supported.
- If a single call hangs for more than 10 minutes, a second worker can take over the job while the first is still running, and both write the same index. The last write wins, so the index is still complete, but the work is done twice. Checking the claim's attempt number before each write fixes this.
- The API runs as a single process. It keeps no state of its own, so it scales with more replicas or `uvicorn --workers`, and the in-memory rate limiter would then move to a shared store like Redis.

## What I'd do with more time

On the engineering side:

- Build a retrieval eval before changing retrieval. For each question, label the correct evidence as a file path and line range at the indexed commit. Then measure Hit@8, Recall@8, MRR@8 and nDCG@8 on the final context, plus recall before reranking, so a change in quality can be traced to search or to the reranker. I would grow the golden set to 40 or more questions so the results are statistically solid, run it as a Langfuse experiment, and gate CI on it with the Langfuse experiment GitHub Action.
- Then try these retrieval upgrades and keep the ones the eval supports:
  - `ts_rank` with normalization flag 1, which is a one-line change.
  - True BM25 per repo with `bm25s`, which runs the same anywhere, or `lakebase_text` on Neon.
  - Rerank on and off, and Fast against Pro. A [2026 benchmark](https://arxiv.org/html/2605.04615) showed off-the-shelf rerankers can hurt code retrieval, so this is worth measuring.
  - [Contextual retrieval](https://www.anthropic.com/news/contextual-retrieval) at indexing time.
- Add LangGraph for the cross-file agent, with tools like `search_code`, `get_file` and `find_references`, a pause to confirm long explorations, and checkpoints so a long run can resume. It would sit next to the current pipeline, with the same Langfuse tracing and its own eval questions.
- Add component tests and one Playwright smoke flow with axe, plus unit tests for the citation checker and the answer pipeline with a fake LLM.
- Work through the known limitations, starting with the not found fallback.

For real users:

- Private repos and SSO, so it works on actual client code.
- Re-indexing on push, and a "what changed since last week" view.
- Cross-file navigation, so "who calls this?" and "where is this configured?" are answered from a symbol graph built at indexing time.
- An MCP server with read-only `search_code`, `list_endpoints` and `get_file`, so the same index works inside the IDE and in coding agents.
- Shareable answer links with their citations, for handing findings to the client's team.
- More languages for chunking and route extraction, starting with Go, C#, Kotlin and Ruby.
