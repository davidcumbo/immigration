import { supabase } from './supabase';
import type { Database } from './database.types';
import type {
  AssignableRole,
  CommunityContext,
  CommunityRole,
  Permission,
} from './communityPermissions';

// Typed wrappers over the Community Management RPCs. Every one of them is a
// SECURITY DEFINER function that re-derives the caller's role and scope from
// database state — the country/city arguments below are *filters*, never
// authorization. See supabase/migrations/20260821130000_* and 20260821140000_*.
//
// There is deliberately no direct table access in this file: the management
// tables grant SELECT only, and reads go through RPCs so payloads stay minimal
// and joins happen server-side.

/** Errors from these RPCs are user-safe by construction (the SQL never leaks
 *  table names, predicates or stack traces). This still normalizes the handful
 *  of Postgres codes the UI wants to distinguish. */
export class CommunityError extends Error {
  readonly kind: 'forbidden' | 'rate_limited' | 'invalid' | 'not_found' | 'unknown';

  constructor(message: string, code?: string) {
    super(message);
    this.name = 'CommunityError';
    this.kind =
      code === '42501' ? 'forbidden' :
      code === '53400' ? 'rate_limited' :
      // '22023' (input validation) and 'P0001' (a state-transition business
      // rule — e.g. community_help_cancel()'s "não pode ser cancelado no
      // estado atual") both only ever carry short authored text by the same
      // convention this file's own comment already documents for '22023'/
      // 'P0002' — surfacing it is what lets a member see WHY a cancel/stage
      // update was refused instead of a generic "something went wrong" for
      // a perfectly legitimate, expected refusal.
      code === '22023' || code === 'P0001' ? 'invalid' :
      code === 'P0002' ? 'not_found' : 'unknown';
  }
}

/** Constrained to functions that actually exist in the generated schema, so a
 *  renamed or dropped RPC is a compile error rather than a runtime 404. */
type RpcName = keyof Database['public']['Functions'];

async function rpc<T>(fn: RpcName, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args as never);
  if (error) throw new CommunityError(error.message, (error as { code?: string }).code);
  return data as T;
}

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

interface RawContext {
  role: CommunityRole;
  permissions: Permission[];
  country_id: string | null;
  country_name: string | null;
  city: string | null;
  countries: { id: string; name: string }[];
  events: CommunityContext['events'];
  contributions_tracked: boolean;
}

