import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { useAuth } from './AuthContext';
import { QUERY_TIMING } from './queryPolicy';
import {
  isWireInstant, isWireInteger, isWireRecord, isWireStringOrNull, wireShapeError,
} from './schedulingWire';
import { SPECIALIST_SUMMARY_COLUMNS, type SpecialistSummary } from './specialistProfile';

// Data layer for the Professional Hub.
//
// Every read here is a single RPC that aggregates server-side. The browser
// never sends a business id: each function resolves the caller's business from
// the authenticated session, so there is no id for a caller to tamper with.

export const HUB_SECTIONS = [
  'overview',
  'clients',
  'schedule',
  'availability',
  'services',
  'panfilo',
  'messages',
  'content',
  'finance',
  'analytics',
  'mypage',
] as const;

export type HubSection = (typeof HUB_SECTIONS)[number];

export function isHubSection(value: unknown): value is HubSection {
  return typeof value === 'string' && (HUB_SECTIONS as readonly string[]).includes(value);
}

// Stable identifiers. Business logic compares against these; the UI resolves
// them to localized labels through hubStageLabelKey().
export const CLIENT_STAGES = [
  'new_lead',
  'contacted',
  'scheduled',
  'active',
  'waiting_documents',
  'in_progress',
  'completed',
  'archived',
] as const;

export type ClientStage = (typeof CLIENT_STAGES)[number];

const STAGE_LABEL_KEYS: Record<ClientStage, string> = {
  new_lead: 'hubStageNewLead',
  contacted: 'hubStageContacted',
  scheduled: 'hubStageScheduled',
  active: 'hubStageActive',
  waiting_documents: 'hubStageWaitingDocuments',
  in_progress: 'hubStageInProgress',
  completed: 'hubStageCompleted',
  archived: 'hubStageArchived',
};

export function hubStageLabelKey(stage: string): string {
  return STAGE_LABEL_KEYS[stage as ClientStage] ?? 'hubStageActive';
}

export const hubQueryKeys = {
  root: ['professional-hub'] as const,
  overview: (userId: string) => ['professional-hub', 'overview', userId] as const,
  clients: (userId: string, stage: string | null, search: string) =>
    ['professional-hub', 'clients', userId, stage ?? 'all', search] as const,
  clientDetail: (userId: string, clientId: string) =>
    ['professional-hub', 'client', userId, clientId] as const,
  finance: (userId: string) => ['professional-hub', 'finance', userId] as const,
  analytics: (userId: string) => ['professional-hub', 'analytics', userId] as const,
};

/**
 * The owner's page row: the shared specialist summary (lib/specialistProfile.ts), plus the
 * identity columns the Hub's header still draws — the page mirrors the person's name and
 * avatar into them until phase 2 moves every reader onto profiles.
 */
export interface HubBusinessProfile extends SpecialistSummary {
  name: string | null;
  business_name: string | null;
  logo_url: string | null;
}

const HUB_BUSINESS_PROFILE_SELECT = `${SPECIALIST_SUMMARY_COLUMNS}, name, business_name, logo_url` as const;

/**
 * The business the signed-in user owns, or null.
 *
 * Lives here rather than in ProfessionalHub.tsx because it is no longer only the
 * Hub's question: BlogPage asks it too, to decide whether the reader is a
 * specialist who may publish an article, and so do the person's own profile page
 * and its editor, which draw and edit the page as part of the profile. One
 * definition, one cache entry — every one of them shares it.
 */
export function useHubBusinessProfile() {
  const { user } = useAuth();
  return useQuery<HubBusinessProfile | null>({
    // Shares its cache entry with the personal dashboard's lookup so switching
    // between them never refetches the same row.
    queryKey: ['business-profile', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('business_profiles')
        .select(HUB_BUSINESS_PROFILE_SELECT)
        .eq('owner_id', user!.id)
        .maybeSingle();
      if (error) throw error;
      return data ?? null;
    },
    enabled: !!user?.id,
    staleTime: QUERY_TIMING.stableStaleTime,
  });
}

