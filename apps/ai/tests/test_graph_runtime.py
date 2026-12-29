import asyncio

import pytest

from app.adapters.pgvector_regulations import EmptyRegulationSearch
from app.adapters.supabase_approvals import InMemoryApprovalAdapter
from app.graphs import runtime as graph_runtime
from app.graphs.runtime import (
    bound_memory,
    checkpoint_pool_max,
    graph_backend_label,
    psycopg_conninfo,
    try_compile_case_intake_graph,
)
from app.tools.documents import ExtractDocumentTool, RequestDocumentTool, StubOcrAdapter
from app.tools.escalate import EscalateToHumanTool
from app.tools.regulations import SearchRegulationsTool


@pytest.mark.asyncio
async def test_a_second_open_uses_the_pool_already_opening(monkeypatch: pytest.MonkeyPatch) -> None:
    saved_saver = graph_runtime._postgres_saver
    saved_opening = graph_runtime._opening
    graph_runtime._postgres_saver = None
    graph_runtime._opening = None
    calls = 0

    async def open_one(_url: str) -> str:
        nonlocal calls
        calls += 1
        await asyncio.sleep(0.05)
        return "saver"

    monkeypatch.setattr(graph_runtime, "_open_new_pool", open_one)
    try:
        first, second = await asyncio.gather(
            graph_runtime.open_postgres_checkpointer("postgresql://db"),
            graph_runtime.open_postgres_checkpointer("postgresql://db"),
        )
        assert first == "saver"
        assert second == "saver"
        assert calls == 1
    finally:
        graph_runtime._postgres_saver = saved_saver
        graph_runtime._opening = saved_opening


def test_checkpoint_pool_is_shared_and_capped() -> None:
    assert checkpoint_pool_max(2, 1) == 3
    assert checkpoint_pool_max(10, 5) == 4
    info = psycopg_conninfo("postgresql+asyncpg://role:secret@db.example:5432/postgres")
    assert info.startswith("postgresql://")
    assert "+asyncpg" not in info
    assert "sslmode=require" in info
    already = psycopg_conninfo("postgresql://role:secret@db.example:5432/postgres?sslmode=require")
    assert already.count("sslmode=") == 1
    session = psycopg_conninfo(
        "postgresql://role.project:secret@aws-1-eu-west-1.pooler.supabase.com:6543/postgres"
    )
    assert ":5432/" in session
    assert ":6543" not in session
    assert "sslmode=require" in session
    direct = psycopg_conninfo(
        "postgresql://postgres:secret@db.aqntoiismiwfjnknjhyk.supabase.co:5432/postgres"
    )
    assert "aws-1-eu-west-1.pooler.supabase.com:5432" in direct
    assert "postgres.aqntoiismiwfjnknjhyk:" in direct
    assert "@db." not in direct


def test_memory_drops_old_threads_and_old_checkpoints() -> None:
    storage = {
        "a": {"": {"1": object(), "2": object(), "3": object()}},
        "b": {"": {"1": object()}},
    }
    writes = {("a", "", "1"): object(), ("a", "", "3"): object()}
    blobs = {("a", "", "ch", 1): b"x", ("b", "", "ch", 1): b"y"}
    order: list[str] = []
    bound_memory(storage, writes, blobs, order, "a", max_threads=2)
    bound_memory(storage, writes, blobs, order, "b", max_threads=2)
    bound_memory(storage, writes, blobs, order, "c", max_threads=2)
    assert "a" not in storage
    assert ("a", "", "1") not in writes
    assert ("a", "", "ch", 1) not in blobs
    assert ("b", "", "ch", 1) in blobs
    assert list(storage["b"][""]) == ["1"]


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
            "user_message": "What visa documents do I need?",
            "jurisdiction": "PT",
            "intent": "answer",
        },
        config={"configurable": {"thread_id": "t-memory"}},
    )
    assert out["answer"]["visa_approval_claimed"] is False
    assert out.get("pending_approval_id")


