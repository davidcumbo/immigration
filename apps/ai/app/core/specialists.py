"""Additive Panfilo specialist packs — mirror of src/lib/panfiloSpecialists.ts.

Product agents remain trip_agent / business_agent. Specialists only refine focus when
PANFILO_SPECIALISTS enables them. Default off = no behaviour change.
"""

from __future__ import annotations

import os
import re
from typing import Literal

SpecialistId = Literal[
    "migration",
    "travel",
    "solo_traveler",
    "group_travel",
    "safety",
    "document",
    "job",
    "integration",
]

PANFILO_SPECIALISTS: tuple[SpecialistId, ...] = (
    "migration",
    "travel",
    "solo_traveler",
    "group_travel",
    "safety",
    "document",
    "job",
    "integration",
)

SPECIALIST_LABEL: dict[SpecialistId, str] = {
    "migration": "MigrationAgent",
    "travel": "TravelAgent",
    "solo_traveler": "SoloTravelerAgent",
    "group_travel": "GroupTravelAgent",
    "safety": "SafetyAgent",
    "document": "DocumentAgent",
    "job": "JobAgent",
    "integration": "IntegrationAgent",
}

SPECIALIST_PROMPT_PACK: dict[SpecialistId, str] = {
    "migration": (
        "MigrationAgent focus: help with legal pathways, visas, origin/destination, checklists and deadlines. "
        "Cite official sources only. Never claim a visa will be approved."
    ),
    "travel": (
        "TravelAgent focus: logistics — flights, lodging, routes. If adapters are pending, say so — "
        "never invent prices or seats."
    ),
    "solo_traveler": (
        "SoloTravelerAgent focus: one traveller. Prefer a lean plan. "
        "Do not assume family dependents unless the member says so."
    ),
    "group_travel": (
        "GroupTravelAgent focus: family or group travel. Account for companions/dependents and shared tasks."
    ),
    "safety": (
        "SafetyAgent focus: risk, fraud, legality and member safety. Refuse definitive legal outcomes; "
        "never invent government fees or guarantees."
    ),
    "document": (
        "DocumentAgent focus: checklists, extract/validate, document review. "
        "Outbound document requests stay HITL. Never invent OCR fields."
    ),
    "job": (
        "JobAgent focus: HIMMIH Talent jobs and Professional Profile / CV. "
        "Never paste blank Europass templates; never invent contacts; confirmation cards for profile saves."
    ),
    "integration": (
        "IntegrationAgent focus: external adapters only when configured. "
        "If unavailable, say so — never invent APIs, invoices or outbound messages."
    ),
}

# Only tools that exist in this runtime's catalogue (app/main.py _build_tools:
# the 16 mandatory tools + social/business edge reads). Names that were
# listed here but never implemented — get_talent_profile, save_talent_profile,
# suggest_cv_type, compare_destinations, create_relocation_plan, get_open_job,
# list_cv_types, create_or_update_task, search_travel_options — were removed
# in Fase 0 (C-6): naming them to the model made it hallucinate tool calls.
SPECIALIST_TOOL_FOCUS: dict[SpecialistId, tuple[str, ...]] = {
    "migration": (
        "search_regulations",
        "search_immigration_sources",
        "get_relocation_plan",
        "get_document_checklist",
        "check_deadlines",
    ),
    "travel": (
        "search_flights",
        "search_hotels",
        "search_accommodation",
    ),
    "solo_traveler": (
        "get_user_profile",
        "get_relocation_plan",
        "search_groups",
        "search_accommodation",
    ),
    "group_travel": (
        "get_user_profile",
        "search_groups",
        "search_accommodation",
    ),
    "safety": (
        "search_regulations",
        "escalate_to_human",
        "validate_document",
        "search_immigration_sources",
    ),
    "document": (
        "extract_document",
        "validate_document",
        "request_document",
        "get_document_checklist",
    ),
    "job": (
        "search_jobs",
    ),
    "integration": (
        "search_flights",
        "search_hotels",
        "create_booking_draft",
        "send_client_message",
        "create_invoice",
        "request_payment",
    ),
}

