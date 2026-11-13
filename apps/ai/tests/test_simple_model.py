import pytest

from app.core.simple_model import claims_visa_outcome, delta_text, stream_simple_answer


def test_delta_text_reads_one_content_piece() -> None:
    line = 'data: {"choices":[{"delta":{"content":"Olá"}}]}'
    assert delta_text(line) == "Olá"
    assert delta_text("data: [DONE]") is None
    assert claims_visa_outcome("O visto será aprovado") is True
    assert claims_visa_outcome("Olá") is False


@pytest.mark.asyncio
async def test_simple_answer_stays_on_the_graph_without_a_model(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("ASSISTANT_MODEL_URL", raising=False)
    monkeypatch.delenv("ASSISTANT_MODEL_TOKEN", raising=False)
    monkeypatch.delenv("ASSISTANT_MODEL_NAME", raising=False)
    from app.core.config import get_settings

    get_settings.cache_clear()
    assert await stream_simple_answer("Olá", agent="trip_agent", thread_id="t") is None
    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_a_simple_question_without_a_model_does_not_ask_for_review() -> None:
    from app.core.simple_model import plain_simple_answer

    pieces: list[str] = []

    async def on_token(text: str, index: int) -> None:
        pieces.append(text)

    answer = await plain_simple_answer("trip_agent", on_token)
    assert answer["requires_human_review"] is False
    assert answer["citations"] == []
    assert answer["visa_approval_claimed"] is False
    assert pieces == [answer["text"]]
    assert claims_visa_outcome(answer["text"]) is False


@pytest.mark.asyncio
async def test_streamed_tokens_do_not_open_one_redis_call_each(monkeypatch: pytest.MonkeyPatch) -> None:
    from contextlib import asynccontextmanager

    from app.core.config import get_settings

    monkeypatch.setenv("ASSISTANT_MODEL_URL", "https://model.example/v1/chat")
    monkeypatch.setenv("ASSISTANT_MODEL_TOKEN", "token")
    monkeypatch.setenv("ASSISTANT_MODEL_NAME", "himmih")
    get_settings.cache_clear()
    redis_calls: list[dict] = []

    async def record_publish(thread_id: str, event: dict) -> bool:
        redis_calls.append(event)
        return True

    class _Response:
        status_code = 200

        async def aiter_lines(self):
            yield 'data: {"choices":[{"delta":{"content":"Olá "}}]}'
            yield 'data: {"choices":[{"delta":{"content":"bem"}}]}'

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args: object) -> bool:
            return False

    class _Client:
        def stream(self, *_args: object, **_kwargs: object) -> _Response:
            return _Response()

    @asynccontextmanager
    async def _session():
        yield _Client()

    monkeypatch.setattr("app.core.simple_model.http_session", _session)
    monkeypatch.setattr("app.core.redis_stream.publish_thread_event", record_publish)
    seen: list[str] = []

    async def on_token(text: str, index: int) -> None:
        seen.append(text)

    answer = await stream_simple_answer("Olá", agent="trip_agent", thread_id="t", on_token=on_token)
    get_settings.cache_clear()
    assert answer is not None
    assert seen == ["Olá ", "bem"]
    assert redis_calls == []
