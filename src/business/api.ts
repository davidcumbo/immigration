/**
 * HIMMIH Business client. Same-origin only: every call goes to business.immitrip.com/api/biz/*,
 * the session lives in an HttpOnly cookie this code cannot read, and the only secret-ish value
 * held in memory is the per-session CSRF token (useless without the cookie, and never stored).
 * No Supabase client, key or token exists in this bundle.
 */
import { t } from './i18n/runtime';
import { translateServerError } from './i18n/serverErrors';
import { prepareImageForUpload } from '../lib/imageCompression';

export class BusinessApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export const SIGNED_OUT_EVENT = 'himmih-business:signed-out';

let csrfToken: string | null = null;

export interface BusinessSessionInfo {
  authenticated: boolean;
  user_id?: string;
}

export async function loadSession(): Promise<BusinessSessionInfo> {
  const response = await fetch('/api/biz/session', { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(15000) });
  const body = await response.json().catch(() => ({ authenticated: false })) as BusinessSessionInfo & { csrf_token?: string };
  csrfToken = body.authenticated ? body.csrf_token ?? null : null;
  return { authenticated: Boolean(body.authenticated), user_id: body.user_id };
}

async function send<T>(path: string, body: string, timeoutMs = 20000): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
  let response: Response;
  try {
    response = await fetch(path, { method: 'POST', credentials: 'same-origin', headers, body, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new BusinessApiError(0, t('error.network'));
  }
  const payload = await response.json().catch(() => ({})) as { data?: T; error?: string };
  if (response.status === 401) {
    csrfToken = null;
    window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  }
  if (!response.ok) throw new BusinessApiError(response.status, payload.error ? translateServerError(payload.error) : t('error.generic'));
  return payload.data as T;
}

/** Calls one allowlisted Business database function. Arguments are named p_* parameters. */
export function rpc<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  return send<T>(`/api/biz/rpc/${encodeURIComponent(name)}`, JSON.stringify(args));
}

/**
 * Starts paying for a plan by card: the Worker asks the database for the attempt and its amount,
 * opens Stripe Checkout and hands back Stripe's address. Only a plan code travels from here.
 */
export async function startPlanCheckout(orgId: string, planCode: string): Promise<string> {
  const data = await send<{ url?: string }>('/api/biz/billing/checkout', JSON.stringify({ org_id: orgId, plan_code: planCode }));
  if (!data?.url || !data.url.startsWith('https://checkout.stripe.com/')) throw new BusinessApiError(502, t('error.generic'));
  return data.url;
}

/**
 * Buys a pack of Panfilo.ai credits by card: the Worker asks the database for the attempt and its
 * amount, opens Stripe Checkout and hands back Stripe's address. Only a pack code travels from here.
 */
export async function startCreditsCheckout(orgId: string, packCode: string): Promise<string> {
  const data = await send<{ url?: string }>('/api/biz/billing/credits', JSON.stringify({ org_id: orgId, pack_code: packCode }));
  if (!data?.url || !data.url.startsWith('https://checkout.stripe.com/')) throw new BusinessApiError(502, t('error.generic'));
  return data.url;
}

/** A Panfilo.ai for business route that answers JSON (the conversation, a new one, a confirmed card). */
export function panfiloPost<T>(route: 'conversation' | 'reset' | 'tool', body: Record<string, unknown>): Promise<T> {
  return send<T>(`/api/biz/panfilo/${route}`, JSON.stringify(body), 30000);
}

/**
 * One Panfilo.ai for business turn: the raw streamed response (src/business/panfilo/stream.ts reads
 * it). Same origin, the session cookie and the CSRF token, like every other Business call.
 */
export async function postPanfiloTurn(body: Record<string, unknown>, signal: AbortSignal): Promise<Response> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
  const response = await fetch('/api/biz/panfilo/turn', { method: 'POST', credentials: 'same-origin', headers, body: JSON.stringify(body), signal });
  if (response.status === 401) {
    csrfToken = null;
    window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  }
  return response;
}

/** One multipart image to a Business upload route; the Worker decides what, if anything, is stored. */
async function postImage(path: string, file: Blob, name: string): Promise<string> {
  const form = new FormData();
  form.append('file', file, name);
  const headers: Record<string, string> = {};
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
  let response: Response;
  try {
    response = await fetch(path, { method: 'POST', credentials: 'same-origin', headers, body: form, signal: AbortSignal.timeout(60000) });
  } catch {
    throw new BusinessApiError(0, t('error.network'));
  }
  const payload = await response.json().catch(() => ({})) as { data?: { url?: string }; error?: string };
  if (response.status === 401) {
    csrfToken = null;
    window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  }
  if (!response.ok || !payload.data?.url) throw new BusinessApiError(response.status, payload.error ? translateServerError(payload.error) : t('error.generic'));
  return payload.data.url;
}

/**
 * Uploads an image for a HIMMIH Partners offer (approved partners). The Worker checks the session,
 * CSRF, the caller's role in the organization (in the database), size, type and file signature.
 */
export function uploadPartnerImage(orgId: string, file: File): Promise<string> {
  return postImage(`/api/biz/partners/image?org=${encodeURIComponent(orgId)}`, file, file.name || 'image');
}

/**
 * Uploads a product photo for HIMMIH BUY. Compressed on this device first (a courtesy to the data
 * plan — the Worker measures what arrives and re-encodes or refuses it regardless); the Worker then
 * checks the session, CSRF and the caller's role in the organization (in the database).
 */
export async function uploadMarketImage(orgId: string, file: File): Promise<string> {
  const prepared = await prepareImageForUpload(file, file.name || 'photo', 'standard');
  return postImage(`/api/biz/market/image?org=${encodeURIComponent(orgId)}`, prepared.file, prepared.name);
}

/**
 * Uploads the organization's logo or cover (its page on HIMMIH). Compressed here first, like a
 * product photo; the Worker measures what arrives and asks the database whether the caller may.
 * The returned address is then saved with business_set_org_branding.
 */
export async function uploadOrganizationImage(orgId: string, file: File): Promise<string> {
  const prepared = await prepareImageForUpload(file, file.name || 'picture', 'standard');
  return postImage(`/api/biz/org/image?org=${encodeURIComponent(orgId)}`, prepared.file, prepared.name);
}

export async function exchangeHandoff(code: string, verifier: string): Promise<void> {
  const response = await fetch('/api/biz/sso/exchange', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, verifier }),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({})) as { error?: string };
    throw new BusinessApiError(response.status, payload.error ? translateServerError(payload.error) : t('error.signInFailed'));
  }
}

export async function logout(): Promise<void> {
  try {
    await send('/api/biz/session/logout', '{}');
  } finally {
    csrfToken = null;
  }
}
