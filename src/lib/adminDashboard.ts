import { supabase } from './supabase';
import { isWireInstant, isWireInteger, isWireRecord, isWireStringOrNull, wireShapeError } from './schedulingWire';

/**
 * The staff console's admin dashboard in one read (migration 20261025100000): the database counts,
 * the browser only draws. Replaces the 'geral' tab's eight whole-table downloads. Administrators
 * and workers holding 'geral', from a second-factor session; every answer is checked against the
 * contract before it is drawn.
 */

export interface AdminDashboardCounts {
  users: number;
  posts: number;
  bookings: number;
}

export interface AdminDashboardOverview {
  generatedAt: string;
  totals: AdminDashboardCounts & { businesses: number; tourismPosts: number; services: number; groups: number; memberships: number };
  last30Days: AdminDashboardCounts;
  previous30Days: AdminDashboardCounts;
  /** Six months, oldest first; `month` is "YYYY-MM". */
  months: Array<AdminDashboardCounts & { month: string }>;
  businessStatus: Record<string, number>;
  topGroups: Array<{ id: string; name: string | null; members: number }>;
  topAuthors: Array<{ id: string; name: string | null; posts: number }>;
  /** A work queue is null for whoever may not open it. */
  attention: { approvals: number | null; reports: number | null; activations: number | null; verifications: number | null };
}

const PARSER = 'admin_dashboard_overview';
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

function count(raw: unknown, key: string): number {
  if (!isWireInteger(raw) || raw < 0) throw wireShapeError(PARSER, key);
  return raw;
}

function countOrNull(raw: unknown, key: string): number | null {
  return raw === null ? null : count(raw, key);
}

function record(raw: unknown, key: string): Record<string, unknown> {
  if (!isWireRecord(raw)) throw wireShapeError(PARSER, key);
  return raw;
}

function list(raw: unknown, key: string): unknown[] {
  if (!Array.isArray(raw)) throw wireShapeError(PARSER, key);
  return raw;
}

function counts(raw: unknown, key: string): AdminDashboardCounts {
  const value = record(raw, key);
  return { users: count(value.users, `${key}.users`), posts: count(value.posts, `${key}.posts`), bookings: count(value.bookings, `${key}.bookings`) };
}

function named(raw: unknown, key: string): { id: string; name: string | null } {
  const value = record(raw, key);
  if (typeof value.id !== 'string' || !isWireStringOrNull(value.name)) throw wireShapeError(PARSER, key);
  return { id: value.id, name: value.name };
}

export function parseAdminDashboardOverview(raw: unknown): AdminDashboardOverview {
  const value = record(raw, 'overview');
  if (!isWireInstant(value.generated_at)) throw wireShapeError(PARSER, 'generated_at');
  const totals = record(value.totals, 'totals');
  const attention = record(value.attention, 'attention');
  const status = record(value.business_status, 'business_status');
  return {
    generatedAt: value.generated_at,
    totals: {
      ...counts(totals, 'totals'),
      businesses: count(totals.businesses, 'totals.businesses'),
      tourismPosts: count(totals.tourism_posts, 'totals.tourism_posts'),
      services: count(totals.services, 'totals.services'),
      groups: count(totals.groups, 'totals.groups'),
      memberships: count(totals.memberships, 'totals.memberships'),
    },
    last30Days: counts(value.last_30_days, 'last_30_days'),
    previous30Days: counts(value.previous_30_days, 'previous_30_days'),
    months: list(value.months, 'months').map((item) => {
      const month = record(item, 'months[]');
      if (typeof month.month !== 'string' || !MONTH.test(month.month)) throw wireShapeError(PARSER, 'months[].month');
      return { month: month.month, ...counts(month, 'months[]') };
    }),
    businessStatus: Object.fromEntries(Object.entries(status).map(([key, n]) => [key, count(n, `business_status.${key}`)])),
    topGroups: list(value.top_groups, 'top_groups').map((item) => ({
      ...named(item, 'top_groups[]'),
      members: count(record(item, 'top_groups[]').members, 'top_groups[].members'),
    })),
    topAuthors: list(value.top_authors, 'top_authors').map((item) => ({
      ...named(item, 'top_authors[]'),
      posts: count(record(item, 'top_authors[]').posts, 'top_authors[].posts'),
    })),
    attention: {
      approvals: countOrNull(attention.approvals, 'attention.approvals'),
      reports: countOrNull(attention.reports, 'attention.reports'),
      activations: countOrNull(attention.activations, 'attention.activations'),
      verifications: countOrNull(attention.verifications, 'attention.verifications'),
    },
  };
}

export async function fetchAdminDashboardOverview(): Promise<AdminDashboardOverview> {
  const { data, error } = await supabase.rpc('admin_dashboard_overview');
  if (error) throw error;
  return parseAdminDashboardOverview(data);
}

/** The change from the 30 days before to the last 30, in whole percent; null when there is nothing to compare with. */
export function changePercent(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}
