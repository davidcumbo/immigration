import pytest
from fastapi import HTTPException

from app.core.config import get_settings
from app.main import _require_internal_auth


def _secret(monkeypatch: pytest.MonkeyPatch, value: str) -> None:
    monkeypatch.setenv("AI_RUNTIME_SHARED_SECRET", value)
    get_settings.cache_clear()


@pytest.fixture(autouse=True)
def _clear_settings() -> None:
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def test_runtime_refuses_when_the_secret_is_missing(monkeypatch: pytest.MonkeyPatch) -> None:
    _secret(monkeypatch, "")
    with pytest.raises(HTTPException) as exc:
        _require_internal_auth("Bearer anything")
    assert exc.value.status_code == 401


def test_runtime_refuses_a_wrong_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    _secret(monkeypatch, "expected-secret")
    with pytest.raises(HTTPException) as exc:
        _require_internal_auth("Bearer other-secret")
    assert exc.value.status_code == 401


def test_runtime_accepts_the_matching_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    _secret(monkeypatch, "expected-secret")
    _require_internal_auth("Bearer expected-secret")
