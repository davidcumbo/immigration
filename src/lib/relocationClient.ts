import { freshAccessToken } from './freshAccessToken';
import {
  PANFILO_CASE_TYPES, PANFILO_HELP_KINDS, PANFILO_MODES_WANTED, PANFILO_REQUEST_REF, PANFILO_TIME_WINDOWS,
  type PanfiloCaseType, type PanfiloHelpKind, type PanfiloModeWanted, type PanfiloTimeWindow,
} from './panfiloQuotes';
import { isWireRecord, wireOneOf } from './schedulingWire';
import { fetchWithin } from './timeoutSignal';

/**
 * Browser client for the Intelligent Immigration Dashboard (the Relocação tab of the Painel de
 * Viagem) and Panfilo.ai's typed tools. Everything goes through the Worker: the dashboard is one read as the member
 * (relocation_dashboard_v1 + immitrip_entitlements), and a tool call takes the same path the
 * model takes (POST /api/ai/tools/run) — validated, entitlement- and rate-checked, and a change
 * to the plan runs only after the member confirmed the proposal the server minted.
 *
 * No Supabase client here on purpose: the direct-read ratchet (scripts/direct-db-audit.mjs) is
 * at its ceiling, and the member's state must be read fresh every time.
 */

export type TaskStatus = 'todo' | 'in_progress' | 'blocked' | 'done';
export type TaskPriority = 'low' | 'normal' | 'high' | 'urgent';

export interface DashboardTask {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  due_date: string | null;
  stage: string | null;
  category: string;
  source: string;
}

export interface DashboardDocument {
  id: string;
  title: string;
  level: number;
  status: string;
  uploaded: boolean;
  ai_verified: boolean;
}

export interface MoneyTotal {
  currency: string;
  total: number;
}

export interface DashboardMilestone {
  id: string;
  title: string;
  stage: string | null;
  target_date: string | null;
  reached_at: string | null;
}

export interface DashboardNotification {
  id: string;
  type: string;
  title: string | null;
  content: string | null;
  link_path: string | null;
  is_read: boolean;
  created_at: string;
}

