"""Fase 1: the real agent graph — LLM tool-calling loop, HITL interrupt, limits."""

from typing import Any
from uuid import uuid4

import pytest
from langgraph.checkpoint.memory import MemorySaver
from langgraph.types import Command

import app.graphs.agent as agent_module
from app.adapters.pgvector_regulations import EmptyRegulationSearch
from app.adapters.supabase_approvals import InMemoryApprovalAdapter
from app.core.model_client import ModelError, ModelToolCall, ModelTurnResult
from app.graphs.agent import build_agent_graph
from app.tools.base import AtomicTool, ToolContext, ToolResult, ToolRisk
from app.tools.documents import ExtractDocumentTool, RequestDocumentTool, StubOcrAdapter
from app.tools.escalate import EscalateToHumanTool
from app.tools.regulations import SearchRegulationsTool


class FakeReadTool(AtomicTool):
    name = "get_case"
    risk = ToolRisk.READ
    description = "Fake case read."

    async def run(self, ctx: ToolContext, arguments: dict[str, Any]) -> ToolResult:
        return ToolResult(ok=True, data={"status": "ok", "case": {"id": str(ctx.case_id)}})


def _catalog() -> dict[str, AtomicTool]:
    approvals = InMemoryApprovalAdapter()
    return {
        "get_case": FakeReadTool(),
        "request_document": RequestDocumentTool(approvals),
        "escalate_to_human": EscalateToHumanTool(approvals),
    }


def _graph(catalog: dict[str, AtomicTool], **kwargs: Any):
    approvals = InMemoryApprovalAdapter()
    return build_agent_graph(
        catalog=catalog,
        search_regulations=SearchRegulationsTool(EmptyRegulationSearch()),
        extract_document=ExtractDocumentTool(StubOcrAdapter()),
        request_document=RequestDocumentTool(approvals),
        escalate_to_human=EscalateToHumanTool(approvals),
        checkpointer=MemorySaver(),
        **kwargs,
    )


def _state(**overrides: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "tenant_id": str(uuid4()),
        "case_id": str(uuid4()),
        "user_id": str(uuid4()),
        "thread_id": "t-agent",
        "agent": "trip_agent",
        "user_message": "How is my case going?",
        "jurisdiction": "PT",
        "intent": "answer",
        "surface": "social",
    }
    base.update(overrides)
    return base


def _config(thread_id: str = "t-agent") -> dict[str, Any]:
    return {"configurable": {"thread_id": thread_id}}


