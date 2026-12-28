"""Regulation search against active panfilo_regulatory_* rows.

Lexical fallback path (used when embeddings are unavailable): metadata filter
+ lexical match on section heading/body. Never invents sources — empty result
means unknown_source.

``load_sections`` enriches section ids with source/version metadata and the
section ``body_text`` — the vector path (``vector_regulations.py``) uses it
so the model finally receives the content of the rule, not just its citation.
"""

from __future__ import annotations

import re
from typing import Any
from uuid import UUID

from app.core.http_client import http_session

_COUNTRY = re.compile(r"^[A-Za-z][A-Za-z '\-]{0,79}$")
_UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.I)


def country_filter(jurisdiction: str) -> str | None:
    """A country token only. The value is not allowed to change the database filter."""
    text = " ".join(jurisdiction.split())
    if not text or not _COUNTRY.fullmatch(text):
        return None
    return f"ilike.*{text}*"


def uuid_list(values: list[str]) -> str | None:
    clean = [value for value in values if _UUID.fullmatch(value)]
    if not clean:
        return None
    return f"in.({','.join(clean)})"


class PgvectorRegulationSearch:
    def __init__(self, *, base_url: str, service_role_key: str) -> None:
        self._base = base_url.rstrip("/")
        self._key = service_role_key

    def _headers(self) -> dict[str, str]:
        return {
            "apikey": self._key,
            "Authorization": f"Bearer {self._key}",
            "Content-Type": "application/json",
        }

    async def _get(self, path: str, params: dict[str, str]) -> list[dict[str, Any]] | None:
        async with http_session() as client:
            response = await client.get(
                f"{self._base}/rest/v1/{path}",
                headers=self._headers(),
                params=params,
            )
        if response.status_code >= 400:
            return None
        rows = response.json() or []
        return rows if isinstance(rows, list) else []

    async def load_sections(self, section_ids: list[str]) -> list[dict[str, Any]]:
        """Enrich section ids with source/version metadata + body_text."""
        clean = [s for s in section_ids if _UUID.fullmatch(s)]
        if not clean or not self._base or not self._key:
            return []
        sections = await self._get(
            "panfilo_regulatory_sections",
            {
                "select": "id,version_id,section_anchor,heading,body_hash,body_text",
                "id": uuid_list(clean) or "",
                "limit": str(len(clean)),
            },
        )
        if not sections:
            return []
        version_ids = sorted({str(s["version_id"]) for s in sections if s.get("version_id")})
        versions = await self._get(
            "panfilo_regulatory_versions",
            {
                "select": "id,source_id,version_label,effective_from,effective_to,status",
                "id": uuid_list(version_ids) or "",
                "limit": str(max(len(version_ids), 1)),
            },
        )
        if not versions:
            return []
        source_ids = sorted({str(v["source_id"]) for v in versions if v.get("source_id")})
        sources = await self._get(
            "panfilo_regulatory_sources",
            {
                "select": "id,country,authority,official_url",
                "id": uuid_list(source_ids) or "",
                "limit": str(max(len(source_ids), 1)),
            },
        )
        if sources is None:
            return []
        return _enrich(sections, versions, sources, jurisdiction="")

    async def similarity_search(
        self,
        *,
        tenant_id: UUID,
        jurisdiction: str,
        visa_category: str | None,
        query: str,
        limit: int = 8,
    ) -> list[dict[str, Any]]:
        del tenant_id  # regulatory corpus is global; tenant isolation is for cases
        if not self._base or not self._key:
            return []
        country = country_filter(jurisdiction)
        if country is None:
            return []

        # Active versions for the jurisdiction (country code / name stored on source).
        sources = await self._get(
            "panfilo_regulatory_sources",
            {
                "select": "id,country,authority,official_url",
                "country": country,
                "limit": "20",
            },
        )
        if not sources:
            return []
        source_filter = uuid_list([str(s["id"]) for s in sources])
        if source_filter is None:
            return []
        versions = await self._get(
            "panfilo_regulatory_versions",
            {
                "select": "id,source_id,version_label,effective_from,effective_to,status",
                "status": "eq.active",
                "source_id": source_filter,
                "limit": "50",
            },
        )
        if not versions:
            return []
        version_filter = uuid_list([str(v["id"]) for v in versions])
        if version_filter is None:
            return []
        sections = await self._get(
            "panfilo_regulatory_sections",
            {
                "select": "id,version_id,section_anchor,heading,body_hash,body_text",
                "version_id": version_filter,
                "limit": str(max(limit * 5, 20)),
            },
        )
        if not sections:
            return []

        q = query.lower()
        visa = (visa_category or "").lower()
        scored: list[tuple[float, dict[str, Any]]] = []
        enriched = _enrich(sections, versions, sources, jurisdiction=jurisdiction)
        for section in enriched:
            text = f"{section.get('title') or ''} {section.get('body_text') or ''}".lower()
            score = 0.0
            for token in q.split():
                if len(token) > 2 and token in text:
                    score += 1.0
            if visa and visa in text:
                score += 1.5
            if score <= 0:
                continue
            section["score"] = score
            scored.append((score, section))

        scored.sort(key=lambda item: item[0], reverse=True)
        return [item for _, item in scored[:limit]]


def _enrich(
    sections: list[dict[str, Any]],
    versions: list[dict[str, Any]],
    sources: list[dict[str, Any]],
    *,
    jurisdiction: str,
) -> list[dict[str, Any]]:
    """Join sections -> active versions -> sources into citation-ready hits."""
    source_by_id = {str(s["id"]): s for s in sources}
    version_by_id = {str(v["id"]): v for v in versions}
    out: list[dict[str, Any]] = []
    for section in sections:
        version = version_by_id.get(str(section.get("version_id")), {})
        source = source_by_id.get(str(version.get("source_id")), {})
        out.append(
            {
                "section_id": section.get("id"),
                "source_id": version.get("source_id"),
                "jurisdiction": source.get("country") or jurisdiction,
                "authority": source.get("authority"),
                "title": section.get("heading") or "Regulatory section",
                "version": version.get("version_label") or "",
                "effective_from": version.get("effective_from"),
                "effective_to": version.get("effective_to"),
                "official_url": source.get("official_url"),
                "section_anchor": section.get("section_anchor"),
                "excerpt_hash": section.get("body_hash"),
                "body_text": section.get("body_text") or "",
            }
        )
    return out


class EmptyRegulationSearch:
    async def similarity_search(self, **_: Any) -> list[dict[str, Any]]:
        return []

    async def load_sections(self, section_ids: list[str]) -> list[dict[str, Any]]:
        return []
