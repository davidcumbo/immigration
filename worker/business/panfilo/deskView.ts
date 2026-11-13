/** What the case desk may show. Revenue, a visa probability and a signature are never invented. */

export interface CaseDeskView {
  available: boolean;
  uploads: number;
  forms: number;
  email: "unavailable";
  messaging: "unavailable";
  cases: number;
  openCases: number;
  openTasks: number;
  tasksWithOwner: number;
  pendingDocuments: number;
  pendingApprovals: number;
  cycleTimeDays: number | null;
  revenue: null;
  invoicing: "unavailable";
  deadlines: Array<{ title: string; dueAt: string; overdue: boolean }>;
  documentIssues: Array<{ documentType: string; status: string; issues: string[] }>;
  missingChecklist: number;
  documentGapPercent: number | null;
  visaProbability: null;
  notAVisaDecision: true;
  signed: false;
}

function count(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function optionalCount(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function shapeCaseDesk(raw: unknown): CaseDeskView {
  const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const inbox = value.inbox && typeof value.inbox === "object" ? value.inbox as Record<string, unknown> : {};
  const productivity = value.productivity && typeof value.productivity === "object" ? value.productivity as Record<string, unknown> : {};
  const audit = value.audit && typeof value.audit === "object" ? value.audit as Record<string, unknown> : {};
  const deadlines = Array.isArray(value.deadlines) ? value.deadlines : [];
  const issues = Array.isArray(value.document_issues) ? value.document_issues : [];
  return {
    available: true,
    uploads: count(inbox.uploads),
    forms: count(inbox.forms),
    email: "unavailable",
    messaging: "unavailable",
    cases: count(productivity.cases),
    openCases: count(productivity.open_cases),
    openTasks: count(productivity.open_tasks),
    tasksWithOwner: count(productivity.tasks_with_owner),
    pendingDocuments: count(productivity.pending_documents),
    pendingApprovals: count(productivity.pending_approvals),
    cycleTimeDays: optionalCount(productivity.cycle_time_days),
    revenue: null,
    invoicing: "unavailable",
    deadlines: deadlines.slice(0, 20).map((row) => {
      const item = row && typeof row === "object" ? row as Record<string, unknown> : {};
      return {
        title: String(item.title || "").slice(0, 160),
        dueAt: String(item.due_at || "").slice(0, 40),
        overdue: item.overdue === true,
      };
    }),
    documentIssues: issues.slice(0, 20).map((row) => {
      const item = row && typeof row === "object" ? row as Record<string, unknown> : {};
      const labels = Array.isArray(item.issues) ? item.issues.filter((issue) => typeof issue === "string").slice(0, 6) : [];
      return {
        documentType: String(item.document_type || "").slice(0, 60),
        status: String(item.status || "").slice(0, 20),
        issues: labels,
      };
    }),
    missingChecklist: count(value.missing_checklist),
    documentGapPercent: optionalCount(audit.document_gap_percent),
    visaProbability: null,
    notAVisaDecision: true,
    signed: false,
  };
}
