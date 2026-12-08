.PHONY: up down logs migrate test eval eval-docker

up:
	docker compose up --build -d

down:
	docker compose down

logs:
	docker compose logs -f api worker

migrate:
	cd backend && uv run alembic upgrade head

test:
	cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy app && uv run pytest -q

eval:
	cd backend && uv run python -m evals.judge $(ARGS)

eval-docker:
	docker compose exec -T api python -m evals.judge $(ARGS)
