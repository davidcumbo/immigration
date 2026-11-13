import pytest

from app.core.config import get_settings
from app.core.redis_stream import publish_commands, publish_token_pieces, redis_client


class _Recording:
    def __init__(self) -> None:
        self.calls: list[tuple[str, object]] = []

    async def post(self, url: str, headers: dict[str, str], json: object) -> object:
        self.calls.append((url, json))

        class _Response:
            status_code = 200

        return _Response()


@pytest.mark.asyncio
async def test_token_pieces_use_one_pipeline_call(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("UPSTASH_REDIS_REST_URL", "https://redis.example")
    monkeypatch.setenv("UPSTASH_REDIS_REST_TOKEN", "token")
    get_settings.cache_clear()
    recording = _Recording()
    monkeypatch.setattr("app.core.redis_stream.redis_client", lambda: recording)
    pieces = await publish_token_pieces("tenant:t:case:c:thread:1", "a" * 200)
    get_settings.cache_clear()
    assert len(pieces) == 3
    assert len(recording.calls) == 1
    url, body = recording.calls[0]
    assert url == "https://redis.example/pipeline"
    assert isinstance(body, list)
    # Each piece: PUBLISH + RPUSH, then one EXPIRE on the edge list.
    assert len(body) == 7
    assert body[0][0] == "PUBLISH"
    assert body[0][1] == "panfilo:tenant:t:case:c:thread:1"
    assert body[1][0] == "RPUSH"
    assert body[1][1] == "panfilo:tok:tenant:t:case:c:thread:1"
    assert body[-1] == ["EXPIRE", "panfilo:tok:tenant:t:case:c:thread:1", "300"]


def test_publish_commands_keep_each_piece() -> None:
    commands = publish_commands("thread", [{"type": "token", "index": 0, "text": "ola"}])
    assert commands[0][0] == "PUBLISH"
    assert "ola" in commands[0][2]
    assert commands[1][0] == "RPUSH"
    assert commands[1][1] == "panfilo:tok:thread"


def test_one_redis_client_for_the_process() -> None:
    assert redis_client() is redis_client()
