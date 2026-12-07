from __future__ import annotations

from pathlib import Path

from pydantic import SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ENV_FILE, env_file_encoding="utf-8", extra="ignore")

    database_url: str
    log_level: str = "INFO"

    allowed_repo_host: str = "github.com"
    clone_timeout_seconds: int = 120
    max_repo_mb: int = 500
    max_repo_files: int = 5000
    max_file_bytes: int = 1_000_000

    cohere_api_key: SecretStr
    embed_doc_model: str = "embed-v5.0-pro"
    embed_query_model: str = "embed-v5.0-fast"
    embed_dim: int = 1024

    @field_validator("database_url")
    @classmethod
    def use_psycopg_driver(cls, value: str) -> str:
        for prefix in ("postgres://", "postgresql://"):
            if value.startswith(prefix):
                return "postgresql+psycopg://" + value.removeprefix(prefix)
        return value


settings = Settings()