export async function fetchCommunityContext(): Promise<CommunityContext> {
  const raw = await rpc<RawContext>('community_context');
  return {
    role: raw?.role ?? 'anonymous',
    permissions: raw?.permissions ?? [],
    countryId: raw?.country_id ?? null,
    countryName: raw?.country_name ?? null,
    city: raw?.city ?? null,
    countries: raw?.countries ?? [],
    events: raw?.events ?? [],
    contributionsTracked: raw?.contributions_tracked ?? false,
  };
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

export interface CommunityOverview {
  country_id: string | null;
  city: string | null;
  total_members: number;
  active_members: number;
  suspended_members: number;
  new_members_this_month: number;
  cities: number;
  upcoming_events: number;
  past_events: number;
  /** Registrations that were not cancelled — a *confirmed participation*. */
  confirmed_participants: number;
  /** Check-ins recorded by the existing QR attendance flow — physical presence. */
  qr_attendances: number;
  attendance_rate: number | null;
  /** Number of confirmed contribution records — a count, never an amount. */
  confirmed_contributions: number | null;
  /** The money, split per currency so nothing is summed across currencies. */
  contribution_totals: ContributionCurrencyTotal[];
  /** Participation requests still awaiting a decision. */
  pending_requests: number;
  contributions_tracked: boolean;
  community_leaders: number;
  organizers: number;
}

export function fetchOverview(countryId: string | null, city?: string | null) {
  return rpc<CommunityOverview>('community_overview', {
    p_country_id: countryId,
    p_city: city ?? null,
  });
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

export interface CommunityMemberRow {
  user_id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
  country: string | null;
  city: string | null;
  community_role: CommunityRole;
  member_since: string | null;
  events_joined: number;
  confirmed_participations: number;
  qr_attendances: number;
  last_community_activity: string | null;
  community_status: 'active' | 'suspended';
  total_count: number;
}

export interface MemberQuery {
  countryId: string;
  city?: string | null;
  search?: string | null;
  status?: 'active' | 'suspended' | null;
  sort?: 'name' | 'recent' | 'attendance' | 'activity';
  limit?: number;
  offset?: number;
}

export function fetchMembers(query: MemberQuery) {
  return rpc<CommunityMemberRow[]>('community_members', {
    p_country_id: query.countryId,
    p_city: query.city ?? null,
    p_search: query.search ?? null,
    p_status: query.status ?? null,
    p_sort: query.sort ?? 'name',
    p_limit: query.limit ?? 25,
    p_offset: query.offset ?? 0,
  });
}

export interface CommunityMemberDetail {
  user_id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
  country: string | null;
  city: string | null;
  member_since: string | null;
  community_visas: number;
  community_role: CommunityRole;
  leadership_city: string | null;
  events_joined: number;
  confirmed_participations: number;
  qr_attendances: number;
  no_shows: number;
  /** Null when the viewer holds members.read but not contributions.read. */
  confirmed_contributions: number | null;
  contribution_totals: ContributionCurrencyTotal[] | null;
  /** Same gate as contribution_totals: null under members.read alone. Newest first, capped at 20. */
  recent_contributions: {
    event_id: string;
    title: string;
    amount: number;
    currency: string;
    confirmed_at: string;
  }[] | null;
  contributions_tracked: boolean;
  /** Same gate pattern as contributions: null under members.read alone,
   *  without community.help.read. Newest first; includes requests a leader
   *  has since deleted (community_help_delete only ever runs with zero
   *  contributions, so a deleted entry's amount_raised is always 0). */
  help_requests: {
    id: string;
    title: string;
    objective: string | null;
    created_at: string;
    status: string;
    amount_raised: number;
    currency: string;
    deleted: boolean;
  }[] | null;
  help_requests_tracked: boolean;
  last_community_activity: string | null;
  community_status: 'active' | 'suspended';
  community_status_reason: string | null;
  role_history: {
    role: AssignableRole;
    city: string | null;
    event_id: string | null;
    status: string;
    assigned_at: string;
    revoked_at: string | null;
  }[];
  recent_events: {
    event_id: string;
    title: string;
    city: string;
    event_date: string;
    status: string;
    checkin_at: string | null;
  }[];
}

export function fetchMemberDetail(userId: string, countryId: string, city?: string | null) {
  return rpc<CommunityMemberDetail>('community_member_detail', {
    p_user_id: userId,
    p_country_id: countryId,
    p_city: city ?? null,
  });
}

export function setMemberStatus(input: {
  userId: string;
  status: 'active' | 'suspended';
  reason?: string | null;
  countryId: string;
  city?: string | null;
}) {
  return rpc<{ ok: boolean }>('community_set_member_status', {
    p_user_id: input.userId,
    p_status: input.status,
    p_reason: input.reason ?? null,
    p_country_id: input.countryId,
    p_city: input.city ?? null,
  });
}

// ---------------------------------------------------------------------------
// Team & roles
// ---------------------------------------------------------------------------

export interface CommunityTeamRow {
  user_id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
  role: 'country_leader' | 'city_leader' | 'organizer';
  city: string | null;
  event_id: string | null;
  event_title: string | null;
  status: string;
  assigned_at: string | null;
  revoked_at: string | null;
  assignment_id: string | null;
}

export function fetchTeam(countryId: string, city?: string | null) {
  return rpc<CommunityTeamRow[]>('community_team', {
    p_country_id: countryId,
    p_city: city ?? null,
  });
}

export function assignRole(input: {
  userId: string;
  role: AssignableRole;
  countryId?: string | null;
  city?: string | null;
  eventId?: string | null;
}) {
  // Only these five fields ever leave the client. The server ignores everything
  // else and refuses any role outside its own allowlist.
  return rpc<{ ok: boolean; assignment_id: string | null }>('community_assign_role', {
    p_user_id: input.userId,
    p_role: input.role,
    p_country_id: input.countryId ?? null,
    p_city: input.city ?? null,
    p_event_id: input.eventId ?? null,
  });
}

export function revokeRole(input: {
  userId: string;
  role: AssignableRole;
  countryId?: string | null;
  eventId?: string | null;
}) {
  return rpc<{ ok: boolean }>('community_revoke_role', {
    p_user_id: input.userId,
    p_role: input.role,
    p_country_id: input.countryId ?? null,
    p_event_id: input.eventId ?? null,
  });
}

// ---------------------------------------------------------------------------
// Cities & events
// ---------------------------------------------------------------------------

export interface CommunityCityRow {
  city: string;
  city_key: string;
  events: number;
  members: number;
  city_leaders: number;
}

export function fetchCities(countryId: string) {
  return rpc<CommunityCityRow[]>('community_cities', { p_country_id: countryId });
}

export interface CommunityEventRow {
  event_id: string;
  title: string;
  category: string;
  city: string;
  event_date: string;
  start_time: string;
  end_time: string | null;
  organizer_id: string;
  organizer_name: string | null;
  max_participants: number | null;
  registered: number;
  confirmed_participants: number;
  qr_attendances: number;
  no_shows: number;
  attendance_rate: number | null;
  total_count: number;
}

export function fetchEvents(input: {
  countryId: string | null;
  city?: string | null;
  timeframe?: 'upcoming' | 'past' | 'all';
  search?: string | null;
  limit?: number;
  offset?: number;
}) {
  return rpc<CommunityEventRow[]>('community_events', {
    p_country_id: input.countryId,
    p_city: input.city ?? null,
    p_timeframe: input.timeframe ?? 'upcoming',
    p_search: input.search ?? null,
    p_limit: input.limit ?? 25,
    p_offset: input.offset ?? 0,
  });
}

export interface CommunityParticipantRow {
  registration_id: string;
  user_id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
  status: 'inscrito' | 'presente' | 'cancelou' | 'nao_compareceu';
  registered_at: string;
  checkin_at: string | null;
  total_count: number;
}

export function fetchEventParticipants(input: {
  eventId: string;
  status?: string | null;
  limit?: number;
  offset?: number;
}) {
  return rpc<CommunityParticipantRow[]>('community_event_participants', {
    p_event_id: input.eventId,
    p_status: input.status ?? null,
    p_limit: input.limit ?? 50,
    p_offset: input.offset ?? 0,
  });
}

// ---------------------------------------------------------------------------
// Contributions
// ---------------------------------------------------------------------------

/** Money is always reported per currency — an event fixes one currency, but a
 *  country-wide view can legitimately span several, and those must never be
 *  added together. */
export interface ContributionCurrencyTotal {
  currency: string;
  total: number;
  count: number;
}

export interface CommunityPendingRequestRow {
  registration_id: string;
  event_id: string;
  event_title: string;
  event_city: string;
  event_date: string;
  user_id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
  /** What the member pledged when requesting. Confirmed only on approval. */
  declared_amount: number | null;
  currency: string | null;
  requested_at: string;
  total_count: number;
}

export function fetchPendingParticipations(input: {
  countryId: string | null;
  city?: string | null;
  eventId?: string | null;
  limit?: number;
  offset?: number;
}) {
  return rpc<CommunityPendingRequestRow[]>('community_pending_participations', {
    p_country_id: input.countryId,
    p_city: input.city ?? null,
    p_event_id: input.eventId ?? null,
    p_limit: input.limit ?? 25,
    p_offset: input.offset ?? 0,
  });
}

export interface CommunityContributionRow {
  contribution_id: string;
  event_id: string;
  event_title: string;
  event_city: string;
  event_date: string;
  user_id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
  amount: number;
  currency: string;
  status: 'confirmed' | 'voided';
  confirmed_by_name: string | null;
  confirmed_at: string;
  voided_at: string | null;
  void_reason: string | null;
  note: string | null;
  total_count: number;
}

export function fetchContributions(input: {
  countryId: string | null;
  city?: string | null;
  eventId?: string | null;
  status?: 'confirmed' | 'voided' | 'all';
  limit?: number;
  offset?: number;
}) {
  return rpc<CommunityContributionRow[]>('community_contributions_list', {
    p_country_id: input.countryId,
    p_city: input.city ?? null,
    p_event_id: input.eventId ?? null,
    p_status: input.status ?? 'confirmed',
    p_limit: input.limit ?? 25,
    p_offset: input.offset ?? 0,
  });
}

export interface ContributionTotals {
  totals: ContributionCurrencyTotal[];
  contributors: number;
  pending_requests: number;
}

export function fetchContributionTotals(input: {
  countryId: string | null;
  city?: string | null;
  eventId?: string | null;
}) {
  return rpc<ContributionTotals>('community_contribution_totals', {
    p_country_id: input.countryId,
    p_city: input.city ?? null,
    p_event_id: input.eventId ?? null,
  });
}

/** Approving confirms the member's pledged amount into the ledger. The amount is
 *  never sent from here — the server reads it from the stored request, so a
 *  reviewer cannot alter what the member declared. */
export function reviewParticipation(input: {
  registrationId: string;
  decision: 'approve' | 'reject';
  note?: string | null;
}) {
  return rpc<{ ok: boolean; status: string; contribution_id: string | null }>(
    'community_review_participation',
    {
      p_registration_id: input.registrationId,
      p_decision: input.decision,
      p_note: input.note ?? null,
    },
  );
}

/** Corrections are voids, never edits — the ledger keeps the whole history. */
export function voidContribution(input: { contributionId: string; reason: string }) {
  return rpc<{ ok: boolean }>('community_void_contribution', {
    p_contribution_id: input.contributionId,
    p_reason: input.reason,
  });
}

// ---------------------------------------------------------------------------
// Incidents
// ---------------------------------------------------------------------------

export const INCIDENT_CATEGORIES = [
  'conduct', 'safety', 'harassment', 'no_show', 'payment', 'venue', 'other',
] as const;
export type IncidentCategory = (typeof INCIDENT_CATEGORIES)[number];

export const INCIDENT_STATUSES = [
  'open', 'under_review', 'resolved', 'escalated', 'dismissed',
] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export interface CommunityIncidentRow {
  incident_id: string;
  category: IncidentCategory;
  severity: 'low' | 'medium' | 'high';
  title: string;
  description: string;
  status: IncidentStatus;
  city: string | null;
  event_id: string | null;
  event_title: string | null;
  subject_user_id: string | null;
  subject_name: string | null;
  reporter_name: string | null;
  resolution: string | null;
  created_at: string;
  updated_at: string;
  total_count: number;
}

export function fetchIncidents(input: {
  countryId: string;
  city?: string | null;
  status?: IncidentStatus | null;
  limit?: number;
  offset?: number;
}) {
  return rpc<CommunityIncidentRow[]>('community_incidents_list', {
    p_country_id: input.countryId,
    p_city: input.city ?? null,
    p_status: input.status ?? null,
    p_limit: input.limit ?? 25,
    p_offset: input.offset ?? 0,
  });
}

export function createIncident(input: {
  category: IncidentCategory;
  title: string;
  description: string;
  countryId: string;
  city?: string | null;
  severity?: 'low' | 'medium' | 'high';
  subjectUserId?: string | null;
  eventId?: string | null;
}) {
  return rpc<{ ok: boolean; incident_id: string }>('community_create_incident', {
    p_category: input.category,
    p_title: input.title,
    p_description: input.description,
    p_country_id: input.countryId,
    p_city: input.city ?? null,
    p_severity: input.severity ?? 'medium',
    p_subject_user_id: input.subjectUserId ?? null,
    p_event_id: input.eventId ?? null,
  });
}

export function updateIncident(input: {
  incidentId: string;
  status: IncidentStatus;
  note?: string | null;
  resolution?: string | null;
}) {
  return rpc<{ ok: boolean }>('community_update_incident', {
    p_incident_id: input.incidentId,
    p_status: input.status,
    p_note: input.note ?? null,
    p_resolution: input.resolution ?? null,
  });
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export const REPORT_TYPES = [
  'monthly_country', 'city_activity', 'event_followup', 'community_growth',
] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export interface CommunityReportRow {
  report_id: string;
  report_type: ReportType;
  title: string;
  city: string | null;
  period_start: string | null;
  period_end: string | null;
  status: 'draft' | 'submitted';
  author_name: string | null;
  /** Snapshot of community_overview at write time — never hand-entered. */
  stats: CommunityOverview | null;
  problems: string | null;
  needs: string | null;
  feedback: string | null;
  challenges: string | null;
  recommendations: string | null;
  priorities: string | null;
  created_at: string;
  submitted_at: string | null;
  total_count: number;
}

export function fetchReports(input: {
  countryId: string;
  city?: string | null;
  limit?: number;
  offset?: number;
}) {
  return rpc<CommunityReportRow[]>('community_reports_list', {
    p_country_id: input.countryId,
    p_city: input.city ?? null,
    p_limit: input.limit ?? 25,
    p_offset: input.offset ?? 0,
  });
}

export function createReport(input: {
  reportType: ReportType;
  title: string;
  countryId: string;
  city?: string | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  problems?: string | null;
  needs?: string | null;
  feedback?: string | null;
  challenges?: string | null;
  recommendations?: string | null;
  priorities?: string | null;
  submit?: boolean;
}) {
  return rpc<{ ok: boolean; report_id: string }>('community_create_report', {
    p_report_type: input.reportType,
    p_title: input.title,
    p_country_id: input.countryId,
    p_city: input.city ?? null,
    p_period_start: input.periodStart ?? null,
    p_period_end: input.periodEnd ?? null,
    p_problems: input.problems ?? null,
    p_needs: input.needs ?? null,
    p_feedback: input.feedback ?? null,
    p_challenges: input.challenges ?? null,
    p_recommendations: input.recommendations ?? null,
    p_priorities: input.priorities ?? null,
    p_submit: input.submit ?? false,
  });
}

// ---------------------------------------------------------------------------
// Communications
// ---------------------------------------------------------------------------

export interface CommunityCommunicationRow {
  communication_id: string;
  scope: 'country' | 'city' | 'event';
  city: string | null;
  event_id: string | null;
  event_title: string | null;
  subject: string;
  body: string;
  /** Only the count is ever returned — the recipient list stays server-side. */
  recipient_count: number;
  actor_name: string | null;
  created_at: string;
  total_count: number;
}

export function fetchCommunications(input: {
  countryId: string;
  city?: string | null;
  limit?: number;
  offset?: number;
}) {
  return rpc<CommunityCommunicationRow[]>('community_communications_list', {
    p_country_id: input.countryId,
    p_city: input.city ?? null,
    p_limit: input.limit ?? 25,
    p_offset: input.offset ?? 0,
  });
}

export function sendCommunication(input: {
  scope: 'country' | 'city' | 'event';
  subject: string;
  body: string;
  countryId?: string | null;
  city?: string | null;
  eventId?: string | null;
}) {
  return rpc<{ ok: boolean; recipients: number }>('community_send_communication', {
    p_scope: input.scope,
    p_subject: input.subject,
    p_body: input.body,
    p_country_id: input.countryId ?? null,
    p_city: input.city ?? null,
    p_event_id: input.eventId ?? null,
  });
}

// ---------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------

export interface CommunityAuditRow {
  audit_id: number;
  actor_id: string | null;
  actor_name: string | null;
  actor_role: string;
  action: string;
  target_user_id: string | null;
  target_name: string | null;
  target_resource: string | null;
  target_id: string | null;
  city: string | null;
  event_id: string | null;
  previous_state: Record<string, unknown> | null;
  new_state: Record<string, unknown> | null;
  outcome: 'success' | 'denied';
  created_at: string;
  total_count: number;
}

export function fetchAudit(input: {
  countryId: string | null;
  city?: string | null;
  limit?: number;
  offset?: number;
}) {
  return rpc<CommunityAuditRow[]>('community_audit_list', {
    p_country_id: input.countryId,
    p_city: input.city ?? null,
    p_limit: input.limit ?? 50,
    p_offset: input.offset ?? 0,
  });
}

// ---------------------------------------------------------------------------
// Community Help
//
// The browser is never the financial authority here: calculateHelpSplit()
// below is purely informational (a live 40/60 preview while the member
// types), and the server independently recomputes the identical split inside
// every create/submit/confirm RPC via the exact same SQL function. A
// contribution's gross/platform/beneficiary amounts are never accepted as
// client input anywhere in this module.
// ---------------------------------------------------------------------------

export const HELP_CATEGORIES = [
  'medical', 'housing', 'education', 'legal', 'funeral', 'emergency', 'business_recovery',
  'travel', 'documentation', 'immigration_process', 'other',
] as const;
export type HelpCategory = (typeof HELP_CATEGORIES)[number];

export const HELP_STATUSES = [
  'draft', 'pending_review', 'active', 'rejected', 'suspended', 'goal_reached', 'closed', 'cancelled',
] as const;
export type HelpStatus = (typeof HELP_STATUSES)[number];

/**
 * Independent of `status` (the leader-approval lifecycle): this tracks how
 * the requester's real-world situation is going, visible to everyone, and
 * only ever advanced by the requester themselves, only forwards.
 */
export const HELP_FULFILLMENT_STAGES = ['received', 'resolving', 'pending_confirmation', 'resolved'] as const;
export type HelpFulfillmentStage = (typeof HELP_FULFILLMENT_STAGES)[number];

export interface MyCommunityCountry {
  id: string;
  name: string;
}

/**
 * Countries the caller actually belongs to in person — the same footprint
 * shown as "Your in-person communities" on /profile/community (event
 * registrations, any status). A Help Request can only be raised for one of
 * these: the picker is never a free "any country in the world" list, so a
 * member cannot claim community membership somewhere they have no presence.
 *
 * Falls back to the country on the member's own profile (resolved to a real
 * countries.id by name) only when they have no event participation yet, so a
 * brand-new member is not locked out entirely; returns [] if neither exists.
 */
export async function fetchMyCommunityCountries(): Promise<MyCommunityCountry[]> {
  const { data: auth } = await supabase.auth.getUser();
  const userId = auth.user?.id;
  if (!userId) return [];

  const { data, error } = await supabase
    .from('event_participants')
    .select('event:events(country_id, countries(id, name))')
    .eq('user_id', userId);
  if (error) throw new CommunityError(error.message, (error as { code?: string }).code);

  const byId = new Map<string, string>();
  for (const row of (data ?? []) as unknown as { event: { country_id: string | null; countries: { id: string; name: string } | null } | null }[]) {
    const country = row.event?.countries;
    if (country?.id) byId.set(country.id, country.name);
  }
  if (byId.size > 0) {
    return Array.from(byId, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('country')
    .eq('id', userId)
    .maybeSingle();
  const profileCountry = (profile as { country: string | null } | null)?.country;
  if (!profileCountry) return [];

  const { data: match } = await supabase
    .from('countries')
    .select('id, name')
    .ilike('name', profileCountry)
    .limit(1)
    .maybeSingle();
  return match ? [match as MyCommunityCountry] : [];
}

export interface HelpChapterRow {
  id: string;
  city: string;
}

/** Active local chapters for a country's Community — the creation form's city
 *  picker. A country with none yet is normal: the request simply stays
 *  country-level (local_chapter_id null), reviewed by the National Leader. */
export async function fetchHelpChapters(countryId: string): Promise<HelpChapterRow[]> {
  const communityId = await rpc<string | null>('community_id_for_country', { p_country_id: countryId });
  if (!communityId) return [];
  const { data, error } = await supabase
    .from('community_local_chapters')
    .select('id,city')
    .eq('community_id', communityId)
    .eq('status', 'active')
    .order('city');
  if (error) throw new CommunityError(error.message, (error as { code?: string }).code);
  return (data ?? []) as HelpChapterRow[];
}

export interface HelpCurrencyLimit {
  currency: string;
  min_target_amount: number;
  max_target_amount: number;
}

/** Per-currency target bounds, for client-side form hints only — the server
 *  re-validates against this exact same table inside create/update/submit. */
export async function fetchHelpCurrencyLimits(): Promise<HelpCurrencyLimit[]> {
  const { data, error } = await supabase.from('community_help_currency_limits').select('*');
  if (error) throw new CommunityError(error.message, (error as { code?: string }).code);
  return (data ?? []) as HelpCurrencyLimit[];
}

export interface HelpSplit {
  platform_fee_bps: number;
  platform_amount: number;
  beneficiary_amount: number;
}

/** Live 40/60 preview while the member types the target amount. Informational
 *  only — see the module note above. */
export async function calculateHelpSplit(grossAmount: number): Promise<HelpSplit> {
  const rows = await rpc<HelpSplit[]>('community_help_calculate_split', { p_gross_amount: grossAmount });
  const row = rows?.[0];
  if (!row) throw new CommunityError('Invalid amount', '22023');
  return row;
}

export interface HelpDraftInput {
  countryId: string;
  localChapterId?: string | null;
  title: string;
  category: HelpCategory;
  /** Required when category === 'other'; ignored (and never stored) otherwise. */
  categoryOther?: string | null;
  description: string;
  objective: string;
  currency: string;
  targetAmount: number;
}

export interface HelpDraftResult {
  id: string;
  status: 'draft';
  target_amount: number;
  currency: string;
  platform_fee_bps: number;
  platform_amount: number;
  beneficiary_amount: number;
}

export function createHelpDraft(input: HelpDraftInput) {
  return rpc<HelpDraftResult>('community_help_create_draft', {
    p_country_id: input.countryId,
    p_local_chapter_id: input.localChapterId ?? null,
    p_title: input.title,
    p_category: input.category,
    p_description: input.description,
    p_objective: input.objective,
    p_currency: input.currency,
    p_target_amount: input.targetAmount,
    p_category_other: input.category === 'other' ? (input.categoryOther ?? null) : null,
  });
}

export function updateHelpDraft(requestId: string, input: HelpDraftInput) {
  return rpc<HelpDraftResult>('community_help_update_draft', {
    p_request_id: requestId,
    p_country_id: input.countryId,
    p_local_chapter_id: input.localChapterId ?? null,
    p_title: input.title,
    p_category: input.category,
    p_description: input.description,
    p_objective: input.objective,
    p_currency: input.currency,
    p_target_amount: input.targetAmount,
    p_category_other: input.category === 'other' ? (input.categoryOther ?? null) : null,
  });
}

export function submitHelpRequest(requestId: string) {
  return rpc<{ ok: boolean; status: string }>('community_help_submit', { p_request_id: requestId });
}

/** Approve/reject a pending Help Request. Authorization is re-derived
 *  server-side from the caller's leadership scope — requestId is a filter,
 *  never a grant, exactly like reviewParticipation() above. */
export function reviewHelpRequest(input: { requestId: string; decision: 'approve' | 'reject'; note?: string | null }) {
  return rpc<{ ok: boolean; status: string }>('community_help_review', {
    p_request_id: input.requestId,
    p_decision: input.decision,
    p_note: input.note ?? null,
  });
}

export function suspendHelpRequest(input: { requestId: string; reason: string }) {
  return rpc<{ ok: boolean; status: string }>('community_help_suspend', {
    p_request_id: input.requestId,
    p_reason: input.reason,
  });
}

export function restoreHelpRequest(requestId: string) {
  return rpc<{ ok: boolean; status: string }>('community_help_restore', { p_request_id: requestId });
}

export function cancelHelpRequest(input: { requestId: string; reason?: string | null }) {
  return rpc<{ ok: boolean; status: string }>('community_help_cancel', {
    p_request_id: input.requestId,
    p_reason: input.reason ?? null,
  });
}

export function closeHelpRequest(requestId: string) {
  return rpc<{ ok: boolean; status: string }>('community_help_close', { p_request_id: requestId });
}

/** Leader-only. A soft delete (deleted_at is set; the row itself is never
 *  removed) — refused (P0001) if the request has any contribution UNLESS
 *  fulfillment_stage is 'resolved' (leader-confirmed real-world
 *  resolution). Use suspend/reject/close instead for money already moving
 *  on a request that isn't resolved yet. The immutable ledger is never at
 *  risk either way: a soft delete never exercises community_contributions
 *  .help_request_id's ON DELETE RESTRICT at all. The row keeps showing up
 *  (marked `deleted`) in the requester's own fetchMyHelpRequests() list —
 *  that IS the "log stays with the member" surface, not a separate RPC. */
export function deleteHelpRequest(input: { requestId: string; reason?: string | null }) {
  return rpc<{ ok: boolean }>('community_help_delete', {
    p_request_id: input.requestId,
    p_reason: input.reason ?? null,
  });
}

/** idempotencyKey must be a fresh UUID generated once per donation attempt
 *  (e.g. `crypto.randomUUID()` when the form opens) and reused verbatim across
 *  retries of that SAME attempt — never regenerated per retry, or the
 *  idempotency guarantee this depends on is defeated. */
export function contributeToHelpRequest(input: { requestId: string; amount: number; idempotencyKey: string }) {
  return rpc<{ id: string; status: 'pending'; amount: number; currency: string; replay?: boolean }>(
    'community_help_contribute',
    { p_request_id: input.requestId, p_amount: input.amount, p_idempotency_key: input.idempotencyKey },
  );
}

export interface HelpConfirmResult {
  ok: boolean;
  status: 'confirmed';
  confirmed_total: number;
  target_amount: number;
  request_status: HelpStatus;
  platform_amount: number;
  beneficiary_amount: number;
}

/** The authoritative 40/60 split, computed server-side at the moment of
 *  confirmation and returned here for the leader's UI — never taken from the
 *  client, never the browser's earlier preview value. */
export function confirmHelpContribution(input: { contributionId: string; note?: string | null }) {
  return rpc<HelpConfirmResult>('community_help_confirm_contribution', {
    p_contribution_id: input.contributionId,
    p_note: input.note ?? null,
  });
}

export function rejectHelpContribution(input: { contributionId: string; reason: string }) {
  return rpc<{ ok: boolean; status: string }>('community_help_reject_contribution', {
    p_contribution_id: input.contributionId,
    p_reason: input.reason,
  });
}

// Voiding a confirmed Help contribution reuses voidContribution() above —
// community_void_contribution() was generalized to also cover help-sourced
// rows, gated by community.help.manage instead of community.contributions.manage.

export interface HelpPublicListRow {
  id: string;
  title: string;
  category: HelpCategory;
  category_other: string | null;
  description: string;
  currency: string;
  target_amount: number;
  confirmed_gross: number;
  progress_pct: number;
  contributor_count: number;
  status: HelpStatus;
  fulfillment_stage: HelpFulfillmentStage;
  country_name: string;
  city: string | null;
  requester_id: string;
  requester_name: string | null;
  requester_username: string | null;
  requester_avatar_url: string | null;
  requester_trust_count: number;
  reviewed_at: string | null;
  created_at: string;
  total_count: number;
}

/** Approved Help Requests visible to the whole community — /community's
 *  "Community Help" section. Only ever returns intentionally-public columns;
 *  never leader_note/rejection_reason/suspension_reason. */
export function fetchHelpPublicList(input: {
  countryId?: string | null;
  localChapterId?: string | null;
  category?: HelpCategory | null;
  limit?: number;
  offset?: number;
} = {}) {
  return rpc<HelpPublicListRow[]>('community_help_public_list', {
    p_country_id: input.countryId ?? null,
    p_local_chapter_id: input.localChapterId ?? null,
    p_category: input.category ?? null,
    p_limit: input.limit ?? 12,
    p_offset: input.offset ?? 0,
  });
}

export interface HelpDetail {
  id: string;
  title: string;
  category: HelpCategory;
  category_other: string | null;
  description: string;
  objective: string;
  currency: string;
  target_amount: number;
  confirmed_gross: number;
  progress_pct: number;
  contributor_count: number;
  status: HelpStatus;
  fulfillment_stage: HelpFulfillmentStage;
  country_name: string | null;
  city: string | null;
  requester_id: string;
  requester_trust_count: number;
  requester_name: string | null;
  requester_username: string | null;
  requester_avatar_url: string | null;
  created_at: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  is_owner: boolean;
  is_leader: boolean;
  rejection_reason?: string | null;
  suspension_reason?: string | null;
  leader_note?: string | null;
  reviewed_by_name?: string | null;
}

/** Mixed visibility in one call: rejection/suspension reasons only appear for
 *  the owner or an in-scope leader; leader_note only for the leader. Not
 *  found and not authorized are indistinguishable by design. */
export function fetchHelpDetail(requestId: string) {
  return rpc<HelpDetail>('community_help_detail', { p_request_id: requestId });
}

/**
 * Advances the requester's own fulfillment stage (received -> resolving ->
 * resolved). Server-side owner check + forward-only enforcement — this call
 * carries no financial authority and never touches progress/amounts.
 */
export function updateHelpFulfillmentStage(requestId: string, stage: HelpFulfillmentStage) {
  return rpc<{ ok: boolean; fulfillment_stage: HelpFulfillmentStage }>('community_help_update_stage', {
    p_request_id: requestId,
    p_stage: stage,
  });
}

/**
 * Leader-only: approve or reject a requester's "I say this is resolved"
 * self-report. Approve stamps the verified 'resolved' stage; reject sends it
 * back to 'resolving'. Same authorization shape as reviewHelpRequest —
 * community_can('community.help.manage', ...) resolved server-side from the
 * request's own scope, never from a client-supplied country/city.
 */
export function confirmHelpResolution(requestId: string, decision: 'approve' | 'reject') {
  return rpc<{ ok: boolean; fulfillment_stage: HelpFulfillmentStage }>('community_help_confirm_resolution', {
    p_request_id: requestId,
    p_decision: decision,
  });
}

export interface HelpLeaderQueueRow extends HelpPublicListRow {
  objective: string;
  rejection_reason: string | null;
  suspension_reason: string | null;
  leader_note: string | null;
  reviewed_by_name: string | null;
  submitted_at: string | null;
}

export function fetchHelpLeaderQueue(input: {
  countryId?: string | null;
  city?: string | null;
  status?: HelpStatus | null;
  limit?: number;
  offset?: number;
} = {}) {
  return rpc<HelpLeaderQueueRow[]>('community_help_leader_queue', {
    p_country_id: input.countryId ?? null,
    p_city: input.city ?? null,
    p_status: input.status ?? null,
    p_limit: input.limit ?? 25,
    p_offset: input.offset ?? 0,
  });
}

export interface HelpPendingContributionRow {
  contribution_id: string;
  help_request_id: string;
  help_request_title: string;
  user_id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
  amount: number;
  currency: string;
  declared_at: string;
  total_count: number;
}

export function fetchHelpPendingContributions(input: {
  countryId?: string | null;
  city?: string | null;
  limit?: number;
  offset?: number;
} = {}) {
  return rpc<HelpPendingContributionRow[]>('community_help_pending_contributions', {
    p_country_id: input.countryId ?? null,
    p_city: input.city ?? null,
    p_limit: input.limit ?? 25,
    p_offset: input.offset ?? 0,
  });
}

export interface HelpMyRequestRow {
  id: string;
  title: string;
  category: HelpCategory;
  category_other: string | null;
  status: HelpStatus;
  fulfillment_stage: HelpFulfillmentStage;
  currency: string;
  target_amount: number;
  confirmed_gross: number;
  progress_pct: number;
  contributor_count: number;
  country_name: string;
  city: string | null;
  rejection_reason: string | null;
  suspension_reason: string | null;
  created_at: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  /** Set once a leader has deleted this request via deleteHelpRequest() —
   *  the row is a soft delete and keeps showing up here (read-only log),
   *  never physically removed. */
  deleted_at: string | null;
  delete_reason: string | null;
}

/** The member's own requests, any status (including drafts) — /profile/community. */
export function fetchMyHelpRequests() {
  return rpc<HelpMyRequestRow[]>('community_help_my_requests');
}

export interface HelpParticipationStats {
  event_contributions_confirmed: number;
  help_contributions_confirmed: number;
  total_confirmed: number;
}

/** Confirmed-only event+help contribution counts for the caller — the public
 *  "Contributed N times" trust signal is this same count for another user,
 *  surfaced instead via requester_trust_count on the list/detail RPCs above. */
export function fetchMyHelpParticipation() {
  return rpc<HelpParticipationStats>('community_help_my_participation');
}
