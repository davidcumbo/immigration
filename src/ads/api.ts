/**
 * HIMMIH Ads client. Same-origin only: every call goes to ads.immitrip.com/api/ads/*, the
 * session lives in an HttpOnly cookie this code cannot read, and the only secret-ish value
 * held in memory is the per-session CSRF token (useless without the cookie, and never stored).
 */
import { t } from './i18n/runtime';
import { translateServerError } from './i18n/serverErrors';

export class AdsApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export const SIGNED_OUT_EVENT = 'himmih-ads:signed-out';

let csrfToken: string | null = null;

export interface AdsSessionInfo {
  authenticated: boolean;
  user_id?: string;
}

export async function loadSession(): Promise<AdsSessionInfo> {
  const response = await fetch('/api/ads/session', { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(15000) });
  const body = await response.json().catch(() => ({ authenticated: false })) as AdsSessionInfo & { csrf_token?: string };
  csrfToken = body.authenticated ? body.csrf_token ?? null : null;
  return { authenticated: Boolean(body.authenticated), user_id: body.user_id };
}

async function send<T>(path: string, body: BodyInit, json: boolean, timeoutMs = 20000): Promise<T> {
  const headers: Record<string, string> = {};
  if (json) headers['Content-Type'] = 'application/json';
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
  let response: Response;
  try {
    response = await fetch(path, { method: 'POST', credentials: 'same-origin', headers, body, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new AdsApiError(0, t('error.network'));
  }
  const payload = await response.json().catch(() => ({})) as { data?: T; error?: string };
  if (response.status === 401) {
    csrfToken = null;
    window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  }
  // `payload.error` is the server's English sentence (worker/ads/api.ts `mapRpcError`); it is
  // translated here by text — see src/ads/i18n/serverErrors.ts.
  if (!response.ok) throw new AdsApiError(response.status, payload.error ? translateServerError(payload.error) : t('error.generic'));
  return payload.data as T;
}

/** Calls one allowlisted Ads database function. Arguments are named p_* parameters. */
export function rpc<T = any>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  return send<T>(`/api/ads/rpc/${encodeURIComponent(name)}`, JSON.stringify(args), true);
}

export async function exchangeHandoff(code: string, verifier: string): Promise<void> {
  const response = await fetch('/api/ads/sso/exchange', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, verifier }),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({})) as { error?: string };
    throw new AdsApiError(response.status, payload.error ? translateServerError(payload.error) : t('error.signInFailed'));
  }
}

export async function logout(): Promise<void> {
  try {
    await send('/api/ads/session/logout', '{}', true);
  } finally {
    csrfToken = null;
  }
}

export interface UploadedAsset { id: string; media_key: string; width: number; height: number }

export function uploadCreativeImage(accountId: string, file: File): Promise<UploadedAsset> {
  const form = new FormData();
  form.set('account_id', accountId);
  form.set('file', file);
  return send<UploadedAsset>('/api/ads/creatives/upload', form, false, 60000);
}

export function startDeposit(accountId: string, amountCents: number): Promise<{ url: string }> {
  return send<{ url: string }>('/api/ads/billing/deposit', JSON.stringify({ account_id: accountId, amount_cents: amountCents }), true);
}

/** Public media URL for an uploaded creative (served by the existing /media route). */
export function mediaUrl(mediaKey: string | null | undefined): string | undefined {
  if (!mediaKey || !/^ads\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(mediaKey)) return undefined;
  return `/media/${mediaKey}`;
}
