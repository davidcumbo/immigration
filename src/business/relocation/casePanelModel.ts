import type { SharedDashboard, SharedDashboardProfile } from './types';

/**
 * Tool ids mirror the Painel de Viagem home list (read-only on the case).
 * Owner: do not copy member chat or Programs onto the case — those stay on the member Painel.
 */
export const CASE_PANEL_TOOLS = [
  'relocation',
  'planning',
  'documents',
  'financial',
  'prep',
  'logistics',
  'extra',
] as const;

export type CasePanelTool = (typeof CASE_PANEL_TOOLS)[number];

const READINESS_FIELDS: readonly (keyof SharedDashboardProfile)[] = [
  'origin_country', 'destination_country', 'visa_type', 'current_status', 'purpose',
  'full_name', 'date_of_birth', 'nationality', 'marital_status', 'number_of_dependents',
  'current_country', 'current_city', 'legal_status', 'has_been_in_destination_country',
  'education_level', 'field_of_study', 'institution_name', 'graduation_year',
  'current_job_title', 'years_of_experience', 'professional_field', 'has_job_offer_in_destination',
  'monthly_income_range', 'savings_range', 'has_sponsor',
  'previous_visa_refusal', 'previous_deportation', 'previous_illegal_entry', 'has_valid_visa',
  'goal_type', 'timeline',
];

function filled(value: unknown): boolean {
  if (typeof value === 'boolean') return true;
  if (typeof value === 'number') return value !== 0;
  return value !== undefined && value !== null && value !== '';
}

/** Same readiness idea as the member Painel — share of filled journey profile fields. */
export function casePanelReadinessPercent(profile: SharedDashboardProfile | null | undefined): number {
  if (!profile) return 0;
  const done = READINESS_FIELDS.filter((field) => filled(profile[field])).length;
  return Math.round((done / READINESS_FIELDS.length) * 100);
}

export type CasePanelPhaseId = 'plan' | 'profile' | 'documents' | 'financial' | 'application' | 'travel';

export interface CasePanelPhase {
  id: CasePanelPhaseId;
  progress: number;
  tool: CasePanelTool | 'overview';
}

export interface CasePanelProgress {
  readiness: number;
  overall: number;
  phaseIndex: number;
  phases: CasePanelPhase[];
  nextKind: 'start' | 'discover' | 'profile' | 'generate-docs' | 'documents' | 'financial' | 'prep' | 'logistics';
  statusLabel: string;
  /** Next document that needs work — used for the process "Continue" row title. */
  nextDocumentTitle: string | null;
  /** True when the next document already has an upload (review vs upload copy). */
  nextDocumentUploaded: boolean;
}

/** Income / spent / balance like the member Painel (initial + income − expenses). */
export function casePanelMoneyTotals(dashboard: SharedDashboard): {
  income: number;
  spent: number;
  balance: number | null;
  currency: string | null;
} {
  const profile = dashboard.profile;
  const budget = dashboard.budget;
  const currency = profile?.budget_currency
    ?? budget?.spent[0]?.currency
    ?? budget?.planned[0]?.currency
    ?? budget?.expenses[0]?.currency
    ?? null;
  const income = (budget?.expenses ?? [])
    .filter((item) => item.category === 'income')
    .reduce((sum, item) => sum + Number(item.amount || 0), 0);
  // Prefer shared spent totals (SQL excludes income after money-docs parity migration).
  const spentFromTotals = (budget?.spent ?? []).reduce((sum, row) => sum + Number(row.total || 0), 0);
  const spentFromItems = (budget?.expenses ?? [])
    .filter((item) => item.category !== 'income')
    .reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const spent = (budget?.spent?.length ?? 0) > 0 ? spentFromTotals : spentFromItems;
  const balance = profile?.initial_budget != null
    ? Number(profile.initial_budget) + income - spent
    : null;
  return { income, spent, balance, currency };
}

export function casePanelDocsApprovedCount(dashboard: SharedDashboard): number {
  const docs = dashboard.documents;
  if (docs.items.length >= docs.total && docs.total > 0) {
    return docs.items.filter((doc) => (
      doc.status === 'approved' || doc.status === 'validated' || doc.is_completed
    )).length;
  }
  return docs.approved;
}

