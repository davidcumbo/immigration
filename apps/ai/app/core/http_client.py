"""One HTTP client for the AI process.

Case reads, approvals, and document fetches must not open a connection per
conversation. Callers pass a per-request timeout when one call needs longer.
"""

from __future__ import annotations
from contextlib import asynccontextmanager
from typing import AsyncIterator

import httpx

_client: httpx.AsyncClient | None = None


def http_client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        _client = httpx.AsyncClient(timeout=20.0)
    return _client


@asynccontextmanager
async def http_session() -> AsyncIterator[httpx.AsyncClient]:
    """Yield the shared client without closing it."""
    yield http_client()