/**
 * Whether the caller may publish blog articles: they own a business profile an
 * admin has approved (status 'active'). This is the client-side mirror of
 * public.is_active_specialist() — the real gate is that function, inside the
 * blog_posts_*_specialist RLS policies (20260926120000_specialist_articles.sql).
 * A pending business is deliberately excluded: registration is self-serve, and
 * an article lands straight on the public SEO surface with no moderation step.
 */
export function isPublishingSpecialist(business: HubBusinessProfile | null | undefined): boolean {
  return business?.status === 'active';
}

/** One upcoming booking on the Hub's overview. Instants stay ISO strings; the screens format them (bookingTime). */
export interface HubUpcomingAppointment {
  id: string;
  status: string;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  zoneAssumed: boolean;
  mode: string;
  clientId: string | null;
  clientName: string | null;
  clientAvatar: string | null;
  serviceTitle: string | null;
}

export interface HubOverview {
  todayAppointments: number;
  pendingRequests: number;
  /** Modo PANFILO.ai requests still waiting for this page's answer (sent, seen or asked to adjust). */
  panfiloOpen: number;
  upcomingAppointments: HubUpcomingAppointment[];
  activeClients: number;
  newLeads: number;
  servicesCount: number;
  rating: number | null;
  reviewsCount: number;
}

export interface HubClientRow {
  client_id: string;
  full_name: string | null;
  avatar_url: string | null;
  stage: string;
  bookings_total: number;
  bookings_pending: number;
  next_appointment_at: string | null;
  last_interaction_at: string | null;
  note_count: number;
}

export interface HubClientBooking {
  id: string;
  status: string;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  zoneAssumed: boolean;
  mode: string;
  serviceTitle: string | null;
  price: number | null;
  currency: string | null;
  createdAt: string;
}

export interface HubClientNote {
  id: string;
  body: string;
  createdAt: string;
}

export interface HubClientDetail {
  client: { id: string; fullName: string | null; avatarUrl: string | null; username: string | null };
  stage: string;
  bookings: HubClientBooking[];
  notes: HubClientNote[];
}

/** Earned money of one currency (completed bookings, priced by their snapshot) and what approved bookings still expect. */
export interface HubCurrencyTotal {
  currency: string;
  monthTotal: number;
  allTimeTotal: number;
  monthBookings: number;
  expectedTotal: number;
}

export interface HubFinanceRecent {
  id: string;
  status: string;
  startsAt: string;
  timeZone: string;
  serviceTitle: string | null;
  price: number | null;
  currency: string | null;
  clientName: string | null;
}

export interface HubFinanceSummary {
  currencyTotals: HubCurrencyTotal[];
  freeBookings: number;
  recent: HubFinanceRecent[];
}

export interface HubAnalyticsMonth {
  month: string;
  total: number;
  approved: number;
}

export interface HubAnalyticsLatestPost {
  id: string;
  /** Newest item may be a feed post or a published Short. Older RPCs omit this (treat as post). */
  kind?: 'post' | 'short' | null;
  title: string | null;
  content: string | null;
  image_url: string | null;
  youtube_url: string | null;
  background_id: string | null;
  /** Cover text placement (posts); older RPCs omit these. */
  text_align?: 'left' | 'center' | 'right' | string | null;
  vertical_align?: 'top' | 'center' | 'bottom' | string | null;
  /** post_slides count for the feed-face dots; 0/omitted for Shorts or single-panel posts. */
  slide_count?: number | null;
  /** Short cover paths (token-gated); null for posts. */
  poster_path?: string | null;
  thumbnail_path?: string | null;
  created_at: string | null;
  likes_count: number;
  comments_count: number;
  views_count: number;
}

export interface HubAnalyticsCommentRow {
  id: string;
  content: string;
  created_at: string;
  post_id: string;
  author_name: string | null;
  author_avatar: string | null;
}

