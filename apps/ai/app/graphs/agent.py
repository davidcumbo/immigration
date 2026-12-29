"""Real agent graph — LangGraph StateGraph with an LLM tool-calling loop.

Replaces the old single-node intake graph (one node, straight to END, regex
decides). The loop:

    agent -> (tool calls?) -> hitl_gate? -> tools -> agent -> ... -> finalize

- **agent**: the LLM decides which tool to call (native ``tool_calls`` from
  the OpenAI-compatible proxy), with the conversation history windowed from
  the checkpoint. No regex decides anything when the model is configured.
  When the model is *not* configured the node falls back to the deterministic
  intake turn, so the runtime keeps answering instead of failing.
- **tools**: runs the called AtomicTools (read tools execute; write / payment
  / booking / submission tools only queue a HITL approval, as before).
- **hitl_gate**: before any consequential tool runs, ``interrupt()`` pauses
  the graph. Nothing consequential executes in the same turn without an
  explicit resume (``Command(resume={"approved": ...})``).
- **finalize**: builds the answer envelope. A model failure or an empty reply
  becomes an explicit error answer (``model_unavailable`` /
  ``model_empty_response``) — never silent, never empty text.
- **steps**: the loop stops at ``AGENT_MAX_STEPS`` and answers with what it
  has, instead of looping forever.

Surfaces: ``surface="social"`` (trip_agent, personal case) and
``surface="business"`` (business_agent, organisation desk case). The offered
tool set is per-turn and per-surface (see ``app.graphs.business``); the tools
node re-validates the gate before running anything the model asked for.
"""

from __future__ import annotations

import json
from typing import Annotated, Any, Literal, Mapping

from langgraph.graph import END, StateGraph
from langgraph.graph.message import add_messages
from langgraph.types import interrupt

from app.core.answer_text import clip_answer_text, strip_cv_loading_narration
from app.core.assistant_model import system_prompt
from app.core.config import get_settings
from app.core.history import (
    build_history_window,
    message_text,
    summarize_messages,
    to_openai_messages,
)
from app.core.model_client import ModelError, model_configured, stream_model_turn
from app.graphs.business import (
    business_context_block,
    business_system_suffix,
    business_tools_offered,
    is_business_runtime_read_tool,
    is_business_tool_offered,
)
from app.graphs.case_intake import (
    CaseIntakeState,
    run_intake_turn,
    run_tool_intent,
    validate_answer_envelope,
)
from app.graphs.tool_schemas import (
    clean_tool_arguments,
    openai_function_schema,
)
from app.schemas.agent import AgentName, ConfidenceLevel
from app.tools.base import AtomicTool, ToolContext, ToolRisk
from app.tools.documents import ExtractDocumentTool, RequestDocumentTool
from app.tools.escalate import EscalateToHumanTool
from app.tools.regulations import SearchRegulationsTool

try:
    from langchain_core.messages import AIMessage, HumanMessage, ToolMessage
except ImportError:  # pragma: no cover - langgraph always brings langchain-core
    AIMessage = HumanMessage = ToolMessage = None  # type: ignore


class AgentState(CaseIntakeState, total=False):
    """Case intake state + agent loop state. ``messages`` is checkpointed."""

    messages: Annotated[list[Any], add_messages]
    steps: int
    summary: str | None
    done: bool
    surface: str  # "social" | "business"
    org_id: str | None
    products_on: list[str]
    business_context: dict[str, Any]
    degraded_mode: bool
    approval_resume: dict[str, Any] | None
    hitl_approved: bool | None
    steps_exceeded: bool


# Core tools offered on both surfaces (reads + HITL drafts).
_CORE_TOOL_NAMES: frozenset[str] = frozenset(
    {
        "search_regulations",
        "get_case",
        "check_deadlines",
        "create_case",
        "extract_document",
        "validate_document",
        "request_document",
        "generate_form_draft",
        "send_client_message",
        "create_booking_draft",
        "create_invoice",
        "request_payment",
        "create_calendar_event",
        "escalate_to_human",
        "search_flights",
        "search_hotels",
        "read_official_page",
    }
)

