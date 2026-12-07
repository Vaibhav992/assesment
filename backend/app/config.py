from __future__ import annotations

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str = "postgresql+psycopg://codeatlas:codeatlas@db:5432/codeatlas"
    database_url_sync: str = "postgresql+psycopg://codeatlas:codeatlas@db:5432/codeatlas"

    deepseek_api_key: str = ""
    deepseek_base_url: str = "https://api.deepseek.com/v1"
    cohere_api_key: str = ""

    langfuse_public_key: str = ""
    langfuse_secret_key: str = ""
    langfuse_base_url: str = "https://cloud.langfuse.com"
    langfuse_environment: str = "local"
    trace_capture_content: bool = False
    trace_sample_rate: float = 1.0

    prompt_guard_enabled: bool = False

    api_rate_limit: str = "30/minute"
    max_question_length: int = 2000
    max_repo_size_mb: int = 500
    clone_timeout_seconds: int = 120

    log_level: str = "INFO"

    @property
    def langfuse_enabled(self) -> bool:
        return bool(self.langfuse_public_key and self.langfuse_secret_key)


settings = Settings()
