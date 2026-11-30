/**
 * Background publishing — what a failure means: worth repeating, or worth telling.
 */

import { MediaUploadError } from '../resumableUpload';

/** One of ours, with the i18n key the tray shows. `retry: false` when trying again cannot help. */
export class PublishFailure extends Error {
  constructor(readonly key: string, readonly retry = true) {
    super(key);
    this.name = 'PublishFailure';
  }
}

export class Cancelled extends Error {
  constructor() {
    super('cancelled');
    this.name = 'Cancelled';
  }
}

/** Back-off between attempts. A wait ends early when the network returns or the app is shown again. */
export const RETRY_DELAYS_MS = [1_000, 3_000, 8_000, 15_000, 30_000, 60_000] as const;
export const retryDelay = (attempt: number) => RETRY_DELAYS_MS[Math.min(attempt - 1, RETRY_DELAYS_MS.length - 1)];

export const clamp = (value: number) => Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));

export const errorCode = (error: unknown): string | undefined =>
  (error && typeof error === 'object' && 'code' in error && typeof (error as { code: unknown }).code === 'string')
    ? (error as { code: string }).code || undefined
    : undefined;

/**
 * The request never got an answer: offline, dropped, or the page was suspended mid-flight.
 *
 * Do NOT treat every TypeError as network — canvas decode, createImageBitmap and similar
 * throw TypeError for bad photos; labelling those "Ligação instável" lied to the creator
 * while the radio was fine (owner 2026-11-30).
 */
export function isNetworkError(error: unknown): boolean {
  if (error instanceof MediaUploadError) return false;
  const err = error as { name?: string; message?: string; code?: string } | null;
  if (!err) return false;
  // AbortError from fetch usually means the browser dropped the request (timeout / offline).
  // Job cancel uses Cancelled, not AbortError.
  if (err.name === 'AbortError') return true;
  const message = err.message ?? '';
  if (!message) return false;
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed|the internet connection appears to be offline|err_internet_disconnected|err_connection_|err_network_changed/i.test(message);
}

/** Worth another attempt on its own. A refusal (permission, quota, a rejected file) never is. */
export function isRetryable(error: unknown): boolean {
  if (error instanceof MediaUploadError) {
    // 429: the account hit the hourly limit — hammering it only extends the wait.
    return error.retryable && error.status !== 429;
  }
  return isNetworkError(error);
}
