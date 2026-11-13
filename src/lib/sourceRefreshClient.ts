import { supabase } from './supabase';

export interface SourceRefreshStatus {
  open: boolean;
  fresh: boolean;
  last_done_at: string | null;
  next_at: string | null;
  accepted?: boolean;
  reason?: 'ordered' | 'already' | 'week';
}

async function authHeader(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('session');
  return `Bearer ${token}`;
}

async function call(method: 'GET' | 'POST'): Promise<SourceRefreshStatus> {
  const response = await fetch('/api/admin/ai-source-refresh', {
    method,
    headers: { Authorization: await authHeader() },
  });
  const body = await response.json().catch(() => null) as { data?: SourceRefreshStatus; error?: string } | null;
  if (!response.ok || !body?.data) throw new Error(body?.error || 'unavailable');
  return body.data;
}

export function readSourceRefresh(): Promise<SourceRefreshStatus> {
  return call('GET');
}

export function orderSourceRefresh(): Promise<SourceRefreshStatus> {
  return call('POST');
}