# Social read tools (mirror of app.tools.edge_reads.social_edge_read_tools).
SOCIAL_READ_TOOLS: frozenset[str] = frozenset(
    {
        "get_pending_tasks",
        "get_dashboard_summary",
        "get_document_checklist",
        "get_budget_summary",
        "get_relocation_plan",
        "get_user_profile",
        "search_jobs",
        "search_groups",
        "search_specialists",
        "search_accommodation",
        "search_products",
        "search_education",
        "search_mentors",
        "search_immigration_sources",
        "get_specialist_services",
        "get_service_slots",
        "get_booking_status",
        "get_quote_requests",
        "get_week_checklist",
        "get_arrival_checklist",
    }
)

_MODEL_ERROR_TEXT = (
    "I could not reach the assistant model for this turn, so I have no answer "
    "yet. Nothing was sent, paid, booked or filed. A human reviewer should "
    "continue from the case checklist and documents."
)


def offered_tool_names(state: AgentState, catalog: Mapping[str, AtomicTool]) -> list[str]:
    """Per-turn, per-surface tool offer. Never offers what the surface forbids."""
    names = [name for name in sorted(_CORE_TOOL_NAMES) if name in catalog]
    if (state.get("surface") or "social") == "business":
        offered = business_tools_offered(products_on=state.get("products_on"))
        names += [name for name in offered if name in catalog]
    else:
        names += [name for name in sorted(SOCIAL_READ_TOOLS) if name in catalog]
    return names


def _tool_context(state: AgentState) -> ToolContext:
    from uuid import UUID

    resume = state.get("approval_resume") or {}
    approval_id = None
    raw_approval = resume.get("approval_id")
    if raw_approval:
        try:
            approval_id = UUID(str(raw_approval))
        except ValueError:
            approval_id = None
    return ToolContext(
        tenant_id=UUID(state["tenant_id"]),
        case_id=UUID(state["case_id"]) if state.get("case_id") else None,
        user_id=UUID(state["user_id"]),
        thread_id=state["thread_id"],
        agent_name=str(state.get("agent") or AgentName.TRIP.value),
        approval_id=approval_id,
        trace_id=state["thread_id"],
    )


def error_answer(
    agent: AgentName, reason: str, *, text: str = _MODEL_ERROR_TEXT
) -> dict[str, Any]:
    return {
        "text": text,
        "citations": [],
        "confidence": ConfidenceLevel.LOW.value,
        "jurisdiction": None,
        "requires_human_review": True,
        "visa_approval_claimed": False,
        "from_model": False,
        "refusal_reason": reason,
        "agent": agent.value,
    }