/** One booking still due in the specialist's current week (hub_analytics). */
export interface HubAnalyticsAppointmentRow {
  id: string;
  status: string;
  starts_at: string;
  ends_at: string;
  time_zone: string;
  zone_assumed: boolean;
  mode: string;
  client_id: string | null;
  client_name: string | null;
  client_avatar: string | null;
  service_title: string | null;
}

export interface HubAnalytics {
  followers: number;
  posts: number;
  services: number;
  bookings_total: number;
  bookings_approved: number;
  bookings_pending: number;
  distinct_clients: number;
  reviews_count: number;
  rating: number | null;
  bookings_by_month: HubAnalyticsMonth[];
  /** Published Shorts by this specialist. */
  shorts: number;
  /** Ready stories (turismo_posts) by this specialist. */
  stories: number;
  posts_this_week: number;
  stories_this_week: number;
  comments_this_week: number;
  /** Unanswered post comments created this week (business timezone). */
  unanswered_comments: number;
  /** Lifetime views across posts + Shorts + stories + specialist profile opens. */
  views: number;
  views_28d: number;
  views_7d: number;
  views_today: number;
  views_prev_28d: number;
  engagement: number;
  engagement_28d: number;
  engagement_prev_28d: number;
  follows_28d: number;
  follows_prev_28d: number;
  latest_post: HubAnalyticsLatestPost | null;
  unanswered_comment_rows: HubAnalyticsCommentRow[];
  /** Approved/pending bookings with starts_at still ahead in this week. */
  appointments_this_week: HubAnalyticsAppointmentRow[];
}

export async function fetchHubOverview(): Promise<HubOverview> {
  const { data, error } = await supabase.rpc('hub_overview');
  if (error) throw error;
  return parseHubOverview(data);
}

export async function fetchHubClients(
  stage: string | null,
  search: string,
): Promise<HubClientRow[]> {
  const { data, error } = await supabase.rpc('hub_clients', {
    p_stage: stage ?? undefined,
    p_search: search ? search : undefined,
    p_limit: 100,
    p_offset: 0,
  });
  if (error) throw error;
  return (data ?? []) as unknown as HubClientRow[];
}

export async function fetchHubClientDetail(clientId: string): Promise<HubClientDetail> {
  const { data, error } = await supabase.rpc('hub_client_detail', { p_client_id: clientId });
  if (error) throw error;
  return parseHubClientDetail(data);
}

export async function setHubClientStage(clientId: string, stage: ClientStage): Promise<void> {
  const { error } = await supabase.rpc('hub_set_client_stage', {
    p_client_id: clientId,
    p_stage: stage,
  });
  if (error) throw error;
}

export async function addHubClientNote(clientId: string, body: string): Promise<void> {
  const { error } = await supabase.rpc('hub_add_client_note', {
    p_client_id: clientId,
    p_body: body,
  });
  if (error) throw error;
}

export async function deleteHubClientNote(noteId: string): Promise<void> {
  const { error } = await supabase.rpc('hub_delete_client_note', { p_note_id: noteId });
  if (error) throw error;
}

export async function fetchHubFinance(): Promise<HubFinanceSummary> {
  const { data, error } = await supabase.rpc('hub_finance_summary');
  if (error) throw error;
  return parseHubFinanceSummary(data);
}

export async function fetchHubAnalytics(): Promise<HubAnalytics> {
  const { data, error } = await supabase.rpc('hub_analytics');
  if (error) throw error;
  return data as unknown as HubAnalytics;
}

// ── Parsers ──────────────────────────────────────────────────────────────────────────────────
// One parser per payload, read the way every scheduling payload is read (schedulingWire): each key
// the contract names is checked, snake_case becomes camelCase, and a shape the contract does not
// promise throws, naming the parser. No cast stands between the RPC and the screens.

function isWireNumberOrNull(raw: unknown): raw is number | null {
  return raw === null || typeof raw === 'number';
}

