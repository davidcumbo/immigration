"""Fase 1: live government search — allowlist, parsing, cache, disabled mode."""

import pytest

from app.adapters.government_search import GovernmentSearchAdapter, is_official_url


class _FakeResponse:
    def __init__(self, status_code: int, content: bytes) -> None:
        self.status_code = status_code
        self.content = content


class _FakeClient:
    def __init__(self, content: bytes, status: int = 200) -> None:
        self._content = content
        self._status = status
        self.calls = 0

    async def get(self, url, **kwargs):
        self.calls += 1
        return _FakeResponse(self._status, self._content)


HTML = b"""<html><head><title>Visa rules</title><style>.x{}</style></head>
<body><script>var x = 1;</script><h1>Work visa</h1><p>Apply online.</p></body></html>"""


def _live(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("GOVERNMENT_SEARCH_ADAPTER", "live")
    from app.core.config import get_settings

    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


@pytest.fixture
def live_env(monkeypatch: pytest.MonkeyPatch):
    yield from _live(monkeypatch)


def test_allowlist_accepts_official_hosts_only() -> None:
    assert is_official_url("https://www.gov.uk/work-visa") is True
    assert is_official_url("https://imigrante.sef.pt/") is False  # sef.pt is not .gov*
    assert is_official_url("https://aima.gov.pt/") is True
    assert is_official_url("https://ec.europa.eu/social") is True
    assert is_official_url("https://www.canada.ca/en.html") is False
    assert is_official_url("https://www.canada.gc.ca/en.html") is True
    assert is_official_url("https://example.com/visa") is False
    assert is_official_url("not a url") is False


def test_allowlist_rejects_a_gov_label_anywhere_else() -> None:
    # A "gov" label that is not the official suffix is not official.
    assert is_official_url("https://gov.evil.com/visa") is False
    assert is_official_url("https://fake.gov.phishing.com/visa") is False
    assert is_official_url("https://www.gov.uk.evil.com/visa") is False
    assert is_official_url("https://gov.uk.evil.com/visa") is False
    assert is_official_url("https://www.usa.gov/visa") is True
    assert is_official_url("https://www.gov.au/visa") is True


class _RedirectResponse:
    def __init__(self, status_code: int, content: bytes = b"", headers=None) -> None:
        self.status_code = status_code
        self.content = content
        self.headers = headers or {}


class _RedirectClient:
    """Answers each URL from a script: {url: _RedirectResponse}."""

    def __init__(self, script: dict[str, _RedirectResponse]) -> None:
        self._script = script
        self.calls: list[str] = []

    async def get(self, url, **kwargs):
        self.calls.append(url)
        return self._script[url]


@pytest.mark.asyncio
async def test_redirect_to_another_official_host_is_followed(live_env) -> None:
    client = _RedirectClient(
        {
            "https://www.gov.uk/old": _RedirectResponse(
                302, headers={"location": "https://www.gov.uk/work-visa"}
            ),
            "https://www.gov.uk/work-visa": _RedirectResponse(200, HTML),
        }
    )
    adapter = GovernmentSearchAdapter(client=client)  # type: ignore[arg-type]
    out = await adapter.fetch_page("https://www.gov.uk/old")
    assert out["status"] == "ok"
    assert client.calls == [
        "https://www.gov.uk/old",
        "https://www.gov.uk/work-visa",
    ]


@pytest.mark.asyncio
async def test_redirect_off_the_allowlist_is_refused(live_env) -> None:
    client = _RedirectClient(
        {
            "https://www.gov.uk/old": _RedirectResponse(
                302, headers={"location": "https://evil.example/visa"}
            ),
        }
    )
    adapter = GovernmentSearchAdapter(client=client)  # type: ignore[arg-type]
    out = await adapter.fetch_page("https://www.gov.uk/old")
    assert out["status"] == "refused"
    assert out["error"] == "redirect_to_non_official_host"
    assert client.calls == ["https://www.gov.uk/old"]  # the evil host is never fetched


@pytest.mark.asyncio
async def test_redirect_loop_is_unavailable_not_infinite(live_env) -> None:
    client = _RedirectClient(
        {
            "https://www.gov.uk/loop": _RedirectResponse(
                302, headers={"location": "https://www.gov.uk/loop"}
            ),
        }
    )
    adapter = GovernmentSearchAdapter(client=client)  # type: ignore[arg-type]
    out = await adapter.fetch_page("https://www.gov.uk/loop")
    assert out["status"] == "unavailable"
    assert out["error"] == "too_many_redirects"


@pytest.mark.asyncio
async def test_fetch_parses_text_and_records_access_date(live_env) -> None:
    client = _FakeClient(HTML)
    adapter = GovernmentSearchAdapter(client=client)  # type: ignore[arg-type]
    out = await adapter.fetch_page("https://www.gov.uk/work-visa")
    assert out["status"] == "ok"
    assert out["title"] == "Visa rules"
    assert "Work visa" in out["text"]
    assert "Apply online." in out["text"]
    assert "var x = 1" not in out["text"]
    assert out["accessed_at"]
    assert out["from_cache"] is False


@pytest.mark.asyncio
async def test_second_fetch_comes_from_cache(live_env) -> None:
    client = _FakeClient(HTML)
    adapter = GovernmentSearchAdapter(client=client)  # type: ignore[arg-type]
    first = await adapter.fetch_page("https://www.gov.uk/work-visa")
    second = await adapter.fetch_page("https://www.gov.uk/work-visa")
    assert client.calls == 1
    assert second["from_cache"] is True
    assert second["text"] == first["text"]


@pytest.mark.asyncio
async def test_non_official_host_is_refused_without_a_request(live_env) -> None:
    client = _FakeClient(HTML)
    adapter = GovernmentSearchAdapter(client=client)  # type: ignore[arg-type]
    out = await adapter.fetch_page("https://example.com/visa")
    assert out["status"] == "refused"
    assert out["error"] == "host_not_on_official_allowlist"
    assert client.calls == 0


@pytest.mark.asyncio
async def test_http_failure_is_unavailable_not_an_exception(live_env) -> None:
    client = _FakeClient(b"", status=404)
    adapter = GovernmentSearchAdapter(client=client)  # type: ignore[arg-type]
    out = await adapter.fetch_page("https://www.gov.uk/missing")
    assert out["status"] == "unavailable"
    assert out["error"] == "http_404"


@pytest.mark.asyncio
async def test_disabled_adapter_refuses(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GOVERNMENT_SEARCH_ADAPTER", "disabled")
    from app.core.config import get_settings

    get_settings.cache_clear()
    try:
        client = _FakeClient(HTML)
        adapter = GovernmentSearchAdapter(client=client)  # type: ignore[arg-type]
        out = await adapter.fetch_page("https://www.gov.uk/work-visa")
        assert out["status"] == "refused"
        assert out["error"] == "government_search_disabled"
        assert client.calls == 0
    finally:
        get_settings.cache_clear()