def build_agent_graph(
    *,
    catalog: Mapping[str, AtomicTool],
    search_regulations: SearchRegulationsTool,
    extract_document: ExtractDocumentTool,
    request_document: RequestDocumentTool,
    escalate_to_human: EscalateToHumanTool | None = None,
    checkpointer: Any = None,
    max_steps: int | None = None,
) -> Any:
    """Compile the real agent graph on a checkpointer (Postgres or memory)."""
    settings = get_settings()
    step_cap = max_steps if max_steps is not None else settings.agent_max_steps

    async def agent_node(state: AgentState) -> dict[str, Any]:
        steps = int(state.get("steps") or 0) + 1
        agent = AgentName(state.get("agent") or AgentName.TRIP)
        errors: list[str] = list(state.get("errors") or [])
        intent = str(state.get("intent") or "answer")

        # Named mandatory intent / legacy intents keep the deterministic path.
        # The returned state must not re-list "messages": the invoke input
        # already appended them (add_messages would record them twice).
        named = catalog.get(intent)
        if named is not None and intent not in {"answer", "extract", "request_doc"}:
            out = await run_tool_intent(dict(state), named)
            out.pop("messages", None)
            return {**out, "steps": steps, "done": True}
        if intent in {"extract", "request_doc"}:
            out = await run_intake_turn(
                state=dict(state),
                search_regulations=search_regulations,
                extract_document=extract_document,
                request_document=request_document,
                escalate_to_human=escalate_to_human,
                intent=intent,  # type: ignore[arg-type]
            )
            out.pop("messages", None)
            return {**out, "steps": steps, "done": True}

        # No model configured: deterministic intake instead of failing.
        if not model_configured():
            out = await run_intake_turn(
                state=dict(state),
                search_regulations=search_regulations,
                extract_document=extract_document,
                request_document=request_document,
                escalate_to_human=escalate_to_human,
                intent="answer",
            )
            out.pop("messages", None)
            return {**out, "steps": steps, "done": True}

        # --- LLM agent turn, with checkpointed history -------------------
        messages = list(state.get("messages") or [])
        # The current user message must be in the history even when the
        # caller did not append it to the invoke input (main.py does; direct
        # callers may not). Never record it twice.
        pending_human: list[Any] = []
        current_text = (state.get("user_message") or "").strip()
        if current_text:
            last = messages[-1] if messages else None
            last_is_current = (
                last is not None
                and type(last).__name__ == "HumanMessage"
                and message_text(last).strip() == current_text
            )
            if not last_is_current:
                pending_human = [HumanMessage(content=current_text)]
                messages = messages + pending_human
        window, dropped, summary = build_history_window(
            messages, summary=state.get("summary")
        )
        new_summary = state.get("summary")
        if dropped > 0 and not summary:
            dropped_messages = messages[:dropped]
            condensed = await summarize_messages(dropped_messages)
            if condensed:
                new_summary = condensed
                summary = condensed
        system = system_prompt(
            agent,
            state.get("business_context")
            if (state.get("surface") or "social") == "business"
            else state.get("member_context"),
            message=state.get("user_message") or "",
        )
        if (state.get("surface") or "social") == "business":
            block = business_context_block(state.get("business_context"))
            if block:
                system += " " + block
            system += " " + business_system_suffix(
                products_on=state.get("products_on")
            )
        if summary:
            system += (
                "\n\nEarlier in this conversation (summary, do not re-ask what is "
                f"already settled): {summary}"
            )
        offered = offered_tool_names(state, catalog)
        schemas = [openai_function_schema(catalog[name]) for name in offered]
        prompt_messages: list[dict[str, Any]] = [{"role": "system", "content": system}]
        prompt_messages.extend(to_openai_messages(window))
        try:
            result = await stream_model_turn(
                prompt_messages,
                tools=schemas,
                timeout=settings.graph_timeout_seconds,
            )
        except ModelError as exc:
            errors.append(exc.reason)
            return {
                "answer": error_answer(agent, exc.reason),
                "errors": errors,
                "steps": steps,
                "done": True,
                "summary": new_summary,
                "messages": pending_human,
            }
        tool_calls = [
            {"id": call.id, "name": call.name, "args": call.arguments}
            for call in result.tool_calls
        ]
        ai_message = AIMessage(
            content=(result.text or ""),
            tool_calls=tool_calls,  # type: ignore[arg-type]
        )
        update: dict[str, Any] = {
            "messages": pending_human + [ai_message],
            "steps": steps,
            "summary": new_summary,
        }
        if steps >= step_cap and tool_calls:
            update["steps_exceeded"] = True
        return update

    async def tools_node(state: AgentState) -> dict[str, Any]:
        messages = list(state.get("messages") or [])
        last = messages[-1] if messages else None
        calls = getattr(last, "tool_calls", None) or []
        ctx = _tool_context(state)
        offered = set(offered_tool_names(state, catalog))
        tool_messages: list[Any] = []
        errors: list[str] = list(state.get("errors") or [])
        pending_approval_id = state.get("pending_approval_id")
        for call in calls:
            name = call.get("name", "") if isinstance(call, dict) else ""
            call_id = call.get("id", "") if isinstance(call, dict) else ""
            args = call.get("args", {}) if isinstance(call, dict) else {}
            # The product gate runs FIRST for business read tools: a tool
            # whose product is off is not in `offered` for exactly that
            # reason, so the `offered` check below would misreport it as
            # `tool_not_offered`. Unknown names still report tool_not_offered.
            if name not in catalog:
                tool_messages.append(
                    ToolMessage(
                        content=json.dumps(
                            {"status": "tool_not_offered", "tool": name}
                        ),
                        tool_call_id=call_id,
                        name=name,
                    )
                )
                errors.append(f"tool_not_offered:{name}")
                continue
            if (
                (state.get("surface") or "social") == "business"
                and is_business_runtime_read_tool(name)
                and not is_business_tool_offered(name, products_on=state.get("products_on"))
            ):
                tool_messages.append(
                    ToolMessage(
                        content=json.dumps(
                            {"status": "product_not_offered", "tool": name}
                        ),
                        tool_call_id=call_id,
                        name=name,
                    )
                )
                errors.append(f"product_not_offered:{name}")
                continue
            if name not in offered:
                tool_messages.append(
                    ToolMessage(
                        content=json.dumps(
                            {"status": "tool_not_offered", "tool": name}
                        ),
                        tool_call_id=call_id,
                        name=name,
                    )
                )
                errors.append(f"tool_not_offered:{name}")
                continue
            tool = catalog[name]
            try:
                result = await tool.run(ctx, clean_tool_arguments(name, args))
            except Exception as exc:  # a failing tool never kills the turn
                tool_messages.append(
                    ToolMessage(
                        content=json.dumps(
                            {
                                "status": "tool_error",
                                "tool": name,
                                "error": f"{type(exc).__name__}",
                            }
                        ),
                        tool_call_id=call_id,
                        name=name,
                    )
                )
                errors.append(f"tool_error:{name}")
                continue
            if result.requires_approval and result.approval_id:
                pending_approval_id = str(result.approval_id)
            data = dict(result.data or {})
            data["tool"] = name
            tool_messages.append(
                ToolMessage(
                    content=json.dumps(data, default=str)[:4000],
                    tool_call_id=call_id,
                    name=name,
                )
            )
        update: dict[str, Any] = {"messages": tool_messages, "errors": errors}
        if pending_approval_id:
            update["pending_approval_id"] = pending_approval_id
        # A resume approval is spent by this tool run: the next consequential
        # tool call in a later turn must interrupt again, never reuse it.
        update["approval_resume"] = None
        return update

    async def hitl_gate_node(state: AgentState) -> dict[str, Any]:
        messages = list(state.get("messages") or [])
        last = messages[-1] if messages else None
        calls = getattr(last, "tool_calls", None) or []
        agent = AgentName(state.get("agent") or AgentName.TRIP)
        consequential = [
            call
            for call in calls
            if isinstance(call, dict)
            and catalog.get(call.get("name", "")) is not None
            and catalog[call["name"]].requires_human_approval
        ]
        if not consequential:
            return {"hitl_approved": True}
        first = consequential[0]
        name = str(first.get("name", ""))
        redacted_args = {
            key: (True if value not in (None, "", [], {}) else False)
            for key, value in (first.get("args") or {}).items()
        }
        decision = interrupt(
            {
                "type": "hitl_required",
                "tool": name,
                "arguments_present": redacted_args,
                "note": (
                    "This action is consequential (write, message, payment, "
                    "booking or submission). It only runs after a human approves."
                ),
            }
        )
        approved = bool(
            isinstance(decision, dict) and decision.get("approved") is True
        )
        if not approved:
            return {
                "hitl_approved": False,
                "done": True,
                "answer": error_answer(
                    agent,
                    "hitl_declined",
                    text=(
                        "This action waits for a person — it was not approved, "
                        "so nothing was sent, paid, booked or filed."
                    ),
                ),
            }
        return {"hitl_approved": True, "approval_resume": decision}

    async def finalize_node(state: AgentState) -> dict[str, Any]:
        if state.get("answer"):
            # Legacy / error path already has an answer: keep it in the
            # checkpointed history so the next turn still sees it.
            answer = state["answer"] or {}
            text = str(answer.get("text") or "")
            messages = list(state.get("messages") or [])
            last_text = message_text(messages[-1]) if messages else ""
            if text and text != last_text:
                return {"done": True, "messages": [AIMessage(content=text)]}
            return {"done": True}
        agent = AgentName(state.get("agent") or AgentName.TRIP)
        messages = list(state.get("messages") or [])
        # Only the latest assistant message is this turn's answer. Earlier
        # assistant messages belong to previous turns (or earlier steps) and
        # must never be recycled as the answer when this turn has no text.
        last = messages[-1] if messages else None
        text = (
            message_text(last).strip()
            if last is not None and type(last).__name__ == "AIMessage"
            else ""
        )
        errors: list[str] = list(state.get("errors") or [])
        steps_exceeded = bool(state.get("steps_exceeded"))
        if not text and not steps_exceeded:
            errors.append("model_empty_response")
            answer = error_answer(agent, "model_empty_response")
        else:
            # The step cap is not a model failure: when the last assistant
            # message has no text because the turn stopped mid tool-calling,
            # answer with the stop itself instead of "model_empty_response".
            base_text = text or (
                "I stopped after the maximum number of tool steps for "
                "this turn; ask me to continue if something is missing."
            )
            answer = validate_answer_envelope(
                {
                    "text": clip_answer_text(strip_cv_loading_narration(base_text)),
                    "citations": [],
                    "confidence": ConfidenceLevel.LOW.value,
                    "jurisdiction": state.get("jurisdiction"),
                    "requires_human_review": steps_exceeded,
                    "visa_approval_claimed": False,
                },
                agent,
            ).model_dump(mode="json")
            if steps_exceeded and text:
                answer["text"] += (
                    " (I stopped after the maximum number of tool steps for "
                    "this turn; ask me to continue if something is missing.)"
                )
        return {
            "answer": answer,
            "errors": errors,
            "done": True,
            "messages": (
                []
                if messages
                and type(messages[-1]).__name__ == "AIMessage"
                and message_text(messages[-1]).strip() == str(answer.get("text", "")).strip()
                else [AIMessage(content=answer.get("text", ""))]
            ),
        }

    def route_after_agent(state: AgentState) -> Literal["finalize", "hitl", "tools"]:
        if state.get("done"):
            return "finalize"
        messages = list(state.get("messages") or [])
        last = messages[-1] if messages else None
        calls = getattr(last, "tool_calls", None) or []
        if not calls:
            return "finalize"
        if state.get("steps_exceeded"):
            return "finalize"
        consequential = any(
            isinstance(call, dict)
            and catalog.get(call.get("name", "")) is not None
            and catalog[call["name"]].requires_human_approval
            for call in calls
        )
        resume = state.get("approval_resume") or {}
        if consequential and not resume.get("approved"):
            return "hitl"
        return "tools"

    def route_after_hitl(state: AgentState) -> Literal["finalize", "tools"]:
        if state.get("hitl_approved") is True and not state.get("done"):
            return "tools"
        return "finalize"

    graph: Any = StateGraph(AgentState)
    graph.add_node("agent", agent_node)
    graph.add_node("tools", tools_node)
    graph.add_node("hitl", hitl_gate_node)
    graph.add_node("finalize", finalize_node)
    graph.set_entry_point("agent")
    graph.add_conditional_edges("agent", route_after_agent, ["finalize", "hitl", "tools"])
    graph.add_edge("tools", "agent")
    graph.add_conditional_edges("hitl", route_after_hitl, ["finalize", "tools"])
    graph.add_edge("finalize", END)
    return graph.compile(checkpointer=checkpointer)
