"""Artefact models — Fase 2, item 1 (construir artefactos no chat).

The Panfilo audit found ``generate_form_draft`` only records the *intention*
of a draft. These models are the contract for actually producing a file:
plan -> generate -> review -> deliver, inside one turn.
"""

from __future__ import annotations

from enum import Enum
from typing import Any

from pydantic import BaseModel, Field


class ArtifactFormat(str, Enum):
    PDF = "pdf"
    DOCX = "docx"


class ArtifactAudience(str, Enum):
    """Which surface the artefact belongs to.

    ``trip`` = Social / Panfilo Trip Agent (immitrip.com).
    ``business`` = HIMMIH BUSINESS (business.immitrip.com): advertisers,
    partners, sponsored campaigns and business leads.
    """

    TRIP = "trip"
    BUSINESS = "business"


class ArtifactTemplateId(str, Enum):
    # Trip / Social templates.
    MOTIVATION_LETTER = "motivation_letter"
    EUROPASS_CV = "europass_cv"
    DOCUMENT_CHECKLIST = "document_checklist"
    CASE_SUMMARY = "case_summary"
    # Business templates (HIMMIH BUSINESS).
    SPONSORED_CAMPAIGN_REPORT = "sponsored_campaign_report"
    LEADS_SUMMARY = "leads_summary"
    LEGAL_WORK_CASE_SHEET = "legal_work_case_sheet"


class ArtifactRequest(BaseModel):
    """Ask the runtime to build one artefact from structured data."""

    template: ArtifactTemplateId
    format: ArtifactFormat = ArtifactFormat.PDF
    audience: ArtifactAudience = ArtifactAudience.TRIP
    title: str = Field(min_length=1, max_length=200)
    # Structured data for the template (names, dates, rows...). Never raw
    # free-form model text: the template decides the layout.
    data: dict[str, Any] = Field(default_factory=dict)
    tenant_id: str
    case_id: str | None = None
    # Business only: the campaign / lead the artefact reports on.
    campaign_id: str | None = None
    language: str = Field(default="pt", max_length=5)


class ArtifactResponse(BaseModel):
    """Structured reply the frontend renders as an artefact card."""

    artifact_id: str
    template: ArtifactTemplateId
    format: ArtifactFormat
    audience: ArtifactAudience
    title: str
    filename: str
    mime_type: str
    size_bytes: int
    download_url: str
    # Review verdict from the plan -> generate -> review -> deliver loop.
    review_passed: bool
    review_notes: list[str] = Field(default_factory=list)
    # Markdown source kept for re-render / audit (no PII beyond the case).
    markdown: str


class ArtifactRecord(BaseModel):
    """Stored artefact metadata (returned by GET /v1/ai/artifacts/{id})."""

    artifact_id: str
    template: ArtifactTemplateId
    format: ArtifactFormat
    audience: ArtifactAudience
    title: str
    filename: str
    mime_type: str
    size_bytes: int
    download_url: str
    tenant_id: str
    case_id: str | None = None
    campaign_id: str | None = None
    created_at: str
