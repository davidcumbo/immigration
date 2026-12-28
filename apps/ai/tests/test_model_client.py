"""Fase 1: model client — real SSE token streaming + tool-call accumulation."""

import contextlib

import pytest

import app.core.model_client as model_client
from app.core.model_client import ModelError, merge_tool_call_chunks, stream_model_turn


class _FakeStream:
    def __init__(self, lines: list[str], status: int = 200) -> None:
        self._lines = lines
        self.status_code = status

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def aiter_lines(self):
        for line in self._lines:
            yield line


class _FakeClient:
    def __init__(self, lines: list[str], status: int = 200) -> None:
        self._lines = lines
        self._status = status

    def stream(self, *args, **kwargs):
        return _FakeStream(self._lines, self._status)


def _fake_session(lines: list[str], status: int = 200):
    @contextlib.asynccontextmanager
    async def _session():
        yield _FakeClient(lines, status)

    return _session


def _model_env(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("ASSISTANT_MODEL_URL", "https://model.example/v1/chat/completions")
    monkeypatch.setenv("ASSISTANT_MODEL_TOKEN", "tok")
    monkeypatch.setenv("ASSISTANT_MODEL_NAME", "test-model")
    from app.core.config import get_settings

    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


@pytest.fixture
def model_env(monkeypatch: pytest.MonkeyPatch):
    yield from _model_env(monkeypatch)


@pytest.mark.asyncio
async def test_stream_returns_text_and_tool_calls(model_env, monkeypatch: pytest.MonkeyPatch) -> None:
    lines = [
        'data: {"choices":[{"delta":{"content":"I will check "}}]}',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"get_case","arguments":""}}]}}]}',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\\"case_id\\": \\"abc\\"}"}}]}}]}',
        'data: {"choices":[{"finish_reason":"tool_calls","delta":{}}]}',
        "data: [DONE]",
    ]
    monkeypatch.setattr(model_client, "http_session", _fake_session(lines))
    result = await stream_model_turn([{"role": "user", "content": "Check my case."}])
    assert result.text == "I will check "
    assert len(result.tool_calls) == 1
    assert result.tool_calls[0].name == "get_case"
    assert result.tool_calls[0].arguments == {"case_id": "abc"}
    assert result.finish_reason == "tool_calls"


@pytest.mark.asyncio
async def test_tokens_reach_the_sink_live(model_env, monkeypatch: pytest.MonkeyPatch) -> None:
    lines = [
        'data: {"choices":[{"delta":{"content":"Olá "}}]}',
        'data: {"choices":[{"delta":{"content":"mundo"}}]}',
        "data: [DONE]",
    ]
    monkeypatch.setattr(model_client, "http_session", _fake_session(lines))
    seen: list[str] = []
    token = model_client.set_token_sink(seen.append)
    try:
        result = await stream_model_turn([{"role": "user", "content": "Oi"}])
    finally:
        model_client.reset_token_sink(token)
    assert seen == ["Olá ", "mundo"]
    assert result.text == "Olá mundo"


@pytest.mark.asyncio
async def test_http_error_is_a_model_error(model_env, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(model_client, "http_session", _fake_session([], status=503))
    with pytest.raises(ModelError) as excinfo:
        await stream_model_turn([{"role": "user", "content": "Oi"}])
    assert excinfo.value.reason == "model_http_503"


@pytest.mark.asyncio
async def test_empty_reply_is_a_model_error(model_env, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(model_client, "http_session", _fake_session(["data: [DONE]"]))
    with pytest.raises(ModelError) as excinfo:
        await stream_model_turn([{"role": "user", "content": "Oi"}])
    assert excinfo.value.reason == "model_empty_response"


def test_merge_tool_call_chunks_folds_split_arguments() -> None:
    chunks = [
        {"index": 0, "id": "c1", "function": {"name": "search_regulations", "arguments": '{"juris'}},
        {"index": 0, "function": {"arguments": 'diction": "Portugal"}'}},
        {"index": 1, "id": "c2", "function": {"name": "get_case", "arguments": "{}"}},
    ]
    calls = merge_tool_call_chunks(chunks)
    assert [c.name for c in calls] == ["search_regulations", "get_case"]
    assert calls[0].arguments == {"jurisdiction": "Portugal"}
