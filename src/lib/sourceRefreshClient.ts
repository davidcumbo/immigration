import { platformUrl } from './platform';
import { supabase } from './supabase';

export interface SourceRefreshStatus {
  open: boolean;
  fresh: boolean;
  last_done_at: string | null;
  next_at: string | null;
  accepted?: boolean;
  reason?: 'ordered' | 'already' | 'week';
}

export interface SourceFactUnit {
  source_key: string;
  scope: string;
  actor: string;
  body: string;
  fetched_at: string | null;
}

async function authHeader(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('session');
  return `Bearer ${token}`;
}

async function callRefresh(method: 'GET' | 'POST'): Promise<SourceRefreshStatus> {
  const response = await fetch(platformUrl('/api/admin/ai-source-refresh'), {
    method,
    headers: { Authorization: await authHeader() },
  });
  const body = await response.json().catch(() => null) as { data?: SourceRefreshStatus; error?: string } | null;
  if (!response.ok || !body?.data) throw new Error(body?.error || 'unavailable');
  return body.data;
}

export function readSourceRefresh(): Promise<SourceRefreshStatus> {
  return callRefresh('GET');
}

export function orderSourceRefresh(): Promise<SourceRefreshStatus> {
  return callRefresh('POST');
}

export async function listSourceFacts(): Promise<SourceFactUnit[]> {
  const response = await fetch(platformUrl('/api/admin/ai-source-facts'), {
    method: 'GET',
    headers: { Authorization: await authHeader() },
  });
  const body = await response.json().catch(() => null) as { data?: { units?: SourceFactUnit[] }; error?: string } | null;
  if (!response.ok || !body?.data?.units) throw new Error(body?.error || 'unavailable');
  return body.data.units;
}

export async function upsertSourceFact(row: { source_key: string; scope: string; body: string }): Promise<SourceFactUnit> {
  const response = await fetch(platformUrl('/api/admin/ai-source-facts'), {
    method: 'PUT',
    headers: {
      Authorization: await authHeader(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(row),
  });
  const body = await response.json().catch(() => null) as { data?: SourceFactUnit; error?: string } | null;
  if (!response.ok || !body?.data) throw new Error(body?.error || 'unavailable');
  return body.data;
}
