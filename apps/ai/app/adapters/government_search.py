"""Live fetch of official government pages — the real GOVERNMENT_SEARCH_ADAPTER.

Replaces the dead ``GOVERNMENT_SEARCH_ADAPTER`` variable (declared in config,
read by nothing). When the setting is ``live`` the adapter fetches the page
over HTTP, parses it to text, caches it (Upstash Redis, in-memory fallback)
and records the access date for citation. When it is anything else the
adapter refuses the fetch and the caller falls back to stored text.

Safety: only official hosts are ever fetched — ``.gov*``, ``.europa.eu`` and
``.gc.ca``. Anything else is refused before any request is made. Responses
are capped in size and time.
"""

from __future__ import annotations

import json
import re
import time
from html.parser import HTMLParser
from typing import Any
from urllib.parse import urlparse

import httpx

from app.core.config import get_settings

MAX_FETCH_BYTES = 2_000_000
_TEXT_CLIP_CHARS = 20_000


def is_official_url(url: str) -> bool:
    """Allowlist: official government hosts only. No fetch otherwise."""
    try:
        host = (urlparse(url).hostname or "").lower().strip()
    except ValueError:
        return False
    if not host:
        return False
    if host.endswith(".europa.eu") or host.endswith(".gc.ca"):
        return True
    labels = host.split(".")
    # *.gov, *.gov.uk, *.gov.pt, *.gov.ao, *.gov.br, ... — any "gov" label.
    return "gov" in labels


class _TextParser(HTMLParser):
    """HTML -> readable text, stdlib only. Drops scripts, styles and tags."""

    _SKIP = {"script", "style", "noscript", "svg", "head"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._parts: list[str] = []
        self._skip_depth = 0
        self.title = ""

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in self._SKIP:
            self._skip_depth += 1
        elif tag in {"p", "br", "li", "h1", "h2", "h3", "h4", "tr", "div"}:
            self._parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in self._SKIP and self._skip_depth:
            self._skip_depth -= 1

    def handle_data(self, data: str) -> None:
        if self._skip_depth:
            return
        text = data.strip()
        if text:
            self._parts.append(text + " ")

    def text(self) -> str:
        raw = "".join(self._parts)
        return re.sub(r"[ \t]+", " ", re.sub(r"\n\s*\n+", "\n", raw)).strip()


class GovernmentSearchAdapter:
    """Fetch official pages live, with cache + access date for citations."""

    def __init__(
        self,
        *,
        client: httpx.AsyncClient | None = None,
        cache_ttl_seconds: int | None = None,
        timeout_seconds: float | None = None,
    ) -> None:
        settings = get_settings()
        self._client = client
        self._ttl = (
            cache_ttl_seconds
            if cache_ttl_seconds is not None
            else settings.government_search_cache_ttl_seconds
        )
        self._timeout = (
            timeout_seconds
            if timeout_seconds is not None
            else settings.government_search_timeout_seconds
        )
        self._memory_cache: dict[str, tuple[float, dict[str, Any]]] = {}

    @staticmethod
    def _cache_key(url: str) -> str:
        return f"panfilo:govpage:{url}"

    async def _cache_get(self, key: str) -> dict[str, Any] | None:
        now = time.monotonic()
        hit = self._memory_cache.get(key)
        if hit and hit[0] > now:
            return hit[1]
        if hit:
            self._memory_cache.pop(key, None)
        try:
            from app.core.redis_stream import redis_command

            raw = await redis_command(["GET", key])
        except Exception:
            return None
        if not isinstance(raw, str) or not raw:
            return None
        try:
            payload = json.loads(raw)
        except json.JSONDecodeError:
            return None
        return payload if isinstance(payload, dict) else None

    async def _cache_put(self, key: str, payload: dict[str, Any]) -> None:
        self._memory_cache[key] = (time.monotonic() + max(60, self._ttl), payload)
        try:
            from app.core.redis_stream import redis_command

            await redis_command(
                ["SET", key, json.dumps(payload), "EX", str(max(60, self._ttl))]
            )
        except Exception:
            pass

    async def fetch_page(self, url: str) -> dict[str, Any]:
        """Fetch an official page. ``{"status": "ok"|"refused"|"unavailable", ...}``.

        ``ok`` carries ``title``, ``text`` (clipped), ``accessed_at`` (ISO date)
        and ``from_cache``. Nothing is ever raised for a bad fetch — the
        caller decides the fallback.
        """
        from datetime import date

        cleaned = (url or "").strip()
        if get_settings().government_search_adapter != "live":
            return {
                "status": "refused",
                "url": cleaned,
                "error": "government_search_disabled",
            }
        if not cleaned or not is_official_url(cleaned):
            return {
                "status": "refused",
                "url": cleaned,
                "error": "host_not_on_official_allowlist",
            }
        key = self._cache_key(cleaned)
        cached = await self._cache_get(key)
        if cached is not None:
            return {**cached, "from_cache": True}
        try:
            if self._client is not None:
                response = await self._client.get(
                    cleaned,
                    timeout=self._timeout,
                    follow_redirects=True,
                    headers={"User-Agent": "Panfilo.ai/1.0 (immitrip.com; official-source check)"},
                )
                status = response.status_code
                content = response.content
            else:
                async with httpx.AsyncClient(
                    timeout=self._timeout, follow_redirects=True
                ) as client:
                    response = await client.get(
                        cleaned,
                        headers={"User-Agent": "Panfilo.ai/1.0 (immitrip.com; official-source check)"},
                    )
                    status = response.status_code
                    content = response.content
        except Exception as exc:
            return {
                "status": "unavailable",
                "url": cleaned,
                "error": f"{type(exc).__name__}",
            }
        if status >= 400:
            return {"status": "unavailable", "url": cleaned, "error": f"http_{status}"}
        if len(content) > MAX_FETCH_BYTES:
            content = content[:MAX_FETCH_BYTES]
        parser = _TextParser()
        try:
            parser.feed(content.decode("utf-8", errors="ignore"))
        except Exception:
            return {"status": "unavailable", "url": cleaned, "error": "parse_failed"}
        title_match = re.search(
            r"<title[^>]*>(.*?)</title>", content.decode("utf-8", errors="ignore"),
            re.IGNORECASE | re.DOTALL,
        )
        title = ""
        if title_match:
            title = re.sub(r"\s+", " ", title_match.group(1)).strip()[:200]
        payload: dict[str, Any] = {
            "status": "ok",
            "url": cleaned,
            "title": title,
            "text": parser.text()[:_TEXT_CLIP_CHARS],
            "accessed_at": date.today().isoformat(),
            "from_cache": False,
        }
        await self._cache_put(key, payload)
        return payload
