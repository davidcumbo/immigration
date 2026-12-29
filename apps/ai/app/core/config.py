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
    # Live official-page fetch: cache TTL + per-request timeout. Only hosts on the
    # official allowlist (.gov*, .europa.eu, .gc.ca) are ever fetched.
    government_search_cache_ttl_seconds: int = Field(
        default=86400, alias="GOVERNMENT_SEARCH_CACHE_TTL_SECONDS", ge=0
    )
    government_search_timeout_seconds: float = Field(
        default=15.0, alias="GOVERNMENT_SEARCH_TIMEOUT_SECONDS", ge=1.0, le=120.0
    )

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

    # --- Fase 1: real agent graph -------------------------------------------
    # Multi-step agent loop cap. A turn that keeps calling tools stops here and
    # answers with what it has, instead of looping forever.
    agent_max_steps: int = Field(default=8, alias="AGENT_MAX_STEPS", ge=1, le=25)
    # Whole-turn wall-clock budget (graph invoke + model calls). Exceeded turns
    # fail loudly with turn_timeout — never silently, never empty.
    turn_timeout_seconds: float = Field(
        default=180.0, alias="TURN_TIMEOUT_SECONDS", ge=10.0, le=600.0
    )
    graph_timeout_seconds: float = Field(
        default=120.0, alias="GRAPH_TIMEOUT_SECONDS", ge=10.0, le=600.0
    )
    # Conversation history window, in approximate tokens (chars / 4). Older turns
    # are dropped; when a summary exists it is kept in front of the window.
    history_max_tokens: int = Field(
        default=6000, alias="HISTORY_MAX_TOKENS", ge=500, le=100000
    )
    history_summary_max_tokens: int = Field(
        default=800, alias="HISTORY_SUMMARY_MAX_TOKENS", ge=100, le=4000
    )

    # --- Fase 1: vector RAG --------------------------------------------------
    # OpenAI-compatible embeddings endpoint (full /v1/embeddings URL). Empty
    # keeps the lexical fallback and marks retrieval as lexical_fallback.
    embeddings_url: str = Field(default="", alias="EMBEDDINGS_URL")
    embeddings_token: str = Field(default="", alias="EMBEDDINGS_TOKEN")
    embeddings_model: str = Field(default="text-embedding-3-small", alias="EMBEDDINGS_MODEL")
    # Weight of the vector score vs lexical overlap in the final rerank (0..1).
    rag_vector_weight: float = Field(default=0.7, alias="RAG_VECTOR_WEIGHT", ge=0.0, le=1.0)

    # --- Fase 1: real OCR ----------------------------------------------------
    # Azure Document Intelligence (prebuilt-read). Empty keeps pypdf only and
    # images still escalate to human review.
    azure_document_intelligence_endpoint: str = Field(
        default="", alias="AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT"
    )
    azure_document_intelligence_key: str = Field(
        default="", alias="AZURE_DOCUMENT_INTELLIGENCE_KEY"
    )


@lru_cache
def get_settings() -> Settings:
    return Settings()
