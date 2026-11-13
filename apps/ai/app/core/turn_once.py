"""One model run per queue message.

A retry or a second delivery of the same idempotency key waits for the first
run, or replays its result. It does not call the model again.
"""

from __future__ import annotations

import asyncio
import json
from collections import OrderedDict
from typing import Any, Literal

from app.core.redis_stream import redis_claim, redis_command

_MAX = 1_024
_TTL_SECONDS = 10 * 60
_cache: OrderedDict[str, dict[str, Any]] = OrderedDict()
_inflight: dict[str, asyncio.Future[dict[str, Any]]] = {}
_lock = asyncio.Lock()

Role = Literal["run", "wait", "replay", "busy"]
_LOCK_SECONDS = 180


def _lock_key(key: str) -> str:
    return f"panfilo:once-lock:{key}"


def _parse_shared(raw: Any) -> dict[str, Any] | None:
    if isinstance(raw, str) and raw:
        try:
            raw = json.loads(raw)
        except json.JSONDecodeError:
            return None
    return raw if isinstance(raw, dict) else None


def _redis_key(key: str) -> str:
    return f"panfilo:once:{key}"


async def _shared_result(key: str) -> dict[str, Any] | None:
    return _parse_shared(await redis_command(["GET", _redis_key(key)]))


async def start_turn(key: str) -> tuple[Role, dict[str, Any] | asyncio.Future[dict[str, Any]] | None]:
    async with _lock:
        cached = _cache.get(key)
        if cached is not None:
            _cache.move_to_end(key)
            return "replay", cached
        waiting = _inflight.get(key)
        if waiting is not None:
            return "wait", waiting
    shared = await _shared_result(key)
    claim = "down"
    if shared is None:
        claim = await redis_claim(_lock_key(key), _LOCK_SECONDS)
        if claim == "held":
            shared = await _shared_result(key)
    async with _lock:
        cached = _cache.get(key)
        if cached is not None:
            _cache.move_to_end(key)
            return "replay", cached
        if shared is not None:
            _remember_locked(key, shared)
            return "replay", shared
        waiting = _inflight.get(key)
        if waiting is not None:
            return "wait", waiting
        if claim == "held":
            return "busy", None
        future: asyncio.Future[dict[str, Any]] = asyncio.get_running_loop().create_future()
        _inflight[key] = future
        return "run", future


async def finish_turn(key: str, payload: dict[str, Any]) -> None:
    async with _lock:
        _remember_locked(key, payload)
        future = _inflight.pop(key, None)
    if future is not None and not future.done():
        future.set_result(payload)
    encoded = json.dumps(payload, separators=(",", ":"))
    if len(encoded) <= 32_000:
        await redis_command(["SET", _redis_key(key), encoded, "EX", str(_TTL_SECONDS)])


async def fail_turn(key: str) -> None:
    """A failed run is not replayed. The queue may try the model once more."""
    async with _lock:
        future = _inflight.pop(key, None)
    if future is not None and not future.done():
        future.cancel()
    await redis_command(["DEL", _lock_key(key)])


def _remember_locked(key: str, payload: dict[str, Any]) -> None:
    _cache[key] = payload
    _cache.move_to_end(key)
    while len(_cache) > _MAX:
        _cache.popitem(last=False)
