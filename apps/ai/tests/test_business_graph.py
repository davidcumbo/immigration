"""Fase 1: Panfilo on HIMMIH BUSINESS — offered-tools gate + surface separation."""

from typing import Any
from uuid import uuid4

import pytest
from langgraph.checkpoint.memory import MemorySaver

import app.graphs.agent as agent_module
from app.adapters.pgvector_regulations import EmptyRegulationSearch
from app.adapters.supabase_approvals import InMemoryApprovalAdapter
from app.core.model_client import ModelToolCall, ModelTurnResult
from app.graphs.agent import build_agent_graph, offered_tool_names
from app.graphs.business import (
    BUSINESS_RUNTIME_READ_TOOLS,
    business_thread_id,
    business_tools_offered,
    is_business_tool_offered,
)
from app.tools.base import AtomicTool, ToolContext, ToolResult, ToolRisk
from app.tools.documents import ExtractDocumentTool, RequestDocumentTool, StubOcrAdapter
from app.tools.edge_reads import EdgeMemberReadTool, business_edge_read_tools
from app.tools.escalate import EscalateToHumanTool
from app.tools.regulations import SearchRegulationsTool


class FakeEdgePort:
    configured = True

    async def run(self, **kwargs: Any) -> dict[str, Any]:
        return {"ok": True, "result": {"tool": kwargs.get("name"), "rows": []}}


def test_business_allowlist_has_28_tools() -> None:
    assert len(BUSINESS_RUNTIME_READ_TOOLS) == 28
    for name in (
        "get_case_desk",
        "list_emigration_cases",
        "get_sales_overview",
        "list_orders",
        "list_applications",
        "search_talents",
        "get_relocation_overview",
        "get_ads_overview",
        "list_ads_campaigns",
        "get_ads_billing",
        "get_community_pulse",
        "get_audience_insights",
    ):
        assert name in BUSINESS_RUNTIME_READ_TOOLS


def test_runtime_exposes_all_28_business_reads() -> None:
    tools = business_edge_read_tools(FakeEdgePort())  # type: ignore[arg-type]
    assert set(tools) == set(BUSINESS_RUNTIME_READ_TOOLS)


def test_products_on_gate_core_only_when_unknown() -> None:
    offered = business_tools_offered(products_on=None)
    assert "get_case_desk" in offered
    assert "list_emigration_cases" in offered
    assert "get_sales_overview" not in offered
    assert "get_ads_overview" not in offered


def test_products_on_gate_opens_only_the_products_on() -> None:
    offered = business_tools_offered(products_on=["market", "ads"])
    assert "get_sales_overview" in offered
    assert "list_orders" in offered
    assert "get_ads_overview" in offered
    assert "list_ads_campaigns" in offered
    assert "search_talents" not in offered  # talent is off
    assert "get_relocation_overview" not in offered  # relocation is off


def test_is_business_tool_offered_respects_both_gates() -> None:
    assert is_business_tool_offered("get_ads_overview", products_on=["ads"]) is True
    assert is_business_tool_offered("get_ads_overview", products_on=["market"]) is False
    assert is_business_tool_offered("list_ads_leads", products_on=["ads"]) is False
    assert is_business_tool_offered("get_case", products_on=["ads"]) is False


def test_business_thread_namespace_never_collides_with_personal() -> None:
    biz = business_thread_id(org_id="org-1", conversation_id="desk")
    assert biz.startswith("biz:org-1:")
    assert "tenant:" not in biz


def test_offered_tools_separate_surfaces() -> None:
    catalog: dict[str, AtomicTool] = {
        **business_edge_read_tools(FakeEdgePort()),  # type: ignore[arg-type]
    }
    social_state: dict[str, Any] = {"surface": "social"}
    business_state: dict[str, Any] = {"surface": "business", "products_on": ["ads"]}
    social_offered = offered_tool_names(social_state, catalog)  # type: ignore[arg-type]
    business_offered = offered_tool_names(business_state, catalog)  # type: ignore[arg-type]
    assert not (set(social_offered) & set(BUSINESS_RUNTIME_READ_TOOLS))
    assert "get_ads_overview" in business_offered
    assert "get_sales_overview" not in business_offered  # market is off


@pytest.mark.asyncio
async def test_business_tool_runs_only_when_its_product_is_on(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def fake_model(messages, **_kwargs):
        has_tool_result = any(m.get("role") == "tool" for m in messages)
        if has_tool_result:
            return ModelTurnResult(text="Checked the desk.")
        return ModelTurnResult(
            text="",
            tool_calls=[
                ModelToolCall(id="c1", name="get_sales_overview", arguments={}),
            ],
        )

    monkeypatch.setattr(agent_module, "stream_model_turn", fake_model)
    monkeypatch.setattr(agent_module, "model_configured", lambda: True)
    approvals = InMemoryApprovalAdapter()
    catalog: dict[str, AtomicTool] = {
        **business_edge_read_tools(FakeEdgePort()),  # type: ignore[arg-type]
    }
    graph = build_agent_graph(
        catalog=catalog,
        search_regulations=SearchRegulationsTool(EmptyRegulationSearch()),
        extract_document=ExtractDocumentTool(StubOcrAdapter()),
        request_document=RequestDocumentTool(approvals),
        escalate_to_human=EscalateToHumanTool(approvals),
        checkpointer=MemorySaver(),
    )
    state: dict[str, Any] = {
        "tenant_id": str(uuid4()),
        "case_id": str(uuid4()),
        "user_id": str(uuid4()),
        "thread_id": "biz:org-1:desk",
        "agent": "business_agent",
        "user_message": "How are sales?",
        "intent": "answer",
        "surface": "business",
        "org_id": "org-1",
        "products_on": ["ads"],  # market is OFF: sales tools must not run
        "business_context": {"organization_name": "Kubiiko"},
    }
    out = await graph.ainvoke(state, config={"configurable": {"thread_id": "biz:org-1:desk"}})
    assert "product_not_offered:get_sales_overview" in (out.get("errors") or [])
    assert out["answer"]["text"]  # the turn still answers, never empty