function parseUpcomingAppointment(raw: unknown): HubUpcomingAppointment {
  const name = 'parseHubOverview';
  if (!isWireRecord(raw)) throw wireShapeError(name, 'upcoming_appointments');
  if (typeof raw.id !== 'string' || typeof raw.status !== 'string' || typeof raw.mode !== 'string') {
    throw wireShapeError(name, 'upcoming_appointments');
  }
  if (!isWireInstant(raw.starts_at) || !isWireInstant(raw.ends_at)) throw wireShapeError(name, 'starts_at');
  if (typeof raw.time_zone !== 'string' || typeof raw.zone_assumed !== 'boolean') {
    throw wireShapeError(name, 'time_zone');
  }
  if (!isWireStringOrNull(raw.client_id) || !isWireStringOrNull(raw.client_name)
      || !isWireStringOrNull(raw.client_avatar) || !isWireStringOrNull(raw.service_title)) {
    throw wireShapeError(name, 'client');
  }
  return {
    id: raw.id,
    status: raw.status,
    startsAt: raw.starts_at,
    endsAt: raw.ends_at,
    timeZone: raw.time_zone,
    zoneAssumed: raw.zone_assumed,
    mode: raw.mode,
    clientId: raw.client_id,
    clientName: raw.client_name,
    clientAvatar: raw.client_avatar,
    serviceTitle: raw.service_title,
  };
}

export function parseHubOverview(raw: unknown): HubOverview {
  const name = 'parseHubOverview';
  if (!isWireRecord(raw)) throw wireShapeError(name, 'row');
  if (!isWireInteger(raw.today_appointments)) throw wireShapeError(name, 'today_appointments');
  if (!isWireInteger(raw.pending_requests)) throw wireShapeError(name, 'pending_requests');
  if (!isWireInteger(raw.panfilo_open)) throw wireShapeError(name, 'panfilo_open');
  if (!isWireInteger(raw.active_clients)) throw wireShapeError(name, 'active_clients');
  if (!isWireInteger(raw.new_leads)) throw wireShapeError(name, 'new_leads');
  if (!isWireInteger(raw.services_count)) throw wireShapeError(name, 'services_count');
  if (!isWireInteger(raw.reviews_count)) throw wireShapeError(name, 'reviews_count');
  if (!isWireNumberOrNull(raw.rating)) throw wireShapeError(name, 'rating');
  if (!Array.isArray(raw.upcoming_appointments)) throw wireShapeError(name, 'upcoming_appointments');
  return {
    todayAppointments: raw.today_appointments,
    pendingRequests: raw.pending_requests,
    panfiloOpen: raw.panfilo_open,
    upcomingAppointments: raw.upcoming_appointments.map(parseUpcomingAppointment),
    activeClients: raw.active_clients,
    newLeads: raw.new_leads,
    servicesCount: raw.services_count,
    rating: raw.rating,
    reviewsCount: raw.reviews_count,
  };
}

function parseClientBooking(raw: unknown): HubClientBooking {
  const name = 'parseHubClientDetail';
  if (!isWireRecord(raw)) throw wireShapeError(name, 'bookings');
  if (typeof raw.id !== 'string' || typeof raw.status !== 'string' || typeof raw.mode !== 'string'
      || typeof raw.time_zone !== 'string' || typeof raw.zone_assumed !== 'boolean') {
    throw wireShapeError(name, 'bookings');
  }
  if (!isWireInstant(raw.starts_at) || !isWireInstant(raw.ends_at) || !isWireInstant(raw.created_at)) {
    throw wireShapeError(name, 'bookings');
  }
  if (!isWireStringOrNull(raw.service_title) || !isWireStringOrNull(raw.currency) || !isWireNumberOrNull(raw.price)) {
    throw wireShapeError(name, 'bookings');
  }
  return {
    id: raw.id,
    status: raw.status,
    startsAt: raw.starts_at,
    endsAt: raw.ends_at,
    timeZone: raw.time_zone,
    zoneAssumed: raw.zone_assumed,
    mode: raw.mode,
    serviceTitle: raw.service_title,
    price: raw.price,
    currency: raw.currency,
    createdAt: raw.created_at,
  };
}

