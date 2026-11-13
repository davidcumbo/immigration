from uuid import uuid4

import pytest

from app.adapters.edge_member_tools import EdgeMemberToolsAdapter
from app.tools.cases import GetCaseTool


class _Cases:
    async def get_case(self, *, tenant_id, case_id):
        return {"id": str(case_id), "status": "intake", "tenant_id": str(tenant_id)}

    async def list_deadlines(self, *, tenant_id, case_id, limit=20):
        return []


class _Edge:
    configured = True

    async def run(self, **kwargs):
        return {"ok": True, "result": {"status": "ok", "result": {"destination": "PT"}}}


@pytest.mark.asyncio
async def test_get_case_includes_the_member_dashboard_when_the_edge_is_linked() -> None:
    from app.tools.base import ToolContext

    tool = GetCaseTool(_Cases(), _Edge())
    case_id = uuid4()
    out = await tool.run(
        ToolContext(
            tenant_id=uuid4(),
            case_id=case_id,
            user_id=uuid4(),
            thread_id="t",
            agent_name="trip_agent",
        ),
        {},
    )
    assert out.ok
    assert out.data["case"]["journey"]["result"]["destination"] == "PT"


@pytest.mark.asyncio
async def test_edge_tools_refuse_when_unconfigured() -> None:
    adapter = EdgeMemberToolsAdapter(tools_url="", shared_secret="")
    assert adapter.configured is False
    out = await adapter.run(
        tenant_id=uuid4(),
        case_id=uuid4(),
        user_id=uuid4(),
        name="get_dashboard_summary",
    )
    assert out == {"ok": False, "error": "edge_tools_unconfigured"}