export interface DashboardActivity {
  id: string;
  actor: 'member' | 'panfilo' | 'system' | 'staff';
  action: string;
  entity: string;
  entity_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface RelocationDashboard {
  generated_at: string;
  profile: {
    full_name: string | null;
    origin_country: string | null;
    destination_country: string | null;
    nationality: string | null;
    purpose: string | null;
    goal_type: string | null;
    visa_type: string | null;
    current_stage: string | null;
    planning_stage: string | null;
    timeline: string | null;
    travel_date: string | null;
    initial_budget: number | null;
    budget_currency: string | null;
    updated_at: string | null;
  } | null;
  tasks: {
    total: number;
    done: number;
    todo: number;
    in_progress: number;
    blocked: number;
    overdue: number;
    progress_percent: number;
    next: DashboardTask[];
  };
  documents: {
    total: number;
    uploaded: number;
    approved: number;
    needs_correction: number;
    pending: number;
    next: DashboardDocument[];
  };
  budget: {
    items: number;
    planned: MoneyTotal[];
    spent: MoneyTotal[];
    by_category: Array<MoneyTotal & { category: string }>;
  };
  milestones: { reached: number; total: number; upcoming: DashboardMilestone[] };
  notifications: { unread: number; latest: DashboardNotification[] };
  assessment: {
    id: string;
    destination_country: string;
    destination_code: string | null;
    created_at: string;
    summary: string;
    pathways: number;
    top: { name: string; eligibility: string } | null;
  } | null;
  activity: DashboardActivity[];
}

export interface Entitlements {
  tier: 'free' | 'plus' | 'premium' | 'business';
  plan_code: string | null;
  period_end: string | null;
  business_member: boolean;
  features: { assessments_per_month: number; ai_briefing: boolean; job_matching: boolean; dashboard_assistant: boolean };
  usage: { assessments_this_month: number };
}

/** An organization (HIMMIH Business, Relocation product) that asked to follow this member's progress. */
export interface EmployerInvitation {
  id: string;
  organization: { id: string; name: string; verified: boolean };
  destination_country: string;
  role_title: string | null;
  status: 'invited' | 'linked';
  invited_at: string | null;
  linked_at: string | null;
}

export interface RelocationDashboardPayload {
  dashboard: RelocationDashboard;
  entitlements: Entitlements | null;
  employerInvitations: EmployerInvitation[];
  /**
   * The whole action plan — what is still to do first, what is done last — or null when the server
   * could not read it (an older Worker never sends it): the plan then shows the next tasks it was
   * given and offers no longer list.
   */
  allTasks: DashboardTask[] | null;
}

const UNAVAILABLE = 'O painel está temporariamente indisponível. Tenta novamente em instantes.';
/** A read of the panel, or a tool call, never hangs the page: past this it is unavailable for now. */
const REQUEST_TIMEOUT_MS = 15_000;
const unavailable = () => new Error(UNAVAILABLE);

/** The device's IANA zone, or undefined when the runtime cannot say (the server then reads times in the specialist's own). */
function deviceTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

async function authHeaders(userId: string | undefined, withJson: boolean): Promise<Record<string, string>> {
  const token = await freshAccessToken(userId);
  if (!token) throw new Error('Precisas de iniciar sessão.');
  return { Authorization: `Bearer ${token}`, ...(withJson ? { 'Content-Type': 'application/json' } : {}) };
}

function isDashboardTask(value: unknown): value is DashboardTask {
  if (!value || typeof value !== 'object') return false;
  const task = value as Record<string, unknown>;
  return typeof task.id === 'string' && typeof task.title === 'string' && typeof task.status === 'string' && typeof task.priority === 'string';
}

export async function fetchRelocationDashboard(userId?: string): Promise<RelocationDashboardPayload> {
  const response = await fetchWithin('/api/relocation/dashboard', { headers: await authHeaders(userId, false), cache: 'no-store' }, REQUEST_TIMEOUT_MS, unavailable);
  const body = await response.json().catch(() => ({})) as {
    status?: string; dashboard?: RelocationDashboard; entitlements?: Entitlements | null; employer_invitations?: EmployerInvitation[]; tasks_all?: unknown; error?: string;
  };
  if (response.status === 401) throw new Error('Sessão inválida ou expirada. Inicia sessão novamente.');
  if (!response.ok || body.status !== 'ok' || !body.dashboard) throw new Error(typeof body.error === 'string' && body.error ? body.error : UNAVAILABLE);
  return {
    dashboard: body.dashboard,
    entitlements: body.entitlements ?? null,
    employerInvitations: Array.isArray(body.employer_invitations) ? body.employer_invitations : [],
    allTasks: Array.isArray(body.tasks_all) ? body.tasks_all.filter(isDashboardTask) : null,
  };
}

/** Accepts an organization's invitation to follow the member's progress, or ends the sharing. The member's call, every time. */
export async function respondEmployerInvitation(caseId: string, accept: boolean, userId?: string): Promise<void> {
  const response = await fetchWithin('/api/relocation/employer-invitation', {
    method: 'POST',
    headers: await authHeaders(userId, true),
    body: JSON.stringify({ case_id: caseId, accept }),
  }, REQUEST_TIMEOUT_MS, unavailable);
  if (response.status === 401) throw new Error('Sessão inválida ou expirada. Inicia sessão novamente.');
  const body = await response.json().catch(() => ({})) as { status?: string; error?: string };
  if (!response.ok || body.status !== 'ok') throw new Error(typeof body.error === 'string' && body.error ? body.error : UNAVAILABLE);
}

/**
 * What a booking Panfilo.ai proposes would be, as the Worker read it from the platform: the facts the
 * confirmation card shows (worker/ai/tools/registry.ts BookingPreview). The card reads them in the
 * member's own words and zone — the same block as the booking made on the specialist's page.
 */
export interface BookingProposalPreview {
  kind: 'booking';
  serviceId: string;
  serviceTitle: string;
  businessName: string | null;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  minutes: number;
  price: number | null;
  currency: string | null;
  confirmation: 'auto' | 'manual';
  mode: 'standard' | 'video';
  note: string | null;
}

/**
 * Modo PANFILO.ai: the three cards of a request for quotes (worker/ai/tools/registry.ts
 * QuoteRequestPreview, QuoteAcceptPreview, QuoteAdjustPreview). What the server read is what the
 * member confirms: the request card shows the exact text and who receives it, the acceptance card the
 * terms of the quote as the database holds them, the adjustment card the targets that will be asked.
 * The vocabulary of a request (case types, kinds of help, modes, windows, the reference) is the
 * payload's own, in src/lib/panfiloQuotes.ts; only the ranking's reasons are the card's.
 */
/** Why a specialist was ranked (worker/specialists/qualification.ts): codes the page translates, never prose from a model. */
export const PANFILO_REASONS = ['exact_kind', 'verified', 'rating', 'country', 'language'] as const;
export type PanfiloReason = (typeof PANFILO_REASONS)[number];

/** A specialist the request card names: the ranked facts the member chooses on, never a profile. */
export interface QuoteRequestRecipientPreview {
  id: string;
  /** Null when the page's name was only a way to reach it (the Worker strips that): the card says "a specialist". */
  name: string | null;
  verified: boolean;
  reasons: PanfiloReason[];
}

export interface QuoteRequestProposalPreview {
  kind: 'quote_request';
  /** Who the request goes to, in the server's ranked order. */
  recipients: QuoteRequestRecipientPreview[];
  /** The other eligible specialists, ranked, so the member can widen the request to three without a model turn. */
  alternatives: QuoteRequestRecipientPreview[];
  /** The one the server ranks first of all, among the recipients or the alternatives: "only the most qualified". */
  mostQualifiedId: string;
  title: string;
  brief: string;
  caseType: PanfiloCaseType;
  helpKind: PanfiloHelpKind;
  country: string;
  language: string;
  mode: PanfiloModeWanted;
  window: PanfiloTimeWindow;
  sensitive: boolean;
  answerHours: number;
}

export interface QuoteAcceptProposalPreview {
  kind: 'quote_accept';
  quoteId: string;
  requestId: string;
  requestRef: string;
  /** The request's title, or null once it was redacted. */
  title: string | null;
  /** The page's name, or null when it has none. */
  specialist: string | null;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  minutes: number;
  price: number;
  currency: string | null;
  includesTaxes: boolean;
  mode: 'standard' | 'video';
  confirmation: 'auto' | 'manual';
  validUntil: string;
  version: number;
}

export interface QuoteAdjustProposalPreview {
  kind: 'quote_adjust';
  quoteId: string;
  requestRef: string;
  /** The page's name, or null when it has none. */
  specialist: string | null;
  currency: string | null;
  targetPrice: number | null;
  targetMinutes: number | null;
  otherTimes: boolean;
}

export type ProposalPreview = BookingProposalPreview | QuoteRequestProposalPreview | QuoteAcceptProposalPreview | QuoteAdjustProposalPreview;

const text = (value: unknown, max = 200): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;
const instant = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));
const amount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const count = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0;

