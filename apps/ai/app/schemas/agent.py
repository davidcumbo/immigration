"""Pydantic contracts for agent I/O — citations, confidence, HITL."""

from __future__ import annotations

from datetime import date, datetime
from enum import StrEnum
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field, HttpUrl, field_validator


class AgentName(StrEnum):
    TRIP = "trip_agent"
    BUSINESS = "business_agent"


class ConfidenceLevel(StrEnum):
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"
    UNKNOWN = "unknown"


class Citation(BaseModel):
    """Structured regulatory citation — required for legal/regulatory answers."""

    source_id: UUID | None = None
    jurisdiction: str
    authority: str | None = None
    title: str
    version: str
    effective_from: date | None = None
    effective_to: date | None = None
    official_url: HttpUrl | str | None = None
    section_anchor: str | None = None
    excerpt_hash: str | None = Field(
        default=None,
        description="Hash of cited section text; avoid embedding full sensitive text",
    )


class AgentAnswer(BaseModel):
    """Validated LLM-facing answer envelope. Fail closed on schema errors."""

    agent: AgentName
    text: str
    citations: list[Citation] = Field(default_factory=list)
    confidence: ConfidenceLevel
    jurisdiction: str | None = None
    requires_human_review: bool = False
    refusal_reason: str | None = None
    visa_approval_claimed: bool = Field(
        default=False,
        description="Must always be false; validator rejects true",
    )

    @field_validator("visa_approval_claimed")
    @classmethod
    def _never_claim_visa_approval(cls, value: bool) -> bool:
        if value:
            raise ValueError("Agents must never claim a visa will be approved")
        return value


class NonConformity(BaseModel):
    code: str
    field: str | None = None
    detail: str
    severity: str = "error"


class DocumentExtractionResult(BaseModel):
    document_id: UUID
    document_type: str | None = None
    fields: dict[str, Any] = Field(default_factory=dict)
    confidence: ConfidenceLevel
    non_conformities: list[NonConformity] = Field(default_factory=list)
    requires_human_review: bool = False
    ocr_adapter: str


class HumanApprovalRequest(BaseModel):
    approval_id: UUID
    tenant_id: UUID
    case_id: UUID
    tool_name: str
    summary: str
    payload_redacted: dict[str, Any]
    status: str = "pending"
    created_at: datetime


class QueueEventEnvelope(BaseModel):
    event_id: UUID
    tenant_id: UUID
    case_id: UUID | None = None
    user_id: UUID
    idempotency_key: str
    priority: str = "normal"
    retry_count: int = 0
    created_at: datetime
    trace_id: str | None = None
    span_id: str | None = None
    agent: AgentName
    payload: dict[str, Any]
