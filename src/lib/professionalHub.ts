import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { useAuth } from './AuthContext';
import { QUERY_TIMING } from './queryPolicy';

// Data layer for the Professional Hub.
//
// Every read here is a single RPC that aggregates server-side. The browser
// never sends a business id: each function resolves the caller's business from
// the authenticated session, so there is no id for a caller to tamper with.

export const HUB_SECTIONS = [
  'overview',
  'clients',
  'schedule',
  'services',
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

export interface HubBusinessProfile {
  id: string;
  name: string | null;
  business_name: string | null;
  categories: string[] | null;
  is_verified: boolean | null;
  public_id: string | null;
  logo_url: string | null;
  address: string | null;
  status: string | null;
  /** IANA zone the bookings' local date + time are read in (video mentoring); null = no sessions yet. */
  timezone: string | null;
}

/**
 * The business the signed-in user owns, or null.
 *
 * Lives here rather than in ProfessionalHub.tsx because it is no longer only the
 * Hub's question: BlogPage asks it too, to decide whether the reader is a
 * specialist who may publish an article. One definition, one cache entry — the
 * personal dashboard, the Hub and the blog composer all share it.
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
        .select('id, name, business_name, categories, is_verified, public_id, logo_url, address, status, timezone')
        .eq('owner_id', user!.id)
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as HubBusinessProfile | null;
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

export interface HubUpcomingAppointment {
  id: string;
  booking_date: string | null;
  booking_time: string | null;
  status: string | null;
  client_id: string | null;
  client_name: string | null;
  client_avatar: string | null;
  service_title: string | null;
}

export interface HubOverview {
  business_id: string;
  today_appointments: number;
  pending_requests: number;
  upcoming_appointments: HubUpcomingAppointment[];
  active_clients: number;
  new_leads: number;
  services_count: number;
  rating: number | null;
  reviews_count: number;
  is_verified: boolean | null;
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
  status: string | null;
  booking_date: string | null;
  booking_time: string | null;
  service_title: string | null;
  service_price: string | null;
  service_currency: string | null;
  created_at: string | null;
}

export interface HubClientNote {
  id: string;
  body: string;
  created_at: string;
}

export interface HubClientDetail {
  client: { id: string; full_name: string | null; avatar_url: string | null; username: string | null };
  stage: string;
  bookings: HubClientBooking[];
  notes: HubClientNote[];
}

export interface HubCurrencyTotal {
  currency: string;
  month_total: number | null;
  all_time_total: number | null;
  month_bookings: number;
}

export interface HubFinanceRecent {
  id: string;
  booking_date: string | null;
  status: string | null;
  service_title: string | null;
  service_price: string | null;
  currency: string;
  client_name: string | null;
}

export interface HubFinanceSummary {
  currency_totals: HubCurrencyTotal[];
  unpriced_bookings: number;
  pending_requests: number;
  recent: HubFinanceRecent[];
}

export interface HubAnalyticsMonth {
  month: string;
  total: number;
  approved: number;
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
}

export async function fetchHubOverview(): Promise<HubOverview> {
  const { data, error } = await supabase.rpc('hub_overview');
  if (error) throw error;
  return data as unknown as HubOverview;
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
  return data as unknown as HubClientDetail;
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
  return data as unknown as HubFinanceSummary;
}

export async function fetchHubAnalytics(): Promise<HubAnalytics> {
  const { data, error } = await supabase.rpc('hub_analytics');
  if (error) throw error;
  return data as unknown as HubAnalytics;
}

// bookings store a naive date + time. Render them as written rather than
// shifting them into the viewer's zone, which would move an appointment the
// professional agreed in local time.
export function formatBookingSlot(date: string | null, time: string | null): string {
  if (!date) return '—';
  const hhmm = time ? time.slice(0, 5) : '';
  return hhmm ? `${date} · ${hhmm}` : date;
}
