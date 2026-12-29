"""LangGraph compile for the real agent graph.

Postgres keeps the conversation when DATABASE_URL is set, through one shared
pool for the process. Memory keeps it when the database is not configured.

Fase 1 change — degraded fallback: a configured database that fails to open
no longer refuses the turn. The graph compiles on the bounded in-memory
saver instead, ``graph_backend_label()`` reports ``langgraph_memory_degraded``,
and the turn result carries ``degraded_mode: true`` + a warning so the user
is told the conversation is only kept in this process (it is lost on
restart and invisible to other replicas). The old behaviour (refuse the
graph) hid the failure behind a retry loop and left the member with no
answer at all.
"""

from __future__ import annotations

import asyncio
import re
from typing import Any, Mapping

from app.graphs.agent import build_agent_graph
from app.tools.documents import ExtractDocumentTool, RequestDocumentTool
from app.tools.escalate import EscalateToHumanTool
from app.tools.regulations import SearchRegulationsTool

# The platform shares about 60 Postgres connections. This process may take a few,
# never one connection per conversation.
CHECKPOINT_POOL_CEILING = 4

# One pool and one saver for the process. A second caller waits for the open
# already in progress instead of opening another pool.
_postgres_saver: Any = None
_postgres_pool: Any = None
_opening: asyncio.Future[Any] | None = None
_checkpointer_failed = False
# Fase 1: True when Postgres was configured but refused, and the graph is
# running on process memory instead. Surfaced to the user, never silent.
_checkpointer_degraded = False
# Safe for /healthz — exception type + short message, never the DSN or password.
_checkpointer_error: str | None = None
# In-memory checkpoints stay only while no database is configured, and only for
# recent threads. One hundred thousand conversations cannot live in this process.
MEMORY_THREAD_CAP = 1_024
CHECKPOINTS_PER_THREAD = 2


def bound_memory(
    storage: dict[str, Any],
    writes: dict[Any, Any],
    blobs: dict[Any, Any],
    order: list[str],
    thread_id: str,
    *,
    max_threads: int = MEMORY_THREAD_CAP,
) -> None:
    """Keep the newest checkpoints for the newest threads. Drop the rest."""
    if thread_id in order:
        order.remove(thread_id)
    order.append(thread_id)
    namespaces = storage.get(thread_id) or {}
    for checkpoints in list(namespaces.values()):
        for old in list(checkpoints)[:-CHECKPOINTS_PER_THREAD]:
            checkpoints.pop(old, None)
            for key in list(writes):
                if key[0] == thread_id and key[2] == old:
                    writes.pop(key, None)
    while len(order) > max_threads:
        old_thread = order.pop(0)
        storage.pop(old_thread, None)
        for key in list(writes):
            if key[0] == old_thread:
                writes.pop(key, None)
        for key in list(blobs):
            if key and key[0] == old_thread:
                blobs.pop(key, None)


def bounded_memory_saver() -> Any:
    from langgraph.checkpoint.memory import MemorySaver  # type: ignore

    class BoundedMemorySaver(MemorySaver):
        def __init__(self) -> None:
            super().__init__()
            self._order: list[str] = []

        def put(self, config: Any, checkpoint: Any, metadata: Any, new_versions: Any) -> Any:
            saved = super().put(config, checkpoint, metadata, new_versions)
            thread_id = str((config.get("configurable") or {}).get("thread_id") or "")
            if thread_id:
                bound_memory(self.storage, self.writes, self.blobs, self._order, thread_id)
            return saved

    return BoundedMemorySaver()


def psycopg_conninfo(database_url: str) -> str:
    """psycopg accepts postgresql://. SQLAlchemy's +driver prefix is not a host.

    Supabase (and most hosted Postgres) require TLS. A DSN without sslmode often
    fails from Cloudflare Containers even when the same URL worked over REST.

    AsyncPostgresSaver needs a session-capable connection (LISTEN / temp tables /
    multi-statement setup). Supavisor transaction mode (:6543) is rewritten to
    session mode (:5432) on the same host — never invent a new password or user.
    """
    url = database_url.strip()
    for prefix in ("postgresql+asyncpg://", "postgresql+psycopg://", "postgres://"):
        if url.startswith(prefix):
            url = "postgresql://" + url[len(prefix) :]
            break
    # Transaction pooler → session pooler (same host). Leave direct :5432 alone.
    if ":///" not in url:
        url = url.replace(":6543/", ":5432/", 1).replace(":6543?", ":5432?", 1)
    # Cloudflare Containers cannot reach Supabase's IPv6-only direct host reliably.
    # Rewrite db.<ref>.supabase.co → aws-1-eu-west-1 pooler and user → user.<ref>.
    m = re.search(r"@db\.([a-z0-9]+)\.supabase\.co(?::(\d+))?", url, re.I)
    if m:
        ref = m.group(1)
        port = m.group(2) or "5432"
        url = re.sub(
            r"@db\.[a-z0-9]+\.supabase\.co(?::\d+)?",
            f"@aws-1-eu-west-1.pooler.supabase.com:{port}",
            url,
            count=1,
            flags=re.I,
        )
        url = re.sub(
            r"^(postgresql://)([^:@/?#.]+)(?!\.[^:@/?#]+)(:)",
            rf"\1\2.{ref}\3",
            url,
            count=1,
        )
    if "sslmode=" not in url.lower():
        url = f"{url}&sslmode=require" if "?" in url else f"{url}?sslmode=require"
    # Containers often hang on GSS negotiation; keep TCP connect bounded.
    if "gssencmode=" not in url.lower():
        url = f"{url}&gssencmode=disable"
    if "connect_timeout=" not in url.lower():
        url = f"{url}&connect_timeout=10"
    return url


