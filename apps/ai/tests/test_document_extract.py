from uuid import uuid4

import pytest

from app.adapters.document_extract import AssistedDocumentExtractAdapter
from app.schemas.agent import ConfidenceLevel
from app.tools.documents import ExtractDocumentTool, StubOcrAdapter
from app.tools.base import ToolContext


@pytest.mark.asyncio
async def test_stub_ocr_fails_closed() -> None:
    tool = ExtractDocumentTool(StubOcrAdapter())
    result = await tool.run(
        ToolContext(
            tenant_id=uuid4(),
            case_id=uuid4(),
            user_id=uuid4(),
            thread_id="t",
            agent_name="trip_agent",
        ),
        {"document_id": str(uuid4())},
    )
    assert result.ok is True
    assert result.data["requires_human_review"] is True
    assert result.data["ocr_adapter"] == "stub"


@pytest.mark.asyncio
async def test_assisted_extract_without_supabase_marks_missing_row() -> None:
    adapter = AssistedDocumentExtractAdapter(
        supabase_url="",
        service_role_key="",
        document_bytes_base_url="",
        shared_secret="",
    )
    out = await adapter.extract(
        document_id=uuid4(),
        r2_key="journey/private/x.pdf",
        tenant_id=uuid4(),
        case_id=uuid4(),
    )
    assert out.requires_human_review is True
    assert out.confidence == ConfidenceLevel.UNKNOWN
    assert out.ocr_adapter == "assisted_metadata_pdf"
    codes = {n.code for n in out.non_conformities}
    assert "document_row_missing" in codes

    scoped = await adapter.extract(document_id=uuid4(), r2_key="journey/private/other.pdf")
    assert "document_scope_missing" in {n.code for n in scoped.non_conformities}


@pytest.mark.asyncio
async def test_extract_reads_the_stored_key_when_the_client_sends_another() -> None:
    adapter = AssistedDocumentExtractAdapter(
        supabase_url="https://example.test",
        service_role_key="service",
        document_bytes_base_url="https://example.test",
        shared_secret="secret",
    )
    stored = "cases/tenant/real.pdf"
    fetched: list[str] = []

    async def load(document_id, tenant_id, case_id):  # type: ignore[no-untyped-def]
        return {
            "id": str(document_id),
            "tenant_id": str(tenant_id),
            "case_id": str(case_id),
            "document_type": "passport",
            "mime_measured": "application/pdf",
            "sha256": "abc",
            "status": "uploaded",
            "r2_key": stored,
        }

    async def fetch(key: str) -> bytes:
        fetched.append(key)
        return b"%PDF-1.4 hello"

    async def persist(*_args, **_kwargs) -> None:
        return None

    adapter._load_document = load  # type: ignore[method-assign]
    adapter._fetch_bytes = fetch  # type: ignore[method-assign]
    adapter._persist_extraction = persist  # type: ignore[method-assign]
    out = await adapter.extract(
        document_id=uuid4(),
        r2_key="journey/private/other.pdf",
        tenant_id=uuid4(),
        case_id=uuid4(),
    )
    assert fetched == [stored]
    assert "r2_key_mismatch" in {item.code for item in out.non_conformities}


def test_pdf_heuristic_fields_detect_dates() -> None:
    fields = AssistedDocumentExtractAdapter._heuristic_fields(
        "passport",
        "PASSPORT P<UTOERIKSSON<<ANNA<<<<<<<<<<<<<<<<<<<\n2020-01-01 2030-01-01",
    )
    assert fields["passport_mrz_hint"] is True
    assert fields["date_hint_count"] >= 1


@pytest.mark.asyncio
async def test_extract_refuses_a_bad_document_id() -> None:
    tool = ExtractDocumentTool(StubOcrAdapter())
    result = await tool.run(
        ToolContext(
            tenant_id=uuid4(),
            case_id=uuid4(),
            user_id=uuid4(),
            thread_id="t",
            agent_name="trip_agent",
        ),
        {"document_id": "not-a-uuid"},
    )
    assert result.ok is False
    assert result.error == "document_id is invalid"
