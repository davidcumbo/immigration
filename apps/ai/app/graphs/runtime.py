"""LangGraph compile for case intake.

Uses AsyncPostgresSaver when DATABASE_URL is set; otherwise MemorySaver so the
graph path stays active without opening a Postgres connection per request.
"""

from __future__ import annotations

from typing import Any, Literal

from app.graphs.case_intake import CaseIntakeState, run_intake_turn
from app.tools.documents import ExtractDocumentTool, RequestDocumentTool
from app.tools.escalate import EscalateToHumanTool
from app.tools.regulations import SearchRegulationsTool


async def try_compile_case_intake_graph(
    *,
    search_regulations: SearchRegulationsTool,
    extract_document: ExtractDocumentTool,
    request_document: RequestDocumentTool,
    escalate_to_human: EscalateToHumanTool | None = None,
) -> Any | None:
    try:
        from langgraph.graph import END, StateGraph  # type: ignore
    except ImportError:
        return None

    checkpointer: Any
    try:
        from app.core.config import get_settings

        settings = get_settings()
        if settings.database_url:
            from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver  # type: ignore

            checkpointer = AsyncPostgresSaver.from_conn_string(settings.database_url)
            await checkpointer.setup()
        else:
            from langgraph.checkpoint.memory import MemorySaver  # type: ignore

            checkpointer = MemorySaver()
    except Exception:
        try:
            from langgraph.checkpoint.memory import MemorySaver  # type: ignore

            checkpointer = MemorySaver()
        except ImportError:
            return None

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
            escalate_to_human=escalate_to_human,
            intent=intent,
        )

    graph.add_node("intake", intake_node)
    graph.set_entry_point("intake")
    graph.add_edge("intake", END)
    return graph.compile(checkpointer=checkpointer)


def graph_backend_label() -> str:
    from app.core.config import get_settings

    settings = get_settings()
    if settings.database_url:
        return "langgraph_postgres"
    return "langgraph_memory"
