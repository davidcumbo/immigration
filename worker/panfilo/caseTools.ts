/**
 * Tools the AI runtime may run as the member during an open case turn.
 * The Durable Object holds the member JWT only while the chat lock is on.
 * Writes stay out: they go through human approval on the FastAPI path.
 */

export const CASE_SESSION_TOOL_AUTH_HEADER = "x-panfilo-tool-auth";

/** Read tools that keep the Travel Dashboard working when the model is outside the Worker. */
export const RUNTIME_READ_TOOLS = new Set([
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
]);

export function isRuntimeReadTool(name: string): boolean {
  return RUNTIME_READ_TOOLS.has(name);
}
