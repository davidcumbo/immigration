"""read_official_page — live fetch of an official page, stored-text fallback.

The edge used to serve only text already stored in ``ai_source_facts``; this
tool now fetches the page live through ``GovernmentSearchAdapter`` (allowlist
``.gov*`` / ``.europa.eu`` / ``.gc.ca``, cached, access date recorded) and
falls back to a stored copy supplied by the caller when the live fetch fails.
"""

from __future__ import annotations

from typing import Any, Protocol

from app.tools.base import AtomicTool, ToolContext, ToolResult, ToolRisk

_TEXT_CLIP_CHARS = 8000


class OfficialPagePort(Protocol):
    async def fetch_page(self, url: str) -> dict[str, Any]:
        """Live fetch. ``{"status": "ok"|"refused"|"unavailable", ...}``."""


class ReadOfficialPageTool(AtomicTool):
    name = "read_official_page"
    risk = ToolRisk.READ
    description = (
        "Read an official government page live (.gov*, .europa.eu, .gc.ca), "
        "with the access date for citation. Falls back to a stored copy when "
        "the live fetch fails. Never invents page content."
    )

    def __init__(self, port: OfficialPagePort) -> None:
        self._port = port

    async def run(self, ctx: ToolContext, arguments: dict[str, Any]) -> ToolResult:
        url = str(arguments.get("url") or "").strip()
        if not url:
            return ToolResult(ok=False, error="url is required")
        fetched = await self._port.fetch_page(url)
        status = fetched.get("status")
        if status == "ok":
            return ToolResult(
                ok=True,
                data={
                    "status": "ok",
                    "tool": self.name,
                    "url": fetched.get("url") or url,
                    "title": fetched.get("title") or "",
                    "text": str(fetched.get("text") or "")[:_TEXT_CLIP_CHARS],
                    "accessed_at": fetched.get("accessed_at"),
                    "from_cache": bool(fetched.get("from_cache")),
                    "source": "live",
                },
                audit_summary={
                    "tool": self.name,
                    "url": url,
                    "from_cache": bool(fetched.get("from_cache")),
                },
            )
        stored_text = str(arguments.get("stored_text") or "").strip()
        if stored_text:
            return ToolResult(
                ok=True,
                data={
                    "status": "ok",
                    "tool": self.name,
                    "url": url,
                    "title": "",
                    "text": stored_text[:_TEXT_CLIP_CHARS],
                    "accessed_at": arguments.get("stored_accessed_at"),
                    "from_cache": False,
                    "source": "stored",
                    "live_fetch_error": fetched.get("error"),
                },
                audit_summary={"tool": self.name, "url": url, "source": "stored"},
            )
        return ToolResult(
            ok=True,
            data={
                "status": "unavailable",
                "tool": self.name,
                "url": url,
                "error": fetched.get("error") or "official_page_unavailable",
                "message": (
                    "The official page could not be read live and no stored "
                    "copy was supplied. Do not invent its content; point to "
                    "the official source instead."
                ),
            },
            audit_summary={"tool": self.name, "url": url, "status": "unavailable"},
        )
