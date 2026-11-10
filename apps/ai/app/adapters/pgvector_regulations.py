"""Regulation search against active panfilo_regulatory_* rows.

MVP: metadata filter + lexical match on section heading/body when embeddings
are unavailable. Never invents sources — empty result means unknown_source.
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

import httpx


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

        # Active versions for the jurisdiction (country code / name stored on source).
        async with httpx.AsyncClient(timeout=20.0) as client:
            sources = await client.get(
                f"{self._base}/rest/v1/panfilo_regulatory_sources",
                headers=self._headers(),
                params={
                    "select": "id,country,authority,official_url",
                    "country": f"ilike.*{jurisdiction}*",
                    "limit": "20",
                },
            )
            if sources.status_code >= 400:
                return []
            source_rows = sources.json() or []
            if not source_rows:
                return []

            source_ids = [str(s["id"]) for s in source_rows]
            versions = await client.get(
                f"{self._base}/rest/v1/panfilo_regulatory_versions",
                headers=self._headers(),
                params={
                    "select": "id,source_id,version_label,effective_from,effective_to,status",
                    "status": "eq.active",
                    "source_id": f"in.({','.join(source_ids)})",
                    "limit": "50",
                },
            )
            if versions.status_code >= 400:
                return []
            version_rows = versions.json() or []
            if not version_rows:
                return []

            version_ids = [str(v["id"]) for v in version_rows]
            sections = await client.get(
                f"{self._base}/rest/v1/panfilo_regulatory_sections",
                headers=self._headers(),
                params={
                    "select": "id,version_id,section_anchor,heading,body_hash,body_text",
                    "version_id": f"in.({','.join(version_ids)})",
                    "limit": str(max(limit * 5, 20)),
                },
            )
            if sections.status_code >= 400:
                return []
            section_rows = sections.json() or []

        source_by_id = {str(s["id"]): s for s in source_rows}
        version_by_id = {str(v["id"]): v for v in version_rows}
        q = query.lower()
        visa = (visa_category or "").lower()
        scored: list[tuple[float, dict[str, Any]]] = []
        for section in section_rows:
            text = f"{section.get('heading') or ''} {section.get('body_text') or ''}".lower()
            score = 0.0
            for token in q.split():
                if len(token) > 2 and token in text:
                    score += 1.0
            if visa and visa in text:
                score += 1.5
            if score <= 0:
                continue
            version = version_by_id.get(str(section["version_id"]), {})
            source = source_by_id.get(str(version.get("source_id")), {})
            scored.append(
                (
                    score,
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
                        "score": score,
                    },
                )
            )

        scored.sort(key=lambda item: item[0], reverse=True)
        return [item for _, item in scored[:limit]]


class EmptyRegulationSearch:
    async def similarity_search(self, **_: Any) -> list[dict[str, Any]]:
        return []
