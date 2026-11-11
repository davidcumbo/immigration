import { supabase } from './supabase';
import { postgrestSearchTerm } from './textSecurity';
import { isWireRecord, isWireStringOrNull, wireShapeError } from './schedulingWire';

/**
 * The staff console's people and business-page lists, a page at a time (the owner, 2026-10-25:
 * "bom funcionamento e boa performance"). The console used to download every profile and every
 * page — all columns — and filter them in the browser, which grows with the platform and stops
 * at PostgREST's row cap. Here the database filters, searches, counts and pages; only the columns
 * a row shows travel. Row security decides who reads what, as before.
 */

export const CONSOLE_PAGE_SIZE = 25;

export const PERSON_STATUSES = ['all', 'active', 'deactivated', 'banned'] as const;
export type PersonStatusFilter = typeof PERSON_STATUSES[number];

export const BUSINESS_STATUSES = ['all', 'active', 'pending', 'deactivated', 'rejected'] as const;
export type BusinessStatusFilter = typeof BUSINESS_STATUSES[number];

export interface ConsolePerson {
  id: string;
  fullName: string | null;
  email: string | null;
  avatarUrl: string | null;
  status: string;
  createdAt: string | null;
  deactivatedUntil: string | null;
}

export interface ConsoleBusiness {
  id: string;
  name: string | null;
  category: string | null;
  logoUrl: string | null;
  status: string;
  createdAt: string | null;
  deactivatedUntil: string | null;
  owner: { id: string; fullName: string | null; email: string | null } | null;
}

export interface ConsolePage<T> {
  rows: T[];
  total: number;
}

export interface ConsoleListQuery<S extends string> {
  page: number;
  status: S;
  search: string;
}

const text = (raw: unknown, parser: string, key: string): string | null => {
  if (!isWireStringOrNull(raw)) throw wireShapeError(parser, key);
  return raw;
};

function range(page: number): [number, number] {
  const from = Math.max(0, Math.floor(page)) * CONSOLE_PAGE_SIZE;
  return [from, from + CONSOLE_PAGE_SIZE - 1];
}

export function parseConsolePerson(raw: unknown): ConsolePerson {
  const parser = 'console_people';
  if (!isWireRecord(raw) || typeof raw.id !== 'string') throw wireShapeError(parser, 'row');
  // A banned account is shown as banned whatever its status column says.
  const status = raw.is_banned === true ? 'banned' : (text(raw.status, parser, 'status') ?? 'active');
  return {
    id: raw.id,
    fullName: text(raw.full_name, parser, 'full_name'),
    email: text(raw.email, parser, 'email'),
    avatarUrl: text(raw.avatar_url, parser, 'avatar_url'),
    status,
    createdAt: text(raw.created_at, parser, 'created_at'),
    deactivatedUntil: text(raw.deactivated_until, parser, 'deactivated_until'),
  };
}

export function parseConsoleBusiness(raw: unknown): ConsoleBusiness {
  const parser = 'console_businesses';
  if (!isWireRecord(raw) || typeof raw.id !== 'string') throw wireShapeError(parser, 'row');
  const owner = raw.owner;
  if (owner !== null && owner !== undefined && (!isWireRecord(owner) || typeof owner.id !== 'string')) throw wireShapeError(parser, 'owner');
  return {
    id: raw.id,
    name: text(raw.business_name, parser, 'business_name') ?? text(raw.name, parser, 'name'),
    category: text(raw.category, parser, 'category'),
    logoUrl: text(raw.logo_url, parser, 'logo_url'),
    status: text(raw.status, parser, 'status') ?? 'pending',
    createdAt: text(raw.created_at, parser, 'created_at'),
    deactivatedUntil: text(raw.deactivated_until, parser, 'deactivated_until'),
    owner: owner && isWireRecord(owner) && typeof owner.id === 'string'
      ? { id: owner.id, fullName: text(owner.full_name, parser, 'owner.full_name'), email: text(owner.email, parser, 'owner.email') }
      : null,
  };
}

export const REPORT_STATUSES = ['pending', 'resolved', 'dismissed', 'all'] as const;
export type ReportStatusFilter = typeof REPORT_STATUSES[number];

export interface ConsoleReport {
  id: string;
  reason: string | null;
  status: string;
  createdAt: string | null;
  kind: 'pin' | 'post' | 'short' | 'message';
  /** What was reported, in a few words: the pin's or post's title, a text message, or nothing. */
  subject: string | null;
  reported: { id: string; fullName: string | null; email: string | null; status: string | null } | null;
  reporter: { fullName: string | null; email: string | null } | null;
  /** How many reports name the same person, all statuses (null when nobody is named). */
  reportsAgainst: number | null;
}

const person = (raw: unknown, parser: string, key: string): { id: string; fullName: string | null; email: string | null; status: string | null } | null => {
  if (raw === null || raw === undefined) return null;
  if (!isWireRecord(raw) || typeof raw.id !== 'string') throw wireShapeError(parser, key);
  return { id: raw.id, fullName: text(raw.full_name, parser, `${key}.full_name`), email: text(raw.email, parser, `${key}.email`), status: text(raw.status ?? null, parser, `${key}.status`) };
};

