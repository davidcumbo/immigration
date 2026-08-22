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
      code === '22023' ? 'invalid' :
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
