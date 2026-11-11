"""HITL draft tools — queue approval only; never call payment/booking providers here."""

from __future__ import annotations

from typing import Any

from app.tools.base import AtomicTool, ToolContext, ToolResult, ToolRisk
from app.tools.documents import ApprovalPort


def _hitl_draft_tool(
    *,
    name: str,
    risk: ToolRisk,
    description: str,
    required_fields: tuple[str, ...] = (),
) -> type[AtomicTool]:
    class _Tool(AtomicTool):
        def __init__(self, approvals: ApprovalPort) -> None:
            self._approvals = approvals

        async def run(self, ctx: ToolContext, arguments: dict[str, Any]) -> ToolResult:
            if ctx.case_id is None:
                return ToolResult(ok=False, error="case_id is required")
            for field in required_fields:
                if not str(arguments.get(field) or "").strip():
                    return ToolResult(ok=False, error=f"{field} is required")
            # Store only keys + presence flags — never free-text client message bodies.
            payload_redacted = {
                "keys": sorted(str(k) for k in arguments.keys())[:40],
                **{f"{f}_present": bool(arguments.get(f)) for f in required_fields},
            }
            approval_id = await self._approvals.request_approval(
                tenant_id=ctx.tenant_id,
                case_id=ctx.case_id,
                tool_name=name,
                summary=f"HITL draft: {name}",
                payload_redacted=payload_redacted,
            )
            return ToolResult(
                ok=True,
                requires_approval=True,
                approval_id=approval_id,
                data={
                    "status": "awaiting_human_approval",
                    "approval_id": str(approval_id),
                    "tool": name,
                },
                audit_summary={"tool": name, "approval_id": str(approval_id)},
            )

    _Tool.name = name
    _Tool.risk = risk
    _Tool.description = description
    _Tool.__name__ = "".join(p.title() for p in name.split("_")) + "Tool"
    return _Tool


GenerateFormDraftTool = _hitl_draft_tool(
    name="generate_form_draft",
    risk=ToolRisk.WRITE,
    description="Draft a form for human review; does not submit to any authority.",
    required_fields=("form_code",),
)

SendClientMessageTool = _hitl_draft_tool(
    name="send_client_message",
    risk=ToolRisk.EXTERNAL_COMMUNICATION,
    description="Queue an outbound client message draft; never sends until approved.",
    required_fields=("channel",),
)

CreateBookingDraftTool = _hitl_draft_tool(
    name="create_booking_draft",
    risk=ToolRisk.BOOKING,
    description="Booking draft only; no provider call until human approval.",
    required_fields=("booking_kind",),
)

CreateInvoiceTool = _hitl_draft_tool(
    name="create_invoice",
    risk=ToolRisk.PAYMENT,
    description="Invoice draft; Stripe/provider not invoked here.",
    required_fields=("currency",),
)

RequestPaymentTool = _hitl_draft_tool(
    name="request_payment",
    risk=ToolRisk.PAYMENT,
    description="Payment request draft; no charge until human approval.",
    required_fields=("currency",),
)

CreateCalendarEventTool = _hitl_draft_tool(
    name="create_calendar_event",
    risk=ToolRisk.WRITE,
    description="Calendar event draft for consultant approval.",
    required_fields=("title",),
)
