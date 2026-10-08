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

async function authedWorkerGet<T>(path: string, headers: Record<string, string> = {}): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new WorkerApiError('You must be signed in.', 401, 'UNAUTHORIZED');

  const res = await fetch(path, { headers: { Authorization: `Bearer ${token}`, ...headers } });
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

/** What POST /api/realtime/ticket answers (worker/realtime/api.ts). */
export interface ChatTicketResponse {
  ticket: string;
  subprotocol: string;
  connectPath: string;
  channel: string;
  shard: { index: number; count: number };
  /** ms since epoch. */
  expiresAt: number;
  /** Keep the legacy channel too and let both feed the page (the compare stage). */
  dual: boolean;
  heartbeatMs: number;
}

/**
 * The chat hub's routes (src/lib/chatHub/transport.ts is the only caller). A 404 HUB_OFF from
 * the ticket route is the server saying "keep today's Realtime channel", not an error.
 */
export const realtimeApi = {
  ticket: (channel: string) => authedWorkerPost<ChatTicketResponse>('/api/realtime/ticket', { channel }),
  history: (ticket: string, params: { channel: string; after: number; until: number; other?: string }) => {
    const query = new URLSearchParams({ channel: params.channel, after: String(params.after), until: String(params.until) });
    if (params.other) query.set('other', params.other);
    return authedWorkerGet<{ events: import('./chatHub/protocol').ChatMessageEvent[]; complete: boolean }>(`/api/realtime/history?${query}`, { 'x-chat-ticket': ticket });
  },
};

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
  commentLike: (commentId: string, desiredState: boolean) =>
    authedWorkerPost<ToggleResult>('/api/social/comment-like', { commentId, desiredState }),
  journeyCommentLike: (commentId: string, desiredState: boolean) =>
    authedWorkerPost<ToggleResult>('/api/social/journey-comment-like', { commentId, desiredState }),
};

export interface CommentCreateResult {
  success: true;
  id: string;
  created_at: string;
}

/**
 * Worker-mediated comment create/delete — see worker/index.ts handleCommentCreate.
 * `id` is the client-generated id CommentSection already relies on for its
 * optimistic-pending reconciliation; the Worker preserves it end to end.
 */
export const commentApi = {
  createOnPost: (id: string, postId: string, parentId: string | null, content: string) =>
    authedWorkerPost<CommentCreateResult>('/api/social/comment', { id, postId, parentId, content }),
  createOnShort: (id: string, shortId: string, parentId: string | null, content: string) =>
    authedWorkerPost<CommentCreateResult>('/api/social/comment', { id, shortId, parentId, content }),
  createOnStory: (id: string, storyId: string, parentId: string | null, content: string) =>
    authedWorkerPost<CommentCreateResult>('/api/social/comment', { id, storyId, parentId, content }),
  createOnJourney: (id: string, journeyId: string, parentId: string | null, content: string) =>
    authedWorkerPost<CommentCreateResult>('/api/social/journey-comment', { id, journeyId, parentId, content }),
  deleteOnPostOrShort: (commentId: string) =>
    authedWorkerPost<{ success: true }>('/api/social/comment-delete', { commentId }),
  deleteOnJourney: (commentId: string) =>
    authedWorkerPost<{ success: true }>('/api/social/journey-comment-delete', { commentId }),
};

export interface MessageSendResult {
  success: true;
  id: string;
  /** The row's position in its conversation (migration 20261007200000); null before it, or when the hub is off. */
  sequence?: number | null;
}

export interface MessageSendIntent {
  id: string;
  receiverId: string;
  text: string;
  imageUrl?: string;
  replyToId?: string;
  businessId?: string;
  accommodationId?: string;
  /** Story this message replies to, and a snapshot of its media_url — see worker/index.ts handleMessageCreate. */
  storyId?: string;
  storyPreviewUrl?: string;
}

/**
 * Worker-mediated message send — see worker/index.ts handleMessageCreate.
 * `id` is the client-generated id MessagesPage already relies on for
 * realtime-echo dedup and safe retry; the Worker preserves it end to end.
 */
export const messageApi = {
  sendDirect: (intent: MessageSendIntent) => authedWorkerPost<MessageSendResult>('/api/social/message', intent),
  sendAdmin: (intent: MessageSendIntent) => authedWorkerPost<MessageSendResult>('/api/social/admin-message', intent),
};

export interface GroupMessageSendIntent {
  groupId: string;
  topicId?: string | null;
  type: 'text' | 'image' | 'audio';
  text?: string;
  mediaUrl?: string;
  replyTo?: string | null;
  isAnonymous?: boolean;
}

/** Worker-mediated community/group chat send — see worker/index.ts handleGroupMessageCreate. */
export const groupMessageApi = {
  send: (intent: GroupMessageSendIntent) => authedWorkerPost<MessageSendResult>('/api/social/group-message', intent),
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