@pytest.mark.asyncio
async def test_agent_loop_calls_a_tool_then_answers(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = {"n": 0}

    async def fake_model(messages, **_kwargs):
        calls["n"] += 1
        has_tool_result = any(m.get("role") == "tool" for m in messages)
        if has_tool_result:
            return ModelTurnResult(text="Your case is in review. I checked it above.")
        return ModelTurnResult(
            text="",
            tool_calls=[ModelToolCall(id="c1", name="get_case", arguments={})],
        )

    monkeypatch.setattr(agent_module, "stream_model_turn", fake_model)
    monkeypatch.setattr(agent_module, "model_configured", lambda: True)
    graph = _graph(_catalog())
    out = await graph.ainvoke(_state(), config=_config())
    assert "Your case is in review" in out["answer"]["text"]
    assert out["answer"]["visa_approval_claimed"] is False
    assert calls["n"] == 2
    assert not out.get("errors")


@pytest.mark.asyncio
async def test_second_turn_sees_the_first_turn(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: list[list[dict[str, Any]]] = []

    async def fake_model(messages, **_kwargs):
        seen.append(messages)
        return ModelTurnResult(text="Noted.")

    monkeypatch.setattr(agent_module, "stream_model_turn", fake_model)
    monkeypatch.setattr(agent_module, "model_configured", lambda: True)
    graph = _graph(_catalog())
    await graph.ainvoke(_state(user_message="My destination is Portugal."), config=_config())
    await graph.ainvoke(_state(user_message="And the visa?"), config=_config())
    second_call = seen[1]
    roles = [m.get("role") for m in second_call]
    assert "user" in roles and "assistant" in roles
    assert any("Portugal" in str(m.get("content")) for m in second_call)


@pytest.mark.asyncio
async def test_consequential_tool_interrupts_before_running(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_model(messages, **_kwargs):
        has_tool_result = any(m.get("role") == "tool" for m in messages)
        if has_tool_result:
            return ModelTurnResult(text="Document requested.")
        return ModelTurnResult(
            text="",
            tool_calls=[
                ModelToolCall(
                    id="c1",
                    name="request_document",
                    arguments={"document_type": "passport"},
                )
            ],
        )

    monkeypatch.setattr(agent_module, "stream_model_turn", fake_model)
    monkeypatch.setattr(agent_module, "model_configured", lambda: True)
    graph = _graph(_catalog())
    out = await graph.ainvoke(_state(), config=_config("t-hitl"))
    assert "__interrupt__" in out
    payload = out["__interrupt__"][0].value
    assert payload["type"] == "hitl_required"
    assert payload["tool"] == "request_document"
    # Nothing ran yet: no approval exists.
    assert not out.get("pending_approval_id")


@pytest.mark.asyncio
async def test_hitl_resume_approved_runs_the_tool(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_model(messages, **_kwargs):
        has_tool_result = any(m.get("role") == "tool" for m in messages)
        if has_tool_result:
            return ModelTurnResult(text="Requested — waiting for the member to confirm.")
        return ModelTurnResult(
            text="",
            tool_calls=[
                ModelToolCall(
                    id="c1",
                    name="request_document",
                    arguments={"document_type": "passport"},
                )
            ],
        )

    monkeypatch.setattr(agent_module, "stream_model_turn", fake_model)
    monkeypatch.setattr(agent_module, "model_configured", lambda: True)
    graph = _graph(_catalog())
    await graph.ainvoke(_state(), config=_config("t-hitl-ok"))
    out = await graph.ainvoke(
        Command(resume={"approved": True}), config=_config("t-hitl-ok")
    )
    assert out.get("pending_approval_id")
    assert "Requested" in out["answer"]["text"]


@pytest.mark.asyncio
async def test_hitl_resume_declined_runs_nothing(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_model(messages, **_kwargs):
        return ModelTurnResult(
            text="",
            tool_calls=[
                ModelToolCall(
                    id="c1",
                    name="request_document",
                    arguments={"document_type": "passport"},
                )
            ],
        )

    monkeypatch.setattr(agent_module, "stream_model_turn", fake_model)
    monkeypatch.setattr(agent_module, "model_configured", lambda: True)
    graph = _graph(_catalog())
    await graph.ainvoke(_state(), config=_config("t-hitl-no"))
    out = await graph.ainvoke(
        Command(resume={"approved": False}), config=_config("t-hitl-no")
    )
    assert not out.get("pending_approval_id")
    assert "not approved" in out["answer"]["text"]


@pytest.mark.asyncio
async def test_max_steps_stops_the_loop(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_model(messages, **_kwargs):
        return ModelTurnResult(
            text="",
            tool_calls=[ModelToolCall(id="c1", name="get_case", arguments={})],
        )

    monkeypatch.setattr(agent_module, "stream_model_turn", fake_model)
    monkeypatch.setattr(agent_module, "model_configured", lambda: True)
    graph = _graph(_catalog(), max_steps=2)
    out = await graph.ainvoke(_state(), config=_config("t-steps"))
    assert out.get("steps_exceeded") is True
    assert "maximum number of tool steps" in out["answer"]["text"]


@pytest.mark.asyncio
async def test_model_failure_is_an_explicit_error_answer(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_model(messages, **_kwargs):
        raise ModelError("model_unavailable")

    monkeypatch.setattr(agent_module, "stream_model_turn", fake_model)
    monkeypatch.setattr(agent_module, "model_configured", lambda: True)
    graph = _graph(_catalog())
    out = await graph.ainvoke(_state(), config=_config("t-model-fail"))
    assert out["answer"]["text"]  # never empty
    assert out["answer"]["refusal_reason"] == "model_unavailable"
    assert out["answer"]["requires_human_review"] is True
    assert "model_unavailable" in (out.get("errors") or [])


@pytest.mark.asyncio
async def test_model_empty_reply_is_an_explicit_error_answer(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_model(messages, **_kwargs):
        return ModelTurnResult(text="   ")

    monkeypatch.setattr(agent_module, "stream_model_turn", fake_model)
    monkeypatch.setattr(agent_module, "model_configured", lambda: True)
    graph = _graph(_catalog())
    out = await graph.ainvoke(_state(), config=_config("t-model-empty"))
    assert out["answer"]["text"]
    assert out["answer"]["refusal_reason"] == "model_empty_response"
