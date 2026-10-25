import { VISA_PROCESS_STAGES } from '../../lib/visaProcessStages';

/** Fills "{n}"-style placeholders of a translated string. */
export function fill(text: string, values: Record<string, string | number>): string {
  return Object.entries(values).reduce((out, [key, value]) => out.split(`{${key}}`).join(String(value)), text);
}

export const STAGE_IDS: readonly string[] = VISA_PROCESS_STAGES.map((stage) => stage.id);

/** The translation key of a stage's title, or null for an unknown stage. */
export function stageTitleKey(stage: string | null | undefined): string | null {
  return VISA_PROCESS_STAGES.find((candidate) => candidate.id === stage)?.titleKey ?? null;
}

export function stageIndex(stage: string | null | undefined): number {
  return stage ? STAGE_IDS.indexOf(stage) : -1;
}

export const TASK_STATUSES = ['todo', 'in_progress', 'blocked', 'done'] as const;
export const TASK_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export const TASK_CATEGORIES = ['documents', 'legal', 'finance', 'housing', 'work', 'study', 'health', 'travel', 'family', 'integration', 'other'] as const;
export const BUDGET_CATEGORIES = ['visa_fees', 'documents', 'translation', 'travel', 'housing', 'insurance', 'education', 'living', 'legal', 'other'] as const;

const STATUS_KEYS: Record<string, string> = { todo: 'relocStatusTodo', in_progress: 'relocStatusInProgress', blocked: 'relocStatusBlocked', done: 'relocStatusDone' };
const PRIORITY_KEYS: Record<string, string> = { low: 'relocPriorityLow', normal: 'relocPriorityNormal', high: 'relocPriorityHigh', urgent: 'relocPriorityUrgent' };

export const statusKey = (status: string): string => STATUS_KEYS[status] ?? 'relocStatusTodo';
export const priorityKey = (priority: string): string => PRIORITY_KEYS[priority] ?? 'relocPriorityNormal';
export const categoryKey = (category: string): string => `relocCategory_${(TASK_CATEGORIES as readonly string[]).includes(category) ? category : 'other'}`;
export const budgetCategoryKey = (category: string): string => `relocBudgetCat_${(BUDGET_CATEGORIES as readonly string[]).includes(category) ? category : 'other'}`;
export const tierKey = (tier: string): string => ({ free: 'relocTierFree', plus: 'relocTierPlus', premium: 'relocTierPremium', business: 'relocTierBusiness' } as Record<string, string>)[tier] ?? 'relocTierFree';

export function formatMoney(amount: number, currency: string, language: string): string {
  try {
    return new Intl.NumberFormat(language, { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `${Math.round(amount)} ${currency}`;
  }
}

/** A day without a time (YYYY-MM-DD): the calendar day it names, wherever the member is. */
const CALENDAR_DAY = /^\d{4}-\d{2}-\d{2}$/;

export function formatDate(value: string | null | undefined, language: string, withTime = false): string {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  try {
    // "2026-11-03" is midnight UTC: read in the member's zone it was 2 November everywhere west of London.
    const day = CALENDAR_DAY.test(value) ? { timeZone: 'UTC' } : {};
    return new Intl.DateTimeFormat(language, withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium', ...day }).format(date);
  } catch {
    return value.slice(0, 10);
  }
}

/** Today as the date inputs want it (YYYY-MM-DD), in the member's own time zone. */
export function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
