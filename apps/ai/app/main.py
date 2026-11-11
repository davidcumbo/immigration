"""FastAPI entrypoint for the Panfilo AI Runtime."""

from __future__ import annotations

import re
import time
from contextlib import asynccontextmanager
from typing import Any, Literal
from uuid import UUID

from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from app import __version__
from app.adapters.document_extract import AssistedDocumentExtractAdapter
from app.adapters.pgvector_regulations import EmptyRegulationSearch, PgvectorRegulationSearch
from app.adapters.supabase_approvals import InMemoryApprovalAdapter, SupabaseApprovalAdapter
from app.adapters.supabase_audit import InMemoryAuditAdapter, SupabaseAuditAdapter
from app.adapters.supabase_cases import InMemoryCaseAdapter, SupabaseCaseAdapter
from app.core.config import get_settings
from app.core.logging import configure_logging, redact_payload
from app.core.otel import configure_otel, gen_ai_attrs, start_span
from app.graphs.case_intake import CaseIntakeState, run_intake_turn, thread_id_for
from app.graphs.runtime import graph_backend_label, try_compile_case_intake_graph
from app.schemas.agent import AgentName, QueueEventEnvelope
from app.tools.cases import CheckDeadlinesTool, CreateCaseTool, GetCaseTool
from app.tools.documents import ExtractDocumentTool, RequestDocumentTool, StubOcrAdapter
from app.tools.escalate import EscalateToHumanTool
from app.tools.hitl_drafts import (
    CreateBookingDraftTool,
    CreateCalendarEventTool,
    CreateInvoiceTool,
    GenerateFormDraftTool,
    RequestPaymentTool,
    SendClientMessageTool,
)
from app.tools.registry import MANDATORY_TOOLS, stub_tools_for_pending
from app.tools.regulations import SearchRegulationsTool
from app.tools.validate_document import ValidateDocumentTool

configure_logging()
configure_otel()

_REQUEST_DOC_RE = re.compile(
    r"(?:"
    r"\b(?:request|ask|need|upload|send|preciso|enviar|pedir|solicitar)\b.{0,40}"
    r"\b(?:document|passport|doc|documento|passaporte)\b|"
    r"\b(?:document|passport|documento|passaporte)\b.{0,40}"
    r"\b(?:request|ask|need|upload|send|preciso|enviar|pedir|solicitar)\b"
    r")",
    re.IGNORECASE | re.DOTALL,
)


def _build_tools() -> tuple[
    SearchRegulationsTool,
    ExtractDocumentTool,
    RequestDocumentTool,
    EscalateToHumanTool,
    GetCaseTool,
    CheckDeadlinesTool,
    CreateCaseTool,
    ValidateDocumentTool,
    SupabaseAuditAdapter | InMemoryAuditAdapter,
]:
    settings = get_settings()
    if settings.supabase_url and settings.supabase_service_role_key:
        search_port = PgvectorRegulationSearch(
            base_url=settings.supabase_url,
            service_role_key=settings.supabase_service_role_key,
        )
        approvals = SupabaseApprovalAdapter(
            base_url=settings.supabase_url,
            service_role_key=settings.supabase_service_role_key,
        )
        audit = SupabaseAuditAdapter(
            base_url=settings.supabase_url,
            service_role_key=settings.supabase_service_role_key,
        )
        ocr = AssistedDocumentExtractAdapter(
            supabase_url=settings.supabase_url,
            service_role_key=settings.supabase_service_role_key,
            document_bytes_base_url=settings.document_bytes_base_url,
            shared_secret=settings.ai_runtime_shared_secret,
        )
        cases = SupabaseCaseAdapter(
            base_url=settings.supabase_url,
            service_role_key=settings.supabase_service_role_key,
        )
    else:
        search_port = EmptyRegulationSearch()
        approvals = InMemoryApprovalAdapter()
        audit = InMemoryAuditAdapter()
        ocr = StubOcrAdapter()
        cases = InMemoryCaseAdapter()
    return (
        SearchRegulationsTool(search_port),
        ExtractDocumentTool(ocr),
        RequestDocumentTool(approvals),
        EscalateToHumanTool(approvals),
        GetCaseTool(cases),
        CheckDeadlinesTool(cases),
        CreateCaseTool(approvals),
        ValidateDocumentTool(cases),
        GenerateFormDraftTool(approvals),
        SendClientMessageTool(approvals),
        CreateBookingDraftTool(approvals),
        CreateInvoiceTool(approvals),
        RequestPaymentTool(approvals),
        CreateCalendarEventTool(approvals),
        audit,
    )


