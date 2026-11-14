"""Partial assistant events on Redis.

More than 100k browsers cannot each hold a connection to the model. The runtime
publishes short events on `panfilo:{thread_id}` and appends the same payload to
`panfilo:tok:{thread_id}` so the edge can drain over Upstash REST (Workers cannot
SUBSCRIBE). The Durable Object / queue consumer fans those pieces to the browser.
A missing Redis does not fail the turn: the final answer still returns to the
queue consumer.
"""

from __future__ import annotations

import json
from typing import Any, Literal

import httpx

from app.core.config import get_settings

_client: httpx.AsyncClient | None = None

# Edge-readable list. TTL keeps a stuck session from holding tokens forever.
_TOKEN_LIST_TTL_SECONDS = 300


def redis_client() -> httpx.AsyncClient:
    """One HTTP client for the process. A turn must not open a connection per token."""
    global _client
    if _client is None:
        _client = httpx.AsyncClient(timeout=2.0)
    return _client


def token_list_key(thread_id: str) -> str:
    return f"panfilo:tok:{thread_id}"


def publish_commands(thread_id: str, events: list[dict[str, Any]]) -> list[list[str]]:
    channel = f"panfilo:{thread_id}"
    list_key = token_list_key(thread_id)
    commands: list[list[str]] = []
    for event in events:
        payload = json.dumps({"channel": channel, "event": event}, separators=(",", ":"))
        commands.append(["PUBLISH", channel, payload])
        commands.append(["RPUSH", list_key, payload])
    if events:
        commands.append(["EXPIRE", list_key, str(_TOKEN_LIST_TTL_SECONDS)])
    return commands

# Connected browser sessions the edge is shaped for. In-flight model calls are
# replicas times the queue concurrency, not this number. The queue holds the rest.
CONNECTED_SESSIONS_TARGET = 120_000


def token_pieces(text: str, *, size: int = 80, limit: int = 100) -> list[str]:
    """Short pieces of one finished answer. The queue holds the model call; these
    pieces are what Redis and the browser session carry.

    Default size×limit = 8000 so full platform capability lists (Trip/Business)
    stream complete — never stop mid-item (was 80×24 ≈ 1920).
    """
    clipped = text[: size * limit]
    return [clipped[i : i + size] for i in range(0, len(clipped), size) if clipped[i : i + size]]


async def publish_token_pieces(thread_id: str, text: str) -> list[str]:
    pieces = token_pieces(text)
    events = [{"type": "token", "index": index, "text": piece} for index, piece in enumerate(pieces)]
    await _post_pipeline(thread_id, events)
    return pieces


async def redis_claim(key: str, seconds: int) -> Literal["ok", "held", "down"]:
    """Take a short lock. 'down' means Redis is absent, so the caller may run."""
    settings = get_settings()
    base = settings.upstash_redis_rest_url.rstrip("/")
    token = settings.upstash_redis_rest_token
    if not base or not token:
        return "down"
    try:
        response = await redis_client().post(
            f"{base}/pipeline",
            headers={"Authorization": f"Bearer {token}"},
            json=[["SET", key, "1", "NX", "EX", str(seconds)]],
        )
        if response.status_code >= 400:
            return "down"
        rows = response.json()
        result = rows[0].get("result") if isinstance(rows, list) and rows and isinstance(rows[0], dict) else None
        return "ok" if result == "OK" else "held"
    except Exception:
        return "down"


async def redis_command(command: list[str]) -> Any:
    """One Redis command. Missing Redis or a failed call returns None."""
    settings = get_settings()
    base = settings.upstash_redis_rest_url.rstrip("/")
    token = settings.upstash_redis_rest_token
    if not base or not token or not command:
        return None
    try:
        response = await redis_client().post(
            f"{base}/pipeline",
            headers={"Authorization": f"Bearer {token}"},
            json=[command],
        )
        if response.status_code >= 400:
            return None
        rows = response.json()
        if isinstance(rows, list) and rows and isinstance(rows[0], dict):
            return rows[0].get("result")
    except Exception:
        return None
    return None


async def publish_thread_event(thread_id: str, event: dict[str, Any]) -> bool:
    return await _post_pipeline(thread_id, [event])


async def _post_pipeline(thread_id: str, events: list[dict[str, Any]]) -> bool:
    settings = get_settings()
    base = settings.upstash_redis_rest_url.rstrip("/")
    token = settings.upstash_redis_rest_token
    if not base or not token or not thread_id or not events:
        return False
    try:
        response = await redis_client().post(
            f"{base}/pipeline",
            headers={"Authorization": f"Bearer {token}"},
            json=publish_commands(thread_id, events),
        )
        return response.status_code < 400
    except Exception:
        return False
