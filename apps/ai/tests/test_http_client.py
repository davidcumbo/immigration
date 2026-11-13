import pytest

from app.core.http_client import http_client, http_session


def test_case_reads_share_one_client() -> None:
    assert http_client() is http_client()


@pytest.mark.asyncio
async def test_session_does_not_close_the_shared_client() -> None:
    client = http_client()
    async with http_session() as session:
        assert session is client
    assert http_client() is client
