"""get_case / check_deadlines / create_case — tenant-scoped; writes are HITL."""

from __future__ import annotations

from typing import Any, Protocol
from uuid import UUID

from app.tools.base import AtomicTool, ToolContext, ToolResult, ToolRisk, bounded_limit, parse_uuid
from app.tools.documents import ApprovalPort

_ALLOWED_CASE_TYPES = frozenset(
    {"tourism", "study", "work", "family", "investment", "residence", "other"}
)


class CaseReadPort(Protocol):
    async def get_case(self, *, tenant_id: UUID, case_id: UUID) -> dict[str, Any] | None: ...

    async def list_deadlines(
        self, *, tenant_id: UUID, case_id: UUID, limit: int = 20
    ) -> list[dict[str, Any]]: ...


class MemberDashboardPort(Protocol):
    """Optional edge bridge: the Travel Dashboard as the member, during an open turn."""

    configured: bool

    async def run(
        self,
        *,
        tenant_id: UUID,
        case_id: UUID,
        user_id: UUID,
        name: str,
        arguments: dict[str, Any] | None = None,
    ) -> dict[str, Any]: ...


class GetCaseTool(AtomicTool):
    name = "get_case"
    risk = ToolRisk.READ
    description = "Load case metadata for the caller's tenant. Never crosses tenants."

    def __init__(self, port: CaseReadPort, member_tools: MemberDashboardPort | None = None) -> None:
        self._port = port
        self._member_tools = member_tools

    async def run(self, ctx: ToolContext, arguments: dict[str, Any]) -> ToolResult:
        case_id_raw = arguments.get("case_id") or ctx.case_id
        if not case_id_raw:
            return ToolResult(ok=False, error="case_id is required")
        case_id = parse_uuid(case_id_raw)
        if case_id is None:
            return ToolResult(ok=False, error="case_id is invalid")
        row = await self._port.get_case(tenant_id=ctx.tenant_id, case_id=case_id)
        if row is None:
            return ToolResult(
                ok=True,
                data={"status": "not_found", "case_id": str(case_id)},
                audit_summary={"tool": self.name, "found": False},
            )
        case = dict(row)
        if self._member_tools is not None and self._member_tools.configured and ctx.case_id is not None:
            dashboard = await self._member_tools.run(
                tenant_id=ctx.tenant_id,
                case_id=case_id,
                user_id=ctx.user_id,
                name="get_dashboard_summary",
                arguments={},
            )
            if dashboard.get("ok") and isinstance(dashboard.get("result"), dict):
                case["journey"] = dashboard["result"]
        return ToolResult(
            ok=True,
            data={"status": "ok", "case": case},
            audit_summary={
                "tool": self.name,
                "found": True,
                "case_status": case.get("status"),
                "journey": "journey" in case,
            },
        )


class CheckDeadlinesTool(AtomicTool):
    name = "check_deadlines"
    risk = ToolRisk.READ
    description = "List checklist/task due dates for a tenant-scoped case."

    def __init__(self, port: CaseReadPort) -> None:
        self._port = port

    async def run(self, ctx: ToolContext, arguments: dict[str, Any]) -> ToolResult:
        case_id_raw = arguments.get("case_id") or ctx.case_id
        if not case_id_raw:
            return ToolResult(ok=False, error="case_id is required")
        case_id = parse_uuid(case_id_raw)
        if case_id is None:
            return ToolResult(ok=False, error="case_id is invalid")
        limit = bounded_limit(arguments.get("limit"))
        rows = await self._port.list_deadlines(
            tenant_id=ctx.tenant_id, case_id=case_id, limit=limit
        )
        return ToolResult(
            ok=True,
            data={"status": "ok", "deadlines": rows, "count": len(rows)},
            audit_summary={"tool": self.name, "count": len(rows)},
        )


class CreateCaseTool(AtomicTool):
    name = "create_case"
    risk = ToolRisk.WRITE
    description = (
        "Propose a new panfilo case draft. Does not insert until a human approves "
        "(or uses panfilo_ensure_personal_case via the authenticated edge path)."
    )

    def __init__(self, approvals: ApprovalPort) -> None:
        self._approvals = approvals

    async def run(self, ctx: ToolContext, arguments: dict[str, Any]) -> ToolResult:
        case_type = str(arguments.get("case_type") or "residence").strip().lower()
        if case_type not in _ALLOWED_CASE_TYPES:
            return ToolResult(ok=False, error="invalid_case_type")
        destination = str(arguments.get("destination_country") or "").strip()[:8] or None
        visa_category = str(arguments.get("visa_category") or "").strip()[:64] or None
        title = str(arguments.get("title") or "").strip()[:120] or None

        # HITL: approvals table requires a case_id FK — use ctx.case_id when proposing
        # an additional case under an existing thread, else refuse (edge ensure_personal_case).
        if ctx.case_id is None:
            return ToolResult(
                ok=False,
                error="case_id context required for create_case HITL queue; use edge ensure_personal_case for first case",
            )

        payload_redacted = {
            "case_type": case_type,
            "destination_country": destination,
            "visa_category": visa_category,
            "title_present": bool(title),
        }
        approval_id = await self._approvals.request_approval(
            tenant_id=ctx.tenant_id,
            case_id=ctx.case_id,
            tool_name=self.name,
            summary=f"Create case draft: {case_type}",
            payload_redacted=payload_redacted,
        )
        return ToolResult(
            ok=True,
            requires_approval=True,
            approval_id=approval_id,
            data={
                "status": "awaiting_human_approval",
                "approval_id": str(approval_id),
                "case_type": case_type,
            },
            audit_summary={"tool": self.name, "approval_id": str(approval_id), "case_type": case_type},
        )
