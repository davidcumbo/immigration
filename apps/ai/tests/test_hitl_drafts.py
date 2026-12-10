from uuid import uuid4

import pytest

from app.adapters.supabase_approvals import InMemoryApprovalAdapter
from app.tools.base import ToolContext
from app.tools.hitl_drafts import CreateInvoiceTool, GenerateFormDraftTool, SendClientMessageTool
from app.tools.registry import implemented_names, pending_specs


@pytest.mark.asyncio
async def test_generate_form_draft_hitl() -> None:
    tool = GenerateFormDraftTool(InMemoryApprovalAdapter())
    result = await tool.run(
        ToolContext(
            tenant_id=uuid4(),
            case_id=uuid4(),
            user_id=uuid4(),
            thread_id="t",
            agent_name="business_agent",
        ),
        {"form_code": "d7_checklist"},
    )
    assert result.requires_approval is True
    assert result.data["tool"] == "generate_form_draft"


@pytest.mark.asyncio
async def test_send_client_message_requires_channel() -> None:
    tool = SendClientMessageTool(InMemoryApprovalAdapter())
    missing = await tool.run(
        ToolContext(
            tenant_id=uuid4(),
            case_id=uuid4(),
            user_id=uuid4(),
            thread_id="t",
            agent_name="business_agent",
        ),
        {},
    )
    assert missing.ok is False


@pytest.mark.asyncio
async def test_create_invoice_hitl() -> None:
    tool = CreateInvoiceTool(InMemoryApprovalAdapter())
    result = await tool.run(
        ToolContext(
            tenant_id=uuid4(),
            case_id=uuid4(),
            user_id=uuid4(),
            thread_id="t",
            agent_name="business_agent",
        ),
        {"currency": "EUR"},
    )
    assert result.requires_approval is True


def test_travel_search_tools_are_implemented() -> None:
    """Flight/hotel edge tools are no longer adapter_pending stubs."""
    pending = {s.name for s in pending_specs()}
    assert pending == set()
    impl = implemented_names()
    assert "search_flights" in impl
    assert "search_hotels" in impl
    assert "create_invoice" in impl
    assert "generate_form_draft" in impl
