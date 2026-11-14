"""FastAPI entrypoint for the Panfilo AI Runtime."""

from __future__ import annotations

import hmac
import re
import time
import asyncio
import json
from contextlib import asynccontextmanager
from typing import Any, Awaitable, Callable, Literal
from uuid import UUID

from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app import __version__
from app.adapters.document_extract import AssistedDocumentExtractAdapter
from app.adapters.pgvector_regulations import EmptyRegulationSearch, PgvectorRegulationSearch
from app.adapters.supabase_approvals import InMemoryApprovalAdapter, SupabaseApprovalAdapter
from app.adapters.supabase_audit import InMemoryAuditAdapter, SupabaseAuditAdapter
from app.adapters.edge_member_tools import EdgeMemberToolsAdapter
from app.adapters.supabase_cases import InMemoryCaseAdapter, SupabaseCaseAdapter
from app.tools.travel import SearchFlightsTool, SearchHotelsTool
from app.core.config import get_settings
from app.core.logging import configure_logging, redact_payload
from app.core.otel import configure_otel, gen_ai_attrs, start_span
from app.core.redis_stream import CONNECTED_SESSIONS_TARGET, publish_thread_event, publish_token_pieces
from app.core.repeat_memory import is_simple_question, recall_shared, remember_shared
from app.core.simple_model import plain_simple_answer, stream_simple_answer
from app.core.turn_once import fail_turn, finish_turn, start_turn
from app.graphs.case_intake import (
    CaseIntakeState,
    run_intake_turn,
    run_tool_intent,
    stable_conversation_id,
    thread_id_for,
)
from app.graphs.runtime import graph_backend_label, graph_checkpointer_error, try_compile_case_intake_graph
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
from app.tools.base import AtomicTool
from app.tools.edge_reads import business_edge_read_tools, social_edge_read_tools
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
    dict[str, AtomicTool],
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
        member_tools = EdgeMemberToolsAdapter(
            tools_url=settings.edge_tools_url,
            shared_secret=settings.ai_runtime_shared_secret,
        )
    else:
        search_port = EmptyRegulationSearch()
        approvals = InMemoryApprovalAdapter()
        audit = InMemoryAuditAdapter()
        ocr = StubOcrAdapter()
        cases = InMemoryCaseAdapter()
        member_tools = EdgeMemberToolsAdapter(tools_url="", shared_secret="")

    search = SearchRegulationsTool(search_port)
    extract = ExtractDocumentTool(ocr)
    request_doc = RequestDocumentTool(approvals)
    escalate = EscalateToHumanTool(approvals)
    get_case = GetCaseTool(cases, member_tools)
    check_deadlines = CheckDeadlinesTool(cases)
    create_case = CreateCaseTool(approvals)
    validate_document = ValidateDocumentTool(cases)
    generate_form_draft = GenerateFormDraftTool(approvals)
    send_client_message = SendClientMessageTool(approvals)
    create_booking_draft = CreateBookingDraftTool(approvals)
    create_invoice = CreateInvoiceTool(approvals)
    request_payment = RequestPaymentTool(approvals)
    create_calendar_event = CreateCalendarEventTool(approvals)
    search_flights = SearchFlightsTool(member_tools)
    search_hotels = SearchHotelsTool(member_tools)

    catalog: dict[str, AtomicTool] = {
        "search_regulations": search,
        "extract_document": extract,
        "request_document": request_doc,
        "escalate_to_human": escalate,
        "get_case": get_case,
        "check_deadlines": check_deadlines,
        "create_case": create_case,
        "validate_document": validate_document,
        "generate_form_draft": generate_form_draft,
        "send_client_message": send_client_message,
        "create_booking_draft": create_booking_draft,
        "create_invoice": create_invoice,
        "request_payment": request_payment,
        "create_calendar_event": create_calendar_event,
        "search_flights": search_flights,
        "search_hotels": search_hotels,
        **social_edge_read_tools(member_tools),
        **business_edge_read_tools(member_tools),
        **stub_tools_for_pending(),
    }
    return catalog, audit


