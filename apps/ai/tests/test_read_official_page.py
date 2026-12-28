"""Fase 1: read_official_page — live fetch first, stored copy as fallback."""

from typing import Any
from uuid import uuid4

import pytest

from app.tools.base import ToolContext
from app.tools.read_official_page import ReadOfficialPageTool


def _ctx() -> ToolContext:
    return ToolContext(
        tenant_id=uuid4(),
        case_id=uuid4(),
        user_id=uuid4(),
        thread_id="t",
        agent_name="trip_agent",
    )


class _FakePort:
    def __init__(self, result: dict[str, Any]) -> None:
        self._result = result

    async def fetch_page(self, url: str) -> dict[str, Any]:
        return self._result


@pytest.mark.asyncio
async def test_live_fetch_wins() -> None:
    tool = ReadOfficialPageTool(
        _FakePort(
            {
                "status": "ok",
                "url": "https://www.gov.uk/work-visa",
                "title": "Work visa",
                "text": "Apply online.",
                "accessed_at": "2026-12-28",
                "from_cache": False,
            }
        )
    )
    out = await tool.run(_ctx(), {"url": "https://www.gov.uk/work-visa"})
    assert out.ok is True
    assert out.data["status"] == "ok"
    assert out.data["source"] == "live"
    assert out.data["accessed_at"] == "2026-12-28"
    assert out.data["text"] == "Apply online."


@pytest.mark.asyncio
async def test_failed_fetch_falls_back_to_stored_text() -> None:
    tool = ReadOfficialPageTool(
        _FakePort({"status": "unavailable", "url": "https://www.gov.uk/x", "error": "http_503"})
    )
    out = await tool.run(
        _ctx(),
        {
            "url": "https://www.gov.uk/x",
            "stored_text": "Stored copy of the rule.",
            "stored_accessed_at": "2026-12-20",
        },
    )
    assert out.ok is True
    assert out.data["status"] == "ok"
    assert out.data["source"] == "stored"
    assert out.data["text"] == "Stored copy of the rule."
    assert out.data["live_fetch_error"] == "http_503"


@pytest.mark.asyncio
async def test_failed_fetch_without_stored_copy_is_unavailable() -> None:
    tool = ReadOfficialPageTool(
        _FakePort({"status": "refused", "url": "https://example.com/", "error": "host_not_on_official_allowlist"})
    )
    out = await tool.run(_ctx(), {"url": "https://example.com/"})
    assert out.ok is True  # fail-closed shape: status in data, never invented text
    assert out.data["status"] == "unavailable"
    assert "text" not in out.data


@pytest.mark.asyncio
async def test_missing_url_is_a_finished_refusal() -> None:
    tool = ReadOfficialPageTool(_FakePort({"status": "ok"}))
    out = await tool.run(_ctx(), {})
    assert out.ok is False
    assert out.error == "url is required"
