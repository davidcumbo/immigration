from app.core.assistant_model import system_prompt
from app.core.specialists import (
    PANFILO_SPECIALISTS,
    SPECIALIST_LABEL,
    SPECIALIST_PROMPT_PACK,
    parse_specialist_flags,
    resolve_specialist,
    with_specialist_focus_prompt,
)
from app.schemas.agent import AgentName


def test_flags_default_off():
    assert parse_specialist_flags(None) == frozenset()
    assert parse_specialist_flags("off") == frozenset()
    assert "job" in parse_specialist_flags("job,document")
    assert parse_specialist_flags("all") == frozenset(PANFILO_SPECIALISTS)


def test_resolve_disabled_is_identity_path():
    r = resolve_specialist("Quero um CV e um visto", enabled=frozenset(), forced="job")
    assert r == {"specialist": None, "product_agent": "trip_agent", "reason": "disabled"}


def test_keyword_job_when_enabled():
    enabled = parse_specialist_flags("job,migration")
    assert resolve_specialist("Je veux un CV pour le poste", enabled=enabled)["specialist"] == "job"
    assert resolve_specialist("visto AIMA", enabled=enabled)["specialist"] == "migration"


def test_prompt_focus_identity_when_env_off(monkeypatch):
    monkeypatch.delenv("PANFILO_SPECIALISTS", raising=False)
    base = "SYSTEM RULES v1"
    assert with_specialist_focus_prompt(base, "Quero um CV e um visto") == base
    trip = system_prompt(AgentName.TRIP, None)
    assert "SPECIALIST_FOCUS" not in trip
    assert with_specialist_focus_prompt(trip, "CV para o emprego") == trip
    # Passing the member message still keeps identity while the flag is off
    assert system_prompt(AgentName.TRIP, None, message="Preciso do CV") == trip


def test_prompt_focus_appends_job_pack_when_enabled(monkeypatch):
    monkeypatch.setenv("PANFILO_SPECIALISTS", "job")
    focused = with_specialist_focus_prompt("BASE", "Preciso do meu CV")
    assert focused.startswith("BASE")
    assert "JobAgent" in focused
    assert SPECIALIST_PROMPT_PACK["job"][:40] in focused
    assert "get_talent_profile" in focused


def test_all_eight_packs_defined():
    assert len(PANFILO_SPECIALISTS) == 8
    for sid in PANFILO_SPECIALISTS:
        assert sid in SPECIALIST_LABEL
        assert sid in SPECIALIST_PROMPT_PACK
        assert len(SPECIALIST_PROMPT_PACK[sid]) > 20
