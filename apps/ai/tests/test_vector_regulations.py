"""Fase 1: vector RAG — semantic rerank + excerpt, lexical fallback that admits it."""

from typing import Any
from uuid import uuid4

import pytest

from app.adapters.vector_regulations import OpenAICompatibleEmbeddings, VectorRegulationSearch


class _FakeEmbeddings(OpenAICompatibleEmbeddings):
    def __init__(self, vectors: list[list[float]] | None) -> None:
        self._vectors = vectors

    @property
    def configured(self) -> bool:
        return self._vectors is not None

    async def embed(self, texts: list[str]) -> list[list[float]] | None:
        return self._vectors


def _section(section_id: str, body: str, heading: str = "Work visa rules") -> dict[str, Any]:
    return {
        "section_id": section_id,
        "source_id": str(uuid4()),
        "jurisdiction": "Portugal",
        "authority": "AIMA",
        "title": heading,
        "version": "v3",
        "effective_from": "2026-01-01",
        "effective_to": None,
        "official_url": "https://aima.gov.pt/",
        "section_anchor": "work",
        "excerpt_hash": "abc",
        "body_text": body,
        "score": 0.0,
    }


@pytest.mark.asyncio
async def test_vector_search_reranks_and_carries_the_excerpt(monkeypatch: pytest.MonkeyPatch) -> None:
    search = VectorRegulationSearch(
        base_url="https://example.supabase.co",
        service_role_key="key",
        embeddings=_FakeEmbeddings([[0.1] * 1536]),
    )
    sid_high_vector = str(uuid4())
    sid_high_lexical = str(uuid4())

    async def fake_rpc(embedding, jurisdiction, limit):
        return [
            {"section_id": sid_high_vector, "similarity": 0.9},
            {"section_id": sid_high_lexical, "similarity": 0.5},
        ]

    async def fake_load(section_ids):
        return [
            # High vector score, no lexical overlap with the query.
            _section(
                sid_high_vector,
                "Procedures for residence permits and family reunion.",
                heading="Residence permits",
            ),
            # Lower vector score, but the query words are all in the text.
            _section(sid_high_lexical, "Work visa requirements: employment contract and salary."),
        ]

    monkeypatch.setattr(search, "_match_rpc", fake_rpc)
    monkeypatch.setattr(search._lexical, "load_sections", fake_load)
    hits = await search.similarity_search(
        tenant_id=uuid4(),
        jurisdiction="Portugal",
        visa_category="work",
        query="work visa requirements",
    )
    # 0.7*0.5 + 0.3*1.0 = 0.65 beats 0.7*0.9 + 0.3*0.0 = 0.63.
    assert [h["section_id"] for h in hits] == [sid_high_lexical, sid_high_vector]
    assert hits[0]["retrieval"] == "vector"
    assert "Work visa requirements" in hits[0]["excerpt"]
    assert hits[0]["similarity"] == 0.5


@pytest.mark.asyncio
async def test_no_embeddings_falls_back_to_lexical_and_says_so(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    search = VectorRegulationSearch(
        base_url="https://example.supabase.co",
        service_role_key="key",
        embeddings=_FakeEmbeddings(None),
    )

    async def fake_lexical(**kwargs):
        return [_section(str(uuid4()), "Work visa requirements.")]

    monkeypatch.setattr(search._lexical, "similarity_search", fake_lexical)
    hits = await search.similarity_search(
        tenant_id=uuid4(),
        jurisdiction="Portugal",
        visa_category=None,
        query="work visa",
    )
    assert len(hits) == 1
    assert hits[0]["retrieval"] == "lexical_fallback"


@pytest.mark.asyncio
async def test_unconfigured_embeddings_client_returns_none() -> None:
    client = OpenAICompatibleEmbeddings(url="", token="", model="")
    assert client.configured is False
    assert await client.embed(["hello"]) is None
