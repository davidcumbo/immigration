/**
 * HIMMIH Ads client. Same-origin only: every call goes to ads.immitrip.com/api/ads/*, the
 * session lives in an HttpOnly cookie this code cannot read, and the only secret-ish value
 * held in memory is the per-session CSRF token (useless without the cookie, and never stored).
 */
import {
  PAYMENT_ERROR_CODES,
  type AdsMethodsResponse,
  type ConfirmResponse,
  type PaymentErrorCode,
  type StartAdsDepositRequest,
  type StartCheckoutResponse,
} from '../lib/paymentContract';
import { recordTransferEvidence } from '../lib/transferEvidenceCapture';
import type { TransferEvidenceItem } from '../transferEvidence/EvidencePanel';
import { t } from './i18n/runtime';
import { translateServerError } from './i18n/serverErrors';

export class AdsApiError extends Error {
  /** `code` is the payment routes' machine token; lib/paymentSettle.ts reads it (never the text) to stop asking about a checkout the server does not know. */
  constructor(readonly status: number, message: string, readonly code?: PaymentErrorCode) {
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

async function request<T>(path: string, init: RequestInit, timeoutMs: number): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { ...init, credentials: 'same-origin', signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new AdsApiError(0, t('error.network'));
  }
  const payload = await response.json().catch(() => ({})) as { data?: T; error?: string; code?: string };
  if (response.status === 401) {
    csrfToken = null;
    window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  }
  // `payload.error` is the server's English sentence (worker/ads/api.ts `mapRpcError`); it is
  // translated here by text — see src/ads/i18n/serverErrors.ts.
  if (!response.ok) {
    const code = PAYMENT_ERROR_CODES.find((known) => known === payload.code);
    throw new AdsApiError(response.status, payload.error ? translateServerError(payload.error) : t('error.generic'), code);
  }
  return payload.data as T;
}

async function send<T>(path: string, body: BodyInit, json: boolean, timeoutMs = 20000): Promise<T> {
  const headers: Record<string, string> = {};
  if (json) headers['Content-Type'] = 'application/json';
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
  return request<T>(path, { method: 'POST', headers, body }, timeoutMs);
}

function get<T>(path: string): Promise<T> {
  return request<T>(path, { method: 'GET', cache: 'no-store' }, 20000);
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

export interface UploadedAsset { id: string; media_key: string; width: number; height: number; duration_ms?: number }

/**
 * A creative image, compressed on this device to the platform's upload target before it leaves —
 * the same pipeline as every other image on HIMMIH (src/lib/imageCompression.ts), which also drops
 * the camera's EXIF. Nothing here is a control: the Worker measures what arrives and re-encodes or
 * refuses it (AGENTS.md "Media Uploads").
 */
export async function uploadCreativeImage(accountId: string, file: File): Promise<UploadedAsset> {
  const { prepareImageForUpload } = await import('../lib/imageCompression');
  const prepared = await prepareImageForUpload(file, file.name, 'standard');
  const form = new FormData();
  form.set('account_id', accountId);
  form.set('file', prepared.file === file ? file : new File([prepared.file], prepared.name, { type: prepared.file.type || file.type }));
  return send<UploadedAsset>('/api/ads/creatives/upload', form, false, 60000);
}

/** Why a video was not uploaded: not prepared, too long, or no thumbnail could be captured. */
export class VideoPreparationError extends Error {
  constructor(public readonly code: 'notPrepared' | 'tooLong' | 'noThumbnail') {
    super(code);
    this.name = 'VideoPreparationError';
  }
}

/**
 * A creative video: prepared on this device to the platform's delivery profile (H.264/AAC, ≤720p,
 * ≤30 fps, within `maxBytes`) by the same pipeline as Shorts and stories (`prepareVideoForDelivery`),
 * then a thumbnail is ALWAYS captured and uploaded first (`capturePosterFrame` — the same helper
 * Shorts use), and only then the MP4. The Worker re-measures with `probeMp4` + `checkDeliveryProfile`
 * and refuses anything without a poster image on this account. No video row without a thumbnail.
 */
export async function uploadCreativeVideo(
  accountId: string,
  file: File,
  options: { maxBytes: number; maxSeconds: number; onProgress?: (fraction: number) => void },
): Promise<UploadedAsset & { poster: UploadedAsset }> {
  // The same helpers the Shorts and story uploads use (framework-free, see shellIsolation.test.ts).
  const [{ prepareVideoForDelivery }, { capturePosterFrame, readVideoMetadata }, { SHORTS_UPLOAD }] = await Promise.all([
    import('../lib/shortsCompression'),
    import('../lib/videoFile'),
    import('../lib/shortsConfig'),
  ]);
  // Too long is known from the metadata alone: say so now, not after minutes of encoding and an
  // upload the server would refuse. (A clip this browser cannot read goes on; the Worker measures it.)
  const facts = await readVideoMetadata(file);
  if (facts && facts.durationSeconds > options.maxSeconds + 0.5) throw new VideoPreparationError('tooLong');
  const prepared = await prepareVideoForDelivery(file, {
    maxBytes: options.maxBytes,
    onProgress: (fraction) => options.onProgress?.(fraction * 0.8),
  });
  if (prepared.exceedsBudget) throw new VideoPreparationError('tooLong');
  if (prepared.notCompressed && prepared.file.size > options.maxBytes) throw new VideoPreparationError('notPrepared');
  // Thumbnail is mandatory: frame from the prepared file (what will be served), else the original.
  // Same capture settings as Shorts posters — never upload a video without one.
  const posterOpts = {
    maxWidth: 720,
    captureAtSeconds: SHORTS_UPLOAD.posterCaptureAtSeconds,
    quality: SHORTS_UPLOAD.posterQuality,
    maxBytes: SHORTS_UPLOAD.maxPosterBytes,
  };
  const frame = (await capturePosterFrame(prepared.file, posterOpts))
    ?? (await capturePosterFrame(file, posterOpts));
  if (!frame) throw new VideoPreparationError('noThumbnail');
  const poster = await uploadCreativeImage(
    accountId,
    new File([frame], frame.type === 'image/webp' ? 'poster.webp' : 'poster.jpg', { type: frame.type }),
  );
  if (!poster?.id) throw new VideoPreparationError('noThumbnail');
  options.onProgress?.(0.85);
  // The MP4 itself is the body (the Worker reads it once, never as a form); the account and the
  // thumbnail travel in the query — the Worker refuses the upload without a valid poster_asset_id.
  const query = new URLSearchParams({ account_id: accountId, poster_asset_id: poster.id });
  const body = new Blob([prepared.file], { type: 'video/mp4' });
  const video = await send<UploadedAsset>(`/api/ads/creatives/upload-video?${query}`, body, false, 180000);
  options.onProgress?.(1);
  return { ...video, poster };
}

/** Public URL of an uploaded creative video (the /media route serves byte ranges). */
export function videoUrl(mediaKey: string | null | undefined): string | undefined {
  if (!mediaKey || !/^ads\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.mp4$/.test(mediaKey)) return undefined;
  return `/media/${mediaKey}`;
}

// ── Deposits: card (hosted checkout) and bank transfer (a request staff confirm) ───────────

/** Which ways of adding funds this account may use now. `null` means both are closed: any failure, an older server, an answer of an unknown shape. */
export async function getBillingMethods(accountId: string): Promise<AdsMethodsResponse | null> {
  try {
    const methods = await get<AdsMethodsResponse | null>(`/api/ads/billing/methods?${new URLSearchParams({ account_id: accountId })}`);
    return methods && typeof methods.card?.open === 'boolean' && typeof methods.manual?.open === 'boolean' ? methods : null;
  } catch {
    return null;
  }
}

export function startDeposit(accountId: string, amountCents: number): Promise<StartCheckoutResponse> {
  const body: StartAdsDepositRequest = { account_id: accountId, amount_cents: amountCents };
  return send<StartCheckoutResponse>('/api/ads/billing/deposit', JSON.stringify(body), true);
}

/** What happened to a card deposit, asked by OUR checkout id (the only thing the return link carries). */
export function confirmDeposit(checkoutId: string): Promise<ConfirmResponse> {
  return send<ConfirmResponse>('/api/ads/billing/confirm', JSON.stringify({ checkout_id: checkoutId }), true);
}

export type ManualDepositStatus = 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'CANCELLED';
export interface ManualDepositRow { id: string; reference: string; amount_cents: number; currency: string; status: ManualDepositStatus; created_at: string }
export interface AdminManualDepositRow extends ManualDepositRow {
  account_name: string; requester_name: string | null; received_cents: number | null; payment_claim_id: string | null;
}
export interface AdminManualDeposits { items: AdminManualDepositRow[]; pending_total: number }

export function requestManualDeposit(accountId: string, amountCents: number, note?: string): Promise<ManualDepositRow & { status: 'PENDING' }> {
  return rpc('ads_request_manual_deposit', { p_account_id: accountId, p_amount_cents: amountCents, p_note: note ?? null });
}

/**
 * Just before a bank-transfer request: the advertiser's location and a selfie (after a visible countdown), each only if
 * they allow it (lib/transferEvidenceCapture.ts). The HA- reference then carries the moment and the place. Resolves
 * whatever happens: the request never waits on it.
 */
export function captureManualDepositEvidence(): Promise<void> {
  return recordTransferEvidence('HA', (form) => send('/api/ads/transfer-evidence', form, false, 30000));
}

/** Staff: the evidence of the HA- references the transfer queue shows (the database answers Ads staff only, and records it). */
export function adminTransferEvidence(references: string[]): Promise<TransferEvidenceItem[]> {
  return rpc<TransferEvidenceItem[]>('ads_admin_transfer_evidence', { p_references: references.slice(0, 200) }).then((items) => (Array.isArray(items) ? items : []));
}

/** Staff: one selfie, same-origin with the session cookie (worker/transferEvidence.ts streams it, never cached). */
export function transferEvidencePhotoUrl(id: string): Promise<string> {
  return Promise.resolve(`/api/ads/transfer-evidence/photo?id=${encodeURIComponent(id)}`);
}

export async function deleteTransferEvidencePhoto(id: string): Promise<void> {
  await send('/api/ads/transfer-evidence/photo/delete', JSON.stringify({ id }), true);
}

export async function cancelManualDeposit(depositId: string): Promise<void> {
  await rpc('ads_cancel_manual_deposit', { p_deposit_id: depositId });
}

// The two reads (`ads_list_manual_deposits`, `ads_admin_list_manual_deposits`) go through useRpc, the
// Ads loader for every read, so they have no wrapper here.

export function adminConfirmManualDeposit(input: {
  depositId: string; idempotencyKey: string; receivedCents: number; receivedCurrency: string; payerReference: string; paymentClaimId?: string; note?: string;
}): Promise<{ ok: true; replayed: boolean }> {
  return rpc('ads_admin_confirm_manual_deposit', {
    p_deposit_id: input.depositId,
    p_idempotency_key: input.idempotencyKey,
    p_received_cents: input.receivedCents,
    p_received_currency: input.receivedCurrency,
    p_payer_reference: input.payerReference,
    p_payment_claim_id: input.paymentClaimId ?? null,
    p_note: input.note ?? null,
  });
}

export async function adminRejectManualDeposit(depositId: string, note: string): Promise<void> {
  await rpc('ads_admin_reject_manual_deposit', { p_deposit_id: depositId, p_note: note });
}

/** Public media URL for an uploaded creative (served by the existing /media route). */
export function mediaUrl(mediaKey: string | null | undefined): string | undefined {
  if (!mediaKey || !/^ads\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(mediaKey)) return undefined;
  return `/media/${mediaKey}`;
}
