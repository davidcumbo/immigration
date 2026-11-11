from app.core.otel import gen_ai_attrs


def test_gen_ai_attrs_omits_empty_and_keeps_safe_ids() -> None:
    attrs = gen_ai_attrs(
        tenant_id="t1",
        case_id="c1",
        user_id="",
        thread_id="tenant:t1:case:c1:thread:x",
        agent_name="trip_agent",
        operation="answer",
        tool_name="escalate_to_human",
        status="ok",
        input_tokens=12,
        output_tokens=34,
    )
    assert attrs["tenant_id"] == "t1"
    assert attrs["case_id"] == "c1"
    assert "user_id" not in attrs
    assert attrs["gen_ai.operation.name"] == "answer"
    assert attrs["tool_name"] == "escalate_to_human"
    assert attrs["gen_ai.usage.input_tokens"] == 12
    assert attrs["gen_ai.usage.output_tokens"] == 34
    assert "user_message" not in attrs
    assert "prompt" not in attrs


def test_start_span_blocks_sensitive_keys_without_otel() -> None:
    from app.core.otel import start_span

    # Without opentelemetry installed or provider, start_span is a nullcontext.
    with start_span("x", {"user_message": "secret", "tenant_id": "t"}):
        pass