def checkpoint_pool_max(pool_size: int, max_overflow: int) -> int:
    requested = max(1, pool_size) + max(0, max_overflow)
    return max(1, min(CHECKPOINT_POOL_CEILING, requested))


async def _open_new_pool(database_url: str) -> Any:
    """Open the process pool. The caller publishes it only after this returns."""
    global _postgres_pool
    from psycopg.rows import dict_row
    from psycopg_pool import AsyncConnectionPool
    from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver  # type: ignore

    from app.core.config import get_settings

    settings = get_settings()
    pool = AsyncConnectionPool(
        conninfo=psycopg_conninfo(database_url),
        min_size=1,
        max_size=checkpoint_pool_max(settings.pool_size, settings.max_overflow),
        open=False,
        # Cold starts from Cloudflare Containers need more than a few seconds.
        timeout=20,
        kwargs={"autocommit": True, "prepare_threshold": 0, "row_factory": dict_row},
        name="panfilo-checkpoints",
        reconnect_timeout=30,
    )
    try:
        await pool.open(wait=True, timeout=30)
        saver = AsyncPostgresSaver(pool)
        # Prefer existing tables (owned by postgres; panfilo_ai has DML only).
        # Never require ownership / CREATE — do not drop or recreate checkpoint_*.
        tables_ready = False
        async with pool.connection() as conn:
            try:
                await conn.execute("select 1 from checkpoint_migrations limit 1")
                tables_ready = True
            except Exception:
                tables_ready = False
        if not tables_ready:
            await saver.setup()
        # If tables exist, skip setup(): LangGraph ALTER needs table owner.
    except Exception:
        await pool.close()
        raise
    _postgres_pool = pool
    return saver


async def open_postgres_checkpointer(database_url: str) -> Any:
    """Open one AsyncPostgresSaver on a shared pool and keep it for the process."""
    global _postgres_saver, _opening, _checkpointer_error
    if _postgres_saver is not None:
        return _postgres_saver
    if _opening is not None:
        return await _opening
    future: asyncio.Future[Any] = asyncio.get_running_loop().create_future()
    _opening = future
    try:
        saver = await _open_new_pool(database_url)
    except Exception as exc:
        _opening = None
        _checkpointer_error = f"{type(exc).__name__}: {str(exc)[:180]}"
        future.set_exception(exc)
        future.exception()
        raise
    _postgres_saver = saver
    _checkpointer_error = None
    _opening = None
    future.set_result(saver)
    return saver


async def try_compile_case_intake_graph(
    *,
    search_regulations: SearchRegulationsTool,
    extract_document: ExtractDocumentTool,
    request_document: RequestDocumentTool,
    escalate_to_human: EscalateToHumanTool | None = None,
    extra_tools: Mapping[str, AtomicTool] | None = None,
) -> Any | None:
    try:
        import langgraph.graph  # noqa: F401  (availability guard; graph lives in agent.py)
    except ImportError:
        return None

    checkpointer: Any
    from app.core.config import get_settings

    settings = get_settings()
    global _checkpointer_failed, _checkpointer_degraded, _checkpointer_error
    try:
        if settings.database_url:
            checkpointer = await open_postgres_checkpointer(settings.database_url)
            _checkpointer_failed = False
            _checkpointer_degraded = False
            _checkpointer_error = None
        else:
            checkpointer = bounded_memory_saver()
    except Exception as exc:
        # Fase 1: a configured database that refuses no longer blocks the turn.
        # Fall back to bounded process memory AND say so (degraded mode).
        _checkpointer_failed = True
        _checkpointer_degraded = True
        if not _checkpointer_error:
            _checkpointer_error = f"{type(exc).__name__}: {str(exc)[:180]}"
        try:
            checkpointer = bounded_memory_saver()
        except ImportError:
            return None

    return build_agent_graph(
        catalog=dict(extra_tools or {}),
        search_regulations=search_regulations,
        extract_document=extract_document,
        request_document=request_document,
        escalate_to_human=escalate_to_human,
        checkpointer=checkpointer,
    )


def graph_backend_label() -> str:
    from app.core.config import get_settings

    settings = get_settings()
    if not settings.database_url:
        return "langgraph_memory"
    if _postgres_saver is not None:
        return "langgraph_postgres"
    if _checkpointer_degraded:
        return "langgraph_memory_degraded"
    if _checkpointer_failed:
        return "langgraph_postgres_unavailable"
    # DATABASE_URL is set but the pool has not opened yet (or is opening).
    return "langgraph_postgres_pending"


def graph_checkpointer_error() -> str | None:
    """Last open failure, safe for healthz (no DSN)."""
    return _checkpointer_error


def graph_checkpointer_degraded() -> bool:
    """True when the graph runs on process memory although Postgres is configured."""
    return _checkpointer_degraded
