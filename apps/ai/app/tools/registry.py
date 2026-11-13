"""Mandatory AI tool catalogue — adapters only; stubs refuse without inventing APIs."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal

from app.tools.base import AtomicTool, ToolContext, ToolResult, ToolRisk

ToolStatus = Literal["implemented", "adapter_pending"]


@dataclass(frozen=True)
class MandatoryToolSpec:
    name: str
    risk: ToolRisk
    status: ToolStatus
    description: str


# Names from the capacity / Panfilo architecture brief — do not invent endpoints behind them.
MANDATORY_TOOLS: tuple[MandatoryToolSpec, ...] = (
    MandatoryToolSpec("search_regulations", ToolRisk.READ, "implemented", "Official regulatory RAG with citations"),
    MandatoryToolSpec("get_case", ToolRisk.READ, "implemented", "Read case via Supabase adapter"),
    MandatoryToolSpec("create_case", ToolRisk.WRITE, "implemented", "Create case draft (HITL)"),
    MandatoryToolSpec("extract_document", ToolRisk.READ, "implemented", "OCR / extract via adapter"),
    MandatoryToolSpec("validate_document", ToolRisk.READ, "implemented", "Validate fields vs checklist"),
    MandatoryToolSpec("request_document", ToolRisk.EXTERNAL_COMMUNICATION, "implemented", "Request missing doc (HITL)"),
    MandatoryToolSpec("generate_form_draft", ToolRisk.WRITE, "implemented", "Draft form only (HITL)"),
    MandatoryToolSpec("check_deadlines", ToolRisk.READ, "implemented", "List case deadlines"),
    MandatoryToolSpec("search_flights", ToolRisk.READ, "implemented", "Flight quotes via edge — pending when unset"),
    MandatoryToolSpec("search_hotels", ToolRisk.READ, "implemented", "Hotel quotes via edge — pending when unset"),
    MandatoryToolSpec("create_booking_draft", ToolRisk.BOOKING, "implemented", "Booking draft (HITL)"),
    MandatoryToolSpec("send_client_message", ToolRisk.EXTERNAL_COMMUNICATION, "implemented", "Outbound message (HITL)"),
    MandatoryToolSpec("create_invoice", ToolRisk.PAYMENT, "implemented", "Invoice draft (HITL)"),
    MandatoryToolSpec("request_payment", ToolRisk.PAYMENT, "implemented", "Payment request (HITL)"),
    MandatoryToolSpec("create_calendar_event", ToolRisk.WRITE, "implemented", "Calendar draft (HITL)"),
    MandatoryToolSpec("escalate_to_human", ToolRisk.WRITE, "implemented", "Always queues human review"),
)


class FailClosedStubTool(AtomicTool):
    """Refuse until a real adapter is wired — never invents provider results."""

    def __init__(self, spec: MandatoryToolSpec) -> None:
        self.name = spec.name
        self.risk = spec.risk
        self.description = spec.description
        self._spec = spec

    async def run(self, ctx: ToolContext, arguments: dict[str, Any]) -> ToolResult:
        return ToolResult(
            ok=True,
            data={
                "status": "adapter_unavailable",
                "tool": self.name,
                "message": (
                    f"Tool '{self.name}' has no configured adapter. "
                    "Refuse invented results; use existing case checklist/docs/tasks or escalate_to_human."
                ),
                "requires_human_review": self.requires_human_approval or self.risk == ToolRisk.READ,
            },
            audit_summary={
                "tool": self.name,
                "tenant_id": str(ctx.tenant_id),
                "status": "adapter_unavailable",
            },
        )


def implemented_names() -> frozenset[str]:
    return frozenset(s.name for s in MANDATORY_TOOLS if s.status == "implemented")


def pending_specs() -> tuple[MandatoryToolSpec, ...]:
    return tuple(s for s in MANDATORY_TOOLS if s.status == "adapter_pending")


def stub_tools_for_pending() -> dict[str, FailClosedStubTool]:
    return {s.name: FailClosedStubTool(s) for s in pending_specs()}