ProductAgent = Literal["trip_agent", "business_agent"]


def parse_specialist_flags(raw: str | None) -> frozenset[SpecialistId]:
    if raw is None:
        return frozenset()
    value = raw.strip().lower()
    if not value or value in {"off", "0", "false"}:
        return frozenset()
    if value in {"on", "all", "*"}:
        return frozenset(PANFILO_SPECIALISTS)
    out: set[SpecialistId] = set()
    for part in value.replace(",", " ").split():
        token = part.strip()
        if token in PANFILO_SPECIALISTS:
            out.add(token)  # type: ignore[arg-type]
    return frozenset(out)


def enabled_specialists_from_env() -> frozenset[SpecialistId]:
    return parse_specialist_flags(os.environ.get("PANFILO_SPECIALISTS"))


def resolve_specialist(
    message: str,
    *,
    enabled: frozenset[SpecialistId] | None = None,
    product_agent: ProductAgent = "trip_agent",
    forced: SpecialistId | None = None,
) -> dict[str, str | None]:
    active = enabled if enabled is not None else enabled_specialists_from_env()
    if not active:
        return {"specialist": None, "product_agent": product_agent, "reason": "disabled"}
    if forced and forced in active:
        return {"specialist": forced, "product_agent": product_agent, "reason": "forced"}
    text = message.strip()
    if not text:
        return {"specialist": None, "product_agent": product_agent, "reason": "default"}
    rules: list[tuple[SpecialistId, re.Pattern[str]]] = [
        ("job", re.compile(r"\b(cv|curr[ií]culo|curriculum|resume|emprego|vaga|job|poste|vacante|nafasi)\b", re.I)),
        ("document", re.compile(r"\b(documento|document|passaporte|passport|visto\s+scan|ocr|checklist)\b", re.I)),
        ("migration", re.compile(r"\b(visto|visa|emigr|imigr|AIMA|asilo|asylum|green\s*card|resid[eê]ncia)\b", re.I)),
        ("group_travel", re.compile(r"\b(fam[ií]lia|family|grupo|group|dependente|children|filhos|companheiro)\b", re.I)),
        ("solo_traveler", re.compile(r"\b(sozinho|alone|solo|eu\s+s[oó]|just\s+me|sozinha)\b", re.I)),
        ("travel", re.compile(r"\b(voo|flight|hotel|alojamento|aloj|viagem|travel|destino|bilhete)\b", re.I)),
        ("safety", re.compile(r"\b(seguro|safety|risco|risk|fraude|scam|perigo|danger|legalidade)\b", re.I)),
        ("integration", re.compile(r"\b(integrar|integration|api|stripe|booking|pagamento\s+externo|mensagem\s+externa|outbound\s+messag)\b", re.I)),
    ]
    for sid, pattern in rules:
        if sid in active and pattern.search(text):
            return {"specialist": sid, "product_agent": product_agent, "reason": "keyword"}
    return {"specialist": None, "product_agent": product_agent, "reason": "default"}


def with_specialist_focus_prompt(system: str, message: str, *, product_agent: ProductAgent = "trip_agent") -> str:
    """Identity when PANFILO_SPECIALISTS is off."""
    resolution = resolve_specialist(message, product_agent=product_agent)
    specialist = resolution.get("specialist")
    if not specialist or specialist not in SPECIALIST_PROMPT_PACK:
        return system
    sid: SpecialistId = specialist  # type: ignore[assignment]
    tools = ", ".join(SPECIALIST_TOOL_FOCUS[sid])
    pack = SPECIALIST_PROMPT_PACK[sid]
    label = SPECIALIST_LABEL[sid]
    return (
        f"{system}\n\nSPECIALIST_FOCUS ({label} / {sid}): {pack} "
        f"Prefer these existing tools when relevant: {tools}. "
        f"Never invent APIs, prices or legal outcomes. Product agent remains {product_agent}."
    )
