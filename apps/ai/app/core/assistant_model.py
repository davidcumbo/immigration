"""Model-backed Panfilo answers for Trip and Business (non-legal turns).

Calls ASSISTANT_MODEL_* (Worker proxy → journey stack). Capability lists stay
curated in capabilities.py. Law / document / payment / booking lookups stay on
the tool graph. Never refuse travel or visa-process help; never promise approval.
"""

from __future__ import annotations

import json
from typing import Any

from app.core.config import get_settings
from app.core.http_client import http_session
from app.schemas.agent import AgentName

_MAX_CHARS = 2_000
_BLOCKED = (
    "garant",
    "will be approved",
    "será aprovado",
    "sera aprovado",
    "vai ser aprovado",
    "visa approval guaranteed",
)


def model_configured() -> bool:
    settings = get_settings()
    return bool(
        settings.assistant_model_url
        and settings.assistant_model_token
        and settings.assistant_model_name
    )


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


def _agent_key(agent: AgentName | str) -> str:
    return agent.value if isinstance(agent, AgentName) else str(agent or "")


def system_prompt(agent: AgentName | str, context: dict[str, Any] | None) -> str:
    is_business = _agent_key(agent) in {AgentName.BUSINESS.value, "business", "business_agent"}
    bits: list[str] = []
    if context:
        name = context.get("display_name")
        if isinstance(name, str) and name.strip():
            bits.append(f"Member name: {name.strip()[:80]}")
        org = context.get("organization_name") or context.get("org_name")
        if isinstance(org, str) and org.strip():
            bits.append(f"Organization: {org.strip()[:120]}")
        journey = context.get("journey")
        if isinstance(journey, dict) and journey:
            bits.append("Travel Dashboard plan is already on this case — continue from it.")
    context_line = (" " + " ".join(bits)) if bits else ""
    if is_business:
        return (
            "You are Panfilo.ai for HIMMIH Business (business.immitrip.com). "
            "Answer in the member's language. Help with organisation work: emigration/visa cases, "
            "shop, Talent, Ads, relocation, reports and the organization in this chat. "
            "Data changes need a confirmation card. Never promise a visa outcome."
            + context_line
        )
    return (
        "You are Panfilo.ai on HIMMIH TRIP (immitrip.com). Answer in the member's language. "
        "You help with the FULL travel and emigration process: motivation, origin, destination, "
        "visa path, documents, checklist, tasks and logistics (general guidance, not a law firm), "
        "plus community, jobs, housing, specialists, shop and bookings. "
        "Never refuse visa or travel-process help. Never promise a visa will be approved. "
        "When creating or changing a process or task, say the confirmation card in the chat must be confirmed."
        + context_line
    )


async def stream_assistant_answer(
    message: str,
    *,
    agent: AgentName | str,
    context: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    """One model reply. None when the proxy is missing or the model fails."""
    if not model_configured():
        return None
    asked = " ".join((message or "").split())[:800]
    if not asked:
        return None
    settings = get_settings()
    body = {
        "model": settings.assistant_model_name,
        "stream": True,
        "max_tokens": 1024,
        "temperature": 0.7,
        "messages": [
            {"role": "system", "content": system_prompt(agent, context)},
            {"role": "user", "content": asked},
        ],
    }
    text = ""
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
                        return {
                            "text": (
                                "I cannot predict or guarantee visa outcomes. "
                                "Please review official sources and consult a licensed professional."
                            ),
                            "from_model": True,
                            "visa_approval_claimed": False,
                        }
                    if len(text) >= _MAX_CHARS:
                        break
                    text += piece[: _MAX_CHARS - len(text)]
    except Exception:
        return {"text": text, "from_model": True} if text.strip() else None
    if not text.strip():
        return None
    if claims_visa_outcome(text):
        return {
            "text": (
                "I cannot predict or guarantee visa outcomes. "
                "Please review official sources and consult a licensed professional."
            ),
            "from_model": True,
            "visa_approval_claimed": False,
        }
    return {"text": text.strip(), "from_model": True, "visa_approval_claimed": False}
