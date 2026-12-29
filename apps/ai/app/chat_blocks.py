"""Structured chat blocks — the contract between the AI runtime and the
frontend (Fase 2, item 5).

The Panfilo audit (2026-12-28 §4) found the agent only returns plain text
(+ a ``pending_approval_id``). Muse, by contrast, shows things in chat:
images, maps, cards, files. This module is the runtime side of that
contract: every non-text thing the agent wants to show is one typed block,
validated here, rendered by ``src/components/chat/ChatBlockRenderer.tsx``.

Block kinds (``kind``):
- ``text``      — plain/markdown text (the status quo).
- ``file``      — a generated artefact (PDF/DOCX) with a download URL.
- ``table``     — rows/columns (deadlines, costs, leads, campaign metrics).
- ``image``     — an image URL with alt text.
- ``map``       — a place (lat/lng + label) for the frontend map widget.
- ``card``      — a summary card (title, lines, optional metric + CTA).

The frontend must ignore unknown ``kind`` values instead of crashing, so
new kinds can be added without a coordinated deploy.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

BlockKind = Literal["text", "file", "table", "image", "map", "card"]


class ChatBlock(BaseModel):
    """One renderable block. ``kind`` decides the frontend component."""

    kind: BlockKind
    # Free-form payload per kind; validated per-kind by the constructors below.
    data: dict[str, Any] = Field(default_factory=dict)

    @classmethod
    def text(cls, text: str) -> "ChatBlock":
        return cls(kind="text", data={"text": text})

    @classmethod
    def file(
        cls,
        *,
        artifact_id: str,
        title: str,
        filename: str,
        mime_type: str,
        download_url: str,
        size_bytes: int | None = None,
    ) -> "ChatBlock":
        return cls(
            kind="file",
            data={
                "artifact_id": artifact_id,
                "title": title,
                "filename": filename,
                "mime_type": mime_type,
                "download_url": download_url,
                "size_bytes": size_bytes,
            },
        )

    @classmethod
    def table(
        cls,
        *,
        title: str | None = None,
        columns: list[str],
        rows: list[list[str]],
        footnote: str | None = None,
    ) -> "ChatBlock":
        if any(len(row) != len(columns) for row in rows):
            raise ValueError("every table row must have exactly len(columns) cells")
        return cls(
            kind="table",
            data={"title": title, "columns": columns, "rows": rows, "footnote": footnote},
        )

    @classmethod
    def image(cls, *, url: str, alt: str = "", caption: str | None = None) -> "ChatBlock":
        return cls(kind="image", data={"url": url, "alt": alt, "caption": caption})

    @classmethod
    def map(
        cls, *, latitude: float, longitude: float, label: str, zoom: int = 12
    ) -> "ChatBlock":
        if not -90.0 <= latitude <= 90.0 or not -180.0 <= longitude <= 180.0:
            raise ValueError("latitude/longitude out of range")
        return cls(
            kind="map",
            data={"latitude": latitude, "longitude": longitude, "label": label, "zoom": zoom},
        )

    @classmethod
    def card(
        cls,
        *,
        title: str,
        lines: list[str],
        metric: str | None = None,
        metric_label: str | None = None,
        cta_label: str | None = None,
        cta_url: str | None = None,
        tone: Literal["info", "success", "warning"] = "info",
    ) -> "ChatBlock":
        return cls(
            kind="card",
            data={
                "title": title,
                "lines": lines,
                "metric": metric,
                "metric_label": metric_label,
                "cta_label": cta_label,
                "cta_url": cta_url,
                "tone": tone,
            },
        )


class ChatBlockEnvelope(BaseModel):
    """What an agent turn returns alongside (or instead of) plain text.

    ``blocks`` render in order. ``text`` stays for backwards compatibility
    with clients that do not understand blocks yet.
    """

    text: str = ""
    blocks: list[ChatBlock] = Field(default_factory=list)
    # E.g. "artifact_created", "campaign_report", "leads_summary".
    event: str | None = None
