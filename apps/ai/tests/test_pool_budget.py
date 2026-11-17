"""The AI process keeps one small SQLAlchemy pool, whatever POOL_SIZE says."""

from __future__ import annotations

import pytest
from app.core.config import Settings
from app.core.db import build_engine, dispose_engine, get_engine
from app.core.pool_budget import (
    EDGE_ROLE_CONNECTION_LIMIT,
    MEASURED_MAX_CONNECTIONS,
    MEASURED_SUPERUSER_RESERVED,
    PROCESS_CHECKPOINT_CAP,
    PROCESS_SQLALCHEMY_CAP,
    PROCESS_SQLALCHEMY_OVERFLOW_CAP,
    process_connection_cap,
    sqlalchemy_pool,
)
from app.graphs.runtime import CHECKPOINT_POOL_CEILING


def test_requested_pool_cannot_exceed_the_process_cap() -> None:
    assert sqlalchemy_pool(10, 5) == (PROCESS_SQLALCHEMY_CAP, PROCESS_SQLALCHEMY_OVERFLOW_CAP)
    assert sqlalchemy_pool(100_000, 100_000) == (2, 1)
    assert sqlalchemy_pool(1, 0) == (1, 0)


def test_process_caps_stay_under_the_measured_server_limit() -> None:
    assert CHECKPOINT_POOL_CEILING == PROCESS_CHECKPOINT_CAP
    usable = MEASURED_MAX_CONNECTIONS - MEASURED_SUPERUSER_RESERVED
    assert process_connection_cap() < usable
    assert (
        PROCESS_CHECKPOINT_CAP
        + PROCESS_SQLALCHEMY_CAP
        + PROCESS_SQLALCHEMY_OVERFLOW_CAP
        + EDGE_ROLE_CONNECTION_LIMIT
    ) == process_connection_cap()


def test_engine_is_reused_and_refuses_a_huge_pool(monkeypatch: pytest.MonkeyPatch) -> None:
    captured: dict[str, object] = {}

    def fake_create(url: str, **kwargs: object) -> object:
        captured["url"] = url
        captured["kwargs"] = kwargs
        return object()

    monkeypatch.setattr("app.core.db.create_async_engine", fake_create)
    cfg = Settings.model_construct(
        database_url="postgresql+asyncpg://role:secret@db.example:6543/postgres",
        pool_size=100_000,
        max_overflow=100_000,
        application_name="immitrip-ai-worker",
    )
    build_engine(cfg)
    kwargs = captured["kwargs"]
    assert isinstance(kwargs, dict)
    assert kwargs["pool_size"] == 2
    assert kwargs["max_overflow"] == 1
    assert kwargs["pool_timeout"] == 5
    connect_args = kwargs["connect_args"]
    assert isinstance(connect_args, dict)
    assert connect_args["statement_cache_size"] == 0
    assert "secret" not in str(connect_args)


@pytest.mark.asyncio
async def test_get_engine_returns_the_same_object(monkeypatch: pytest.MonkeyPatch) -> None:
    created: list[dict[str, object]] = []

    class _Engine:
        async def dispose(self) -> None:
            return None

    def fake_create(_url: str, **kwargs: object) -> _Engine:
        created.append(kwargs)
        return _Engine()

    monkeypatch.setattr("app.core.db.create_async_engine", fake_create)
    monkeypatch.setattr(
        "app.core.db.get_settings",
        lambda: Settings.model_construct(
            database_url="postgresql+psycopg://role:secret@db.example:6543/postgres",
            pool_size=10,
            max_overflow=5,
            application_name="immitrip-ai-worker",
        ),
    )
    await dispose_engine()
    try:
        first = get_engine()
        second = get_engine()
        assert first is second
        assert len(created) == 1
        connect_args = created[0]["connect_args"]
        assert isinstance(connect_args, dict)
        assert connect_args["prepare_threshold"] == 0
        assert "secret" not in str(connect_args)
    finally:
        await dispose_engine()
