"""Fase 1: Azure Document Intelligence OCR — submit, poll, read."""

import pytest

from app.adapters.azure_ocr import AzureDocumentIntelligenceOcr


class _FakeResponse:
    def __init__(self, status_code: int, headers=None, payload=None) -> None:
        self.status_code = status_code
        self.headers = headers or {}
        self._payload = payload or {}

    def json(self):
        return self._payload


class _FakeClient:
    def __init__(self, submitted: _FakeResponse, polled: list[_FakeResponse]) -> None:
        self._submitted = submitted
        self._polled = polled
        self.posts: list[str] = []

    async def post(self, url, **kwargs):
        self.posts.append(url)
        return self._submitted

    async def get(self, url, **kwargs):
        return self._polled.pop(0)


def _ocr(client: _FakeClient) -> AzureDocumentIntelligenceOcr:
    return AzureDocumentIntelligenceOcr(
        endpoint="https://example.cognitiveservices.azure.com",
        key="k",
        client=client,  # type: ignore[arg-type]
        poll_interval_seconds=0.0,
    )


@pytest.mark.asyncio
async def test_analyze_reads_text_and_pages() -> None:
    client = _FakeClient(
        _FakeResponse(202, headers={"Operation-Location": "https://example.com/ops/1"}),
        [
            _FakeResponse(200, payload={"status": "running"}),
            _FakeResponse(
                200,
                payload={
                    "status": "succeeded",
                    "analyzeResult": {"content": "PASSAPORTE 123", "pages": [{}, {}]},
                },
            ),
        ],
    )
    out = await _ocr(client).analyze(b"%PDF-fake", "application/pdf")
    assert out is not None
    assert out["text"] == "PASSAPORTE 123"
    assert out["pages"] == 2
    assert out["confidence"] == "high"
    assert "prebuilt-read" in client.posts[0]


@pytest.mark.asyncio
async def test_submit_failure_returns_none() -> None:
    client = _FakeClient(_FakeResponse(400), [])
    assert await _ocr(client).analyze(b"bytes", "image/jpeg") is None


@pytest.mark.asyncio
async def test_failed_operation_returns_none() -> None:
    client = _FakeClient(
        _FakeResponse(202, headers={"Operation-Location": "https://example.com/ops/1"}),
        [_FakeResponse(200, payload={"status": "failed"})],
    )
    assert await _ocr(client).analyze(b"bytes", "image/jpeg") is None


@pytest.mark.asyncio
async def test_unconfigured_provider_returns_none() -> None:
    ocr = AzureDocumentIntelligenceOcr(endpoint="", key="")
    assert ocr.configured is False
    assert await ocr.analyze(b"bytes", "image/jpeg") is None
