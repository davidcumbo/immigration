import { supabase } from './supabase';
import { normalizeUserText } from './textSecurity';
import { safeMediaSrc } from './safeUrl';
import { platformUrl } from './platform';

/**
 * Client for the Worker-mediated social toggle routes (production hardening).
 *
 * These replace direct `supabase.from(...).insert()/.delete()` calls for
 * stamp/repost/save with an authenticated POST to the Worker,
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
  | 'EXTERNAL_VIDEO_MISSING'
  | 'EXTERNAL_VIDEO_CLAIM'
  | 'EXTERNAL_VIDEO_UNCONFIRMED'
  | 'TRUST_DM_LINK'
  | 'TRUST_L0_DM_LINK'
  | 'TRUST_RESTRICTED'
  | 'TRUST_L0_PUBLISH'
  | 'TRUST_L2_CREATE'
  | 'TOPIC_FROZEN'
  | 'TOPIC_EXCLUDED'
  | 'TOPIC_MUTED'
  | 'TOPIC_CLOSED'
  | 'SERVER_ERROR';

export class WorkerApiError extends Error {
  readonly status: number;
  readonly code: WorkerErrorCode;
  readonly retryAfterSeconds?: number;
  /**
   * The whole error body, for a route whose refusal says more than a code — the mentoring join
   * answers 425 with the moment the session opens (`joinOpensAt`). Read as data, never trusted.
   */
  readonly details: Record<string, unknown>;

  constructor(message: string, status: number, code: WorkerErrorCode, retryAfterSeconds?: number, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'WorkerApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
    this.details = details;
  }
}

/** A refusal's retry hint: the body's number, else the Retry-After header a 503/429 carries. */
function retryAfterSecondsOf(payload: Record<string, unknown>, res: Response): number | undefined {
  if (typeof payload.retryAfterSeconds === 'number') return payload.retryAfterSeconds;
  const header = Number(res.headers.get('Retry-After'));
  return Number.isFinite(header) && header > 0 ? header : undefined;
}

function workerApiError(payload: Record<string, unknown>, res: Response): WorkerApiError {
  return new WorkerApiError(
    typeof payload.error === 'string' ? payload.error : 'Request failed.',
    res.status,
    (typeof payload.code === 'string' ? payload.code : 'SERVER_ERROR') as WorkerErrorCode,
    retryAfterSecondsOf(payload, res),
    payload,
  );
}

async function authedWorkerPost<T>(path: string, body: unknown): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new WorkerApiError('You must be signed in.', 401, 'UNAUTHORIZED');

  const res = await fetch(platformUrl(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const payload = await res.json().catch(() => ({}) as Record<string, unknown>);
  if (!res.ok) throw workerApiError(payload, res);
  return payload as T;
}

export async function requestPostLinkReview(postId: string): Promise<void> {
  await authedWorkerPost('/api/social/post-link-review', { postId });
}

export async function checkExternalVideo(input: {
  videoId: string;
  title: string;
  content: string;
}): Promise<{ ok: true; title: string }> {
  return authedWorkerPost('/api/social/external-video/check', input);
}

export async function authedWorkerGet<T>(path: string, headers: Record<string, string> = {}): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new WorkerApiError('You must be signed in.', 401, 'UNAUTHORIZED');

  const res = await fetch(platformUrl(path), { headers: { Authorization: `Bearer ${token}`, ...headers } });
  const payload = await res.json().catch(() => ({}) as Record<string, unknown>);
  if (!res.ok) throw workerApiError(payload, res);
  return payload as T;
}

