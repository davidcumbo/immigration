from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.graphs.case_intake import run_intake_turn, thread_id_for, validate_answer_envelope
from app.schemas.agent import AgentAnswer, AgentName, ConfidenceLevel
from app.tools.documents import RequestDocumentTool
from app.tools.regulations import SearchRegulationsTool


def test_agent_answer_rejects_visa_approval_claim() -> None:
    with pytest.raises(ValidationError):
        AgentAnswer(
            agent=AgentName.TRIP,
            text="Your visa will be approved.",
            confidence=ConfidenceLevel.HIGH,
            visa_approval_claimed=True,
        )


def test_validate_answer_envelope_fallback_on_bad_schema() -> None:
    answer = validate_answer_envelope(
        {"text": "x", "confidence": "not-a-level", "visa_approval_claimed": False},
        AgentName.BUSINESS,
    )
    assert answer.requires_human_review is True
    assert answer.confidence == ConfidenceLevel.UNKNOWN


def test_thread_id_stable() -> None:
    tenant = uuid4()
    case = uuid4()
    assert thread_id_for(tenant_id=tenant, case_id=case, conversation_id="c1") == (
        f"tenant:{tenant}:case:{case}:thread:c1"
    )


from app.adapters.pgvector_regulations import EmptyRegulationSearch
from app.adapters.supabase_approvals import InMemoryApprovalAdapter


class _EmptySearch(EmptyRegulationSearch):
    pass


class _Approvals(InMemoryApprovalAdapter):
    pass


@pytest.mark.asyncio
async def test_search_unknown_source_escalates() -> None:
    tool = SearchRegulationsTool(_EmptySearch())
    from app.tools.base import ToolContext

    result = await tool.run(
        ToolContext(
            tenant_id=uuid4(),
            case_id=uuid4(),
            user_id=uuid4(),
            thread_id="t",
            agent_name="trip_agent",
        ),
        {"jurisdiction": "PT", "query": "student visa checklist"},
    )
    assert result.data["status"] == "unknown_source"
    assert result.data["requires_human_review"] is True


@pytest.mark.asyncio
async def test_request_document_requires_approval() -> None:
    tool = RequestDocumentTool(_Approvals())
    from app.tools.base import ToolContext

    result = await tool.run(
        ToolContext(
            tenant_id=uuid4(),
            case_id=uuid4(),
            user_id=uuid4(),
            thread_id="t",
            agent_name="business_agent",
        ),
        {"document_type": "passport", "channel": "email"},
    )
    assert result.requires_approval is True
    assert result.approval_id is not None
    assert result.data["status"] == "awaiting_human_approval"


@pytest.mark.asyncio
async def test_intake_answer_unknown_source() -> None:
    state = {
        "tenant_id": str(uuid4()),
        "case_id": str(uuid4()),
        "user_id": str(uuid4()),
        "thread_id": "thread",
        "agent": AgentName.TRIP.value,
        "user_message": "What documents do I need?",
        "jurisdiction": "PT",
    }
    out = await run_intake_turn(
        state=state,
        search_regulations=SearchRegulationsTool(_EmptySearch()),
    )
    assert out["answer"]["requires_human_review"] is True
    assert out["answer"]["visa_approval_claimed"] is False
