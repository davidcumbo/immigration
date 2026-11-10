"""search_regulations — RAG adapter; refuse when no official active source."""

from __future__ import annotations

from typing import Any, Protocol
from uuid import UUID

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

        if not hits:
            return ToolResult(
                ok=True,
                data={
                    "status": "unknown_source",
                    "message": (
                        "No active official source found for this jurisdiction/query. "
                        "Refuse a definitive answer and escalate to human review."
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
        for hit in hits:
            citations.append(
                Citation(
                    source_id=hit.get("source_id"),
                    jurisdiction=hit.get("jurisdiction", jurisdiction),
                    authority=hit.get("authority"),
                    title=hit.get("title", "Untitled"),
                    version=str(hit.get("version", "")),
                    effective_from=hit.get("effective_from"),
                    effective_to=hit.get("effective_to"),
                    official_url=hit.get("official_url"),
                    section_anchor=hit.get("section_anchor"),
                    excerpt_hash=hit.get("excerpt_hash"),
                )
            )

        return ToolResult(
            ok=True,
            data={
                "status": "ok",
                "citations": [c.model_dump(mode="json") for c in citations],
                "confidence": ConfidenceLevel.MEDIUM.value,
                "requires_human_review": False,
                "sections": [
                    {
                        "section_id": h.get("section_id"),
                        "score": h.get("score"),
                        "excerpt_hash": h.get("excerpt_hash"),
                    }
                    for h in hits
                ],
            },
            audit_summary={
                "tool": self.name,
                "jurisdiction": jurisdiction,
                "hit_count": len(hits),
            },
        )
