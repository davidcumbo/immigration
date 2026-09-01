import { supabase } from './supabase';

/**
 * Client for the Worker-mediated social toggle routes (production hardening).
 *
 * These replace direct `supabase.from(...).insert()/.delete()` calls for
 * stamp/repost/save/business-follow with an authenticated POST to the Worker,
 * which rate-limits, validates, and performs the write server-side. The error
 * shape is normalized so callers can branch on `.code` (e.g. to show a
 * rate-limit-specific message) instead of parsing raw Supabase/HTTP errors.
 */

export type WorkerErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'INVALID_INPUT'
  | 'RATE_LIMITED'
  | 'CONFLICT'
  | 'SERVER_ERROR';

export class WorkerApiError extends Error {
  readonly status: number;
  readonly code: WorkerErrorCode;
  readonly retryAfterSeconds?: number;

  constructor(message: string, status: number, code: WorkerErrorCode, retryAfterSeconds?: number) {
    super(message);
    this.name = 'WorkerApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

async function authedWorkerPost<T>(path: string, body: unknown): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new WorkerApiError('You must be signed in.', 401, 'UNAUTHORIZED');

  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const payload = await res.json().catch(() => ({}) as Record<string, unknown>);
  if (!res.ok) {
    throw new WorkerApiError(
      typeof payload.error === 'string' ? payload.error : 'Request failed.',
      res.status,
      (typeof payload.code === 'string' ? payload.code : 'SERVER_ERROR') as WorkerErrorCode,
      typeof payload.retryAfterSeconds === 'number' ? payload.retryAfterSeconds : undefined,
    );
  }
  return payload as T;
}

export interface ToggleResult {
  success: true;
  state: boolean;
}

/** Worker-mediated stamp/repost/save/follow — see worker/index.ts handleSocialToggle. */
export const socialApi = {
  stamp: (postId: string, desiredState: boolean) =>
    authedWorkerPost<ToggleResult>('/api/social/stamp', { postId, desiredState }),
  repost: (postId: string, desiredState: boolean) =>
    authedWorkerPost<ToggleResult>('/api/social/repost', { postId, desiredState }),
  save: (postId: string, desiredState: boolean) =>
    authedWorkerPost<ToggleResult>('/api/social/save', { postId, desiredState }),
  follow: (businessId: string, desiredState: boolean) =>
    authedWorkerPost<ToggleResult>('/api/social/follow', { businessId, desiredState }),
  shortLike: (shortId: string, desiredState: boolean) =>
    authedWorkerPost<ToggleResult>('/api/social/short-like', { shortId, desiredState }),
  shortSave: (shortId: string, desiredState: boolean) =>
    authedWorkerPost<ToggleResult>('/api/social/short-save', { shortId, desiredState }),
};

/** A short, user-facing message for a failed toggle — rate-limit-aware, falls back otherwise. */
export function describeSocialError(err: unknown, fallback: string, lockedMessage: string): string {
  if (err instanceof WorkerApiError) {
    if (err.code === 'RATE_LIMITED') {
      const seconds = err.retryAfterSeconds ?? 60;
      return `Estás a fazer isso demasiadas vezes. Tenta novamente daqui a ${seconds}s.`;
    }
    if (err.code === 'FORBIDDEN' && err.status === 423) return lockedMessage;
  }
  return fallback;
}
