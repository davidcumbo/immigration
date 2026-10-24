import { freshAccessToken } from './freshAccessToken';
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

/** The preview as the browser accepts it: every field of the contract, or nothing (a card never draws half a booking). */
export function parseProposalPreview(raw: unknown): BookingProposalPreview | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  const text = (value: unknown, max = 200): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;
  const instant = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));
  if (p.kind !== 'booking' || !text(p.serviceId, 64) || !text(p.serviceTitle) || !instant(p.startsAt) || !instant(p.endsAt) || !text(p.timeZone, 64)) return null;
  if (typeof p.minutes !== 'number' || !Number.isFinite(p.minutes) || p.minutes <= 0) return null;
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

export type ToolOutcome =
  | { status: 'ok'; name: string; kind: 'read' | 'write'; result: unknown }
  | { status: 'confirmation_required'; name: string; args: Record<string, unknown>; token: string; expiresAt: number; summary: string; preview?: BookingProposalPreview }
  | { status: 'refused'; name: string | null; code: 'unknown_tool' | 'invalid_args' | 'entitlement' | 'rate_limited' | 'confirmation_invalid'; message: string }
  | { status: 'error'; name: string; code: 'unavailable' | 'not_found' | 'invalid'; message: string };

export interface ToolProposal {
  tool: string;
  summary: string;
  args: Record<string, unknown>;
  token: string;
  expiresAt: number;
  preview?: BookingProposalPreview;
}

/** One tool call as the member. A consequential tool answers `confirmation_required` first; call again with its token after the member confirmed. */
export async function runPanfiloTool(input: { tool: string; args?: Record<string, unknown>; confirmToken?: string; language: string }, userId?: string): Promise<ToolOutcome> {
  const response = await fetchWithin('/api/ai/tools/run', {
    method: 'POST',
    headers: await authHeaders(userId, true),
    // The device's zone: a booking is read, and shown to the specialist, in it too.
    body: JSON.stringify({ tool: input.tool, args: input.args ?? {}, ...(input.confirmToken ? { confirmToken: input.confirmToken } : {}), language: input.language, timeZone: deviceTimeZone() }),
  }, REQUEST_TIMEOUT_MS, unavailable);
  if (response.status === 401) throw new Error('Sessão inválida ou expirada. Inicia sessão novamente.');
  if (response.status === 404 && !response.headers.get('Content-Type')?.includes('json')) throw new Error(UNAVAILABLE);
  const body = await response.json().catch(() => null) as ToolOutcome | { error?: string } | null;
  if (!body || typeof body !== 'object' || !('status' in body)) {
    throw new Error(body && typeof (body as { error?: string }).error === 'string' ? (body as { error: string }).error : UNAVAILABLE);
  }
  return body as ToolOutcome;
}

/** Runs a consequential tool end to end: asks for the proposal, hands it to `confirm`, runs it when the member agreed. */
export async function runConfirmedTool(
  input: { tool: string; args: Record<string, unknown>; language: string },
  confirm: (proposal: ToolProposal) => Promise<boolean>,
  userId?: string,
): Promise<ToolOutcome | null> {
  const first = await runPanfiloTool(input, userId);
  if (first.status !== 'confirmation_required') return first;
  const agreed = await confirm({ tool: first.name, summary: first.summary, args: first.args, token: first.token, expiresAt: first.expiresAt });
  if (!agreed) return null;
  return runPanfiloTool({ ...input, args: first.args, confirmToken: first.token }, userId);
}
