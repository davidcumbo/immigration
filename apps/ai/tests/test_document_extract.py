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
        {"document_id": str(uuid4()), "r2_key": "journey/private/x.pdf"},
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
    out = await adapter.extract(document_id=uuid4(), r2_key="journey/private/x.pdf")
    assert out.requires_human_review is True
    assert out.confidence == ConfidenceLevel.UNKNOWN
    assert out.ocr_adapter == "assisted_metadata_pdf"
    codes = {n.code for n in out.non_conformities}
    assert "document_row_missing" in codes


def test_pdf_heuristic_fields_detect_dates() -> None:
    fields = AssistedDocumentExtractAdapter._heuristic_fields(
        "passport",
        "PASSPORT P<UTOERIKSSON<<ANNA<<<<<<<<<<<<<<<<<<<\n2020-01-01 2030-01-01",
    )
    assert fields["passport_mrz_hint"] is True
    assert fields["date_hint_count"] >= 1
