"""Optional OpenTelemetry bootstrap — never captures prompt/document bodies."""

from __future__ import annotations

from typing import Any

from app.core.config import get_settings

_configured = False

# Keys that must never leave the process as span attributes (PII / content).
_BLOCKED_ATTR_KEYS = frozenset(
    {
        "user_message",
        "prompt",
        "completion",
        "ocr_text",
        "document_bytes",
        "document_text",
        "password",
        "token",
        "authorization",
        "api_key",
    }
)


def gen_ai_attrs(
    *,
    tenant_id: str | None = None,
    case_id: str | None = None,
    user_id: str | None = None,
    thread_id: str | None = None,
    agent_name: str | None = None,
    model_name: str | None = None,
    model_version: str | None = None,
    provider: str | None = None,
    prompt_version: str | None = None,
    operation: str | None = None,
    tool_name: str | None = None,
    status: str | None = None,
    schema_validation_result: str | None = None,
    regulatory_version: str | None = None,
    citation_source_id: str | None = None,
    latency_ms: int | None = None,
    retry_count: int | None = None,
    input_tokens: int | None = None,
    output_tokens: int | None = None,
    estimated_cost_usd: float | None = None,
) -> dict[str, Any]:
    """Safe GenAI / product attributes for spans — no prompt or document bodies."""
    attrs: dict[str, Any] = {}
    mapping = {
        "tenant_id": tenant_id,
        "case_id": case_id,
        "user_id": user_id,
        "thread_id": thread_id,
        "agent_name": agent_name,
        "gen_ai.request.model": model_name,
        "gen_ai.response.model": model_version or model_name,
        "gen_ai.system": provider,
        "prompt_version": prompt_version,
        "gen_ai.operation.name": operation,
        "tool_name": tool_name,
        "status": status,
        "schema_validation_result": schema_validation_result,
        "regulatory_version": regulatory_version,
        "citation_source_id": citation_source_id,
        "latency_ms": latency_ms,
        "retry_count": retry_count,
        "gen_ai.usage.input_tokens": input_tokens,
        "gen_ai.usage.output_tokens": output_tokens,
        "estimated_cost_usd": estimated_cost_usd,
    }
    for key, value in mapping.items():
        if value is None or value == "":
            continue
        attrs[key] = value
    return attrs


def configure_otel() -> None:
    """Install a TracerProvider when an OTLP endpoint is set; otherwise no-op."""
    global _configured
    if _configured:
        return
    settings = get_settings()
    endpoint = (settings.otel_exporter_otlp_endpoint or "").strip()
    if not endpoint:
        _configured = True
        return
    try:
        from opentelemetry import trace
        from opentelemetry.sdk.resources import Resource
        from opentelemetry.sdk.trace import TracerProvider
        from opentelemetry.sdk.trace.export import BatchSpanProcessor, ConsoleSpanExporter
    except ImportError:
        _configured = True
        return

    resource = Resource.create(
        {
            "service.name": settings.otel_service_name or "immitrip-ai",
            "service.namespace": "panfilo",
        }
    )
    provider = TracerProvider(resource=resource)
    # Console exporter until an OTLP exporter package is added for the chosen backend.
    provider.add_span_processor(BatchSpanProcessor(ConsoleSpanExporter()))
    trace.set_tracer_provider(provider)
    _configured = True


def start_span(name: str, attributes: dict[str, Any] | None = None) -> Any:
    """Return a context-manager span, or a no-op context when OTel is unset."""
    try:
        from opentelemetry import trace
        from opentelemetry.trace import Status, StatusCode
    except ImportError:
        from contextlib import nullcontext

        return nullcontext()

    tracer = trace.get_tracer("immitrip-ai")
    span = tracer.start_as_current_span(name)
    # Attach safe attributes after enter via a thin wrapper.
    class _Span:
        def __enter__(self):
            self._cm = span
            self._s = self._cm.__enter__()
            if attributes:
                for key, value in attributes.items():
                    if value is None:
                        continue
                    if key in _BLOCKED_ATTR_KEYS or key.lower() in _BLOCKED_ATTR_KEYS:
                        continue
                    self._s.set_attribute(key, value)
            return self._s

        def __exit__(self, exc_type, exc, tb):
            if exc_type is not None:
                self._s.set_status(Status(StatusCode.ERROR))
            return self._cm.__exit__(exc_type, exc, tb)

    return _Span()