/** At most `max` recipients, each whole; a list with one broken entry is no list. */
function parseRecipients(raw: unknown, max: number): QuoteRequestRecipientPreview[] | null {
  if (!Array.isArray(raw) || raw.length > max) return null;
  const recipients: QuoteRequestRecipientPreview[] = [];
  for (const entry of raw) {
    if (!isWireRecord(entry) || !text(entry.id, 64) || typeof entry.verified !== 'boolean') return null;
    const name = entry.name === null ? null : text(entry.name) ? entry.name : undefined;
    if (name === undefined) return null;
    if (!Array.isArray(entry.reasons) || entry.reasons.length > 6) return null;
    const reasons: PanfiloReason[] = [];
    for (const reason of entry.reasons) {
      const known = wireOneOf(PANFILO_REASONS, reason);
      if (!known) return null;
      reasons.push(known);
    }
    recipients.push({ id: entry.id, name, verified: entry.verified, reasons });
  }
  return recipients;
}

function parseBookingPreview(p: Record<string, unknown>): BookingProposalPreview | null {
  if (!text(p.serviceId, 64) || !text(p.serviceTitle) || !instant(p.startsAt) || !instant(p.endsAt) || !text(p.timeZone, 64)) return null;
  if (!count(p.minutes)) return null;
  if (p.confirmation !== 'auto' && p.confirmation !== 'manual') return null;
  if (p.mode !== 'standard' && p.mode !== 'video') return null;
  return {
    kind: 'booking',
    serviceId: p.serviceId,
    serviceTitle: p.serviceTitle,
    businessName: typeof p.businessName === 'string' && p.businessName ? p.businessName.slice(0, 200) : null,
    startsAt: p.startsAt,
    endsAt: p.endsAt,
    timeZone: p.timeZone,
    minutes: p.minutes,
    price: typeof p.price === 'number' && Number.isFinite(p.price) ? p.price : null,
    currency: typeof p.currency === 'string' && p.currency ? p.currency.slice(0, 5) : null,
    confirmation: p.confirmation,
    mode: p.mode,
    note: typeof p.note === 'string' && p.note ? p.note.slice(0, 500) : null,
  };
}

