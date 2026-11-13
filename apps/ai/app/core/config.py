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
    # Edge route that runs member read tools during an open turn. Empty keeps tools local-only.
    edge_tools_url: str = Field(default="", alias="EDGE_TOOLS_URL")
    otel_exporter_otlp_endpoint: str = Field(default="", alias="OTEL_EXPORTER_OTLP_ENDPOINT")
    otel_service_name: str = Field(default="immitrip-ai", alias="OTEL_SERVICE_NAME")
    pii_capture_enabled: bool = Field(default=False, alias="PII_CAPTURE_ENABLED")

    government_search_adapter: str = Field(default="disabled", alias="GOVERNMENT_SEARCH_ADAPTER")

    supabase_url: str = Field(default="", alias="SUPABASE_URL")
    supabase_service_role_key: str = Field(default="", alias="SUPABASE_SERVICE_ROLE_KEY")
    document_bytes_base_url: str = Field(default="", alias="DOCUMENT_BYTES_BASE_URL")
    # Upstash REST. Partial assistant tokens are published here. Empty means the
    # runtime still answers; the edge simply waits for the final session event.
    upstash_redis_rest_url: str = Field(default="", alias="UPSTASH_REDIS_REST_URL")
    upstash_redis_rest_token: str = Field(default="", alias="UPSTASH_REDIS_REST_TOKEN")
    # Optional model for a short, non-legal reply. Empty keeps the tool graph.
    assistant_model_url: str = Field(default="", alias="ASSISTANT_MODEL_URL")
    assistant_model_token: str = Field(default="", alias="ASSISTANT_MODEL_TOKEN")
    assistant_model_name: str = Field(default="", alias="ASSISTANT_MODEL_NAME")


@lru_cache
def get_settings() -> Settings:
    return Settings()
