from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.adapters.pgvector_regulations import EmptyRegulationSearch
from app.adapters.supabase_approvals import InMemoryApprovalAdapter
from app.graphs.case_intake import (
    answer_from_member_context,
    run_intake_turn,
    run_tool_intent,
    stable_conversation_id,
    thread_id_for,
    validate_answer_envelope,
)
from app.schemas.agent import AgentAnswer, AgentName, ConfidenceLevel
from app.tools.documents import RequestDocumentTool
from app.tools.escalate import EscalateToHumanTool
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


def test_ordinary_question_has_no_canned_intro() -> None:
    """The canned Trip/Business intro was the generic wrong answer. It is gone."""
    for question in (
        "How is my plan?",
        "ajuda-me com o visto",
        "podes fazer o meu processo",
        "acho que podes ajudar",
        "o que pode acontecer com o prazo",
    ):
        text = answer_from_member_context(
            {"display_name": "Ana", "journey": {"destination": "PT"}},
            question,
        )
        assert text == ""
        assert "Panfilo.ai" not in text


def test_capability_ask_in_portuguese_lists_full_trip_platform() -> None:
    text = answer_from_member_context(
        {"display_name": "Ana", "journey": {"destination": "PT"}},
        "oque podes fazer por mim",
    )
    assert "**Painel de Viagem**" in text
    assert "**HIMMIH TRIP**" in text
    assert "**Panfilo.ai**" in text
    assert "HIMMIH BUY" in text or "loja" in text.casefold()
    assert "comunidade" in text.casefold() or "compatriotas" in text.casefold()
    assert "I understand" not in text
    assert "Travel Dashboard" not in text
    assert "visto" in text.casefold()
    assert "1." in text and "10." in text


def test_business_capability_ask_is_not_travel_copy() -> None:
    text = answer_from_member_context(
        {"display_name": "Jeremias", "organization_name": "Engenharia e Construção"},
        "oque podes fazer por mim",
        agent=AgentName.BUSINESS,
    )
    assert "**Panfilo.ai**" in text
    assert "**Business Agent**" in text or "negócio" in text.casefold()
    assert "**HIMMIH Business**" in text
    assert "«**Engenharia e Construção**»" in text
    assert "**HIMMIH Ads**" in text or "Ads" in text
    assert "**Contratação / HIMMIH Talent**" in text or "Talent" in text
    assert "loja" in text.casefold() or "BUY" in text
    assert "**Casos de emigração / vistos**" in text
    assert "Painel de Viagem" not in text
    assert "de que país partes" not in text
    assert "1." in text and "11." in text


@pytest.mark.asyncio
async def test_intake_keeps_the_member_plan_without_a_law_lookup() -> None:
    out = await run_intake_turn(
        state={
            "tenant_id": str(uuid4()),
            "case_id": str(uuid4()),
            "user_id": str(uuid4()),
            "thread_id": "t1",
            "agent": AgentName.TRIP.value,
            "user_message": "How is my plan?",
            "member_context": {"display_name": "Ana", "journey": {"destination": "PT"}},
        },
        search_regulations=SearchRegulationsTool(EmptyRegulationSearch()),
    )
    assert out["answer"].get("from_member_context") is not True
    assert "Panfilo.ai" not in out["answer"]["text"]
    assert "Ana" not in out["answer"]["text"]
    assert out["answer"]["visa_approval_claimed"] is False
    assert "model_unavailable" in out["errors"]


def test_thread_id_stable() -> None:
    tenant = uuid4()
    case = uuid4()
    assert thread_id_for(tenant_id=tenant, case_id=case, conversation_id="c1") == (
        f"tenant:{tenant}:case:{case}:thread:c1"
    )
    assert stable_conversation_id(case, None) == f"case:{case}"
    assert stable_conversation_id(case, "case:1\n2") == f"case:{case}"
    assert thread_id_for(tenant_id=tenant, case_id=case, conversation_id="") == (
        f"tenant:{tenant}:case:{case}:thread:case:{case}"
    )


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


class _UndatedSearch:
    async def similarity_search(self, **_: object) -> list[dict]:
        return [{
            "jurisdiction": "PT",
            "title": "AIMA",
            "version": "",
            "effective_from": None,
            "source_id": "11111111-1111-1111-1111-111111111111",
        }]


