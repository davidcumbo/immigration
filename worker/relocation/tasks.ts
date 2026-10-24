/**
 * The member's whole action plan for the Relocação tab: every task, in the order the plan shows
 * them — what is still to do first (priority, then the nearest date, then the order they were
 * made), what is done last — so one list can hold both the "next" tasks and the completed ones.
 * It reads the same rows as the tasks the dashboard counts (journey_tasks), as the member.
 *
 * Pure: the rows come in, the list goes out. A row the plan cannot show (no id, no title) is left
 * out rather than guessed at, and a value outside what the plan knows becomes its neutral one — an
 * older row, from before the plan had a status, is "to do" or "done" by its old checkbox.
 */

export interface PlanTask {
  id: string;
  title: string;
  status: "todo" | "in_progress" | "blocked" | "done";
  priority: "low" | "normal" | "high" | "urgent";
  due_date: string | null;
  stage: string | null;
  category: string;
  source: string;
}

const STATUSES = ["todo", "in_progress", "blocked", "done"] as const;
const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
const CATEGORIES = ["documents", "legal", "finance", "housing", "work", "study", "health", "travel", "family", "integration", "other"] as const;
const PRIORITY_RANK: Record<PlanTask["priority"], number> = { urgent: 0, high: 1, normal: 2, low: 3 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}/;

/** The columns to ask for, matching PlanTask plus what the order needs. */
export const PLAN_TASK_COLUMNS = "id,title,status,priority,due_date,stage,category,source,is_completed,completed_at";
/** More than a plan holds in practice; the list is bounded, never open-ended. */
export const PLAN_TASK_LIMIT = 300;

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? value as T : fallback;
}

function dateOnly(value: unknown): string | null {
  return typeof value === "string" && DATE.test(value) ? value.slice(0, 10) : null;
}

/** The tasks as the plan shows them, or null when the rows could not be read (never an empty plan that would look real). */
export function orderedPlanTasks(rows: unknown): PlanTask[] | null {
  if (!Array.isArray(rows)) return null;
  const tasks = rows.flatMap((raw, index) => {
    if (!raw || typeof raw !== "object") return [];
    const row = raw as Record<string, unknown>;
    if (typeof row.id !== "string" || !UUID.test(row.id)) return [];
    const title = typeof row.title === "string" ? row.title.trim().slice(0, 200) : "";
    if (!title) return [];
    const status = typeof row.status === "string" && (STATUSES as readonly string[]).includes(row.status)
      ? row.status as PlanTask["status"]
      : row.is_completed === true ? "done" : "todo";
    const task: PlanTask = {
      id: row.id,
      title,
      status,
      priority: oneOf(row.priority, PRIORITIES, "normal"),
      due_date: dateOnly(row.due_date),
      stage: typeof row.stage === "string" && row.stage ? row.stage.slice(0, 40) : null,
      category: oneOf(row.category, CATEGORIES, "other"),
      source: typeof row.source === "string" && row.source ? row.source.slice(0, 20) : "member",
    };
    const completedAt = typeof row.completed_at === "string" ? Date.parse(row.completed_at) : NaN;
    return [{ task, index, completedAt: Number.isFinite(completedAt) ? completedAt : 0 }];
  });
  const open = tasks.filter(({ task }) => task.status !== "done");
  const done = tasks.filter(({ task }) => task.status === "done");
  open.sort((a, b) => (
    PRIORITY_RANK[a.task.priority] - PRIORITY_RANK[b.task.priority]
    || (a.task.due_date ?? "9999-12-31").localeCompare(b.task.due_date ?? "9999-12-31")
    || a.index - b.index
  ));
  done.sort((a, b) => b.completedAt - a.completedAt || a.index - b.index);
  return [...open, ...done].map(({ task }) => task);
}