function parseQuoteRequestPreview(p: Record<string, unknown>): QuoteRequestProposalPreview | null {
  const recipients = parseRecipients(p.recipients, 3);
  const alternatives = parseRecipients(p.alternatives, 3);
  const caseType = wireOneOf(PANFILO_CASE_TYPES, p.caseType);
  const helpKind = wireOneOf(PANFILO_HELP_KINDS, p.helpKind);
  const mode = wireOneOf(PANFILO_MODES_WANTED, p.mode);
  const window = wireOneOf(PANFILO_TIME_WINDOWS, p.window);
  if (!recipients || recipients.length === 0 || !alternatives || !caseType || !helpKind || !mode || !window) return null;
  if (!text(p.title, 80) || !text(p.brief, 1200) || typeof p.country !== 'string' || !/^[A-Z]{2}$/.test(p.country) || !text(p.language, 8)) return null;
  if (typeof p.sensitive !== 'boolean' || !count(p.answerHours)) return null;
  // The most qualified is the first of one of the two ranked lists, or the card is not the server's.
  const mostQualifiedId = p.mostQualifiedId;
  if (typeof mostQualifiedId !== 'string' || (recipients[0].id !== mostQualifiedId && alternatives[0]?.id !== mostQualifiedId)) return null;
  return {
    kind: 'quote_request',
    recipients,
    alternatives,
    mostQualifiedId,
    title: p.title,
    brief: p.brief,
    caseType,
    helpKind,
    country: p.country,
    language: p.language,
    mode,
    window,
    sensitive: p.sensitive,
    answerHours: p.answerHours,
  };
}

function parseQuoteAcceptPreview(p: Record<string, unknown>): QuoteAcceptProposalPreview | null {
  if (!text(p.quoteId, 64) || !text(p.requestId, 64) || typeof p.requestRef !== 'string' || !PANFILO_REQUEST_REF.test(p.requestRef)) return null;
  // Nullable fields are read into a local: null stays null, a value must pass its guard, anything else refuses.
  const title = p.title === null ? null : text(p.title, 80) ? p.title : undefined;
  const specialist = p.specialist === null ? null : text(p.specialist) ? p.specialist : undefined;
  const currency = p.currency === null ? null : text(p.currency, 5) ? p.currency : undefined;
  if (title === undefined || specialist === undefined || currency === undefined) return null;
  if (!instant(p.startsAt) || !instant(p.endsAt) || !text(p.timeZone, 64) || !instant(p.validUntil)) return null;
  if (!count(p.minutes) || !amount(p.price) || !count(p.version)) return null;
  // A paid quote names its currency and a free one has none: the database's own rule (panfilo_quotes_price_currency).
  if ((p.price === 0) !== (currency === null)) return null;
  if (typeof p.includesTaxes !== 'boolean') return null;
  if (p.mode !== 'standard' && p.mode !== 'video') return null;
  if (p.confirmation !== 'auto' && p.confirmation !== 'manual') return null;
  return {
    kind: 'quote_accept',
    quoteId: p.quoteId,
    requestId: p.requestId,
    requestRef: p.requestRef,
    title,
    specialist,
    startsAt: p.startsAt,
    endsAt: p.endsAt,
    timeZone: p.timeZone,
    minutes: p.minutes,
    price: p.price,
    currency,
    includesTaxes: p.includesTaxes,
    mode: p.mode,
    confirmation: p.confirmation,
    validUntil: p.validUntil,
    version: p.version,
  };
}

function parseQuoteAdjustPreview(p: Record<string, unknown>): QuoteAdjustProposalPreview | null {
  if (!text(p.quoteId, 64) || typeof p.requestRef !== 'string' || !PANFILO_REQUEST_REF.test(p.requestRef)) return null;
  const specialist = p.specialist === null ? null : text(p.specialist) ? p.specialist : undefined;
  const currency = p.currency === null ? null : text(p.currency, 5) ? p.currency : undefined;
  const targetPrice = p.targetPrice === null ? null : amount(p.targetPrice) ? p.targetPrice : undefined;
  const targetMinutes = p.targetMinutes === null ? null : count(p.targetMinutes) ? p.targetMinutes : undefined;
  if (specialist === undefined || currency === undefined || targetPrice === undefined || targetMinutes === undefined) return null;
  if (typeof p.otherTimes !== 'boolean') return null;
  // An adjustment asks for something: a card with no target would confirm nothing.
  if (targetPrice === null && targetMinutes === null && !p.otherTimes) return null;
  return {
    kind: 'quote_adjust',
    quoteId: p.quoteId,
    requestRef: p.requestRef,
    specialist,
    currency,
    targetPrice,
    targetMinutes,
    otherTimes: p.otherTimes,
  };
}

/**
 * The preview as the browser accepts it, by its kind: every field of that kind's contract, or nothing
 * (a card never draws half a booking, half a request or half a quote).
 */