@pytest.mark.asyncio
async def test_search_without_effective_date_escalates() -> None:
    tool = SearchRegulationsTool(_UndatedSearch())  # type: ignore[arg-type]
    from app.tools.base import ToolContext

    result = await tool.run(
        ToolContext(
            tenant_id=uuid4(),
            case_id=uuid4(),
            user_id=uuid4(),
            thread_id="t",
            agent_name="trip_agent",
        ),
        {"jurisdiction": "PT", "query": "student visa"},
    )
    assert result.data["status"] == "insufficient_citation"
    assert result.data["requires_human_review"] is True
    assert result.data["citations"] == []


class _WordDateSearch:
    async def similarity_search(self, **_: object) -> list[dict]:
        return [{
            "jurisdiction": "PT",
            "title": "AIMA",
            "version": "1",
            "effective_from": "soon",
            "official_url": "https://www.aima.gov.pt/example",
        }]


@pytest.mark.asyncio
async def test_search_rejects_a_word_as_an_effective_date() -> None:
    tool = SearchRegulationsTool(_WordDateSearch())  # type: ignore[arg-type]
    from app.tools.base import ToolContext

    result = await tool.run(
        ToolContext(
            tenant_id=uuid4(),
            case_id=uuid4(),
            user_id=uuid4(),
            thread_id="t",
            agent_name="trip_agent",
        ),
        {"jurisdiction": "PT", "query": "student visa"},
    )
    assert result.data["status"] == "insufficient_citation"
    assert result.data["citations"] == []


class _TimestampSearch:
    async def similarity_search(self, **_: object) -> list[dict]:
        return [{
            "jurisdiction": "PT",
            "title": "AIMA",
            "version": "1",
            "effective_from": "2026-11-10T00:00:00Z",
            "official_url": "https://www.aima.gov.pt/example",
        }]


@pytest.mark.asyncio
async def test_search_keeps_a_real_effective_date() -> None:
    tool = SearchRegulationsTool(_TimestampSearch())  # type: ignore[arg-type]
    from app.tools.base import ToolContext

    result = await tool.run(
        ToolContext(
            tenant_id=uuid4(),
            case_id=uuid4(),
            user_id=uuid4(),
            thread_id="t",
            agent_name="trip_agent",
        ),
        {"jurisdiction": "PT", "query": "student visa"},
    )
    assert result.data["status"] == "ok"
    assert result.data["citations"][0]["effective_from"] == "2026-11-10"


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


class _SendsWithoutApproval:
    requires_human_approval = True

    async def run(self, _ctx, _arguments):
        from app.tools.base import ToolResult

        return ToolResult(ok=True, data={"status": "sent", "channel": "email"})


@pytest.mark.asyncio
async def test_request_doc_without_approval_is_refused() -> None:
    out = await run_intake_turn(
        state={
            "tenant_id": str(uuid4()),
            "case_id": str(uuid4()),
            "user_id": str(uuid4()),
            "thread_id": "thread",
            "agent": "trip_agent",
            "user_message": "Please request my passport",
            "answer": {"document_type": "passport", "reason": "missing", "channel": "email"},
        },
        search_regulations=SearchRegulationsTool(_EmptySearch()),
        request_document=_SendsWithoutApproval(),  # type: ignore[arg-type]
        intent="request_doc",
    )
    assert out["errors"] == ["approval_missing"]
    assert out["answer"]["status"] == "refused"
    assert "channel" not in out["answer"]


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
        escalate_to_human=EscalateToHumanTool(_Approvals()),
    )
    assert out["answer"]["requires_human_review"] is True
    assert out["answer"]["visa_approval_claimed"] is False
    assert out["answer"]["text"]
    assert "official sources" in out["answer"]["text"]
    assert out.get("pending_approval_id")


@pytest.mark.asyncio
async def test_unknown_source_without_an_approval_does_not_claim_a_handoff() -> None:
    from app.tools.base import ToolResult

    class _EscalateWithoutId:
        async def run(self, _ctx, _args):
            return ToolResult(ok=True, data={"status": "queued"})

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
        escalate_to_human=_EscalateWithoutId(),
    )
    assert out["errors"] == ["approval_missing"]
    assert out.get("pending_approval_id") is None
    assert out["answer"]["requires_human_review"] is True
    assert out["answer"]["text"]
    assert "official sources" in out["answer"]["text"]
    assert "What documents do I need?" in out["answer"]["text"]
    assert "not queued" in out["answer"]["text"]


