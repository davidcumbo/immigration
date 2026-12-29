"""search_regulations — RAG adapter; refuse when no official active source."""

from __future__ import annotations

from datetime import date, datetime
from typing import Any, Protocol
from uuid import UUID

import re

from app.schemas.agent import Citation, ConfidenceLevel
from app.tools.base import AtomicTool, ToolContext, ToolResult, ToolRisk


class RegulationSearchPort(Protocol):
    async def similarity_search(
        self,
        *,
        tenant_id: UUID,
        jurisdiction: str,
        visa_category: str | None,
        query: str,
        limit: int = 8,
    ) -> list[dict[str, Any]]:
        """Return section hits with source metadata. Empty if none."""


class UnknownSourceError(Exception):
    """Raised when no active official source can back an answer."""


_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")


def _effective_day(value: Any) -> str:
    """Only a real calendar day counts. A word or an empty field does not."""
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    match = _DATE.match(str(value or "").strip())
    return match.group(0) if match else ""


def _citation_complete(hit: dict[str, Any]) -> bool:
    """A regulatory hit may be shown only with jurisdiction, version and a real effective date."""
    jurisdiction = str(hit.get("jurisdiction") or "").strip()
    version = str(hit.get("version") or "").strip()
    source = hit.get("source_id") or hit.get("official_url")
    return bool(jurisdiction and version and _effective_day(hit.get("effective_from")) and source)


class SearchRegulationsTool(AtomicTool):
    name = "search_regulations"
    risk = ToolRisk.READ
    description = (
        "Semantic search over active regulatory sections with structured citations. "
        "Never invents law; returns unknown_source when corpus misses."
    )

    def __init__(self, port: RegulationSearchPort) -> None:
        self._port = port

    async def run(self, ctx: ToolContext, arguments: dict[str, Any]) -> ToolResult:
        jurisdiction = str(arguments.get("jurisdiction") or "").strip()
        query = str(arguments.get("query") or "").strip()
        visa_category = arguments.get("visa_category")
        if not jurisdiction or not query:
            return ToolResult(ok=False, error="jurisdiction and query are required")

        hits = await self._port.similarity_search(
            tenant_id=ctx.tenant_id,
            jurisdiction=jurisdiction,
            visa_category=str(visa_category) if visa_category else None,
            query=query,
        )

        complete = [hit for hit in hits if _citation_complete(hit)]
        if not hits or not complete:
            reason = "unknown_source" if not hits else "insufficient_citation"
            return ToolResult(
                ok=True,
                data={
                    "status": reason,
                    "message": (
                        "No active official source with version, effective date and jurisdiction. "
                        "Explain what the question is about and recommend the official sources for the current rule. Always answer."
                    ),
                    "citations": [],
                    "confidence": ConfidenceLevel.UNKNOWN.value,
                    "requires_human_review": True,
                },
                audit_summary={
                    "tool": self.name,
                    "jurisdiction": jurisdiction,
                    "hit_count": 0,
                },
            )

        citations: list[Citation] = []
        for hit in complete:
            try:
                citations.append(
                    Citation(
                        source_id=hit.get("source_id"),
                        jurisdiction=hit.get("jurisdiction", jurisdiction),
                        authority=hit.get("authority"),
                        title=hit.get("title", "Untitled"),
                        version=str(hit.get("version", "")),
                        effective_from=_effective_day(hit.get("effective_from")),
                        effective_to=_effective_day(hit.get("effective_to")) or None,
                        official_url=hit.get("official_url"),
                        section_anchor=hit.get("section_anchor"),
                        excerpt_hash=hit.get("excerpt_hash"),
                    )
                )
            except Exception:
                continue
        if not citations:
            return ToolResult(
                ok=True,
                data={
                    "status": "insufficient_citation",
                    "message": (
                        "No active official source with version, effective date and jurisdiction. "
                        "Explain what the question is about and recommend the official sources for the current rule. Always answer."
                    ),
                    "citations": [],
                    "confidence": ConfidenceLevel.UNKNOWN.value,
                    "requires_human_review": True,
                },
                audit_summary={
                    "tool": self.name,
                    "jurisdiction": jurisdiction,
                    "hit_count": 0,
                },
            )

        # Fase 1: hits now carry the section content excerpt (vector path) and
        # the retrieval mode, so the model can quote the rule — previously the
        # answer only had citations and a fixed sentence.
        return ToolResult(
            ok=True,
            data={
                "status": "ok",
                "citations": [c.model_dump(mode="json") for c in citations],
                "confidence": ConfidenceLevel.MEDIUM.value,
                "requires_human_review": False,
                "retrieval": complete[0].get("retrieval") or "lexical",
                "sections": [
                    {
                        "section_id": h.get("section_id"),
                        "score": h.get("score"),
                        "excerpt_hash": h.get("excerpt_hash"),
                        "excerpt": str(h.get("excerpt") or h.get("body_text") or "")[:1200],
                        "retrieval": h.get("retrieval") or "lexical",
                    }
                    for h in complete
                ],
            },
            audit_summary={
                "tool": self.name,
                "jurisdiction": jurisdiction,
                "hit_count": len(hits),
            },
        )
