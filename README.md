# CodeAtlas

Ask questions about any codebase and get answers with exact file:line citations.

## Quick Start

```bash
# 1. Clone and configure
cp .env.example .env
# Fill in DEEPSEEK_API_KEY and COHERE_API_KEY

# 2. Start everything
make up

# 3. Open
# Frontend: http://localhost:3000
# API docs: http://localhost:8000/docs
# Health:   http://localhost:8000/healthz
```

## Development

### Backend (Python 3.12 + FastAPI)

```bash
cd backend
uv sync                    # install dependencies
uv run pytest tests/ -v    # run tests
uv run ruff check app/     # lint
uv run mypy app/           # type check
```

### Frontend (Next.js + TypeScript + Tailwind)

```bash
cd web
pnpm install
pnpm dev        # dev server at localhost:3000
pnpm lint       # eslint + prettier
pnpm typecheck  # tsc --noEmit
pnpm test       # vitest
pnpm e2e        # playwright
```

### Full Stack (Docker Compose)

```bash
make up       # build and start all services
make down     # stop
make logs     # tail logs
make test     # run backend tests
```

## Architecture

- **Frontend**: Next.js (App Router), Tailwind CSS, mock API adapter for standalone development
- **Backend**: FastAPI, PostgreSQL 17 + pgvector for hybrid search, Alembic migrations
- **LLM**: DeepSeek (routing + answers), Cohere (embeddings + rerank)
- **Observability**: Langfuse (optional), structlog JSON logs with secret redaction
