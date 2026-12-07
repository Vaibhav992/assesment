.PHONY: up down logs test eval security lint typecheck

up:
	docker compose up --build -d

down:
	docker compose down

logs:
	docker compose logs -f

test:
	cd backend && uv run pytest tests/ -v

eval:
	cd backend && uv run python -m evals.run_retrieval

security:
	cd backend && uv run pytest tests/security/ -v

lint:
	cd backend && uv run ruff check app/ tests/

typecheck:
	cd backend && uv run mypy app/
