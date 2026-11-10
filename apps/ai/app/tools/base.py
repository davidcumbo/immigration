"""Atomic tool protocol — write/send/pay/submit tools require HITL."""

from __future__ import annotations

from abc import ABC, abstractmethod
from enum import StrEnum
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field


class ToolRisk(StrEnum):
    READ = "read"
    WRITE = "write"
    EXTERNAL_COMMUNICATION = "external_communication"
    PAYMENT = "payment"
    BOOKING = "booking"
    SUBMISSION = "submission"


HITL_RISKS = frozenset(
    {
        ToolRisk.WRITE,
        ToolRisk.EXTERNAL_COMMUNICATION,
        ToolRisk.PAYMENT,
        ToolRisk.BOOKING,
        ToolRisk.SUBMISSION,
    }
)


class ToolContext(BaseModel):
    tenant_id: UUID
    case_id: UUID | None = None
    user_id: UUID
    thread_id: str
    agent_name: str
    approval_id: UUID | None = None
    trace_id: str | None = None


class ToolResult(BaseModel):
    ok: bool
    data: dict[str, Any] = Field(default_factory=dict)
    error: str | None = None
    requires_approval: bool = False
    approval_id: UUID | None = None
    audit_summary: dict[str, Any] = Field(default_factory=dict)


class AtomicTool(ABC):
    name: str
    risk: ToolRisk
    description: str

    @property
    def requires_human_approval(self) -> bool:
        return self.risk in HITL_RISKS

    @abstractmethod
    async def run(self, ctx: ToolContext, arguments: dict[str, Any]) -> ToolResult:
        raise NotImplementedError