(
    _search,
    _extract,
    _request_doc,
    _escalate,
    _get_case,
    _check_deadlines,
    _create_case,
    _validate_document,
    _generate_form_draft,
    _send_client_message,
    _create_booking_draft,
    _create_invoice,
    _request_payment,
    _create_calendar_event,
    _audit,
) = _build_tools()
_pending_stubs = stub_tools_for_pending()
_compiled_graph = None
_graph_ready = False


async def _intake_via_graph_or_direct(
    *,
    state: CaseIntakeState,
    intent: Literal["answer", "extract", "request_doc"],
) -> CaseIntakeState:
    global _compiled_graph, _graph_ready
    if not _graph_ready:
        _compiled_graph = await try_compile_case_intake_graph(
            search_regulations=_search,
            extract_document=_extract,
            request_document=_request_doc,
            escalate_to_human=_escalate,
        )
        _graph_ready = True
    if _compiled_graph is not None:
        # LangGraph path — same tool nodes; checkpointer keyed by thread_id.
        out = await _compiled_graph.ainvoke(
            {**state, "intent": intent},
            config={"configurable": {"thread_id": state["thread_id"]}},
        )
        return out  # type: ignore[return-value]
    return await run_intake_turn(
        state=state,
        search_regulations=_search,
        extract_document=_extract,
        request_document=_request_doc,
        escalate_to_human=_escalate,
        intent=intent,
    )


def _resolve_intent(raw: str, message: str) -> Literal["answer", "extract", "request_doc"]:
    if raw in {"answer", "extract", "request_doc"}:
        if raw != "answer":
            return raw  # type: ignore[return-value]
    if _REQUEST_DOC_RE.search(message or ""):
        return "request_doc"
    return "answer"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    yield


app = FastAPI(
    title="ImmiTrip Panfilo AI Runtime",
    version=__version__,
    lifespan=lifespan,
)


class HealthResponse(BaseModel):
    status: str
    version: str
    service: str
    approvals: str
    regulations: str
    graph: str


class IntakeRequest(BaseModel):
    tenant_id: str
    case_id: str
    user_id: str
    conversation_id: str
    agent: AgentName = AgentName.TRIP
    user_message: str = Field(min_length=1, max_length=8000)
    jurisdiction: str | None = None
    visa_category: str | None = None
    intent: str = "answer"
    document_id: str | None = None
    r2_key: str | None = None


def _require_internal_auth(authorization: str | None) -> None:
    settings = get_settings()
    if not settings.ai_runtime_shared_secret:
        return
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="unauthorized")
    token = authorization.removeprefix("Bearer ").strip()
    if token != settings.ai_runtime_shared_secret:
        raise HTTPException(status_code=401, detail="unauthorized")


@app.get("/healthz", response_model=HealthResponse)
async def healthz() -> HealthResponse:
    settings = get_settings()
    configured = bool(settings.supabase_url and settings.supabase_service_role_key)
    return HealthResponse(
        status="ok",
        version=__version__,
        service="immitrip-ai",
        approvals="supabase" if configured else "memory",
        regulations="pgvector_rest" if configured else "empty",
        graph=graph_backend_label(),
    )


@app.get("/v1/tools")
async def list_tools(authorization: str | None = Header(default=None)) -> dict:
    """Catalogue of mandatory tools — implemented vs fail-closed stubs."""
    _require_internal_auth(authorization)
    return {
        "tools": [
            {
                "name": t.name,
                "risk": t.risk.value,
                "status": t.status,
                "description": t.description,
            }
            for t in MANDATORY_TOOLS
        ]
    }