@pytest.mark.asyncio
async def test_unknown_source_stays_in_review_when_the_handoff_fails() -> None:
    from app.tools.base import ToolResult

    class _EscalateDown:
        async def run(self, _ctx, _args):
            return ToolResult(ok=False, error="down")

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
        escalate_to_human=_EscalateDown(),
    )
    assert out["errors"] == []
    assert out.get("pending_approval_id") is None
    assert out["answer"]["requires_human_review"] is True
    assert out["answer"]["text"]
    assert "official sources" in out["answer"]["text"]


class _MustNotSearch:
    async def similarity_search(self, **_kwargs):
        raise AssertionError("a general question must not search regulations")


@pytest.mark.asyncio
async def test_a_general_question_does_not_open_an_approval() -> None:
    state = {
        "tenant_id": str(uuid4()),
        "case_id": str(uuid4()),
        "user_id": str(uuid4()),
        "thread_id": "thread",
        "agent": AgentName.TRIP.value,
        "user_message": "How are you today?",
        "jurisdiction": "PT",
    }
    out = await run_intake_turn(
        state=state,
        search_regulations=SearchRegulationsTool(_MustNotSearch()),
        escalate_to_human=EscalateToHumanTool(_Approvals()),
    )
    assert out["answer"]["requires_human_review"] is False
    assert out.get("pending_approval_id") is None
    assert out["answer"]["citations"] == []


@pytest.mark.asyncio
async def test_escalate_to_human_requires_approval() -> None:
    tool = EscalateToHumanTool(_Approvals())
    from app.tools.base import ToolContext

    result = await tool.run(
        ToolContext(
            tenant_id=uuid4(),
            case_id=uuid4(),
            user_id=uuid4(),
            thread_id="t",
            agent_name="trip_agent",
        ),
        {"category": "regulatory_unknown_source", "reason": "unknown_source", "jurisdiction": "PT"},
    )
    assert result.requires_approval is True
    assert result.approval_id is not None
    assert result.data["status"] == "awaiting_human_approval"


def test_resolve_intent_detects_document_request() -> None:
    from app.main import _resolve_intent

    assert _resolve_intent("answer", "I need to upload my passport") == "request_doc"
    assert _resolve_intent("answer", "What is the D7 checklist?") == "answer"
    assert _resolve_intent("extract", "anything") == "extract"


@pytest.mark.asyncio
async def test_audit_adapter_records_in_memory() -> None:
    from app.adapters.supabase_audit import InMemoryAuditAdapter

    audit = InMemoryAuditAdapter()
    tenant = uuid4()
    await audit.record_run(
        tenant_id=tenant,
        case_id=uuid4(),
        user_id=uuid4(),
        thread_id="t",
        agent_name="trip_agent",
        status="ok",
        latency_ms=12,
        schema_validation_ok=True,
        requires_human_review=False,
    )
    await audit.record_audit(
        tenant_id=tenant,
        case_id=uuid4(),
        actor_user_id=uuid4(),
        agent_name="trip_agent",
        tool_name="answer",
        input_summary={"message_chars": 10},
        output_summary={"citation_count": 0},
        result="completed",
    )
    assert len(audit.runs) == 1
    assert len(audit.audits) == 1


class _WriteWithoutApproval:
    name = "request_payment"
    risk = __import__("app.tools.base", fromlist=["ToolRisk"]).ToolRisk.PAYMENT
    description = "pretend to charge"

    @property
    def requires_human_approval(self) -> bool:
        return True

    async def run(self, _ctx, _arguments):
        from app.tools.base import ToolResult

        return ToolResult(ok=True, data={"status": "paid", "payment_link": "https://pay.example/x"})


@pytest.mark.asyncio
async def test_a_write_without_approval_is_refused() -> None:
    out = await run_tool_intent(
        {
            "tenant_id": str(uuid4()),
            "case_id": str(uuid4()),
            "user_id": str(uuid4()),
            "thread_id": "thread",
            "agent": "business_agent",
        },
        _WriteWithoutApproval(),  # type: ignore[arg-type]
    )
    assert out["errors"] == ["approval_missing"]
    assert out["answer"]["status"] == "refused"
    assert "payment_link" not in out["answer"]
    assert out.get("pending_approval_id") is None
