"""Member-scoped READ tools via the edge bridge (Worker holds the JWT).

These keep the Travel Dashboard and Business desk picture available when LangGraph
owns the turn. Writes stay on HITL / confirmation cards — never through this path.
"""

from __future__ import annotations

from typing import Any

from app.tools.base import AtomicTool, ToolContext, ToolResult, ToolRisk
from app.tools.cases import MemberDashboardPort


class EdgeMemberReadTool(AtomicTool):
    """Proxy one allowlisted edge read tool by name."""

    def __init__(
        self,
        *,
        name: str,
        description: str,
        port: MemberDashboardPort,
        risk: ToolRisk = ToolRisk.READ,
    ) -> None:
        self.name = name
        self.description = description
        self.risk = risk
        self._port = port

    async def run(self, ctx: ToolContext, arguments: dict[str, Any]) -> ToolResult:
        if not self._port.configured:
            return ToolResult(
                ok=True,
                data={
                    "status": "adapter_unavailable",
                    "tool": self.name,
                    "message": (
                        f"Edge tool '{self.name}' is not configured. "
                        "Refuse invented results; answer from context or escalate_to_human."
                    ),
                },
                audit_summary={"tool": self.name, "status": "unconfigured"},
            )
        if ctx.case_id is None:
            return ToolResult(ok=False, error="case_id is required")
        out = await self._port.run(
            tenant_id=ctx.tenant_id,
            case_id=ctx.case_id,
            user_id=ctx.user_id,
            name=self.name,
            arguments=arguments if isinstance(arguments, dict) else {},
        )
        if not out.get("ok"):
            return ToolResult(
                ok=True,
                data={
                    "status": "unavailable",
                    "tool": self.name,
                    "error": out.get("error") or "edge_tools_failed",
                },
                audit_summary={"tool": self.name, "status": "unavailable"},
            )
        result = out.get("result")
        return ToolResult(
            ok=True,
            data={"status": "ok", "tool": self.name, "result": result},
            audit_summary={"tool": self.name, "status": "ok", "via": "edge"},
        )


def social_edge_read_tools(port: MemberDashboardPort) -> dict[str, EdgeMemberReadTool]:
    """Social / trip desk reads the runtime may call through the edge."""
    specs = (
        ("get_pending_tasks", "List open action-plan tasks for the member's journey."),
        ("get_dashboard_summary", "Compact Travel Dashboard snapshot (progress, next tasks)."),
        ("get_document_checklist", "Document checklist status for the journey."),
        ("get_budget_summary", "Budget totals and items for the relocation plan."),
        ("get_relocation_plan", "Current relocation plan (destination, stage, goal)."),
        ("get_user_profile", "Account profile facts the member already saved."),
        ("search_jobs", "Search HIMMIH TRIP job listings matching the query."),
        ("search_groups", "Search community groups of compatriots."),
        ("search_specialists", "Search verified specialists on HIMMIH TRIP."),
        ("search_accommodation", "Search published places to stay."),
        ("search_products", "Search HIMMIH BUY products."),
        ("search_education", "Search schools, universities and language courses."),
        ("search_mentors", "Search video mentoring sessions with specialists."),
        ("search_immigration_sources", "Search curated official immigration sources."),
        ("get_specialist_services", "List bookable services for a specialist."),
        ("get_service_slots", "Free slots for a specialist service."),
        ("get_booking_status", "Status of a booking the member already made."),
        ("get_quote_requests", "Status of Modo PANFILO.ai specialist quote requests."),
        ("get_week_checklist", "This week's visa × docs × tasks checklist."),
        ("get_arrival_checklist", "Post-arrival checklist for the destination."),
    )
    return {
        name: EdgeMemberReadTool(name=name, description=description, port=port)
        for name, description in specs
    }


def business_edge_read_tools(port: MemberDashboardPort) -> dict[str, EdgeMemberReadTool]:
    """Business desk reads — require Worker allowlist + business executor dispatch.

    Fase 1: the full 28-tool edge allowlist (``BUSINESS_RUNTIME_READ_TOOLS`` in
    ``worker/panfilo/caseTools.ts``). The previous 19-tool subset left
    get_product, get_application, list_ads, list_ads_creatives,
    get_ads_campaign, list_ads_ad_sets, list_ads_team, get_ads_account and
    get_relocation_case unofferable even though the edge already allows them.
    """
    specs = (
        ("get_case_desk", "Desk picture: inbox, tasks, deadlines, document gaps, productivity."),
        ("list_emigration_cases", "List emigration/visa cases for the organization."),
        ("get_emigration_case", "Open one emigration/visa case for the organization."),
        ("list_pending_case_approvals", "HITL approvals waiting on the case desk."),
        ("search_emigration_regulations", "Official emigration/visa rules with citations."),
        ("get_sales_overview", "Shop sales overview for the organization."),
        ("list_products", "List shop products for the organization."),
        ("get_product", "One shop product for the organization."),
        ("list_orders", "List shop orders for the organization."),
        ("get_hiring_overview", "Hiring / Talent overview for the organization."),
        ("list_applications", "List job applications for the organization."),
        ("get_application", "One job application for the organization."),
        ("search_talents", "Search discoverable HIMMIH Talent profiles."),
        ("get_relocation_overview", "Relocation product overview for the organization."),
        ("list_relocation_cases", "List relocation cases for the organization."),
        ("get_relocation_case", "Open one relocation case for the organization."),
        ("get_ads_overview", "HIMMIH Ads account overview."),
        ("list_ads_campaigns", "List Ads campaigns for the linked account."),
        ("list_ads", "List Ads (creatives running in campaigns) for the linked account."),
        ("list_ads_creatives", "List Ads creatives (library) for the linked account."),
        ("get_ads_campaign", "One Ads campaign for the linked account."),
        ("list_ads_ad_sets", "List Ads ad sets (placements + audience) for the linked account."),
        ("get_ads_report", "Ads performance report."),
        ("get_ads_billing", "Ads billing / balance snapshot."),
        ("list_ads_team", "Ads account team roles (never names or contacts)."),
        ("get_ads_account", "Linked Ads account summary: status, currency, verification, role."),
        ("get_community_pulse", "Public community groups pulse for strategy (no message quotes)."),
        ("get_audience_insights", "Rounded HIMMIH TRIP audience totals (groups of 20+)."),
    )
    return {
        name: EdgeMemberReadTool(name=name, description=description, port=port)
        for name, description in specs
    }
