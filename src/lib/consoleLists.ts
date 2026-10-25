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

export async function fetchConsolePeople({ page, status, search }: ConsoleListQuery<PersonStatusFilter>): Promise<ConsolePage<ConsolePerson>> {
  const [from, to] = range(page);
  let query = supabase
    .from('profiles_private')
    .select('id, full_name, email, avatar_url, status, is_banned, created_at, deactivated_until', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(from, to);
  if (status === 'banned') query = query.or('is_banned.eq.true,status.eq.banned');
  else if (status !== 'all') query = query.eq('status', status).not('is_banned', 'is', true);
  const term = postgrestSearchTerm(search);
  if (term) query = query.or(`full_name.ilike.%${term}%,email.ilike.%${term}%,username.ilike.%${term}%`);
  const { data, count, error } = await query;
  if (error) throw error;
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
