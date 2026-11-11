from uuid import uuid4

import pytest

from app.adapters.supabase_cases import InMemoryCaseAdapter
from app.tools.base import ToolContext
from app.adapters.supabase_approvals import InMemoryApprovalAdapter
from app.tools.cases import CheckDeadlinesTool, CreateCaseTool, GetCaseTool
from app.tools.registry import implemented_names
from app.tools.validate_document import ValidateDocumentTool


@pytest.mark.asyncio
async def test_get_case_tenant_isolation() -> None:
    tenant_a = uuid4()
    tenant_b = uuid4()
    case_id = uuid4()
    port = InMemoryCaseAdapter()
    port.cases[str(case_id)] = {
        "id": str(case_id),
        "tenant_id": str(tenant_a),
        "status": "intake",
        "case_type": "study",
    }
    tool = GetCaseTool(port)
    ok = await tool.run(
        ToolContext(
            tenant_id=tenant_a,
            case_id=case_id,
            user_id=uuid4(),
            thread_id="t",
            agent_name="trip_agent",
        ),
        {},
    )
    assert ok.data["status"] == "ok"
    blocked = await tool.run(
        ToolContext(
            tenant_id=tenant_b,
            case_id=case_id,
            user_id=uuid4(),
            thread_id="t",
            agent_name="trip_agent",
        ),
        {},
    )
    assert blocked.data["status"] == "not_found"


@pytest.mark.asyncio
async def test_check_deadlines_ordered() -> None:
    tenant = uuid4()
    case_id = uuid4()
    port = InMemoryCaseAdapter()
    port.deadlines[str(case_id)] = [
        {
            "tenant_id": str(tenant),
            "kind": "task",
            "label": "Submit biometrics",
            "due_at": "2026-12-01T00:00:00Z",
            "status": "open",
        }
    ]
    tool = CheckDeadlinesTool(port)
    result = await tool.run(
        ToolContext(
            tenant_id=tenant,
            case_id=case_id,
            user_id=uuid4(),
            thread_id="t",
            agent_name="business_agent",
        ),
        {},
    )
    assert result.data["count"] == 1
    assert result.data["deadlines"][0]["label"] == "Submit biometrics"


def test_get_case_and_deadlines_marked_implemented() -> None:
    impl = implemented_names()
    assert "get_case" in impl
    assert "check_deadlines" in impl
    assert "create_case" in impl
    assert "validate_document" in impl


@pytest.mark.asyncio
async def test_create_case_queues_hitl() -> None:
    tool = CreateCaseTool(InMemoryApprovalAdapter())
    result = await tool.run(
        ToolContext(
            tenant_id=uuid4(),
            case_id=uuid4(),
            user_id=uuid4(),
            thread_id="t",
            agent_name="trip_agent",
        ),
        {"case_type": "study", "destination_country": "PT"},
    )
    assert result.requires_approval is True
    assert result.data["status"] == "awaiting_human_approval"


@pytest.mark.asyncio
async def test_validate_document_flags_review() -> None:
    tenant = uuid4()
    case_id = uuid4()
    doc_id = uuid4()
    port = InMemoryCaseAdapter()
    port.documents[str(doc_id)] = {
        "id": str(doc_id),
        "tenant_id": str(tenant),
        "case_id": str(case_id),
        "document_type": "passport",
        "status": "needs_review",
        "sha256": "abc",
    }
    port.checklists[str(case_id)] = [
        {
            "tenant_id": str(tenant),
            "code": "passport_upload",
            "label": "Upload passport bio page",
            "status": "pending",
        }
    ]
    tool = ValidateDocumentTool(port)
    result = await tool.run(
        ToolContext(
            tenant_id=tenant,
            case_id=case_id,
            user_id=uuid4(),
            thread_id="t",
            agent_name="business_agent",
        ),
        {"document_id": str(doc_id)},
    )
    assert result.data["requires_human_review"] is True
    assert len(result.data["checklist_matches"]) == 1
