"""OpenAI-compatible model client with real token streaming + tool calling.

One call site for every model turn. The proxy (Worker -> journey stack) speaks
OpenAI-compatible chat completions over SSE; this client:

- streams real model tokens to an optional sink as they arrive (no more
  re-splitting a finished answer into 80-char pieces),
- accumulates ``tool_calls`` from streamed deltas so the agent graph can let
  the LLM decide which tool to call,
- never returns an empty success: HTTP errors, timeouts and empty replies
  raise :class:`ModelError` with a short machine-readable reason.
"""

from __future__ import annotations

import asyncio
import contextvars
import json
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable

from app.core.config import get_settings
from app.core.http_client import http_session

TokenSink = Callable[[str], Awaitable[None]] | Callable[[str], None]

# Checkpoint-safe way to forward live tokens out of a graph node: the sink
# lives in a contextvar, never in LangGraph state (state must stay serialisable).
_token_sink: contextvars.ContextVar[TokenSink | None] = contextvars.ContextVar(
    "panfilo_token_sink", default=None
)


def set_token_sink(sink: TokenSink | None) -> contextvars.Token[TokenSink | None]:
    """Install a live-token sink for the current context; reset with the token."""
    return _token_sink.set(sink)


def reset_token_sink(token: contextvars.Token[TokenSink | None]) -> None:
    """Undo :func:`set_token_sink` (call in a ``finally``)."""
    _token_sink.reset(token)


async def _emit_token(piece: str) -> None:
    sink = _token_sink.get()
    if sink is None or not piece:
        return
    result = sink(piece)
    if asyncio.iscoroutine(result):
        await result


class ModelError(Exception):
    """The model did not produce a usable turn. ``reason`` is machine-readable."""

    def __init__(self, reason: str, detail: str = "") -> None:
        self.reason = reason
        self.detail = detail
        super().__init__(f"{reason}: {detail}" if detail else reason)


@dataclass
class ModelToolCall:
    id: str
    name: str
    arguments: dict[str, Any] = field(default_factory=dict)
    raw_arguments: str = ""


@dataclass
class ModelTurnResult:
    text: str
    tool_calls: list[ModelToolCall] = field(default_factory=list)
    finish_reason: str | None = None


def model_configured() -> bool:
    settings = get_settings()
    return bool(
        settings.assistant_model_url
        and settings.assistant_model_token
        and settings.assistant_model_name
    )


def _delta_text_and_calls(line: str) -> tuple[str | None, list[dict[str, Any]]]:
    """Parse one SSE ``data:`` line into (text piece, tool-call delta chunks)."""
    if not line.startswith("data:"):
        return None, []
    raw = line[5:].strip()
    if not raw or raw == "[DONE]":
        return None, []
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError:
        return None, []
    choices = payload.get("choices") if isinstance(payload, dict) else None
    if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
        return None, []
    choice = choices[0]
    delta = choice.get("delta") if isinstance(choice.get("delta"), dict) else {}
    text = delta.get("content")
    calls = delta.get("tool_calls")
    return (
        text if isinstance(text, str) and text else None,
        calls if isinstance(calls, list) else [],
    )


def _finish_reason(line: str) -> str | None:
    if not line.startswith("data:"):
        return None
    raw = line[5:].strip()
    if not raw or raw == "[DONE]":
        return None
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError:
        return None
    choices = payload.get("choices") if isinstance(payload, dict) else None
    if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
        return None
    reason = choices[0].get("finish_reason")
    return reason if isinstance(reason, str) and reason else None


def merge_tool_call_chunks(chunks: list[dict[str, Any]]) -> list[ModelToolCall]:
    """Fold streamed ``tool_calls`` delta chunks (by index) into whole calls."""
    by_index: dict[int, dict[str, Any]] = {}
    order: list[int] = []
    for chunk in chunks:
        index = chunk.get("index")
        if not isinstance(index, int):
            continue
        slot = by_index.setdefault(index, {"id": "", "name": "", "arguments": ""})
        if index not in order:
            order.append(index)
        call_id = chunk.get("id")
        if isinstance(call_id, str) and call_id:
            slot["id"] = call_id
        fn = chunk.get("function")
        if isinstance(fn, dict):
            name = fn.get("name")
            if isinstance(name, str) and name:
                slot["name"] = name
            args = fn.get("arguments")
            if isinstance(args, str):
                slot["arguments"] += args
    calls: list[ModelToolCall] = []
    for index in order:
        slot = by_index[index]
        name = slot["name"]
        if not name:
            continue
        raw_args = slot["arguments"]
        try:
            parsed = json.loads(raw_args) if raw_args.strip() else {}
        except json.JSONDecodeError:
            parsed = {}
        calls.append(
            ModelToolCall(
                id=slot["id"] or f"call_{index}",
                name=name,
                arguments=parsed if isinstance(parsed, dict) else {},
                raw_arguments=raw_args,
            )
        )
    return calls


async def stream_model_turn(
    messages: list[dict[str, Any]],
    *,
    tools: list[dict[str, Any]] | None = None,
    max_tokens: int = 1024,
    temperature: float = 0.7,
    timeout: float | None = None,
) -> ModelTurnResult:
    """One streamed model turn. Real tokens go to the sink; tool calls come back whole.

    Raises :class:`ModelError` on HTTP failure, timeout, or an empty reply
    (no text and no tool calls) — the caller must surface that, never silence.
    """
    if not model_configured():
        raise ModelError("model_unconfigured")
    settings = get_settings()
    body: dict[str, Any] = {
        "model": settings.assistant_model_name,
        "stream": True,
        "max_tokens": max_tokens,
        "temperature": temperature,
        "messages": messages,
    }
    if tools:
        body["tools"] = tools
        body["tool_choice"] = "auto"
    budget = timeout if timeout is not None else settings.graph_timeout_seconds
    text = ""
    call_chunks: list[dict[str, Any]] = []
    finish_reason: str | None = None
    try:
        async with http_session() as client:
            async with client.stream(
                "POST",
                settings.assistant_model_url,
                headers={"Authorization": f"Bearer {settings.assistant_model_token}"},
                json=body,
                timeout=budget,
            ) as response:
                if response.status_code >= 400:
                    raise ModelError(f"model_http_{response.status_code}")
                async for line in response.aiter_lines():
                    reason = _finish_reason(line)
                    if reason:
                        finish_reason = reason
                    piece, chunks = _delta_text_and_calls(line)
                    if chunks:
                        call_chunks.extend(chunks)
                    if piece:
                        text += piece
                        await _emit_token(piece)
    except ModelError:
        raise
    except (asyncio.TimeoutError, TimeoutError):
        raise ModelError("model_timeout")
    except Exception as exc:  # httpx errors, disconnects mid-stream
        if text.strip():
            # Partial stream: return what arrived, flagged by the caller via text.
            return ModelTurnResult(
                text=text, tool_calls=merge_tool_call_chunks(call_chunks)
            )
        raise ModelError("model_unavailable", f"{type(exc).__name__}") from exc
    tool_calls = merge_tool_call_chunks(call_chunks)
    if not text.strip() and not tool_calls:
        raise ModelError("model_empty_response")
    return ModelTurnResult(text=text, tool_calls=tool_calls, finish_reason=finish_reason)
