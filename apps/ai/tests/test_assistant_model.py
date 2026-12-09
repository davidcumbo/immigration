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
    assert "Do not open with a refusal" in trip
    assert "Ana" in trip
    assert "get_talent_profile" in trip
    assert "Professional Profile" in trip
    assert "silently" in trip
    assert "never tell them you are loading" in trip
    assert "HIMMIH Business" in biz
    assert "offer letters" in biz
    assert "Kubiiko" in biz
    assert "Travel Dashboard" not in biz
    assert "get_talent_profile" not in biz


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
