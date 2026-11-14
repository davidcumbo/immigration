"""A short model reply for a simple question, streamed as it arrives.

Law, documents, payments and bookings never come here. With no model
configured, a simple question gets a short plain reply and does not search
regulations or open an approval. A promise about a visa is dropped.
"""

from __future__ import annotations

import json
from typing import Any

from app.core.http_client import http_session

from app.core.config import get_settings

_MAX_CHARS = 800
_BLOCKED = ("garant", "will be approved", "será aprovado", "sera aprovado", "vai ser aprovado", "visa approval")


def model_configured() -> bool:
    settings = get_settings()
    return bool(settings.assistant_model_url and settings.assistant_model_token and settings.assistant_model_name)


def delta_text(line: str) -> str | None:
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
    delta = choices[0].get("delta")
    if not isinstance(delta, dict):
        return None
    content = delta.get("content")
    return content if isinstance(content, str) and content else None


def claims_visa_outcome(text: str) -> bool:
    folded = text.casefold()
    return any(phrase in folded for phrase in _BLOCKED)


_PLAIN = (
    "Posso continuar por aqui. Leis, documentos, pagamentos e reservas "
    "são tratados à parte, e uma pessoa confirma."
)


async def plain_simple_answer(agent: str, on_token: Any = None) -> dict[str, Any]:
    """No model and no regulation search. Used only for a short, non-legal question."""
    if on_token is not None:
        await on_token(_PLAIN, 0)
    return _answer(agent, _PLAIN, [_PLAIN])


async def stream_simple_answer(
    message: str,
    *,
    agent: str,
    thread_id: str,
    on_token: Any = None,
) -> dict[str, Any] | None:
    if not model_configured():
        return None
    settings = get_settings()
    body = {
        "model": settings.assistant_model_name,
        "stream": True,
        "max_tokens": 1024,
        "temperature": 0.7,
        "messages": [
            {
                "role": "system",
                "content": (
                    "You are the HIMMIH assistant. Answer this short question in the member's language. "
                    "Do not give legal, visa, payment, booking or document advice. "
                    "Do not promise that a visa will be approved."
                ),
            },
            {"role": "user", "content": message[:280]},
        ],
    }
    text = ""
    pieces: list[str] = []
    try:
        async with http_session() as client:
            async with client.stream(
                "POST",
                settings.assistant_model_url,
                headers={"Authorization": f"Bearer {settings.assistant_model_token}"},
                json=body,
            ) as response:
                if response.status_code >= 400:
                    return None
                async for line in response.aiter_lines():
                    piece = delta_text(line)
                    if not piece:
                        continue
                    if claims_visa_outcome(text + piece):
                        return None if not pieces else _refusal(agent, pieces)
                    if len(text) >= _MAX_CHARS:
                        break
                    room = _MAX_CHARS - len(text)
                    piece = piece[:room]
                    text += piece
                    pieces.append(piece)
                    if on_token is not None:
                        await on_token(piece, len(pieces) - 1)
    except Exception:
        return None if not pieces else _answer(agent, text, pieces)
    if not text.strip() or claims_visa_outcome(text):
        return None
    return _answer(agent, text, pieces)


def _answer(agent: str, text: str, pieces: list[str]) -> dict[str, Any]:
    return {
        "agent": agent,
        "text": text,
        "citations": [],
        "confidence": "low",
        "requires_human_review": False,
        "visa_approval_claimed": False,
        "stream_tokens": pieces,
    }


def _refusal(agent: str, pieces: list[str]) -> dict[str, Any]:
    return _answer(
        agent,
        "I cannot predict or guarantee visa outcomes. Please review official sources.",
        pieces,
    )