export function parseConsoleReport(raw: unknown, counts: ReadonlyMap<string, number>): ConsoleReport {
  const parser = 'console_reports';
  if (!isWireRecord(raw) || typeof raw.id !== 'string') throw wireShapeError(parser, 'row');
  const kind = raw.pin_id ? 'pin' : raw.post_id ? 'post' : raw.short_id ? 'short' : 'message';
  const pin = isWireRecord(raw.pin) ? text(raw.pin.title, parser, 'pin.title') : null;
  const post = isWireRecord(raw.post) ? text(raw.post.title, parser, 'post.title') : null;
  const message = isWireRecord(raw.message) && raw.message.type === 'text' ? text(raw.message.text, parser, 'message.text') : null;
  const reported = person(raw.reported_user, parser, 'reported_user');
  const reporter = person(raw.reporter, parser, 'reporter');
  return {
    id: raw.id,
    reason: text(raw.reason, parser, 'reason'),
    status: text(raw.status, parser, 'status') ?? 'pending',
    createdAt: text(raw.created_at, parser, 'created_at'),
    kind,
    subject: kind === 'pin' ? pin : kind === 'post' ? post : kind === 'message' ? message : null,
    reported,
    reporter: reporter ? { fullName: reporter.fullName, email: reporter.email } : null,
    reportsAgainst: reported ? counts.get(reported.id) ?? 1 : null,
  };
}

/**
 * Reports a page at a time, newest first, held to one status (pending by default). Only what a row
 * shows travels — a post's title, never its body. How many reports name each person on the page is
 * counted for those people alone.
 */
export async function fetchConsoleReports({ page, status }: { page: number; status: ReportStatusFilter }): Promise<ConsolePage<ConsoleReport>> {
  const [from, to] = range(page);
  let query = supabase
    .from('reports')
    .select('id, reason, status, created_at, post_id, pin_id, short_id, message_id, reported_user:profiles_private!reports_reported_user_id_fkey(id, full_name, email, status), reporter:profiles_private!reports_reporter_id_fkey(id, full_name, email), post:posts(title), pin:geo_pins(title), message:messages(type, text)', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(from, to);
  if (status !== 'all') query = query.eq('status', status);
  const { data, count, error } = await query;
  if (error) throw error;
  const rows = data ?? [];
  const ids = [...new Set(rows.flatMap((row) => (isWireRecord(row) && isWireRecord(row.reported_user) && typeof row.reported_user.id === 'string' ? [row.reported_user.id] : [])))];
  const counts = new Map<string, number>();
  if (ids.length > 0) {
    const { data: named, error: countError } = await supabase.from('reports').select('reported_user_id').in('reported_user_id', ids);
    if (countError) throw countError;
    for (const row of named ?? []) {
      if (typeof row.reported_user_id === 'string') counts.set(row.reported_user_id, (counts.get(row.reported_user_id) ?? 0) + 1);
    }
  }
  return { rows: rows.map((row) => parseConsoleReport(row, counts)), total: count ?? 0 };
}

export async function fetchConsolePeople({ page, status, search }: ConsoleListQuery<PersonStatusFilter>): Promise<ConsolePage<ConsolePerson>> {
  // Prefer the staff RPC: excludes load-ramp test accounts and avoids exact COUNT over
  // profiles_private (that path timed out at ~780k rows and broke Utilizadores).
  const term = postgrestSearchTerm(search) ?? '';
  const { data: rpcData, error: rpcError } = await supabase.rpc('console_list_people', {
    p_page: Math.max(0, Math.floor(page)),
    p_page_size: CONSOLE_PAGE_SIZE,
    p_status: status,
    p_search: term || null,
  });
  if (!rpcError && rpcData && typeof rpcData === 'object') {
    const payload = rpcData as { total?: unknown; rows?: unknown };
    const total = typeof payload.total === 'number' ? payload.total : Number(payload.total) || 0;
    const rowsRaw = Array.isArray(payload.rows) ? payload.rows : [];
    return {
      total,
      rows: rowsRaw.map((row) => parseConsolePerson({
        ...(isWireRecord(row) ? row : {}),
        is_banned: isWireRecord(row) && row.status === 'banned',
      })),
    };
  }

  // Fallback if the migration is not on this environment yet: estimated count + hide load-ramp.
  const [from, to] = range(page);
  let query = supabase
    .from('profiles_private')
    .select('id, full_name, email, avatar_url, status, is_banned, created_at, deactivated_until', { count: 'estimated' })
    .or('email.is.null,email.not.ilike.load-ramp-%@himmih.internal')
    .order('created_at', { ascending: false })
    .range(from, to);
  if (status === 'banned') query = query.or('is_banned.eq.true,status.eq.banned');
  else if (status !== 'all') query = query.eq('status', status).not('is_banned', 'is', true);
  if (term) query = query.or(`full_name.ilike.%${term}%,email.ilike.%${term}%,username.ilike.%${term}%`);
  const { data, count, error } = await query;
  if (error) throw (rpcError || error);
  return { rows: (data ?? []).map(parseConsolePerson), total: count ?? 0 };
}

export async function fetchConsoleBusinesses({ page, status, search }: ConsoleListQuery<BusinessStatusFilter>): Promise<ConsolePage<ConsoleBusiness>> {
  const [from, to] = range(page);
  let query = supabase
    .from('business_profiles')
    .select('id, business_name, name, category, logo_url, status, created_at, deactivated_until, owner:profiles_private!business_profiles_owner_id_fkey(id, full_name, email)', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(from, to);
  if (status !== 'all') query = query.eq('status', status);
  const term = postgrestSearchTerm(search);
  if (term) query = query.or(`business_name.ilike.%${term}%,name.ilike.%${term}%,category.ilike.%${term}%`);
  const { data, count, error } = await query;
  if (error) throw error;
  return { rows: (data ?? []).map(parseConsoleBusiness), total: count ?? 0 };
}
