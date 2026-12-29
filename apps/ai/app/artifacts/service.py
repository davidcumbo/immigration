"""Artefact service — the plan -> generate -> review -> deliver loop (Fase 2).

One turn of the agent, in code:
1. **Plan**: pick the template for the request (template + audience must
   match — a Business template with ``audience=trip`` is rejected).
2. **Generate**: render Markdown from structured data, then PDF/DOCX.
3. **Review**: automated checks before anything is delivered —
   no unfilled ``[placeholders]``, no visa-outcome guarantee phrasing, no
   empty contact slots, sane length. Failures return ``review_passed=False``
   with notes; nothing is stored.
4. **Deliver**: store in R2 (or local FS in dev) and return the structured
   response the frontend renders as an artefact card.

Human approval (HITL) stays upstream: generating a draft artefact is a
read-only act on case data; *sending* it to a client/partner still goes
through ``panfilo_approvals``.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone

from .models import (
    ArtifactFormat,
    ArtifactRequest,
    ArtifactResponse,
    ArtifactTemplateId,
)
from .render import render_artifact
from .storage import ArtifactStore, StorageNotConfigured, new_artifact_id
from .templates import TEMPLATES, TemplateDataError, render_template

# Phrases that must never appear in a delivered artefact (audit §7.1 /
# ADR 001 §5: never claim a visa will be approved).
_GUARANTEE_RES = [
    re.compile(p, re.IGNORECASE)
    for p in (
        r"visa (will|is guaranteed to) be approved",
        r"visto (será|vai ser) aprovado",
        r"garantimos (a )?aprovação",
        r"guaranteed approval",
        r"100% (de )?sucesso",
    )
]
_PLACEHOLDER_RE = re.compile(r"\[[A-Za-z][^\]]{0,40}\]")


def review_markdown(markdown: str) -> list[str]:
    """Automated review. Returns a list of blocking notes (empty = pass)."""
    notes: list[str] = []
    if _PLACEHOLDER_RE.search(markdown):
        notes.append("unfilled [placeholder] found in generated text")
    for rx in _GUARANTEE_RES:
        if rx.search(markdown):
            notes.append("visa-outcome guarantee phrasing found")
            break
    if len(markdown) > 60_000:
        notes.append("artefact text exceeds 60 000 characters")
    if not markdown.strip():
        notes.append("empty artefact text")
    return notes


class ArtifactService:
    def __init__(self, store: ArtifactStore):
        self.store = store

    async def create(self, request: ArtifactRequest) -> ArtifactResponse:
        spec = TEMPLATES[request.template]
        if spec["audience"] != request.audience:
            raise TemplateDataError(
                f"template {request.template.value} is for audience "
                f"{spec['audience'].value}, got {request.audience.value}"
            )
        markdown = render_template(request.template, request.data)
        notes = review_markdown(markdown)
        if notes:
            return ArtifactResponse(
                artifact_id="",
                template=request.template,
                format=request.format,
                audience=request.audience,
                title=request.title,
                filename="",
                mime_type="",
                size_bytes=0,
                download_url="",
                review_passed=False,
                review_notes=notes,
                markdown=markdown,
            )
        data, mime_type = render_artifact(markdown, request.title, request.format)
        ext = "pdf" if request.format is ArtifactFormat.PDF else "docx"
        artifact_id = new_artifact_id()
        safe_title = re.sub(r"[^A-Za-z0-9_-]+", "-", request.title.strip().lower()) or "artefact"
        filename = f"{safe_title}.{ext}"
        download_url = await self.store.put(
            artifact_id=artifact_id, filename=filename, data=data, mime_type=mime_type
        )
        return ArtifactResponse(
            artifact_id=artifact_id,
            template=request.template,
            format=request.format,
            audience=request.audience,
            title=request.title,
            filename=filename,
            mime_type=mime_type,
            size_bytes=len(data),
            download_url=download_url,
            review_passed=True,
            review_notes=[],
            markdown=markdown,
        )


def utcnow_iso() -> str:
    return datetime.now(timezone.utc).isoformat()