export interface ToggleResult {
  success: true;
  state: boolean;
  /** Present when the Worker enqueued the durable write (202 + SOCIAL_INTERACTION_QUEUE). */
  queued?: boolean;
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

/**
 * Worker-mediated stamp/repost/save and like toggles — see worker/index.ts handleSocialToggle.
 * Following a person (a specialist included) is the Acompanhar RPC pair, through
 * hooks/useAccompanyRelationship — not a toggle route.
 */
export const socialApi = {
  stamp: (postId: string, desiredState: boolean) =>
    authedWorkerPost<ToggleResult>('/api/social/stamp', { postId, desiredState }),
  repost: (postId: string, desiredState: boolean) =>
    authedWorkerPost<ToggleResult>('/api/social/repost', { postId, desiredState }),
  save: (postId: string, desiredState: boolean) =>
    authedWorkerPost<ToggleResult>('/api/social/save', { postId, desiredState }),
  shortLike: (shortId: string, desiredState: boolean) =>
    authedWorkerPost<ToggleResult>('/api/social/short-like', { shortId, desiredState }),
  shortSave: (shortId: string, desiredState: boolean) =>
    authedWorkerPost<ToggleResult>('/api/social/short-save', { shortId, desiredState }),
  shortRepost: (shortId: string, desiredState: boolean) =>
    authedWorkerPost<ToggleResult>('/api/social/short-repost', { shortId, desiredState }),
  commentLike: (commentId: string, desiredState: boolean) =>
    authedWorkerPost<ToggleResult>('/api/social/comment-like', { commentId, desiredState }),
  commentDislike: (commentId: string, desiredState: boolean) =>
    authedWorkerPost<ToggleResult>('/api/social/comment-dislike', { commentId, desiredState }),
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
  createOnPost: (id: string, postId: string, parentId: string | null, content: string, mediaUrl?: string) =>
    authedWorkerPost<CommentCreateResult>('/api/social/comment', { id, postId, parentId, content, ...(mediaUrl ? { mediaUrl } : {}) }),
  createOnShort: (id: string, shortId: string, parentId: string | null, content: string, mediaUrl?: string) =>
    authedWorkerPost<CommentCreateResult>('/api/social/comment', { id, shortId, parentId, content, ...(mediaUrl ? { mediaUrl } : {}) }),
  createOnStory: (id: string, storyId: string, parentId: string | null, content: string, mediaUrl?: string) =>
    authedWorkerPost<CommentCreateResult>('/api/social/comment', { id, storyId, parentId, content, ...(mediaUrl ? { mediaUrl } : {}) }),
  deleteOnPostOrShort: (commentId: string) =>
    authedWorkerPost<{ success: true }>('/api/social/comment-delete', { commentId }),
};

/** Worker-mediated audio post — voice note on /media/audios/{userId}/… (same caps as group chat). No caption. */
export const audioPostApi = {
  create: (intent: { id?: string; audioUrl: string }) =>
    authedWorkerPost<{ success: true; id: string; created_at: string }>('/api/social/audio-post', intent),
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
  /** Toggle a reaction on a direct message (Worker → direct_message_reactions). */
  reactDirect: (messageId: string, emoji: string) =>
    authedWorkerPost<{ success: true; state: boolean }>('/api/social/direct-message-react', { messageId, emoji }),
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
  /** Toggle a reaction on a group message (Worker → message_reactions). */
  react: (messageId: string, emoji: string) =>
    authedWorkerPost<{ success: true; state: boolean }>('/api/social/group-message-react', { messageId, emoji }),
};

export const topicExclusionApi = {
  set: (topicId: string, userId: string, excluded: boolean) =>
    authedWorkerPost<{ ok: true; excluded: boolean }>('/api/social/topic-exclusion', { topicId, userId, excluded }),
};

export const topicCloseApi = {
  set: (topicId: string, closed: boolean) =>
    authedWorkerPost<{ ok: true; closed: boolean }>('/api/social/topic-close', { topicId, closed }),
};

export const topicMuteApi = {
  list: (topicId: string) =>
    authedWorkerGet<{ userIds: string[] }>(`/api/social/topic-mute?topicId=${encodeURIComponent(topicId)}`),
  set: (topicId: string, userId: string, muted: boolean) =>
    authedWorkerPost<{ ok: true; muted: boolean }>('/api/social/topic-mute', { topicId, userId, muted }),
};

export type MentoringRole = 'mentor' | 'client';

/** What POST /api/mentoring/join answers with 200 (worker/mentoring/api.ts tokenResponse). */
export interface MentoringJoinReady {
  kind: 'ready';
  /** The caller's own RealtimeKit participant token. Memory only — never a query, never storage. */
  authToken: string;
  role: MentoringRole;
  startsAt: string;
  endsAt: string;
  /** endsAt + 15 min: when the player sends the person out by itself. */
  leaveAt: string;
  meetingId: string | null;
  /** The call screen's header: the booked service, and the other party as the platform shows them ('' / null when absent). */
  serviceTitle: string;
  counterpartName: string;
  counterpartAvatarUrl: string | null;
}

export type MentoringJoinFailureReason = 'unauthorized' | 'locked' | 'rateLimited' | 'invalid' | 'server' | 'network';

/**
 * The join route's answers as one typed result, so the call page branches on `kind` instead of
 * on status codes: 425 tooEarly (with joinOpensAt), 410 ended, 409 notApproved, 404 unavailable
 * (one shape for every reason) or off (MENTORING_OFF), 503 PREPARING with its Retry-After, and
 * the rest — 401, 423 (compliance lock), 429, 400/413, other 5xx, no network — as `error`.
 */
export type MentoringJoinOutcome =
  | MentoringJoinReady
  | { kind: 'tooEarly'; joinOpensAt: string | null }
  | { kind: 'ended' }
  | { kind: 'notApproved' }
  | { kind: 'unavailable' }
  | { kind: 'off' }
  | { kind: 'preparing'; retryAfterSeconds: number }
  | { kind: 'error'; reason: MentoringJoinFailureReason; status: number | null; retryAfterSeconds?: number };

/**
 * Every JSON answer of the join route — 200 and refusals alike — carries `now`, the Worker's
 * clock when it answered. lib/mentoring.ts turns it into the offset every timer on the call page
 * reads with, so a device clock minutes off never asks early or leaves a call the server just
 * opened. Absent when the answer had no body (no network).
 */
export type MentoringJoinResult = MentoringJoinOutcome & { serverNow?: string };

/** One row of GET /api/mentoring/upcoming — times only, never a token or a participant id. */
export interface MentoringUpcomingSession {
  bookingId: string;
  role: MentoringRole;
  startsAt: string;
  endsAt: string;
  joinOpensAt: string;
  /**
   * 'scheduled' once the cron has created the row, null until then. A closed row is never listed
   * (the database only joins the scheduled one), so the client's 'closed' branch is defensive.
   */
  status: string | null;
  counterpartName: string;
}

export interface MentoringUpcomingResponse {
  /** False while the feature flag is off: the list is empty and the UI shows nothing. */
  enabled: boolean;
  sessions: MentoringUpcomingSession[];
  /** The Worker's clock at response time (ISO 8601) — see MentoringJoinResult. */
  now?: string;
}

const PREPARING_RETRY_AFTER_DEFAULT = 3;
/** The longest service title or name the call header shows (the Worker's own bound is the same or lower). */
const JOIN_TEXT_MAX = 120;
const isMentoringRole = (value: unknown): value is MentoringRole => value === 'mentor' || value === 'client';
/** A body's `now` stamp, read as data: the string it is, or nothing. */
const serverNowOf = (body: Record<string, unknown>): string | undefined => (typeof body.now === 'string' ? body.now : undefined);

/** The join route's refusal, read by status first (the contract) and by the body's code where a status is shared. */
export function mentoringJoinFailure(err: unknown): MentoringJoinResult {
  if (!(err instanceof WorkerApiError)) return { kind: 'error', reason: 'network', status: null };
  const outcome = readJoinRefusal(err);
  const serverNow = serverNowOf(err.details);
  return serverNow ? { ...outcome, serverNow } : outcome;
}

function readJoinRefusal(err: WorkerApiError): MentoringJoinOutcome {
  const code = typeof err.details.code === 'string' ? err.details.code : '';
  switch (err.status) {
    case 425:
      return { kind: 'tooEarly', joinOpensAt: typeof err.details.joinOpensAt === 'string' ? err.details.joinOpensAt : null };
    case 410: return { kind: 'ended' };
    case 409: return { kind: 'notApproved' };
    case 404: return code === 'MENTORING_OFF' || err.message === 'MENTORING_OFF' ? { kind: 'off' } : { kind: 'unavailable' };
    case 503:
      // The contract's body is {error: 'PREPARING'} with the Retry-After header; the Worker also
      // sets `code`, and the message (the body's `error`) is enough when it does not.
      if (code === 'PREPARING' || err.message === 'PREPARING') return { kind: 'preparing', retryAfterSeconds: err.retryAfterSeconds ?? PREPARING_RETRY_AFTER_DEFAULT };
      return { kind: 'error', reason: 'server', status: 503, retryAfterSeconds: err.retryAfterSeconds };
    case 401: return { kind: 'error', reason: 'unauthorized', status: 401 };
    case 423: return { kind: 'error', reason: 'locked', status: 423 };
    case 429: return { kind: 'error', reason: 'rateLimited', status: 429, retryAfterSeconds: err.retryAfterSeconds };
    case 400:
    case 413: return { kind: 'error', reason: 'invalid', status: err.status };
    default: return { kind: 'error', reason: 'server', status: err.status, retryAfterSeconds: err.retryAfterSeconds };
  }
}

/**
 * Video mentoring — see worker/mentoring/api.ts. `join` hands back the caller's participant token
 * for an approved booking inside its window; the token lives in memory (lib/mentoring.ts) and is
 * never written to React Query, which persists to IndexedDB. `upcoming` is what the Join buttons
 * draw from.
 */
export const mentoringApi = {
  join: async (bookingId: string): Promise<MentoringJoinResult> => {
    let data: Record<string, unknown>;
    try {
      data = await authedWorkerPost<Record<string, unknown>>('/api/mentoring/join', { bookingId });
    } catch (err) {
      return mentoringJoinFailure(err);
    }
    // A 200 that does not hold together is treated as a server fault, never joined with half a shape.
    if (
      typeof data.authToken !== 'string' || !data.authToken || !isMentoringRole(data.role)
      || typeof data.startsAt !== 'string' || typeof data.endsAt !== 'string' || typeof data.leaveAt !== 'string'
    ) {
      return { kind: 'error', reason: 'server', status: 200 };
    }
    const serverNow = serverNowOf(data);
    return {
      kind: 'ready',
      authToken: data.authToken,
      role: data.role,
      startsAt: data.startsAt,
      endsAt: data.endsAt,
      leaveAt: data.leaveAt,
      meetingId: typeof data.meetingId === 'string' ? data.meetingId : null,
      // Shown as text and as an <img src>: bounded and cleaned here too, whatever the Worker sent.
      serviceTitle: normalizeUserText(data.serviceTitle, JOIN_TEXT_MAX).trim(),
      counterpartName: normalizeUserText(data.counterpartName, JOIN_TEXT_MAX).trim(),
      counterpartAvatarUrl: safeMediaSrc(data.counterpartAvatarUrl) ?? null,
      ...(serverNow ? { serverNow } : {}),
    };
  },
  upcoming: () => authedWorkerGet<MentoringUpcomingResponse>('/api/mentoring/upcoming'),
};

/** Human wait copy for rate-limit notices — always minutes/hours, never raw seconds. */
export function formatRetryAfterSeconds(seconds: number): string {
  const s = Math.max(1, Math.floor(seconds));
  if (s >= 3600) {
    const h = Math.max(1, Math.round(s / 3600));
    return h === 1 ? '1 hora' : `${h} horas`;
  }
  // Under an hour: speak minutes only (ceil so "daqui a X" never undershoots the lock).
  const m = Math.max(1, Math.ceil(s / 60));
  return m === 1 ? '1 minuto' : `${m} minutos`;
}

/**
 * Title + body for a glass notice (errors / rate limits). Prefer this over a bottom toast
 * when the comment sheet (or any z-[10000] modal) is open.
 */
export function describeSocialNotice(
  err: unknown,
  fallback: string,
  lockedMessage: string,
): { title: string; message: string } {
  if (err instanceof WorkerApiError) {
    if (err.code === 'TRUST_L0_DM_LINK' || err.code === 'TRUST_DM_LINK') {
      return { title: 'Aviso', message: err.message };
    }
    if (err.code === 'RATE_LIMITED') {
      const wait = formatRetryAfterSeconds(err.retryAfterSeconds ?? 60);
      return {
        title: 'Não pode usar isto agora',
        message:
          `Limitamos a frequência de publicações, comentários e outras ações para proteger a comunidade contra spam.\n\n` +
          `Tente novamente daqui a ${wait}.`,
      };
    }
    if (err.code === 'FORBIDDEN' && err.status === 423) {
      return { title: 'Aviso', message: lockedMessage };
    }
  }
  return { title: 'Aviso', message: fallback };
}

/** A short, user-facing message for a failed toggle — rate-limit-aware, falls back otherwise. */
export function describeSocialError(err: unknown, fallback: string, lockedMessage: string): string {
  return describeSocialNotice(err, fallback, lockedMessage).message;
}