_TOOL_CATALOG, _audit = _build_tools()
_search = _TOOL_CATALOG["search_regulations"]
_extract = _TOOL_CATALOG["extract_document"]
_request_doc = _TOOL_CATALOG["request_document"]
_escalate = _TOOL_CATALOG["escalate_to_human"]
_compiled_graph = None
_graph_ready = False
_graph_lock = asyncio.Lock()
_graph_retry_after = 0.0
_graph_opening = False
# A refused database is retried later. It is not opened again on every conversation.
GRAPH_COMPILE_RETRY_SECONDS = 10.0


async def _ensure_graph() -> None:
    """Compile once per process. A turn does not wait while another opens the pool."""
    global _compiled_graph, _graph_ready, _graph_retry_after, _graph_opening
    if _graph_ready or time.monotonic() < _graph_retry_after or _graph_opening:
        return
    _graph_opening = True
    try:
        async with _graph_lock:
            if _graph_ready or time.monotonic() < _graph_retry_after:
                return
            _compiled_graph = await try_compile_case_intake_graph(
                search_regulations=_search,
                extract_document=_extract,
                request_document=_request_doc,
                escalate_to_human=_escalate,
                extra_tools=_TOOL_CATALOG,
            )
            if _compiled_graph is not None or not get_settings().database_url:
                _graph_ready = True
                return
            # Keep retrying a refused database; do not stick on unavailable forever.
            _graph_retry_after = time.monotonic() + GRAPH_COMPILE_RETRY_SECONDS
    finally:
        _graph_opening = False


async def _intake_via_graph_or_direct(
    *,
    state: CaseIntakeState,
    intent: str,
) -> CaseIntakeState:
    global _compiled_graph, _graph_ready
    await _ensure_graph()
    named = _TOOL_CATALOG.get(intent)
    if named is not None and intent not in {"answer", "extract", "request_doc"}:
        if _compiled_graph is not None:
            out = await _compiled_graph.ainvoke(
                {**state, "intent": intent},
                config={"configurable": {"thread_id": state["thread_id"]}},
            )
            return out  # type: ignore[return-value]
        return await run_tool_intent({**state, "intent": intent}, named)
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


_MANDATORY_NAMES = frozenset(tool.name for tool in MANDATORY_TOOLS)


def _resolve_intent(raw: str, message: str) -> str:
    if raw in _MANDATORY_NAMES:
        return raw
    if raw in {"answer", "extract", "request_doc"} and raw != "answer":
        return raw
    if _REQUEST_DOC_RE.search(message or ""):
        return "request_doc"
    return "answer"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Open the shared checkpoint pool once at boot when DATABASE_URL is set —
    # do not wait for the first chat turn (and do not fall back to MemorySaver).
    await _ensure_graph()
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
    graph_error: str | None = None
    connected_sessions_target: int
    lanes: list[str]
    db_probe: dict[str, Any] | None = None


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
    tool_args: dict[str, Any] = Field(default_factory=dict)
    member_context: dict[str, Any] = Field(default_factory=dict)


def _require_internal_auth(authorization: str | None) -> None:
    secret = get_settings().ai_runtime_shared_secret
    token = ""
    if authorization and authorization.startswith("Bearer "):
        token = authorization.removeprefix("Bearer ").strip()
    if not secret or not hmac.compare_digest(token, secret):
        raise HTTPException(status_code=401, detail="unauthorized")



