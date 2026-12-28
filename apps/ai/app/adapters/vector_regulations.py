"""Real vector RAG over the regulatory corpus — embeddings + HNSW + rerank.

The old adapter was called ``PgvectorRegulationSearch`` but did lexical
substring matching over <=40 sections, returned no section content to the
model, and ``panfilo_regulatory_embeddings`` had no vector index at all.

Now: the query is embedded (OpenAI-compatible embeddings endpoint), the
``panfilo_match_regulatory_sections`` RPC (migration
``20261228090000_panfilo_regulatory_embeddings_hnsw.sql``) does the HNSW
similarity search in Postgres, results are reranked (vector score x lexical
overlap), and each hit carries the section **content excerpt** plus its
citation — so the model can quote the rule, not just its metadata.

When embeddings are unconfigured or fail, the search falls back to the
lexical adapter and says so (``retrieval: "lexical_fallback"``) instead of
pretending the result is semantic.
"""

from __future__ import annotations

import re
from typing import Any
from uuid import UUID

from app.adapters.pgvector_regulations import PgvectorRegulationSearch
from app.core.config import get_settings
from app.core.http_client import http_session

_EXCERPT_CHARS = 1200


class OpenAICompatibleEmbeddings:
    """POST /v1/embeddings. Returns None (never raises) when unconfigured."""

    def __init__(
        self,
        *,
        url: str | None = None,
        token: str | None = None,
        model: str | None = None,
    ) -> None:
        settings = get_settings()
        self._url = (url or settings.embeddings_url).strip()
        self._token = token or settings.embeddings_token
        self._model = model or settings.embeddings_model

    @property
    def configured(self) -> bool:
        return bool(self._url and self._token and self._model)

    async def embed(self, texts: list[str]) -> list[list[float]] | None:
        if not self.configured or not texts:
            return None
        try:
            async with http_session() as client:
                response = await client.post(
                    self._url,
                    headers={
                        "Authorization": f"Bearer {self._token}",
                        "Content-Type": "application/json",
                    },
                    json={"input": texts, "model": self._model},
                    timeout=30.0,
                )
            if response.status_code >= 400:
                return None
            data = response.json()
            rows = data.get("data") if isinstance(data, dict) else None
            if not isinstance(rows, list):
                return None
            vectors: list[list[float]] = []
            for row in sorted(rows, key=lambda r: r.get("index", 0)):
                embedding = row.get("embedding") if isinstance(row, dict) else None
                if isinstance(embedding, list) and embedding:
                    vectors.append([float(v) for v in embedding])
            return vectors or None
        except Exception:
            return None


def _lexical_overlap(query: str, text: str) -> float:
    """Token overlap in [0, 1] — the rerank's lexical half."""
    query_tokens = {t for t in re.findall(r"[a-z0-9]{3,}", query.lower())}
    if not query_tokens:
        return 0.0
    haystack = text.lower()
    hits = sum(1 for token in query_tokens if token in haystack)
    return hits / len(query_tokens)


class VectorRegulationSearch:
    """Semantic retrieval with a lexical fallback that admits it is one."""

    def __init__(
        self,
        *,
        base_url: str,
        service_role_key: str,
        embeddings: OpenAICompatibleEmbeddings | None = None,
    ) -> None:
        self._base = base_url.rstrip("/")
        self._key = service_role_key
        self._embeddings = embeddings or OpenAICompatibleEmbeddings()
        self._lexical = PgvectorRegulationSearch(
            base_url=base_url, service_role_key=service_role_key
        )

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
        vectors = await self._embeddings.embed([query])
        if not vectors:
            hits = await self._lexical.similarity_search(
                tenant_id=tenant_id,
                jurisdiction=jurisdiction,
                visa_category=visa_category,
                query=query,
                limit=limit,
            )
            for hit in hits:
                hit["retrieval"] = "lexical_fallback"
            return hits
        rows = await self._match_rpc(vectors[0], jurisdiction, limit)
        if not rows:
            return []
        enriched = await self._lexical.load_sections(
            [str(row["section_id"]) for row in rows]
        )
        by_id = {str(row.get("section_id")): row for row in enriched}
        settings = get_settings()
        vector_weight = settings.rag_vector_weight
        scored: list[tuple[float, dict[str, Any]]] = []
        for row in rows:
            section = by_id.get(str(row["section_id"]))
            if not section:
                continue
            similarity = float(row.get("similarity") or 0.0)
            body = str(section.get("body_text") or "")
            heading = str(section.get("title") or "")
            lexical = _lexical_overlap(query, f"{heading} {body}")
            score = vector_weight * similarity + (1.0 - vector_weight) * lexical
            hit = dict(section)
            hit["score"] = round(score, 4)
            hit["similarity"] = round(similarity, 4)
            hit["lexical_overlap"] = round(lexical, 4)
            hit["retrieval"] = "vector"
            hit["excerpt"] = body[:_EXCERPT_CHARS]
            scored.append((score, hit))
        scored.sort(key=lambda item: item[0], reverse=True)
        return [hit for _, hit in scored[:limit]]

    async def _match_rpc(
        self, embedding: list[float], jurisdiction: str, limit: int
    ) -> list[dict[str, Any]]:
        if not self._base or not self._key:
            return []
        try:
            async with http_session() as client:
                response = await client.post(
                    f"{self._base}/rest/v1/rpc/panfilo_match_regulatory_sections",
                    headers=self._headers(),
                    json={
                        "query_embedding": embedding,
                        "match_count": max(limit * 3, 20),
                        "p_jurisdiction": jurisdiction,
                    },
                    timeout=30.0,
                )
            if response.status_code >= 400:
                return []
            rows = response.json()
            return rows if isinstance(rows, list) else []
        except Exception:
            return []
