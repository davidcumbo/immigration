"""Optional LangGraph compile with AsyncPostgresSaver.

Falls back to None when the langgraph extra is not installed or DATABASE_URL is
unset — callers use run_intake_turn directly.
"""

from __future__ import annotations

from typing import Any, Literal

from app.graphs.case_intake import CaseIntakeState, run_intake_turn
from app.tools.documents import ExtractDocumentTool, RequestDocumentTool
from app.tools.regulations import SearchRegulationsTool


async def try_compile_case_intake_graph(
    *,
    search_regulations: SearchRegulationsTool,
    extract_document: ExtractDocumentTool,
    request_document: RequestDocumentTool,
) -> Any | None:
    try:
        from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver  # type: ignore
        from langgraph.graph import END, StateGraph  # type: ignore
    except ImportError:
        return None

    from app.core.config import get_settings

    settings = get_settings()
    if not settings.database_url:
        return None

    checkpointer = AsyncPostgresSaver.from_conn_string(settings.database_url)
    await checkpointer.setup()

    graph: Any = StateGraph(CaseIntakeState)

    async def intake_node(state: CaseIntakeState) -> CaseIntakeState:
        intent_raw = str(state.get("intent") or "answer")
        intent: Literal["answer", "extract", "request_doc"] = (
            intent_raw if intent_raw in {"answer", "extract", "request_doc"} else "answer"
        )
        return await run_intake_turn(
            state=state,
            search_regulations=search_regulations,
            extract_document=extract_document,
            request_document=request_document,
            intent=intent,
        )

    graph.add_node("intake", intake_node)
    graph.set_entry_point("intake")
    graph.add_edge("intake", END)
    return graph.compile(checkpointer=checkpointer)
