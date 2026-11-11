"""Case intake graph skeleton — Trip + Business share nodes; HITL interrupts on outbound."""

from __future__ import annotations

from typing import Any, Literal, TypedDict
from uuid import UUID

from pydantic import ValidationError

from app.schemas.agent import AgentAnswer, AgentName, ConfidenceLevel
from app.tools.base import ToolContext
from app.tools.documents import ExtractDocumentTool, RequestDocumentTool
from app.tools.escalate import EscalateToHumanTool
from app.tools.regulations import SearchRegulationsTool


class CaseIntakeState(TypedDict, total=False):
    tenant_id: str
    case_id: str
    user_id: str
    thread_id: str
    agent: str
    user_message: str
    jurisdiction: str | None
    visa_category: str | None
    intent: Literal["answer", "extract", "request_doc"]
    pending_approval_id: str | None
    answer: dict[str, Any]
    errors: list[str]


def thread_id_for(*, tenant_id: UUID, case_id: UUID, conversation_id: str) -> str:
    return f"tenant:{tenant_id}:case:{case_id}:thread:{conversation_id}"


def validate_answer_envelope(raw: dict[str, Any], agent: AgentName) -> AgentAnswer:
    """Pydantic gate — intercept hallucinated / out-of-schema model output."""
    payload = {**raw, "agent": agent}
    try:
        answer = AgentAnswer.model_validate(payload)
    except ValidationError as exc:
        return AgentAnswer(
            agent=agent,
            text=(
                "I could not validate that answer against platform safety rules. "
                "A human reviewer should continue from the case checklist and documents."
            ),
            citations=[],
            confidence=ConfidenceLevel.UNKNOWN,
            jurisdiction=raw.get("jurisdiction"),
            requires_human_review=True,
            refusal_reason=f"schema_validation_failed:{exc.error_count()}",
            visa_approval_claimed=False,
        )
    if answer.visa_approval_claimed:
        answer.visa_approval_claimed = False
        answer.requires_human_review = True
        answer.refusal_reason = "visa_approval_claim_blocked"
        answer.text = (
            "I cannot predict or guarantee visa outcomes. "
            "Please review official sources and consult a licensed professional."
        )
    return answer


async def run_intake_turn(
    *,
    state: CaseIntakeState,
    search_regulations: SearchRegulationsTool,
    extract_document: ExtractDocumentTool | None = None,
    request_document: RequestDocumentTool | None = None,
    escalate_to_human: EscalateToHumanTool | None = None,
    intent: Literal["answer", "extract", "request_doc"] = "answer",
) -> CaseIntakeState:
    """Deterministic intake step used until LangGraph compile is wired.

    LangGraph compile + AsyncPostgresSaver plug in around this same state shape.
    """
    errors: list[str] = list(state.get("errors") or [])
    agent = AgentName(state.get("agent") or AgentName.TRIP)
    ctx = ToolContext(
        tenant_id=UUID(state["tenant_id"]),
        case_id=UUID(state["case_id"]) if state.get("case_id") else None,
        user_id=UUID(state["user_id"]),
        thread_id=state["thread_id"],
        agent_name=agent.value,
    )

    if intent == "extract":
        if extract_document is None:
            errors.append("extract_document_unavailable")
            state["errors"] = errors
            return state
        result = await extract_document.run(
            ctx,
            {
                "document_id": state.get("answer", {}).get("document_id"),
                "r2_key": state.get("answer", {}).get("r2_key"),
            },
        )
        state["answer"] = result.data
        state["errors"] = errors
        return state

    if intent == "request_doc":
        if request_document is None:
            errors.append("request_document_unavailable")
            state["errors"] = errors
            return state
        result = await request_document.run(
            ctx,
            {
                "document_type": (state.get("answer") or {}).get("document_type"),
                "reason": (state.get("answer") or {}).get("reason"),
                "channel": (state.get("answer") or {}).get("channel", "in_app"),
            },
        )
        if result.requires_approval:
            state["pending_approval_id"] = str(result.approval_id) if result.approval_id else None
        state["answer"] = result.data
        state["errors"] = errors
        return state

    jurisdiction = state.get("jurisdiction") or ""
    search = await search_regulations.run(
        ctx,
        {
            "jurisdiction": jurisdiction,
            "visa_category": state.get("visa_category"),
            "query": state.get("user_message") or "",
        },
    )
    citations = search.data.get("citations") or []
    unknown = search.data.get("status") == "unknown_source"
    if unknown and escalate_to_human is not None:
        esc = await escalate_to_human.run(
            ctx,
            {
                "category": "regulatory_unknown_source",
                "reason": "unknown_source",
                "jurisdiction": jurisdiction,
            },
        )
        if esc.requires_approval and esc.approval_id:
            state["pending_approval_id"] = str(esc.approval_id)
    raw_answer = {
        "text": (
            "I do not have an active official source for this question. "
            "Escalate to a licensed consultant before advising the client."
            if unknown
            else "Here is what active official sources support for this question. "
            "This is not legal advice and does not predict visa outcomes."
        ),
        "citations": citations,
        "confidence": search.data.get("confidence", ConfidenceLevel.UNKNOWN.value),
        "jurisdiction": jurisdiction or None,
        "requires_human_review": bool(search.data.get("requires_human_review") or unknown),
        "visa_approval_claimed": False,
    }
    answer = validate_answer_envelope(raw_answer, agent)
    state["answer"] = answer.model_dump(mode="json")
    state["errors"] = errors
    return state