export function parseProposalPreview(raw: unknown): ProposalPreview | null {
  if (!isWireRecord(raw)) return null;
  switch (raw.kind) {
    case 'booking': return parseBookingPreview(raw);
    case 'quote_request': return parseQuoteRequestPreview(raw);
    case 'quote_accept': return parseQuoteAcceptPreview(raw);
    case 'quote_adjust': return parseQuoteAdjustPreview(raw);
    default: return null;
  }
}

export type ToolOutcome =
  | { status: 'ok'; name: string; kind: 'read' | 'write'; result: unknown }
  | {
    status: 'confirmation_required';
    name: string;
    args: Record<string, unknown>;
    token: string;
    expiresAt: number;
    summary: string;
    /** What the change acts on (one task, one request, one quote): one card per target. */
    target?: string;
    preview?: ProposalPreview;
  }
  | { status: 'refused'; name: string | null; code: 'unknown_tool' | 'invalid_args' | 'entitlement' | 'rate_limited' | 'confirmation_invalid'; message: string }
  | { status: 'error'; name: string; code: 'unavailable' | 'not_found' | 'invalid'; message: string };

export interface ToolProposal {
  tool: string;
  summary: string;
  args: Record<string, unknown>;
  token: string;
  expiresAt: number;
  target?: string;
  preview?: ProposalPreview;
}

/**
 * The tools route is off for this account (flag AI_ASSISTANT_V2, answered as 404 "assistant_off"):
 * a screen that acts through the tools says so, instead of "unavailable for now".
 */
export class PanfiloToolsOffError extends Error {
  constructor() {
    super('O Panfilo.ai não está ativo nesta conta.');
    this.name = 'PanfiloToolsOffError';
  }
}

export function isPanfiloToolsOff(error: unknown): error is PanfiloToolsOffError {
  return error instanceof PanfiloToolsOffError;
}

/**
 * One tool call as the member. A consequential tool answers `confirmation_required` first; call again
 * with its token after the member confirmed — and with the card it showed (`preview`), which the token
 * signs: a confirm whose first answer was lost is then read back as done, never made twice.
 */
export async function runPanfiloTool(
  input: { tool: string; args?: Record<string, unknown>; confirmToken?: string; preview?: ProposalPreview | null; language: string },
  userId?: string,
): Promise<ToolOutcome> {
  const confirmation = input.confirmToken ? { confirmToken: input.confirmToken, ...(input.preview ? { preview: input.preview } : {}) } : {};
  const response = await fetchWithin('/api/ai/tools/run', {
    method: 'POST',
    headers: await authHeaders(userId, true),
    // The device's zone: a booking is read, and shown to the specialist, in it too.
    body: JSON.stringify({ tool: input.tool, args: input.args ?? {}, ...confirmation, language: input.language, timeZone: deviceTimeZone() }),
  }, REQUEST_TIMEOUT_MS, unavailable);
  if (response.status === 401) throw new Error('Sessão inválida ou expirada. Inicia sessão novamente.');
  if (response.status === 404 && !response.headers.get('Content-Type')?.includes('json')) throw new Error(UNAVAILABLE);
  const body = await response.json().catch(() => null) as ToolOutcome | { error?: string; code?: string } | null;
  if (response.status === 404 && body && 'code' in body && body.code === 'assistant_off') throw new PanfiloToolsOffError();
  if (!body || typeof body !== 'object' || !('status' in body)) {
    throw new Error(body && typeof (body as { error?: string }).error === 'string' ? (body as { error: string }).error : UNAVAILABLE);
  }
  if (body.status !== 'confirmation_required') return body;
  // The preview is read like the one a chat turn streams: whole for its kind, or left out.
  const { preview: rawPreview, ...outcome } = body;
  const preview = parseProposalPreview(rawPreview);
  return preview ? { ...outcome, preview } : outcome;
}

/** Runs a consequential tool end to end: asks for the proposal, hands it to `confirm`, runs it when the member agreed. */
export async function runConfirmedTool(
  input: { tool: string; args: Record<string, unknown>; language: string },
  confirm: (proposal: ToolProposal) => Promise<boolean>,
  userId?: string,
): Promise<ToolOutcome | null> {
  const first = await runPanfiloTool(input, userId);
  if (first.status !== 'confirmation_required') return first;
  const agreed = await confirm({ tool: first.name, summary: first.summary, args: first.args, token: first.token, expiresAt: first.expiresAt, target: first.target, preview: first.preview });
  if (!agreed) return null;
  return runPanfiloTool({ ...input, args: first.args, confirmToken: first.token, preview: first.preview }, userId);
}
