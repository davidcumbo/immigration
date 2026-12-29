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
    # Fase 0 (C-6): the job pack names only tools that exist in the runtime.
    assert "search_jobs" in focused
    assert "get_talent_profile" not in focused
    assert "save_talent_profile" not in focused
    assert "suggest_cv_type" not in focused


def test_all_eight_packs_defined():
    assert len(PANFILO_SPECIALISTS) == 8
    for sid in PANFILO_SPECIALISTS:
        assert sid in SPECIALIST_LABEL
        assert sid in SPECIALIST_PROMPT_PACK
        assert len(SPECIALIST_PROMPT_PACK[sid]) > 20


def test_all_tool_focus_names_exist_in_runtime_catalogue():
    """Fase 0 (C-6): every tool a specialist pack names must exist.

    The catalogue is the mandatory tools plus the social/business edge
    reads the runtime proxies — the same set app/main.py builds.
    """
    from app.tools.edge_reads import business_edge_read_tools, social_edge_read_tools
    from app.tools.registry import MANDATORY_TOOLS

    catalogue = (
        {spec.name for spec in MANDATORY_TOOLS}
        | set(social_edge_read_tools(None))  # type: ignore[arg-type]
        | set(business_edge_read_tools(None))  # type: ignore[arg-type]
    )
    from app.core.specialists import SPECIALIST_TOOL_FOCUS

    for sid, tools in SPECIALIST_TOOL_FOCUS.items():
        for tool in tools:
            assert tool in catalogue, f"{sid} names missing tool {tool}"
    for missing in (
        "get_talent_profile",
        "save_talent_profile",
        "suggest_cv_type",
        "compare_destinations",
        "create_relocation_plan",
    ):
        assert all(missing not in tools for tools in SPECIALIST_TOOL_FOCUS.values())
