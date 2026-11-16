"""Short memory for a simple question asked again in the same conversation.

A repeated greeting or a repeated short question returns the answer already
given. Law, documents, payments, bookings and anything waiting for a person
are never remembered this way: those are looked up again.
"""

from __future__ import annotations

import hashlib
import json
from collections import OrderedDict
from typing import Any

from app.core.answer_text import clip_answer_text
from app.core.redis_stream import redis_command

_MAX_THREADS = 4_096
_MAX_PER_THREAD = 8
_MAX_CHARS = 280
_SHARED_TTL_SECONDS = 6 * 60 * 60

# Official source / money / document lookups only — not the travel conversation itself.
# Words like visto/visa/hotel stay on the model path (full process help), not regulation search.
_SERIOUS = (
    "law", "lei", "regulament", "regulation", "passport", "passaporte",
    "document", "documento", "payment", "pagamento", "invoice", "fatura",
    "booking", "reserva",
)

_threads: OrderedDict[str, OrderedDict[str, dict[str, Any]]] = OrderedDict()


def question_key(message: str) -> str:
    return " ".join(message.casefold().split())


def needs_regulation_lookup(message: str) -> bool:
    """Only a law, document, payment or booking question is looked up and may be escalated."""
    key = question_key(message)
    return any(word in key for word in _SERIOUS)


def is_simple_question(message: str, intent: str) -> bool:
    if intent != "answer":
        return False
    key = question_key(message)
    if not key or len(key) > _MAX_CHARS:
        return False
    return not any(word in key for word in _SERIOUS)


def memory_key(thread_id: str, message: str) -> str:
    digest = hashlib.sha256(question_key(message).encode()).hexdigest()[:32]
    return f"panfilo:mem:{thread_id}:{digest}"


def recall(thread_id: str, message: str, intent: str) -> dict[str, Any] | None:
    if not is_simple_question(message, intent):
        return None
    bucket = _threads.get(thread_id)
    if bucket is None:
        return None
    stored = bucket.get(question_key(message))
    if stored is None:
        return None
    _threads.move_to_end(thread_id)
    bucket.move_to_end(question_key(message))
    return {**stored, "from_memory": True}


def remember(
    thread_id: str,
    message: str,
    intent: str,
    answer: dict[str, Any],
    *,
    requires_human_review: bool,
) -> bool:
    if requires_human_review or not is_simple_question(message, intent):
        return False
    text = answer.get("text")
    if not isinstance(text, str) or not text.strip():
        return False
    if answer.get("citations") or answer.get("visa_approval_claimed"):
        return False
    key = question_key(message)
    bucket = _threads.get(thread_id)
    if bucket is None:
        bucket = OrderedDict()
        _threads[thread_id] = bucket
    bucket[key] = {
        "text": clip_answer_text(text),
        "confidence": answer.get("confidence"),
        "requires_human_review": False,
        "citations": [],
        "visa_approval_claimed": False,
    }
    bucket.move_to_end(key)
    while len(bucket) > _MAX_PER_THREAD:
        bucket.popitem(last=False)
    _threads.move_to_end(thread_id)
    while len(_threads) > _MAX_THREADS:
        _threads.popitem(last=False)
    return True


def _stored_answer(raw: Any) -> dict[str, Any] | None:
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except json.JSONDecodeError:
            return None
    if not isinstance(raw, dict):
        return None
    text = raw.get("text")
    if not isinstance(text, str) or not text.strip() or raw.get("citations") or raw.get("visa_approval_claimed"):
        return None
    return {
        "text": clip_answer_text(text),
        "confidence": raw.get("confidence"),
        "requires_human_review": False,
        "citations": [],
        "visa_approval_claimed": False,
        "from_memory": True,
    }


async def recall_shared(thread_id: str, message: str, intent: str) -> dict[str, Any] | None:
    """Local memory first. Redis covers the same question on another replica."""
    local = recall(thread_id, message, intent)
    if local is not None or not is_simple_question(message, intent):
        return local
    stored = _stored_answer(await redis_command(["GET", memory_key(thread_id, message)]))
    if stored is None:
        return None
    remember(thread_id, message, intent, stored, requires_human_review=False)
    return stored


async def remember_shared(
    thread_id: str,
    message: str,
    intent: str,
    answer: dict[str, Any],
    *,
    requires_human_review: bool,
) -> None:
    if not remember(
        thread_id,
        message,
        intent,
        answer,
        requires_human_review=requires_human_review,
    ):
        return
    local = recall(thread_id, message, intent)
    if local is None:
        return
    payload = {key: value for key, value in local.items() if key != "from_memory"}
    await redis_command(["SET", memory_key(thread_id, message), json.dumps(payload), "EX", str(_SHARED_TTL_SECONDS)])
