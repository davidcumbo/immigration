"""escalate_to_human — always HITL; never auto-executes outbound or legal decisions."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from app.tools.base import AtomicTool, ToolContext, ToolResult, ToolRisk
from app.tools.documents import ApprovalPort


class EscalateToHumanTool(AtomicTool):
    name = "escalate_to_human"
    risk = ToolRisk.WRITE
    description = (
        "Queue a human review for low confidence, missing official sources, "
        "or sensitive decisions. Does not change case state until a human acts."
    )

    def __init__(self, approvals: ApprovalPort) -> None:
        self._approvals = approvals

    async def run(self, ctx: ToolContext, arguments: dict[str, Any]) -> ToolResult:
        if ctx.case_id is None:
            return ToolResult(ok=False, error="case_id is required")

        reason = str(arguments.get("reason") or "human_review_required").strip()[:200]
        jurisdiction = str(arguments.get("jurisdiction") or "").strip()[:32] or None
        category = str(arguments.get("category") or "general").strip()[:64]

        payload_redacted = {
            "category": category,
            "reason_code": reason,
            "jurisdiction": jurisdiction,
            "thread_id": ctx.thread_id,
            # Never store free-text user message or document bodies here.
        }
        approval_id = await self._approvals.request_approval(
            tenant_id=ctx.tenant_id,
            case_id=ctx.case_id,
            tool_name=self.name,
            summary=f"Escalate to human: {category} ({reason})",
            payload_redacted=payload_redacted,
        )
        return ToolResult(
            ok=True,
            requires_approval=True,
            approval_id=approval_id,
            data={
                "status": "awaiting_human_approval",
                "approval_id": str(approval_id),
                "category": category,
                "reason": reason,
            },
            audit_summary={
                "tool": self.name,
                "approval_id": str(approval_id),
                "category": category,
                "jurisdiction": jurisdiction,
            },
        )
