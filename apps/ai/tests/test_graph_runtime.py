import pytest

from app.adapters.pgvector_regulations import EmptyRegulationSearch
from app.adapters.supabase_approvals import InMemoryApprovalAdapter
from app.graphs.runtime import graph_backend_label, try_compile_case_intake_graph
from app.tools.documents import ExtractDocumentTool, RequestDocumentTool, StubOcrAdapter
from app.tools.escalate import EscalateToHumanTool
from app.tools.regulations import SearchRegulationsTool


def test_graph_backend_label_defaults_to_memory(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("DATABASE_URL", raising=False)
    from app.core.config import get_settings

    get_settings.cache_clear()
    assert graph_backend_label() == "langgraph_memory"
    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_compile_graph_with_memory_saver() -> None:
    approvals = InMemoryApprovalAdapter()
    graph = await try_compile_case_intake_graph(
        search_regulations=SearchRegulationsTool(EmptyRegulationSearch()),
        extract_document=ExtractDocumentTool(StubOcrAdapter()),
        request_document=RequestDocumentTool(approvals),
        escalate_to_human=EscalateToHumanTool(approvals),
    )
    assert graph is not None
    from uuid import uuid4

    out = await graph.ainvoke(
        {
            "tenant_id": str(uuid4()),
            "case_id": str(uuid4()),
            "user_id": str(uuid4()),
            "thread_id": "t-memory",
            "agent": "trip_agent",
            "user_message": "What do I need?",
            "jurisdiction": "PT",
            "intent": "answer",
        },
        config={"configurable": {"thread_id": "t-memory"}},
    )
    assert out["answer"]["visa_approval_claimed"] is False
    assert out.get("pending_approval_id")
