"""search_flights / search_hotels — via the edge member tools during an open turn.

A conversation does not start a scrape. The Worker tools return pending or the
weekly base. Nothing invents a price or a booking.
"""

from __future__ import annotations

from typing import Any, Protocol
from uuid import UUID

from app.tools.base import AtomicTool, ToolContext, ToolResult, ToolRisk


class MemberTravelPort(Protocol):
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


_PENDING = (
    "A flight or hotel quote is not available from the weekly base. "
    "Explain that and recommend the official or provider page. "
    "Do not invent a price, a seat or a booking."
)


class SearchFlightsTool(AtomicTool):
    name = "search_flights"
    risk = ToolRisk.READ
    description = "Flight quotes through the edge. Pending when no quote is stored. Never books."

    def __init__(self, port: MemberTravelPort) -> None:
        self._port = port

    async def run(self, ctx: ToolContext, arguments: dict[str, Any]) -> ToolResult:
        return await _travel_search(self, ctx, arguments, kind="flight", edge_name="search_flights")


class SearchHotelsTool(AtomicTool):
    name = "search_hotels"
    risk = ToolRisk.READ
    description = "Lodging quotes through the edge. Pending when no quote is stored. Never books."

    def __init__(self, port: MemberTravelPort) -> None:
        self._port = port

    async def run(self, ctx: ToolContext, arguments: dict[str, Any]) -> ToolResult:
        return await _travel_search(self, ctx, arguments, kind="lodging", edge_name="search_hotels")


async def _travel_search(
    tool: AtomicTool,
    ctx: ToolContext,
    arguments: dict[str, Any],
    *,
    kind: str,
    edge_name: str,
) -> ToolResult:
    if ctx.case_id is None:
        return ToolResult(ok=False, error="case_id is required")
    port = tool._port  # type: ignore[attr-defined]
    if not port.configured:
        return ToolResult(
            ok=True,
            data={
                "status": "adapter_unavailable",
                "pending": True,
                "options": [],
                "message": _PENDING,
                "requires_human_review": False,
                "visa_approval_claimed": False,
            },
            audit_summary={"tool": tool.name, "status": "unconfigured"},
        )
    args = {
        "destination": str(arguments.get("destination") or arguments.get("city") or "")[:80],
        "origin": str(arguments.get("origin") or "")[:80] or None,
        "depart_on": str(arguments.get("depart_on") or arguments.get("check_in") or "")[:20] or None,
        "return_on": str(arguments.get("return_on") or arguments.get("check_out") or "")[:20] or None,
        "kind": kind,
    }
    args = {key: value for key, value in args.items() if value}
    # Prefer the Trip tool names; fall back to the panel travel search.
    for name in (edge_name, "search_travel_options"):
        raw = await port.run(
            tenant_id=ctx.tenant_id,
            case_id=ctx.case_id,
            user_id=ctx.user_id,
            name=name,
            arguments=args if name == "search_travel_options" else {
                key: value for key, value in {
                    "destination": args.get("destination"),
                    "origin": args.get("origin"),
                    "depart_on": args.get("depart_on"),
                    "return_on": args.get("return_on"),
                    "check_in": args.get("depart_on"),
                    "check_out": args.get("return_on"),
                    "city": args.get("destination"),
                }.items() if value
            },
        )
        if raw.get("ok") and isinstance(raw.get("result"), dict):
            result = raw["result"]
            if result.get("status") == "ok":
                data = result.get("result") if isinstance(result.get("result"), dict) else result
                return ToolResult(
                    ok=True,
                    data={
                        "status": "ok",
                        "pending": bool(isinstance(data, dict) and data.get("pending")),
                        "options": (data.get("options") if isinstance(data, dict) else None) or [],
                        "message": (data.get("message") if isinstance(data, dict) else None) or _PENDING,
                        "visa_approval_claimed": False,
                        "booked": False,
                    },
                    audit_summary={"tool": tool.name, "via": name},
                )
    return ToolResult(
        ok=True,
        data={
            "status": "adapter_unavailable",
            "pending": True,
            "options": [],
            "message": _PENDING,
            "visa_approval_claimed": False,
            "booked": False,
        },
        audit_summary={"tool": tool.name, "status": "unavailable"},
    )
