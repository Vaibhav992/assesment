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
    rerank_model: str = "rerank-v5.0-fast"
    rerank_enabled: bool = True
    rerank_top_n: int = 8
    not_found_threshold: float = 0.25

    deepseek_api_key: SecretStr
    deepseek_base_url: str = "https://api.deepseek.com"
    llm_router_model: str = "deepseek-flash"
    llm_answer_model: str = "deepseek-v4-pro"
    llm_usd_per_mtok_in: float = 1.74
    llm_usd_per_mtok_out: float = 3.48

    max_question_chars: int = 2000
    rate_limit_per_minute: int = 20

    langfuse_public_key: str | None = None
    langfuse_secret_key: SecretStr | None = None
    langfuse_base_url: str = "https://cloud.langfuse.com"
    langfuse_environment: str = "local"
    trace_capture_content: bool = False
    trace_sample_rate: float = 1.0

    @field_validator("database_url")
    @classmethod
    def use_psycopg_driver(cls, value: str) -> str:
        for prefix in ("postgres://", "postgresql://"):
            if value.startswith(prefix):
                return "postgresql+psycopg://" + value.removeprefix(prefix)
        return value


settings = Settings()