@pytest.mark.asyncio
async def test_configured_database_falls_back_to_memory_with_degraded_warning(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Fase 1: a refused Postgres no longer blocks the turn.

    The graph compiles on bounded process memory, the backend label reports
    the degraded mode, and the error is recorded for /healthz. The old
    behaviour (graph is None, turn refused) is intentionally replaced.
    """
    monkeypatch.setenv("DATABASE_URL", "postgresql+asyncpg://role:secret@db.example:5432/postgres")
    from app.core.config import get_settings

    get_settings.cache_clear()
    graph_runtime._checkpointer_failed = False
    graph_runtime._checkpointer_degraded = False

    async def refused(_url: str) -> None:
        raise RuntimeError("database refused")

    monkeypatch.setattr(graph_runtime, "open_postgres_checkpointer", refused)
    graph = await try_compile_case_intake_graph(
        search_regulations=SearchRegulationsTool(EmptyRegulationSearch()),
        extract_document=ExtractDocumentTool(StubOcrAdapter()),
        request_document=RequestDocumentTool(InMemoryApprovalAdapter()),
        escalate_to_human=EscalateToHumanTool(InMemoryApprovalAdapter()),
    )
    assert graph is not None
    assert graph_backend_label() == "langgraph_memory_degraded"
    assert graph_runtime.graph_checkpointer_degraded() is True
    assert graph_runtime.graph_checkpointer_error()
    get_settings.cache_clear()
    graph_runtime._checkpointer_failed = False
    graph_runtime._checkpointer_degraded = False


@pytest.mark.asyncio
async def test_concurrent_turns_compile_the_graph_once(monkeypatch: pytest.MonkeyPatch) -> None:
    import asyncio

    import app.main as main

    calls = 0

    async def fake(**_kwargs):
        nonlocal calls
        calls += 1
        await asyncio.sleep(0.05)
        return "compiled"

    monkeypatch.setattr(main, "try_compile_case_intake_graph", fake)
    main._compiled_graph = None
    main._graph_ready = False
    try:
        await asyncio.gather(*(main._ensure_graph() for _ in range(8)))
        assert calls == 1
        assert main._compiled_graph == "compiled"
    finally:
        main._compiled_graph = None
        main._graph_ready = False
        main._graph_retry_after = 0.0


@pytest.mark.asyncio
async def test_a_refused_database_is_not_opened_on_every_turn(monkeypatch: pytest.MonkeyPatch) -> None:
    import app.main as main
    from app.core.config import get_settings

    calls = 0

    async def refused(**_kwargs):
        nonlocal calls
        calls += 1
        return None

    monkeypatch.setenv("DATABASE_URL", "postgresql://role:secret@db.example:5432/postgres")
    get_settings.cache_clear()
    monkeypatch.setattr(main, "try_compile_case_intake_graph", refused)
    main._compiled_graph = None
    main._graph_ready = False
    main._graph_retry_after = 0.0
    try:
        await main._ensure_graph()
        await main._ensure_graph()
        assert calls == 1
        assert main._graph_ready is False
        main._graph_retry_after = 0.0
        await main._ensure_graph()
        assert calls == 2
    finally:
        main._compiled_graph = None
        main._graph_ready = False
        main._graph_retry_after = 0.0
        get_settings.cache_clear()


@pytest.mark.asyncio
async def test_a_second_turn_does_not_wait_while_the_pool_opens(monkeypatch: pytest.MonkeyPatch) -> None:
    import asyncio
    import time

    import app.main as main

    started = asyncio.Event()
    release = asyncio.Event()

    async def slow(**_kwargs):
        started.set()
        await release.wait()
        return "compiled"

    monkeypatch.setattr(main, "try_compile_case_intake_graph", slow)
    main._compiled_graph = None
    main._graph_ready = False
    main._graph_retry_after = 0.0
    main._graph_opening = False
    first = asyncio.create_task(main._ensure_graph())
    await started.wait()
    began = time.monotonic()
    await main._ensure_graph()
    waited = time.monotonic() - began
    release.set()
    await first
    try:
        assert waited < 0.05
        assert main._compiled_graph == "compiled"
    finally:
        main._compiled_graph = None
        main._graph_ready = False
        main._graph_retry_after = 0.0
        main._graph_opening = False

