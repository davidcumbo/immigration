"""How many Postgres connections one AI process may hold.

Measured on the primary on 2026-11-17, via pg_settings, not guessed:

- max_connections = 90
- superuser_reserved_connections = 3
- Supavisor in front of the primary is transaction mode on port 6543
- the edge role himmih_edge is limited to 12 connections in its migration

This process also opens the LangGraph checkpoint pool. That pool needs a
session-capable connection, so it stays on session mode and is capped at
PROCESS_CHECKPOINT_CAP. The SQLAlchemy pool is for short transactions and is
capped separately so the two together cannot grow with POOL_SIZE.
"""

from __future__ import annotations

# Same number runtime.CHECKPOINT_POOL_CEILING uses. A test keeps them equal.
PROCESS_CHECKPOINT_CAP = 4
PROCESS_SQLALCHEMY_CAP = 2
PROCESS_SQLALCHEMY_OVERFLOW_CAP = 1
# Fail the checkout instead of waiting out a request while the pool is full.
SQLALCHEMY_POOL_TIMEOUT_SECONDS = 5

# Server facts recorded with the cap. Not a live lookup.
MEASURED_MAX_CONNECTIONS = 90
MEASURED_SUPERUSER_RESERVED = 3
EDGE_ROLE_CONNECTION_LIMIT = 12


def sqlalchemy_pool(pool_size: int, max_overflow: int) -> tuple[int, int]:
    """Clamp a requested pool. 100_000 is not a legal size."""
    size = max(1, min(PROCESS_SQLALCHEMY_CAP, int(pool_size)))
    overflow = max(0, min(PROCESS_SQLALCHEMY_OVERFLOW_CAP, int(max_overflow)))
    return size, overflow


def process_connection_cap() -> int:
    """Connections this process can hold open, plus the edge role's own limit."""
    return (
        PROCESS_CHECKPOINT_CAP
        + PROCESS_SQLALCHEMY_CAP
        + PROCESS_SQLALCHEMY_OVERFLOW_CAP
        + EDGE_ROLE_CONNECTION_LIMIT
    )


def connect_args_for(database_url: str, application_name: str) -> dict[str, object]:
    """Disable prepared statements. Supavisor transaction mode rejects them.

    Session-mode checkpoint connections set prepare_threshold=0 themselves.
    This covers the SQLAlchemy engine, which does not rewrite port 6543.
    """
    args: dict[str, object] = {
        "server_settings": {"application_name": application_name},
    }
    if "asyncpg" in database_url:
        args["statement_cache_size"] = 0
    if "psycopg" in database_url:
        args["prepare_threshold"] = 0
    return args