function parseClientNote(raw: unknown): HubClientNote {
  const name = 'parseHubClientDetail';
  if (!isWireRecord(raw) || typeof raw.id !== 'string' || typeof raw.body !== 'string' || !isWireInstant(raw.created_at)) {
    throw wireShapeError(name, 'notes');
  }
  return { id: raw.id, body: raw.body, createdAt: raw.created_at };
}

export function parseHubClientDetail(raw: unknown): HubClientDetail {
  const name = 'parseHubClientDetail';
  if (!isWireRecord(raw)) throw wireShapeError(name, 'row');
  const client = raw.client;
  if (!isWireRecord(client) || typeof client.id !== 'string' || !isWireStringOrNull(client.full_name)
      || !isWireStringOrNull(client.avatar_url) || !isWireStringOrNull(client.username)) {
    throw wireShapeError(name, 'client');
  }
  if (typeof raw.stage !== 'string') throw wireShapeError(name, 'stage');
  if (!Array.isArray(raw.bookings)) throw wireShapeError(name, 'bookings');
  if (!Array.isArray(raw.notes)) throw wireShapeError(name, 'notes');
  return {
    client: {
      id: client.id,
      fullName: client.full_name,
      avatarUrl: client.avatar_url,
      username: client.username,
    },
    stage: raw.stage,
    bookings: raw.bookings.map(parseClientBooking),
    notes: raw.notes.map(parseClientNote),
  };
}

function parseCurrencyTotal(raw: unknown): HubCurrencyTotal {
  const name = 'parseHubFinanceSummary';
  if (!isWireRecord(raw) || typeof raw.currency !== 'string' || typeof raw.month_total !== 'number'
      || typeof raw.all_time_total !== 'number' || typeof raw.expected_total !== 'number'
      || !isWireInteger(raw.month_bookings)) {
    throw wireShapeError(name, 'currency_totals');
  }
  return {
    currency: raw.currency,
    monthTotal: raw.month_total,
    allTimeTotal: raw.all_time_total,
    monthBookings: raw.month_bookings,
    expectedTotal: raw.expected_total,
  };
}

function parseFinanceRecent(raw: unknown): HubFinanceRecent {
  const name = 'parseHubFinanceSummary';
  if (!isWireRecord(raw) || typeof raw.id !== 'string' || typeof raw.status !== 'string'
      || typeof raw.time_zone !== 'string' || !isWireInstant(raw.starts_at)) {
    throw wireShapeError(name, 'recent');
  }
  if (!isWireStringOrNull(raw.service_title) || !isWireNumberOrNull(raw.price)
      || !isWireStringOrNull(raw.currency) || !isWireStringOrNull(raw.client_name)) {
    throw wireShapeError(name, 'recent');
  }
  return {
    id: raw.id,
    status: raw.status,
    startsAt: raw.starts_at,
    timeZone: raw.time_zone,
    serviceTitle: raw.service_title,
    price: raw.price,
    currency: raw.currency,
    clientName: raw.client_name,
  };
}

export function parseHubFinanceSummary(raw: unknown): HubFinanceSummary {
  const name = 'parseHubFinanceSummary';
  if (!isWireRecord(raw)) throw wireShapeError(name, 'row');
  if (!Array.isArray(raw.currency_totals)) throw wireShapeError(name, 'currency_totals');
  if (!isWireInteger(raw.free_bookings)) throw wireShapeError(name, 'free_bookings');
  if (!Array.isArray(raw.recent)) throw wireShapeError(name, 'recent');
  return {
    currencyTotals: raw.currency_totals.map(parseCurrencyTotal),
    freeBookings: raw.free_bookings,
    recent: raw.recent.map(parseFinanceRecent),
  };
}
