import { platformUrl } from './platform';
import { supabase } from './supabase';

export interface PanfiloRuntimeStatus {
  runtime: 'on' | 'off' | 'unknown';
  owns_turn: boolean;
  queue_bound: boolean;
  ai: {
    reachable: boolean;
    status: string | null;
    graph: string | null;
    service: string | null;
  };
}

async function authHeader(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('session');
  return `Bearer ${token}`;
}

export async function readPanfiloRuntimeStatus(): Promise<PanfiloRuntimeStatus> {
  const response = await fetch(platformUrl('/api/admin/panfilo-runtime'), {
    method: 'GET',
    headers: { Authorization: await authHeader() },
  });
  const body = await response.json().catch(() => null) as { data?: PanfiloRuntimeStatus; error?: string } | null;
  if (!response.ok || !body?.data) throw new Error(body?.error || 'unavailable');
  return body.data;
}
