from app.core.specialists import parse_specialist_flags, resolve_specialist


def test_flags_default_off():
    assert parse_specialist_flags(None) == frozenset()
    assert parse_specialist_flags("off") == frozenset()
    assert "job" in parse_specialist_flags("job,document")


def test_resolve_disabled_is_identity_path():
    r = resolve_specialist("Quero um CV e um visto", enabled=frozenset(), forced="job")
    assert r == {"specialist": None, "product_agent": "trip_agent", "reason": "disabled"}


def test_keyword_job_when_enabled():
    enabled = parse_specialist_flags("job,migration")
    assert resolve_specialist("Je veux un CV pour le poste", enabled=enabled)["specialist"] == "job"
    assert resolve_specialist("visto AIMA", enabled=enabled)["specialist"] == "migration"
