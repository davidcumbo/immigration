from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings — secrets only via environment / secret manager."""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str = Field(default="", alias="DATABASE_URL")
    application_name: str = Field(default="immitrip-ai-worker", alias="APPLICATION_NAME")
    pool_size: int = Field(default=10, alias="POOL_SIZE", ge=1, le=40)
    max_overflow: int = Field(default=5, alias="MAX_OVERFLOW", ge=0, le=20)

    ai_runtime_shared_secret: str = Field(default="", alias="AI_RUNTIME_SHARED_SECRET")
    otel_exporter_otlp_endpoint: str = Field(default="", alias="OTEL_EXPORTER_OTLP_ENDPOINT")
    otel_service_name: str = Field(default="immitrip-ai", alias="OTEL_SERVICE_NAME")
    pii_capture_enabled: bool = Field(default=False, alias="PII_CAPTURE_ENABLED")

    government_search_adapter: str = Field(default="disabled", alias="GOVERNMENT_SEARCH_ADAPTER")

    supabase_url: str = Field(default="", alias="SUPABASE_URL")
    supabase_service_role_key: str = Field(default="", alias="SUPABASE_SERVICE_ROLE_KEY")
    document_bytes_base_url: str = Field(default="", alias="DOCUMENT_BYTES_BASE_URL")


@lru_cache
def get_settings() -> Settings:
    return Settings()
