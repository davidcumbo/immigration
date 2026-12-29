"""Conversation history for the agent graph: window + summary, never just the last message.

The checkpoint (Postgres, or bounded process memory when it is down) holds the
full ``messages`` list. Before each model call the agent takes a token window
over it; when older turns fall out of the window they are condensed into a
short summary that stays in front of the window. When the model cannot
summarise, the old turns are simply dropped — the turn still answers.
"""

from __future__ import annotations

from typing import Any

from app.core.config import get_settings

# Rough token estimate for budgeting only (never billed): ~4 chars per token.
CHARS_PER_TOKEN = 4


def estimate_tokens(text: str) -> int:
    return max(1, (len(text) + CHARS_PER_TOKEN - 1) // CHARS_PER_TOKEN)


def message_text(message: Any) -> str:
    """Readable text of a langchain message (or an OpenAI-style dict)."""
    if isinstance(message, dict):
        content = message.get("content", "")
    else:
        content = getattr(message, "content", "") or ""
    if isinstance(content, list):
        parts = [
            block.get("text", "")
            for block in content
            if isinstance(block, dict) and block.get("type") == "text"
        ]
        return " ".join(parts)
    return content if isinstance(content, str) else ""


def message_role(message: Any) -> str:
    if isinstance(message, dict):
        return str(message.get("role") or "user")
    kind = type(message).__name__.lower()
    if "human" in kind:
        return "user"
    if "ai" in kind:
        return "assistant"
    if "tool" in kind:
        return "tool"
    if "system" in kind:
        return "system"
    return "user"


def to_openai_messages(messages: list[Any]) -> list[dict[str, Any]]:
    """Langchain messages -> OpenAI-compatible dicts (tool calls preserved)."""
    out: list[dict[str, Any]] = []
    for message in messages:
        if isinstance(message, dict):
            out.append(dict(message))
            continue
        role = message_role(message)
        item: dict[str, Any] = {"role": role, "content": message_text(message)}
        tool_calls = getattr(message, "tool_calls", None)
        if role == "assistant" and tool_calls:
            item["tool_calls"] = [
                {
                    "id": call.get("id", ""),
                    "type": "function",
                    "function": {
                        "name": call.get("name", ""),
                        "arguments": _dump_args(call.get("args", {})),
                    },
                }
                for call in tool_calls
                if isinstance(call, dict)
            ]
        tool_call_id = getattr(message, "tool_call_id", None)
        if role == "tool" and tool_call_id:
            item["tool_call_id"] = tool_call_id
            item["name"] = getattr(message, "name", "") or ""
        out.append(item)
    return out


def _dump_args(args: Any) -> str:
    import json

    if isinstance(args, str):
        return args
    try:
        return json.dumps(args)
    except (TypeError, ValueError):
        return "{}"


def build_history_window(
    messages: list[Any],
    *,
    max_tokens: int | None = None,
    summary: str | None = None,
) -> tuple[list[Any], int, str | None]:
    """Newest-first token window over the conversation.

    Returns ``(window, dropped_count, summary_to_prepend)``. The summary is
    only returned when turns were actually dropped, so a fresh conversation
    never pays for a summary prefix.
    """
    settings = get_settings()
    budget = max_tokens if max_tokens is not None else settings.history_max_tokens
    summary_tokens = estimate_tokens(summary) if summary else 0
    budget = max(500, budget - summary_tokens)
    window: list[Any] = []
    used = 0
    for message in reversed(messages):
        cost = estimate_tokens(message_text(message)) + 8
        if window and used + cost > budget:
            break
        window.append(message)
        used += cost
    window.reverse()
    dropped = len(messages) - len(window)
    return window, dropped, summary if dropped > 0 and summary else None


async def summarize_messages(messages: list[Any], *, max_tokens: int | None = None) -> str | None:
    """Condense older turns into a short factual summary. None on any failure."""
    from app.core.model_client import model_configured, stream_model_turn

    if not messages or not model_configured():
        return None
    settings = get_settings()
    cap = max_tokens if max_tokens is not None else settings.history_summary_max_tokens
    transcript = "\n".join(
        f"{message_role(m)}: {message_text(m)[:2000]}" for m in messages
    )
    prompt = (
        "Summarise this immigration/travel support conversation in at most "
        f"{cap} tokens. Keep only durable facts: the member's goal, origin and "
        "destination countries, visa path, documents already discussed or sent, "
        "decisions made, and open questions. No advice, no new claims, no greetings."
    )
    try:
        result = await stream_model_turn(
            [
                {"role": "system", "content": prompt},
                {"role": "user", "content": transcript[:12000]},
            ],
            max_tokens=cap,
            temperature=0.0,
            timeout=60.0,
        )
    except Exception:
        return None
    text = (result.text or "").strip()
    return text or None
