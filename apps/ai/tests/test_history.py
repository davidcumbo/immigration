"""Fase 1: conversation history — token window + summary, never just the last message."""

from langchain_core.messages import AIMessage, HumanMessage

from app.core.history import build_history_window, message_text, to_openai_messages


def _long_message(role: str, char: str, length: int):
    text = char * length
    return HumanMessage(content=text) if role == "user" else AIMessage(content=text)


def test_window_keeps_the_newest_turns_within_budget() -> None:
    messages = [
        _long_message("user", "a", 4000),
        _long_message("assistant", "b", 4000),
        _long_message("user", "c", 4000),
        _long_message("assistant", "d", 4000),
    ]
    window, dropped, summary = build_history_window(messages, max_tokens=2500)
    assert dropped == 2
    assert len(window) == 2
    assert message_text(window[-1]).startswith("d")
    assert summary is None


def test_window_keeps_everything_when_it_fits() -> None:
    messages = [HumanMessage(content="Hello"), AIMessage(content="Hi there.")]
    window, dropped, summary = build_history_window(messages, max_tokens=6000)
    assert dropped == 0
    assert len(window) == 2


def test_summary_is_only_prepended_when_turns_were_dropped() -> None:
    messages = [_long_message("user", "a", 4000), _long_message("assistant", "b", 4000)]
    _, dropped, summary = build_history_window(
        messages, max_tokens=1200, summary="Member wants a Portugal work visa."
    )
    assert dropped == 1
    assert summary == "Member wants a Portugal work visa."
    _, dropped2, summary2 = build_history_window(
        messages, max_tokens=6000, summary="Member wants a Portugal work visa."
    )
    assert dropped2 == 0
    assert summary2 is None


def test_to_openai_messages_preserves_tool_calls() -> None:
    from langchain_core.messages import ToolMessage

    messages = [
        HumanMessage(content="Check my case."),
        AIMessage(
            content="",
            tool_calls=[{"id": "c1", "name": "get_case", "args": {}}],
        ),
        ToolMessage(content='{"status": "ok"}', tool_call_id="c1", name="get_case"),
        AIMessage(content="Done."),
    ]
    converted = to_openai_messages(messages)
    assert [m["role"] for m in converted] == ["user", "assistant", "tool", "assistant"]
    assert converted[1]["tool_calls"][0]["function"]["name"] == "get_case"
    assert converted[2]["tool_call_id"] == "c1"
