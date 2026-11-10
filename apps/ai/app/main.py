"""FastAPI entrypoint for the Panfilo AI Runtime."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from app import __version__
from app.adapters.pgvector_regulations import EmptyRegulationSearch, PgvectorRegulationSearch
from app.adapters.supabase_approvals import InMemoryApprovalAdapter, SupabaseApprovalAdapter
from app.core.config import get_settings
from app.core.logging import configure_logging, redact_payload
from app.graphs.case_intake import CaseIntakeState, run_intake_turn, thread_id_for
from app.schemas.agent import AgentName, QueueEventEnvelope
from app.tools.documents import ExtractDocumentTool, RequestDocumentTool, StubOcrAdapter
from app.tools.regulations import SearchRegulationsTool

configure_logging()


def _build_tools() -> tuple[SearchRegulationsTool, ExtractDocumentTool, RequestDocumentTool]:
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
    else:
        search_port = EmptyRegulationSearch()
        approvals = InMemoryApprovalAdapter()
    return (
        SearchRegulationsTool(search_port),
        ExtractDocumentTool(StubOcrAdapter()),
        RequestDocumentTool(approvals),
    )


_search, _extract, _request_doc = _build_tools()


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
    )


@app.post("/v1/agents/intake")
async def intake(
    body: IntakeRequest,
    authorization: str | None = Header(default=None),
) -> dict:
    _require_internal_auth(authorization)
    from uuid import UUID

    tid = thread_id_for(
        tenant_id=UUID(body.tenant_id),
        case_id=UUID(body.case_id),
        conversation_id=body.conversation_id,
    )
    state: CaseIntakeState = {
        "tenant_id": body.tenant_id,
        "case_id": body.case_id,
        "user_id": body.user_id,
        "thread_id": tid,
        "agent": body.agent.value,
        "user_message": body.user_message,
        "jurisdiction": body.jurisdiction,
        "visa_category": body.visa_category,
    }
    intent = body.intent if body.intent in {"answer", "extract", "request_doc"} else "answer"
    result = await run_intake_turn(
        state=state,
        search_regulations=_search,
        extract_document=_extract,
        request_document=_request_doc,
        intent=intent,  # type: ignore[arg-type]
    )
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
    )
    return await intake(body, authorization=authorization)
