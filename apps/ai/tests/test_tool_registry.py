from uuid import uuid4

import pytest

from app.tools.base import ToolContext, ToolRisk
from app.tools.registry import (
    MANDATORY_TOOLS,
    FailClosedStubTool,
    implemented_names,
    pending_specs,
    stub_tools_for_pending,
)


def test_mandatory_catalogue_covers_brief_names() -> None:
    names = {s.name for s in MANDATORY_TOOLS}
    for required in (
        "search_regulations",
        "get_case",
        "create_case",
        "extract_document",
        "validate_document",
        "request_document",
        "generate_form_draft",
        "check_deadlines",
        "search_flights",
        "search_hotels",
        "create_booking_draft",
        "send_client_message",
        "create_invoice",
        "request_payment",
        "create_calendar_event",
        "escalate_to_human",
    ):
        assert required in names


def test_implemented_subset() -> None:
    impl = implemented_names()
    assert "search_regulations" in impl
    assert "escalate_to_human" in impl
    assert "extract_document" in impl
    assert "request_document" in impl
    assert "get_case" in impl
    assert "check_deadlines" in impl
    assert "search_flights" not in impl


@pytest.mark.asyncio
async def test_fail_closed_stub_refuses_invention() -> None:
    spec = next(s for s in pending_specs() if s.name == "search_flights")
    tool = FailClosedStubTool(spec)
    assert tool.risk == ToolRisk.READ
    result = await tool.run(
        ToolContext(
            tenant_id=uuid4(),
            case_id=uuid4(),
            user_id=uuid4(),
            thread_id="t",
            agent_name="trip_agent",
        ),
        {"query": "LIS-DXB"},
    )
    assert result.data["status"] == "adapter_unavailable"
    assert result.data["requires_human_review"] is True


def test_stub_map_covers_all_pending() -> None:
    stubs = stub_tools_for_pending()
    assert set(stubs) == {s.name for s in pending_specs()}
