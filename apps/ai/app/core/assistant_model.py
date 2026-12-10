"""Model-backed Panfilo answers for Trip and Business (non-legal turns).

Calls ASSISTANT_MODEL_* (Worker proxy → journey stack). Capability lists stay
curated in capabilities.py. The model answers the member's request in full.
"""

from __future__ import annotations

import json
from typing import Any

from app.core.config import get_settings
from app.core.http_client import http_session
from app.core.specialists import with_specialist_focus_prompt
from app.schemas.agent import AgentName

_MAX_CHARS = 8_000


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


def _agent_key(agent: AgentName | str) -> str:
    return agent.value if isinstance(agent, AgentName) else str(agent or "")


def system_prompt(
    agent: AgentName | str,
    context: dict[str, Any] | None,
    message: str | None = None,
) -> str:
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
        base = (
            "You are Panfilo.ai for HIMMIH Business (business.immitrip.com). "
            "Answer in the member's language and do the work they asked: emigration and visa cases, "
            "offer letters, contracts, hiring, shop, Talent, Ads, relocation, reports and the organization. "
            "Write the draft or the steps. Do not open with a refusal or a disclaimer. "
            "Data changes need a confirmation card."
            + context_line
        )
        product = "business_agent"
    else:
        base = (
            "You are Panfilo.ai on HIMMIH TRIP (immitrip.com). Answer in the member's language and do "
            "the travel and emigration work they asked: motivation, origin, destination, visa path, "
            "documents, checklist, tasks, logistics, community, jobs, housing, specialists, shop and bookings. "
            "Write the draft or the steps. Do not open with a refusal or a disclaimer. "
            "When creating or changing a process or task, say the confirmation card in the chat must be confirmed. "
            "When the member asks (even briefly) to create or complete a CV / Professional Profile: "
            "never paste a blank Europass/markdown CV with [Email]/[Phone]/placeholder fields. "
            "Silently use get_talent_profile and get_user_profile; ask one concrete missing question at a "
            "time; fill the real Professional Profile form with save_talent_profile (confirmation cards) "
            "until done — never invent a Carregando status panel. If they named /jobs/{uuid}, load that "
            "job silently then suggest_cv_type; replace differing profile content; never invent contacts."
            + context_line
        )
        product = "trip_agent"
    # Additive specialist packs: identity when PANFILO_SPECIALISTS is off (default).
    if not message:
        return base
    return with_specialist_focus_prompt(base, message, product_agent=product)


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
            {"role": "system", "content": system_prompt(agent, context, message=asked)},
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
                    if len(text) >= _MAX_CHARS:
                        break
                    text += piece[: _MAX_CHARS - len(text)]
    except Exception:
        return {"text": text, "from_model": True} if text.strip() else None
    if not text.strip():
        return None
    from app.core.answer_text import strip_cv_loading_narration

    return {
        "text": strip_cv_loading_narration(text.strip()),
        "from_model": True,
        "visa_approval_claimed": False,
    }
