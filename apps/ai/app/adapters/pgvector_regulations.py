"""Regulation search against active panfilo_regulatory_* rows.

MVP: metadata filter + lexical match on section heading/body when embeddings
are unavailable. Never invents sources — empty result means unknown_source.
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
        async with http_session() as client:
            sources = await client.get(
                f"{self._base}/rest/v1/panfilo_regulatory_sources",
                headers=self._headers(),
                params={
                    "select": "id,country,authority,official_url",
                    "country": country,
                    "limit": "20",
                },
            )
            if sources.status_code >= 400:
                return []
            source_rows = sources.json() or []
            if not source_rows:
                return []

            source_ids = [str(s["id"]) for s in source_rows]
            source_filter = uuid_list(source_ids)
            if source_filter is None:
                return []
            versions = await client.get(
                f"{self._base}/rest/v1/panfilo_regulatory_versions",
                headers=self._headers(),
                params={
                    "select": "id,source_id,version_label,effective_from,effective_to,status",
                    "status": "eq.active",
                    "source_id": source_filter,
                    "limit": "50",
                },
            )
            if versions.status_code >= 400:
                return []
            version_rows = versions.json() or []
            if not version_rows:
                return []

            version_ids = [str(v["id"]) for v in version_rows]
            version_filter = uuid_list(version_ids)
            if version_filter is None:
                return []
            sections = await client.get(
                f"{self._base}/rest/v1/panfilo_regulatory_sections",
                headers=self._headers(),
                params={
                    "select": "id,version_id,section_anchor,heading,body_hash,body_text",
                    "version_id": version_filter,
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
