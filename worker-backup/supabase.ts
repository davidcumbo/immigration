import { PAGE_SIZE, PROJECT_REF_DEFAULT } from './constants';

export interface BackupDbEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  SUPABASE_ACCESS_TOKEN?: string;
  PROJECT_REF?: string;
}

export async function serviceRpc<T = unknown>(
  env: BackupDbEnv,
  fn: string,
  args: Record<string, unknown> = {},
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const res = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  if (!res.ok) return { ok: false, status: res.status, error: text.slice(0, 400) };
  try {
    return { ok: true, data: (text ? JSON.parse(text) : null) as T };
  } catch {
    return { ok: true, data: text as unknown as T };
  }
}

export async function userRpc<T = unknown>(
  env: BackupDbEnv,
  fn: string,
  args: Record<string, unknown>,
  userJwt: string,
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const res = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${userJwt}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  if (!res.ok) return { ok: false, status: res.status, error: text.slice(0, 400) };
  try {
    return { ok: true, data: (text ? JSON.parse(text) : null) as T };
  } catch {
    return { ok: true, data: text as unknown as T };
  }
}

/** Page a table via PostgREST as service_role (RLS bypass). */
export async function fetchTablePage(
  env: BackupDbEnv,
  table: string,
  offset: number,
  limit = PAGE_SIZE,
): Promise<{ ok: true; rows: Record<string, unknown>[] } | { ok: false; error: string }> {
  const url = new URL(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/${encodeURIComponent(table)}`);
  url.searchParams.set('select', '*');
  const res = await fetch(url.toString(), {
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      Range: `${offset}-${offset + limit - 1}`,
      Prefer: 'count=exact',
    },
  });
  const text = await res.text();
  if (!res.ok && res.status !== 416) {
    return { ok: false, error: `${table}: ${res.status} ${text.slice(0, 200)}` };
  }
  if (!text || res.status === 416) return { ok: true, rows: [] };
  try {
    const rows = JSON.parse(text);
    return { ok: true, rows: Array.isArray(rows) ? rows : [] };
  } catch {
    return { ok: false, error: `${table}: invalid JSON page` };
  }
}

export async function managementSql<T = unknown>(
  env: BackupDbEnv,
  query: string,
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const token = env.SUPABASE_ACCESS_TOKEN;
  if (!token) return { ok: false, error: 'SUPABASE_ACCESS_TOKEN missing' };
  const ref = env.PROJECT_REF || PROJECT_REF_DEFAULT;
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (!res.ok) return { ok: false, error: `mgmt ${res.status}: ${text.slice(0, 400)}` };
  try {
    return { ok: true, data: JSON.parse(text) as T };
  } catch {
    return { ok: false, error: 'mgmt: invalid JSON' };
  }
}
