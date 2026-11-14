"""Case intake graph skeleton — Trip + Business share nodes; HITL interrupts on outbound."""

from __future__ import annotations

import re
from typing import Any, Literal, TypedDict
from uuid import UUID

from pydantic import ValidationError

from app.core.repeat_memory import needs_regulation_lookup
from app.schemas.agent import AgentAnswer, AgentName, ConfidenceLevel
from app.tools.base import AtomicTool, ToolContext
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
    intent: str
    tool_args: dict[str, Any]
    member_context: dict[str, Any]
    pending_approval_id: str | None
    answer: dict[str, Any]
    errors: list[str]


def _prefers_portuguese(question: str) -> bool:
    q = question.casefold()
    return any(
        marker in q
        for marker in (
            "ç", "ã", "õ", "ção", "quero", "criar", "processo", "viagem", "visto",
            "origem", "destino", "tarefa", "olá", "ola", "obrigad",
            # Common PT chat without accents / short capability asks
            "oque", "o que", "podes", "pode ", "fazer", "por mim", "ajuda", "ajudar",
            "diz-me", "diga-me", "continuar", "emigr", "imigr",
        )
    )


def answer_from_member_context(context: dict[str, Any] | None, question: str) -> str | None:
    """Travel-process reply when the question is not an official-source lookup."""
    pt = _prefers_portuguese(question)
    name = None
    journey = None
    if context:
        raw_name = context.get("display_name")
        name = raw_name if isinstance(raw_name, str) and raw_name.strip() else None
        journey = context.get("journey") if isinstance(context.get("journey"), dict) else None
    who = f", {name}" if name else ""
    has_plan = bool(journey)
    if pt:
        if has_plan:
            return (
                f"Olá{who}. O teu plano no Painel de Viagem já está neste caso — continuo a partir daí. "
                "Ajudo com o processo completo: origem, destino, visto, documentos, tarefas e logística. "
                "Não prometo aprovação de visto. Alterações (tarefas, perfil, reservas) passam pelo cartão de confirmação na conversa. "
                "Por onde queres seguir?"
            )
        return (
            f"Olá{who}. Sou o Panfilo.ai e estou aqui para o teu processo de viagem e emigração completo — "
            "motivação, origem e destino, via/visto, documentos, checklist, tarefas e logística. "
            "Não sou um escritório de advogados e nunca garanto aprovação de visto. "
            "Diz-me de que país partes e para onde queres ir, e avançamos passo a passo (com cartão de confirmação quando houver alteração)."
        )
    if has_plan:
        return (
            f"Hi{who}. Your Travel Dashboard plan is already on this case — I will keep working from it. "
            "I help with the full travel process: origin, destination, visa path, documents, tasks and logistics. "
            "I never promise a visa will be approved. Changes use the confirmation card in the chat. "
            "Where do you want to go next?"
        )
    return (
        f"Hi{who}. I am Panfilo.ai and I am here for your full travel and emigration process — "
        "motivation, origin and destination, visa path, documents, checklist, tasks and logistics. "
        "I am not a law firm and I never guarantee a visa outcome. "
        "Tell me where you are leaving from and where you want to go, and we continue step by step "
        "(with a confirmation card when something should be saved)."
    )


_CONVERSATION_ID = re.compile(r"[A-Za-z0-9:_-]{1,200}")


def stable_conversation_id(case_id: UUID, requested: str | None) -> str:
    """One conversation per case when the caller does not send a safe id."""
    text = (requested or "").strip()
    if _CONVERSATION_ID.fullmatch(text):
        return text
    return f"case:{case_id}"


def thread_id_for(*, tenant_id: UUID, case_id: UUID, conversation_id: str) -> str:
    return f"tenant:{tenant_id}:case:{case_id}:thread:{stable_conversation_id(case_id, conversation_id)}"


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


def law_without_source(question: str) -> str:
    """A law question with no official database still gets an answer."""
    asked = " ".join((question or "").split())[:240]
    understood = f"I understand the question as: {asked}. " if asked else ""
    return (
        understood
        + "This is a general explanation of the question, not a cited law. "
        + "Check the official sources of that country for the current rule."
    )


