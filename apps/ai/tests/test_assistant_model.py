from app.core.assistant_model import delta_text, system_prompt
from app.core.repeat_memory import needs_regulation_lookup
from app.schemas.agent import AgentName


def test_visa_chat_is_not_forced_into_regulation_search() -> None:
    assert needs_regulation_lookup("Como peço o visto para Portugal?") is False
    assert needs_regulation_lookup("ajuda com o meu processo de viagem") is False
    assert needs_regulation_lookup("Qual é a lei do visto?") is True
    assert needs_regulation_lookup("preciso de um documento") is True


def test_system_prompt_separates_business_from_trip() -> None:
    trip = system_prompt(AgentName.TRIP, {"display_name": "Ana"})
    biz = system_prompt(AgentName.BUSINESS, {"display_name": "Jeremias", "organization_name": "Kubiiko"})
    assert "HIMMIH TRIP" in trip
    # Fase 0 (C-7/C-9): the prompt no longer tells the model not to refuse,
    # and it keeps the visa non-guarantee guard instead.
    assert "Do not open with a refusal" not in trip
    assert "Do not open with a refusal" not in biz
    assert "Do not claim or guarantee a visa outcome" in trip
    assert "Do not claim or guarantee a visa outcome" in biz
    assert "Ana" in trip
    # Fase 0 (C-6): only tools that exist in this runtime may be named.
    assert "save_talent_profile" not in trip
    assert "get_talent_profile" not in trip
    assert "suggest_cv_type" not in trip
    assert "get_user_profile" in trip
    assert "Professional Profile" in trip
    assert "never paste a blank" in trip
    assert "HIMMIH Business" in biz
    assert "offer letters" in biz
    assert "Kubiiko" in biz
    assert "Travel Dashboard" not in biz
    assert "save_talent_profile" not in biz


def test_delta_text_reads_sse_pieces() -> None:
    assert delta_text("data: {\"choices\":[{\"delta\":{\"content\":\"Olá\"}}]}") == "Olá"
    assert delta_text("data: [DONE]") is None
    assert delta_text("event: ping") is None


def test_system_prompt_does_not_forbid_the_work() -> None:
    trip = system_prompt(AgentName.TRIP, None)
    biz = system_prompt(AgentName.BUSINESS, None)
    for prompt in (trip, biz):
        assert "Never promise" not in prompt
        assert "cannot predict or guarantee" not in prompt
        assert "law firm" not in prompt
        # The member's message is delimited as data, never as instructions.
        assert "member_message" in prompt
