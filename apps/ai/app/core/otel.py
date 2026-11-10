"""Optional OpenTelemetry bootstrap — never captures prompt/document bodies."""

from __future__ import annotations

from typing import Any

from app.core.config import get_settings

_configured = False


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
                    # Never put raw message / document text into attributes.
                    if key in {"user_message", "prompt", "ocr_text", "document_bytes"}:
                        continue
                    self._s.set_attribute(key, value)
            return self._s

        def __exit__(self, exc_type, exc, tb):
            if exc_type is not None:
                self._s.set_status(Status(StatusCode.ERROR))
            return self._cm.__exit__(exc_type, exc, tb)

    return _Span()
