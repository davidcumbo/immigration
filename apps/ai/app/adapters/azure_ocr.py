"""Azure Document Intelligence OCR (prebuilt-read) for document extraction.

Wires the ``AZURE_DOCUMENT_INTELLIGENCE_*`` variables that already existed
in ``.env.example`` but were referenced by no Python file. Flow: submit the
bytes, poll the Operation-Location until ``succeeded``/``failed``, read
``analyzeResult.content``.

Returns ``None`` on any failure — the caller keeps pypdf for PDFs with a
text layer and escalates images to human review, exactly as before. No new
dependency: plain httpx.
"""

from __future__ import annotations

import asyncio
from typing import Any

import httpx

from app.core.config import get_settings

API_VERSION = "2024-11-30"
_MODEL = "prebuilt-read"


class AzureDocumentIntelligenceOcr:
    """OCR provider: images and scanned PDFs finally get read."""

    def __init__(
        self,
        *,
        endpoint: str | None = None,
        key: str | None = None,
        client: httpx.AsyncClient | None = None,
        poll_interval_seconds: float = 1.0,
        max_polls: int = 60,
    ) -> None:
        settings = get_settings()
        self._endpoint = (endpoint or settings.azure_document_intelligence_endpoint).rstrip("/")
        self._key = key or settings.azure_document_intelligence_key
        self._client = client
        self._poll_interval = poll_interval_seconds
        self._max_polls = max_polls

    @property
    def configured(self) -> bool:
        return bool(self._endpoint and self._key)

    async def analyze(self, data: bytes, mime: str) -> dict[str, Any] | None:
        """OCR ``data``. ``{"text", "pages", "confidence"}`` or None on failure."""
        if not self.configured or not data:
            return None
        url = (
            f"{self._endpoint}/documentintelligence/documentModels/"
            f"{_MODEL}:analyze?api-version={API_VERSION}"
        )
        headers = {
            "Ocp-Apim-Subscription-Key": self._key,
            "Content-Type": mime or "application/octet-stream",
        }
        try:
            if self._client is not None:
                submitted = await self._client.post(url, headers=headers, content=data, timeout=30.0)
                operation = submitted.headers.get("Operation-Location", "")
                if submitted.status_code != 202 or not operation:
                    return None
                result = await self._poll(self._client, operation)
            else:
                async with httpx.AsyncClient(timeout=30.0) as client:
                    submitted = await client.post(url, headers=headers, content=data)
                    operation = submitted.headers.get("Operation-Location", "")
                    if submitted.status_code != 202 or not operation:
                        return None
                    result = await self._poll(client, operation)
        except Exception:
            return None
        if not result:
            return None
        analyze = result.get("analyzeResult") or {}
        content = analyze.get("content") or ""
        if not isinstance(content, str) or not content.strip():
            return None
        pages = analyze.get("pages") or []
        return {
            "text": content,
            "pages": len(pages) if isinstance(pages, list) else 0,
            "confidence": "high",
        }

    async def _poll(self, client: httpx.AsyncClient, operation_url: str) -> dict[str, Any] | None:
        headers = {"Ocp-Apim-Subscription-Key": self._key}
        for _ in range(self._max_polls):
            await asyncio.sleep(self._poll_interval)
            try:
                response = await client.get(operation_url, headers=headers, timeout=30.0)
            except Exception:
                return None
            if response.status_code >= 400:
                return None
            payload = response.json()
            status = payload.get("status") if isinstance(payload, dict) else None
            if status == "succeeded":
                return payload if isinstance(payload, dict) else None
            if status == "failed":
                return None
        return None