def _refused_write(agent: AgentName) -> dict[str, Any]:
    return {
        "status": "refused",
        "text": "This action waits for a person. Nothing was sent, paid, booked or filed.",
        "requires_human_review": True,
        "visa_approval_claimed": False,
        "agent": agent.value,
    }


async def run_tool_intent(state: CaseIntakeState, tool: AtomicTool) -> CaseIntakeState:
    """One mandatory tool, for either agent. Writes queue a person; they do not send or pay."""
    agent = AgentName(state.get("agent") or AgentName.TRIP)
    ctx = ToolContext(
        tenant_id=UUID(state["tenant_id"]),
        case_id=UUID(state["case_id"]) if state.get("case_id") else None,
        user_id=UUID(state["user_id"]),
        thread_id=state["thread_id"],
        agent_name=agent.value,
    )
    args = dict(state.get("tool_args") or {})
    result = await tool.run(ctx, args)
    if tool.requires_human_approval and result.ok and not (result.requires_approval and result.approval_id):
        state["answer"] = _refused_write(agent)
        state["errors"] = ["approval_missing"]
        return state
    if result.requires_approval and result.approval_id:
        state["pending_approval_id"] = str(result.approval_id)
    data = dict(result.data or {})
    data["visa_approval_claimed"] = False
    data["agent"] = agent.value
    data["requires_human_review"] = bool(result.requires_approval and result.approval_id)
    if tool.name == "create_case" and result.requires_approval and result.approval_id:
        data["text"] = (
            "Vou abrir o teu processo de viagem neste caso. "
            "Confirma no cartão da conversa para o rascunho ficar guardado — "
            "depois seguimos com origem, destino, visto, documentos e tarefas. "
            "Nunca garanto aprovação de visto."
        )
        data["confidence"] = ConfidenceLevel.LOW.value
    state["answer"] = data
    state["errors"] = list(state.get("errors") or [])
    return state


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
        supplied = dict(state.get("tool_args") or {})
        seeded = state.get("answer") if isinstance(state.get("answer"), dict) else {}
        result = await extract_document.run(
            ctx,
            {
                "document_id": supplied.get("document_id") or seeded.get("document_id"),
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
        if (request_document.requires_human_approval and result.ok and not (result.requires_approval and result.approval_id)):
            state["answer"] = _refused_write(agent)
            state["errors"] = ["approval_missing"]
            return state
        if result.requires_approval and result.approval_id:
            state["pending_approval_id"] = str(result.approval_id)
        state["answer"] = result.data
        state["errors"] = errors
        return state

    jurisdiction = state.get("jurisdiction") or ""
    if not needs_regulation_lookup(state.get("user_message") or ""):
        context = state.get("member_context") if isinstance(state.get("member_context"), dict) else None
        text = answer_from_member_context(context, state.get("user_message") or "")
        state["answer"] = {
            "text": text,
            "citations": [],
            "confidence": ConfidenceLevel.LOW.value,
            "jurisdiction": jurisdiction or None,
            "requires_human_review": False,
            "visa_approval_claimed": False,
            "from_member_context": bool(context),
        }
        state["errors"] = errors
        return state
    search = await search_regulations.run(
        ctx,
        {
            "jurisdiction": jurisdiction,
            "visa_category": state.get("visa_category"),
            "query": state.get("user_message") or "",
        },
    )
    citations = search.data.get("citations") or []
    unknown = search.data.get("status") in {"unknown_source", "insufficient_citation"} or bool(
        search.data.get("requires_human_review")
    )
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
        elif esc.ok:
            errors.append("approval_missing")
    if unknown:
        text = law_without_source(state.get("user_message") or "")
        if "approval_missing" in errors:
            text += " A person was not queued. Nothing was sent."
    else:
        text = (
            "Here is what active official sources support for this question. "
            "This is not legal advice and does not predict visa outcomes."
        )
    raw_answer = {
        "text": text,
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