@app.post("/v1/agents/intake")
async def intake(
    body: IntakeRequest,
    authorization: str | None = Header(default=None),
) -> dict:
    _require_internal_auth(authorization)

    tid = thread_id_for(
        tenant_id=UUID(body.tenant_id),
        case_id=UUID(body.case_id),
        conversation_id=body.conversation_id,
    )
    intent = _resolve_intent(body.intent, body.user_message)
    state: CaseIntakeState = {
        "tenant_id": body.tenant_id,
        "case_id": body.case_id,
        "user_id": body.user_id,
        "thread_id": tid,
        "agent": body.agent.value,
        "user_message": body.user_message,
        "jurisdiction": body.jurisdiction,
        "visa_category": body.visa_category,
        "intent": intent,
    }
    if intent == "request_doc":
        # Seed tool args from the member message without storing the raw text in audit.
        state["answer"] = {
            "document_type": "supporting_document",
            "reason": "member_requested_document",
            "channel": "in_app",
        }
    elif intent == "extract":
        doc_id = body.document_id
        if not doc_id and body.conversation_id.startswith("extract:"):
            doc_id = body.conversation_id.removeprefix("extract:")
        state["answer"] = {
            "document_id": doc_id,
            "r2_key": body.r2_key,
        }

    started = time.perf_counter()
    with start_span(
        "panfilo.intake",
        gen_ai_attrs(
            tenant_id=body.tenant_id,
            case_id=body.case_id,
            user_id=body.user_id,
            thread_id=tid,
            agent_name=body.agent.value,
            operation=intent,
        ),
    ):
        result = await _intake_via_graph_or_direct(state=state, intent=intent)
    latency_ms = int((time.perf_counter() - started) * 1000)
    answer: dict[str, Any] = result.get("answer") or {}
    requires_review = bool(answer.get("requires_human_review") or result.get("pending_approval_id"))
    schema_ok = "refusal_reason" not in answer or answer.get("refusal_reason") is None
    try:
        await _audit.record_run(
            tenant_id=UUID(body.tenant_id),
            case_id=UUID(body.case_id),
            user_id=UUID(body.user_id),
            thread_id=tid,
            agent_name=body.agent.value,
            status="ok" if not result.get("errors") else "error",
            latency_ms=latency_ms,
            schema_validation_ok=schema_ok,
            requires_human_review=requires_review,
        )
        await _audit.record_audit(
            tenant_id=UUID(body.tenant_id),
            case_id=UUID(body.case_id),
            actor_user_id=UUID(body.user_id),
            agent_name=body.agent.value,
            tool_name=intent,
            input_summary={
                "intent": intent,
                "message_chars": len(body.user_message or ""),
                "jurisdiction": body.jurisdiction,
                "visa_category": body.visa_category,
            },
            output_summary={
                "pending_approval_id": result.get("pending_approval_id"),
                "requires_human_review": requires_review,
                "confidence": answer.get("confidence"),
                "citation_count": len(answer.get("citations") or []),
                "errors": result.get("errors") or [],
            },
            approval_id=(
                UUID(str(result["pending_approval_id"]))
                if result.get("pending_approval_id")
                else None
            ),
            result="completed",
            trace_id=tid,
        )
    except Exception:
        # Audit failure must not drop a successful intake response.
        pass

    settings = get_settings()
    return redact_payload(result, capture_content=settings.pii_capture_enabled)


@app.post("/v1/queue/ai-chat-realtime")
async def consume_chat_event(
    event: QueueEventEnvelope,
    authorization: str | None = Header(default=None),
) -> dict:
    """Queue consumer entry — Cloudflare Queue → HTTP into this worker."""
    _require_internal_auth(authorization)
    message = str(event.payload.get("message") or "").strip()
    if not message:
        raise HTTPException(status_code=400, detail="payload.message required")
    if event.case_id is None:
        raise HTTPException(status_code=400, detail="case_id required")

    body = IntakeRequest(
        tenant_id=str(event.tenant_id),
        case_id=str(event.case_id),
        user_id=str(event.user_id),
        conversation_id=str(event.payload.get("conversation_id") or event.event_id),
        agent=event.agent,
        user_message=message,
        jurisdiction=event.payload.get("jurisdiction"),
        visa_category=event.payload.get("visa_category"),
        intent=str(event.payload.get("intent") or "answer"),
        document_id=str(event.payload["document_id"]) if event.payload.get("document_id") else None,
        r2_key=str(event.payload["r2_key"]) if event.payload.get("r2_key") else None,
    )
    return await intake(body, authorization=authorization)