async def _db_probe() -> dict[str, Any]:
    """Redacted connectivity probe for /healthz when the checkpointer is down."""
    import asyncio
    import socket
    from urllib.parse import urlparse

    settings = get_settings()
    raw = (settings.database_url or "").strip()
    if not raw:
        return {"ok": False, "stage": "missing_url"}
    normalized = raw
    for prefix in ("postgresql+asyncpg://", "postgresql+psycopg://", "postgres://"):
        if normalized.startswith(prefix):
            normalized = "postgresql://" + normalized[len(prefix) :]
            break
    try:
        parsed = urlparse(normalized)
    except Exception as exc:
        return {"ok": False, "stage": "parse", "error": f"{type(exc).__name__}"}
    host = parsed.hostname or ""
    port = parsed.port or 5432
    out: dict[str, Any] = {
        "ok": False,
        "host_kind": (
            "supabase_pooler"
            if "pooler.supabase" in host
            else "supabase_direct"
            if "supabase.co" in host
            else "other"
        ),
        "port": port,
        "sslmode": ("sslmode=" in normalized.lower()),
    }
    try:
        infos = await asyncio.get_running_loop().getaddrinfo(host, port, type=socket.SOCK_STREAM)
        out["dns"] = sorted({f"{i[0].name}:{i[4][0]}" for i in infos})[:6]
    except Exception as exc:
        out["dns_error"] = f"{type(exc).__name__}: {str(exc)[:120]}"
        return out

    def _tcp() -> str:
        with socket.create_connection((host, port), timeout=5):
            return "ok"

    try:
        await asyncio.get_running_loop().run_in_executor(None, _tcp)
        out["tcp"] = "ok"
    except Exception as exc:
        out["tcp"] = f"{type(exc).__name__}: {str(exc)[:160]}"
        return out

    try:
        import psycopg
        from app.graphs.runtime import psycopg_conninfo

        conninfo = psycopg_conninfo(raw)

        def _pg() -> None:
            with psycopg.connect(conninfo, connect_timeout=8) as conn:
                conn.execute("select 1")

        await asyncio.get_running_loop().run_in_executor(None, _pg)
        out["ok"] = True
        out["psycopg"] = "ok"
    except Exception as exc:
        out["psycopg"] = f"{type(exc).__name__}: {str(exc)[:180]}"
    return out


