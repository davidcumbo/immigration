"""Optional LangGraph compile with AsyncPostgresSaver.

Falls back to None when the langgraph extra is not installed — callers use
run_intake_turn directly.
"""

from __future__ import annotations

from typing import Any


async def try_compile_case_intake_graph() -> Any | None:
    try:
        from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver  # type: ignore
        from langgraph.graph import END, StateGraph  # type: ignore
    except ImportError:
        return None

    from app.core.config import get_settings
    from app.graphs.case_intake import CaseIntakeState

    settings = get_settings()
    if not settings.database_url:
        return None

    checkpointer = AsyncPostgresSaver.from_conn_string(settings.database_url)
    await checkpointer.setup()

    graph: Any = StateGraph(CaseIntakeState)

    async def passthrough(state: CaseIntakeState) -> CaseIntakeState:
        # Real tool nodes are invoked from FastAPI via run_intake_turn until the
        # full graph wiring lands; this compile proves checkpointer connectivity.
        return state

    graph.add_node("intake", passthrough)
    graph.set_entry_point("intake")
    graph.add_edge("intake", END)
    return graph.compile(checkpointer=checkpointer)
