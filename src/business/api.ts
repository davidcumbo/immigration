/**
 * HIMMIH Business client. Same-origin only: every call goes to business.immitrip.com/api/biz/*,
 * the session lives in an HttpOnly cookie this code cannot read, and the only secret-ish value
 * held in memory is the per-session CSRF token (useless without the cookie, and never stored).
 * No Supabase client, key or token exists in this bundle.
 */
import { t } from './i18n/runtime';
import { translateServerError } from './i18n/serverErrors';
import { prepareImageForUpload } from '../lib/imageCompression';
import { recordTransferEvidence } from '../lib/transferEvidenceCapture';
import type { TransferEvidenceItem } from '../transferEvidence/EvidencePanel';
import {
  PAYMENT_ERROR_CODES,
  type BusinessMethodsResponse,
  type BusinessPaymentPurpose,
  type ConfirmResponse,
  type PaymentErrorCode,
  type StartBusinessCheckoutRequest,
  type StartCheckoutResponse,
} from '../lib/paymentContract';

export class BusinessApiError extends Error {
  /** `code` is the card-payment routes' machine token; lib/paymentSettle.ts reads it (never the text) to stop asking about a checkout the server does not know. */
  constructor(readonly status: number, message: string, readonly code?: PaymentErrorCode) {
    super(message);
  }
}

function paymentCodeOf(value: unknown): PaymentErrorCode | undefined {
  return PAYMENT_ERROR_CODES.find((code) => code === value);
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
  return readAnswer<T>(response);
}

/** One answer of /api/biz: `{ data }` on success, `{ error, code? }` otherwise; a 401 signs the page out. */
async function readAnswer<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => ({})) as {
    data?: T & { status?: string; message?: string };
    error?: string;
    code?: unknown;
  };
  if (response.status === 401) {
    csrfToken = null;
    window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  }
  if (!response.ok) {
    const nested = typeof payload.data?.message === 'string' && payload.data.message.trim()
      ? payload.data.message.trim()
      : null;
    throw new BusinessApiError(
      response.status,
      payload.error ? translateServerError(payload.error) : nested ? translateServerError(nested) : t('error.generic'),
      paymentCodeOf(payload.code),
    );
  }
  return payload.data as T;
}

async function get<T>(path: string, timeoutMs = 20000): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new BusinessApiError(0, t('error.network'));
  }
  return readAnswer<T>(response);
}

/**
 * Card payments for plans and Panfilo.ai credits (worker/billing/payments/business.ts). Whether the card is open, for
 * which plan or pack and at what price, is the server's answer for THIS organization; a failed answer is "closed" (the
 * bank transfer stays), never an error on the page.
 */
export async function getCardMethods(orgId: string, purpose: BusinessPaymentPurpose): Promise<BusinessMethodsResponse | null> {
  try {
    const methods = await get<BusinessMethodsResponse | null>(`/api/biz/billing/methods?${new URLSearchParams({ org_id: orgId, purpose })}`);
    return methods && typeof methods.card?.open === 'boolean' && typeof methods.card.items === 'object' && methods.card.items !== null ? methods : null;
  } catch {
    return null;
  }
}

/** Starts a card payment: the server fixes the price and answers the hosted page's address (lib/navigateToCheckout.ts goes there). */
export function startCardCheckout(orgId: string, purpose: BusinessPaymentPurpose, code: string): Promise<StartCheckoutResponse> {
  const body: StartBusinessCheckoutRequest = { org_id: orgId, purpose, code };
  return send<StartCheckoutResponse>('/api/biz/billing/card', JSON.stringify(body), 30000);
}

/** What happened to a card payment, asked by OUR checkout id (the only thing the return link carries). */
export function confirmCardCheckout(checkoutId: string): Promise<ConfirmResponse> {
  return send<ConfirmResponse>('/api/biz/billing/confirm', JSON.stringify({ checkout_id: checkoutId }));
}

/** Calls one allowlisted Business database function. Arguments are named p_* parameters. */
export function rpc<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  return send<T>(`/api/biz/rpc/${encodeURIComponent(name)}`, JSON.stringify(args));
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

/**
 * Just before a bank-transfer request (a plan, HB-, or Panfilo.ai credits, HC-): the member's location and a selfie after a
 * visible countdown, each only if they allow it (lib/transferEvidenceCapture.ts). The reference then carries the moment
 * and the place. Resolves whatever happens: the request never waits on it.
 */
export function captureTransferEvidence(purpose: 'HB' | 'HC'): Promise<void> {
  return recordTransferEvidence(purpose, async (form) => {
    const headers: Record<string, string> = {};
    if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
    await fetch('/api/biz/transfer-evidence', { method: 'POST', credentials: 'same-origin', headers, body: form, signal: AbortSignal.timeout(30000) });
  });
}

/** Staff: the evidence of the HB-/HC- references the queues show (the database answers Business staff only, and records it). */
export function adminTransferEvidence(references: string[]): Promise<TransferEvidenceItem[]> {
  return rpc<TransferEvidenceItem[]>('business_admin_transfer_evidence', { p_references: references.slice(0, 200) })
    .then((items) => (Array.isArray(items) ? items : []));
}

/** Staff: one selfie, same-origin with the session cookie (worker/transferEvidence.ts streams it, never cached). */
export function transferEvidencePhotoUrl(id: string): Promise<string> {
  return Promise.resolve(`/api/biz/transfer-evidence/photo?id=${encodeURIComponent(id)}`);
}

export async function deleteTransferEvidencePhoto(id: string): Promise<void> {
  await send<unknown>('/api/biz/transfer-evidence/photo/delete', JSON.stringify({ id }));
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
 * Uploads an image for a HIMMIH Partners offer (approved partners). Compressed on this device first,
 * like a product photo; the Worker measures what arrives, re-encodes or refuses it, and asks the
 * database whether the caller may manage the organization's offers.
 */
export async function uploadPartnerImage(orgId: string, file: File): Promise<string> {
  const prepared = await prepareImageForUpload(file, file.name || 'image', 'standard');
  return postImage(`/api/biz/partners/image?org=${encodeURIComponent(orgId)}`, prepared.file, prepared.name);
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

/**
 * Uploads a creative image for Panfilo.ai (linked Ads account). Compressed here first; the Worker
 * runs imageProfile + Ads inspectAdImage and registers the asset for this member.
 */
export async function uploadPanfiloCreativeImage(orgId: string, accountId: string, file: File): Promise<string> {
  const prepared = await prepareImageForUpload(file, file.name || 'creative', 'standard');
  const form = new FormData();
  form.append('file', prepared.file, prepared.name);
  const headers: Record<string, string> = {};
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
  let response: Response;
  try {
    response = await fetch(
      `/api/biz/panfilo/media?org=${encodeURIComponent(orgId)}&account=${encodeURIComponent(accountId)}`,
      { method: 'POST', credentials: 'same-origin', headers, body: form, signal: AbortSignal.timeout(60000) },
    );
  } catch {
    throw new BusinessApiError(0, t('error.network'));
  }
  const payload = await response.json().catch(() => ({})) as { data?: { id?: string }; error?: string };
  if (response.status === 401) {
    csrfToken = null;
    window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  }
  if (!response.ok || typeof payload.data?.id !== 'string') {
    throw new BusinessApiError(response.status, payload.error ? translateServerError(payload.error) : t('error.generic'));
  }
  return payload.data.id;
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