/** Progress / next-step model aligned with MyJourneyPage (derived only from shared_dashboard). */
export function casePanelProgress(dashboard: SharedDashboard): CasePanelProgress {
  const profile = dashboard.profile;
  const docs = dashboard.documents;
  const budget = dashboard.budget;
  const logistics = dashboard.logistics ?? {
    packing: { total: 0, packed: 0, items: [] },
    arrival: { total: 0, done: 0, items: [] },
    contacts: [],
  };
  const prepContent = dashboard.plan_outputs?.interview_prep_content ?? null;

  const readiness = casePanelReadinessPercent(profile);
  const approvedCount = casePanelDocsApprovedCount(dashboard);
  const documentApprovalProgress = docs.total > 0
    ? Math.round((approvedCount / docs.total) * 100)
    : 0;
  const realExpenses = (budget.expenses ?? []).filter((item) => item.category !== 'income');
  const financialProgress = profile?.initial_budget || profile?.savings_range
    ? 100
    : realExpenses.length > 0 ? 60 : 0;
  const logisticsItems = logistics.packing.total + logistics.arrival.total;
  const logisticsDone = logistics.packing.packed + logistics.arrival.done;
  const logisticsProgress = logisticsItems > 0 ? Math.round((logisticsDone / logisticsItems) * 100) : 0;
  const planSignals = [
    profile?.origin_country,
    profile?.destination_country,
    profile?.goal_type || profile?.purpose,
    profile?.visa_type,
  ];
  const planProgress = Math.round((planSignals.filter(Boolean).length / planSignals.length) * 100);
  const applicationProgress = profile?.has_valid_visa
    ? 100
    : profile?.current_status === 'Visto Aplicado'
      ? 65
      : prepContent
        ? 35
        : 0;

  const phases: CasePanelPhase[] = [
    { id: 'plan', progress: planProgress, tool: 'overview' },
    { id: 'profile', progress: readiness, tool: 'overview' },
    { id: 'documents', progress: documentApprovalProgress, tool: 'documents' },
    { id: 'financial', progress: financialProgress, tool: 'financial' },
    { id: 'application', progress: applicationProgress, tool: 'prep' },
    { id: 'travel', progress: logisticsProgress, tool: 'logistics' },
  ];
  const overall = Math.round(phases.reduce((sum, phase) => sum + phase.progress, 0) / phases.length);
  const firstIncomplete = phases.findIndex((phase) => phase.progress < 100);
  const phaseIndex = firstIncomplete === -1 ? phases.length - 1 : firstIncomplete;

  const nextRequiredDocument =
    docs.items.find((doc) => doc.status === 'rejected' || doc.status === 'needs_correction')
    || docs.items.find((doc) => !doc.uploaded)
    || docs.items.find((doc) => doc.status !== 'approved' && doc.status !== 'validated' && !doc.is_completed)
    || null;

  let nextKind: CasePanelProgress['nextKind'];
  if (!profile?.planning_stage) nextKind = 'start';
  else if (profile.planning_stage === 'exploring' && (!profile.destination_country || !profile.visa_type)) nextKind = 'discover';
  else if (planProgress < 100 || readiness < 80) nextKind = 'profile';
  else if (docs.total === 0) nextKind = 'generate-docs';
  else if (nextRequiredDocument) nextKind = 'documents';
  else if (financialProgress < 100) nextKind = 'financial';
  else if (applicationProgress < 100) nextKind = 'prep';
  else nextKind = 'logistics';

  const statusLabel = (profile?.current_status || profile?.planning_stage || profile?.current_stage || '—').toString();

  return {
    readiness,
    overall,
    phaseIndex,
    phases,
    nextKind,
    statusLabel,
    nextDocumentTitle: nextRequiredDocument?.title ?? null,
    nextDocumentUploaded: !!nextRequiredDocument?.uploaded,
  };
}

export function casePanelDocsBadge(dashboard: SharedDashboard): string | undefined {
  const docs = dashboard.documents;
  if (docs.total <= 0) return undefined;
  return `${casePanelDocsApprovedCount(dashboard)}/${docs.total}`;
}

export function casePanelMoneyBadge(
  dashboard: SharedDashboard,
  format: (amount: number | null, currency: string | null) => string,
): string | undefined {
  const profile = dashboard.profile;
  if (profile?.initial_budget == null) return undefined;
  const { balance, currency } = casePanelMoneyTotals(dashboard);
  return format(balance, currency);
}