@app.get("/healthz", response_model=HealthResponse)
async def healthz() -> HealthResponse:
    settings = get_settings()
    configured = bool(settings.supabase_url and settings.supabase_service_role_key)
    # Nudge a refused checkpointer open again so /healthz recovers without a chat turn.
    if settings.database_url and graph_backend_label() != "langgraph_postgres":
        await _ensure_graph()
    label = graph_backend_label()
    probe = None
    if settings.database_url and label != "langgraph_postgres":
        probe = await _db_probe()
    return HealthResponse(
        status="ok",
        version=__version__,
        service="immitrip-ai",
        approvals="supabase" if configured else "memory",
        regulations="pgvector_rest" if configured else "empty",
        graph=label,
        graph_error=graph_checkpointer_error(),
        connected_sessions_target=CONNECTED_SESSIONS_TARGET,
        lanes=["chat", "documents"],
        db_probe=probe,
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
    return await _run_intake(body, authorization)


async def _run_intake(
    body: IntakeRequest,
    authorization: str | None = None,
    on_token: Callable[[str, int], Awaitable[None]] | None = None,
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
        "tool_args": body.tool_args,
        "member_context": body.member_context if isinstance(body.member_context, dict) else {},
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
        if not doc_id:
            raw_tool_id = body.tool_args.get("document_id")
            if raw_tool_id:
                doc_id = str(raw_tool_id)
        state["answer"] = {"document_id": doc_id}

    await publish_thread_event(tid, {"type": "started", "intent": intent})
    started = time.perf_counter()
    remembered = await recall_shared(tid, body.user_message, intent)
    spoken: dict[str, Any] | None = None
    if remembered is None and is_simple_question(body.user_message, intent):
        spoken = await stream_simple_answer(
            body.user_message,
            agent=body.agent.value,
            thread_id=tid,
            on_token=on_token,
        )
        if spoken is None:
            spoken = await plain_simple_answer(body.agent.value, on_token)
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
        if remembered is not None:
            result = {**state, "answer": remembered, "errors": []}
        elif spoken is not None:
            result = {**state, "answer": spoken, "errors": []}
        else:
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

    if remembered is None:
        await remember_shared(tid, body.user_message, intent, answer, requires_human_review=requires_review)
    answer_text = answer.get("text") if isinstance(answer.get("text"), str) else ""
    already = spoken.get("stream_tokens") if spoken is not None else None
    streamed = isinstance(already, list)
    # Tokens already sent via on_token (NDJSON) must not be re-published to Redis as
    # the full answer — the consumer would SSE-duplicate the same text.
    if streamed:
        pieces = [piece for piece in already if isinstance(piece, str) and piece]
    else:
        pieces = await publish_token_pieces(tid, answer_text[:2000])
        if on_token is not None:
            for index, piece in enumerate(pieces):
                if isinstance(piece, str) and piece:
                    await on_token(piece, index)
    await publish_thread_event(tid, {
        "type": "agent_response",
        "requires_human_review": requires_review,
        "confidence": answer.get("confidence"),
        "text": answer_text[:2000],
    })
    result["stream_tokens"] = pieces
    settings = get_settings()
    return redact_payload(result, capture_content=settings.pii_capture_enabled)


@app.post("/v1/queue/ai-chat-realtime")
async def consume_chat_event(
    event: QueueEventEnvelope,
    authorization: str | None = Header(default=None),
) -> StreamingResponse:
    """Queue consumer entry. Each token line is sent before the final result line."""
    _require_internal_auth(authorization)
    message = str(event.payload.get("message") or "").strip()
    if not message:
        raise HTTPException(status_code=400, detail="payload.message required")
    if event.case_id is None:
        raise HTTPException(status_code=400, detail="case_id required")
    case_id = event.case_id
    requested = event.payload.get("conversation_id")

    body = IntakeRequest(
        tenant_id=str(event.tenant_id),
        case_id=str(case_id),
        user_id=str(event.user_id),
        conversation_id=stable_conversation_id(case_id, requested if isinstance(requested, str) else None),
        agent=event.agent,
        user_message=message,
        jurisdiction=event.payload.get("jurisdiction"),
        visa_category=event.payload.get("visa_category"),
        intent=str(event.payload.get("intent") or "answer"),
        document_id=str(event.payload["document_id"]) if event.payload.get("document_id") else None,
        r2_key=str(event.payload["r2_key"]) if event.payload.get("r2_key") else None,
        tool_args=event.payload.get("tool_args") if isinstance(event.payload.get("tool_args"), dict) else {},
        member_context=(
            event.payload.get("member_context")
            if isinstance(event.payload.get("member_context"), dict)
            else {}
        ),
    )
    turn_key = event.idempotency_key.strip()
    role, handle = await start_turn(turn_key) if turn_key else ("run", None)
    if role in {"busy", "wait"}:
        raise HTTPException(status_code=429, detail="turn_in_progress")
    if role == "replay" and isinstance(handle, dict):
        line = json.dumps({"type": "result", "payload": handle}, separators=(",", ":")) + "\n"

        async def replay():
            yield line

        return StreamingResponse(replay(), media_type="application/x-ndjson")

    events: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue()

    async def on_token(text: str, index: int) -> None:
        await events.put({"type": "token", "text": text, "index": index})

    async def produce() -> None:
        try:
            result = await _run_intake(body, authorization, on_token=on_token)
            payload = dict(result)
            payload.pop("stream_tokens", None)
            if turn_key:
                await finish_turn(turn_key, payload)
            await events.put({"type": "result", "payload": payload})
        except HTTPException as exc:
            if turn_key:
                await fail_turn(turn_key)
            await events.put({
                "type": "error",
                "retryable": exc.status_code == 429 or exc.status_code >= 500,
            })
        except asyncio.CancelledError:
            if turn_key:
                await fail_turn(turn_key)
            raise
        except Exception:
            if turn_key:
                await fail_turn(turn_key)
            await events.put({"type": "error", "retryable": True})
        finally:
            await events.put(None)

    task = asyncio.create_task(produce())

    async def lines():
        try:
            while True:
                item = await events.get()
                if item is None:
                    break
                yield json.dumps(item, separators=(",", ":")) + "\n"
        finally:
            if not task.done():
                task.cancel()

    return StreamingResponse(lines(), media_type="application/x-ndjson")
