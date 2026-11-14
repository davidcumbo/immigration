/**
 * Tools the AI runtime may run as the member during an open case turn.
 * The Durable Object holds the member JWT only while the chat lock is on.
 * Writes stay out: they go through human approval on the FastAPI path.
 */

export const CASE_SESSION_TOOL_AUTH_HEADER = "x-panfilo-tool-auth";

/** Business-only reads: the edge must run these through runBusinessTool with the org id. */
export const BUSINESS_RUNTIME_READ_TOOLS = new Set([
  "get_case_desk",
  "list_emigration_cases",
  "get_emigration_case",
  "list_pending_case_approvals",
  "search_emigration_regulations",
  "get_sales_overview",
  "list_products",
  "get_product",
  "list_orders",
  "get_hiring_overview",
  "list_applications",
  "get_application",
  "search_talents",
  "get_relocation_overview",
  "list_relocation_cases",
  "get_relocation_case",
  "get_ads_overview",
  "list_ads_campaigns",
  "list_ads",
  "list_ads_creatives",
  "get_ads_campaign",
  "list_ads_ad_sets",
  "get_ads_report",
  "get_ads_billing",
  "list_ads_team",
  "get_ads_account",
  "get_community_pulse",
  "get_audience_insights",
]);

/** Read tools that keep Social + Business desks working when the model is outside the Worker. */
export const RUNTIME_READ_TOOLS = new Set([
  // Social / Travel Dashboard
  "get_user_profile",
  "get_relocation_plan",
  "get_dashboard_summary",
  "get_pending_tasks",
  "get_document_checklist",
  "get_budget_summary",
  "search_immigration_sources",
  "compare_destinations",
  "search_jobs",
  "search_travel_options",
  "search_accommodation",
  "search_groups",
  "search_specialists",
  "search_products",
  "search_education",
  "search_mentors",
  "get_specialist_services",
  "get_service_slots",
  "get_booking_status",
  "get_week_checklist",
  "get_arrival_checklist",
  "list_dependents",
  "get_case",
  "check_deadlines",
  "search_regulations",
  "search_flights",
  "search_hotels",
  "search_travel_advisories",
  "search_visa_guidance",
  "search_immigration_statistics",
  "search_processing_times",
  "search_portugal_guidance",
  "search_external_jobs",
  "read_official_page",
  "get_quote_requests",
  // Business desk (reads only — writes stay HITL on the FastAPI / card path)
  ...BUSINESS_RUNTIME_READ_TOOLS,
]);

export function isRuntimeReadTool(name: string): boolean {
  return RUNTIME_READ_TOOLS.has(name);
}

export function isBusinessRuntimeReadTool(name: string): boolean {
  return BUSINESS_RUNTIME_READ_TOOLS.has(name);
}
