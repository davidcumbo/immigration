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

/** Why a video was not uploaded: this browser could not prepare it, or it is too long to fit. */
export class VideoPreparationError extends Error {
  constructor(public readonly code: 'notPrepared' | 'tooLong') {
    super(code);
    this.name = 'VideoPreparationError';
  }
}

/**
 * A creative video: prepared on this device to the platform's delivery profile (H.264/AAC, ≤720p,
 * ≤30 fps, within `maxBytes`) by the same pipeline as Shorts and stories, then its poster (uploaded
 * first, as an image) and the video itself. The Worker judges the bytes by the same profile and
 * keeps nothing that fails it.
 */
export async function uploadCreativeVideo(
  accountId: string,
  file: File,
  options: { maxBytes: number; maxSeconds: number; onProgress?: (fraction: number) => void },
): Promise<UploadedAsset & { poster: UploadedAsset }> {
  // The same helpers the Shorts and story uploads use (framework-free, see shellIsolation.test.ts).
  const [{ prepareVideoForDelivery }, { capturePosterFrame, readVideoMetadata }] = await Promise.all([
    import('../lib/shortsCompression'), import('../lib/videoFile'),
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
  // The poster is the frame the ad opens on before it plays, and what Explore and the Manager show.
  // Captured from the prepared file (what will actually be served), else from the original.
  const frame = (await capturePosterFrame(prepared.file)) ?? (await capturePosterFrame(file));
  if (!frame) throw new VideoPreparationError('notPrepared');
  const poster = await uploadCreativeImage(accountId, new File([frame], frame.type === 'image/webp' ? 'poster.webp' : 'poster.jpg', { type: frame.type }));
  options.onProgress?.(0.85);
  // The MP4 itself is the body (the Worker reads it once, never as a form); the account and the
  // poster travel in the query.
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

export function startDeposit(accountId: string, amountCents: number): Promise<{ url: string }> {
  return send<{ url: string }>('/api/ads/billing/deposit', JSON.stringify({ account_id: accountId, amount_cents: amountCents }), true);
}

/** Public media URL for an uploaded creative (served by the existing /media route). */
export function mediaUrl(mediaKey: string | null | undefined): string | undefined {
  if (!mediaKey || !/^ads\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(mediaKey)) return undefined;
  return `/media/${mediaKey}`;
}
