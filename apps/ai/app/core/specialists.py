"""Additive Panfilo specialist packs — mirror of src/lib/panfiloSpecialists.ts (R0).

Product agents remain trip_agent / business_agent. Specialists only refine focus when
PANFILO_SPECIALISTS enables them. Default off = no behaviour change.
"""

from __future__ import annotations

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


def resolve_specialist(
    message: str,
    *,
    enabled: frozenset[SpecialistId],
    product_agent: ProductAgent = "trip_agent",
    forced: SpecialistId | None = None,
) -> dict[str, str | None]:
    if not enabled:
        return {"specialist": None, "product_agent": product_agent, "reason": "disabled"}
    if forced and forced in enabled:
        return {"specialist": forced, "product_agent": product_agent, "reason": "forced"}
    text = message.strip()
    if not text:
        return {"specialist": None, "product_agent": product_agent, "reason": "default"}
    # Same priority order as the TypeScript router.
    import re

    rules: list[tuple[SpecialistId, re.Pattern[str]]] = [
        ("job", re.compile(r"\b(cv|curr[ií]culo|curriculum|resume|emprego|vaga|job|poste|vacante|nafasi)\b", re.I)),
        ("document", re.compile(r"\b(documento|document|passaporte|passport|visto\s+scan|ocr|checklist)\b", re.I)),
        ("migration", re.compile(r"\b(visto|visa|emigr|imigr|AIMA|asilo|asylum|green\s*card|resid[eê]ncia)\b", re.I)),
        ("group_travel", re.compile(r"\b(fam[ií]lia|family|grupo|group|dependente|children|filhos|companheiro)\b", re.I)),
        ("solo_traveler", re.compile(r"\b(sozinho|alone|solo|eu\s+s[oó]|just\s+me|sozinha)\b", re.I)),
        ("travel", re.compile(r"\b(voo|flight|hotel|alojamento|aloj|viagem|travel|destino|bilhete)\b", re.I)),
        ("safety", re.compile(r"\b(seguro|safety|risco|risk|fraude|scam|perigo|danger|legalidade)\b", re.I)),
        ("integration", re.compile(r"\b(integrar|integration|api|stripe|whatsapp|booking|pagamento\s+externo)\b", re.I)),
    ]
    for sid, pattern in rules:
        if sid in enabled and pattern.search(text):
            return {"specialist": sid, "product_agent": product_agent, "reason": "keyword"}
    return {"specialist": None, "product_agent": product_agent, "reason": "default"}
