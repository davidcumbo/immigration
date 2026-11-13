import asyncio

import pytest

import app.core.turn_once as once


@pytest.fixture(autouse=True)
def _clear_turns(monkeypatch: pytest.MonkeyPatch) -> None:
    once._cache.clear()
    once._inflight.clear()

    async def no_redis(_command: list[str]):
        return None

    async def claim_down(_key: str, _seconds: int) -> str:
        return "down"

    monkeypatch.setattr(once, "redis_command", no_redis)
    monkeypatch.setattr(once, "redis_claim", claim_down)


@pytest.mark.asyncio
async def test_a_retry_does_not_run_the_model_twice() -> None:
    calls = 0

    async def producer() -> dict[str, str]:
        nonlocal calls
        calls += 1
        await asyncio.sleep(0.05)
        return {"text": "Ola"}

    async def run() -> dict[str, str]:
        role, handle = await once.start_turn("same-message")
        if role == "run":
            payload = await producer()
            await once.finish_turn("same-message", payload)
            return payload
        if role == "wait":
            return await handle
        assert isinstance(handle, dict)
        return handle

    first, second = await asyncio.gather(run(), run())
    assert calls == 1
    assert first["text"] == "Ola"
    assert second["text"] == "Ola"
    replay, payload = await once.start_turn("same-message")
    assert replay == "replay"
    assert payload == {"text": "Ola"}


@pytest.mark.asyncio
async def test_a_failed_run_can_be_tried_again() -> None:
    role, _handle = await once.start_turn("failed-message")
    assert role == "run"
    await once.fail_turn("failed-message")
    again, _handle = await once.start_turn("failed-message")
    assert again == "run"
    await once.fail_turn("failed-message")


@pytest.mark.asyncio
async def test_another_replica_does_not_start_a_second_model(monkeypatch: pytest.MonkeyPatch) -> None:
    async def held(_key: str, _seconds: int) -> str:
        return "held"

    slept = 0

    async def sleep(_seconds: float) -> None:
        nonlocal slept
        slept += 1

    monkeypatch.setattr(once, "redis_claim", held)
    monkeypatch.setattr(once.asyncio, "sleep", sleep)
    role, handle = await once.start_turn("same-across-replicas")
    assert role == "busy"
    assert handle is None
    assert slept == 0
