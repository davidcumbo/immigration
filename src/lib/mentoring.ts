import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from './AuthContext';
import { QUERY_TIMING } from './queryPolicy';
import { mentoringApi, type MentoringJoinReady, type MentoringJoinResult, type MentoringUpcomingSession } from './socialApi';

/**
 * Video mentoring, the browser's half (the routes are worker/mentoring/api.ts).
 *
 * Two clocks. The database clock decides every join (mentoring_join_ticket reads now() itself);
 * the browser only ever decides what to DRAW and when to ask again — and it does that with the
 * device clock corrected by the Worker: every join and upcoming answer carries `now`, the server's
 * clock at response time, and its distance to Date.now() is kept here (`serverNow`). A phone five
 * minutes fast is told 425 too early once, learns the offset from that very answer and asks again
 * at the real opening moment; it never gets in early, and it is never thrown out of a call the
 * server just let it into.
 *
 * The participant token lives in this module's memory and nowhere else: React Query persists to
 * IndexedDB (queryClient.ts) and a token there would outlive the session it was minted for. It
 * is keyed by the signed-in person as well as the booking, and dropped on sign-out and account
 * switch (AuthContext, `clearMentoringJoins`), so on a shared device the next account cannot walk
 * into the previous one's call without asking the Worker.
 */

export const MENTORING_UPCOMING_KEY = 'mentoring-upcoming';
/** endsAt + this is the end of the join window and of the call (worker/mentoring/api.ts LEAVE_GRACE_MS). */
export const LEAVE_GRACE_MS = 15 * 60_000;
/** The "ends soon" notice inside the call, before leaveAt. */
export const LEAVE_WARNING_MS = 5 * 60_000;
/** A retry is spread by up to this, so a thousand phones do not hit one second. */
export const RETRY_JITTER_MS = 30_000;
/**
 * Automatic retries after a 425 never come closer together than these, however near the device
 * believes the opening is: a clock that could not be corrected yet would otherwise ask every few
 * seconds until the server agreed, and the join route allows thirty requests in ten minutes.
 * Consecutive 425s climb the ladder; the last step repeats.
 */
export const TOO_EARLY_BACKOFF_MS = [20_000, 30_000, 60_000] as const;
/** Automatic 425 retries before the page stops and leaves Retry to the person. */
export const MAX_TOO_EARLY_ATTEMPTS = 10;
/**
 * A 503 PREPARING is asked again without end, never sooner than the Worker's Retry-After nor
 * than these steps: quick while the room is seconds away (the on-demand path takes ~1 s), then
 * every twenty seconds — three a minute, well inside the join limit.
 */
export const PREPARING_BACKOFF_MS = [3_000, 3_000, 5_000, 10_000, 15_000, 20_000] as const;
/** A server fault or no network: asked again without end on this ladder. */
export const ERROR_BACKOFF_MS = [2_000, 5_000, 10_000, 20_000, 30_000] as const;
/** A 429 waits its Retry-After plus up to this, so the people of one session do not return in step. */
export const RATE_LIMIT_JITTER_MS = 2_000;
/** A fresh "ready" answer is honoured for at least this long before the page may leave by itself, whatever the clocks say. */
export const FRESH_READY_GRACE_MS = 30_000;
/** setTimeout saturates past 2^31-1 ms (it fires at once). */
export const MAX_TIMER_MS = 2_147_483_647;

/** A timer delay the browser will honour: never negative, never past what setTimeout can hold. */
export const clampTimer = (ms: number): number => Math.min(Math.max(0, ms), MAX_TIMER_MS);

export function mentoringUpcomingKey(userId: string) {
  return [MENTORING_UPCOMING_KEY, userId] as const;
}

// ── The server's clock ───────────────────────────────────────────────────────────────────

let serverOffsetMs = 0;

/**
 * Learns the Worker's clock from a `now` stamp (every join and upcoming body carries one). Only a
 * readable stamp moves the offset: an answer without one leaves the last reading in place, and
 * before any answer the offset is zero — the device clock as it is.
 */
export function noteServerClock(nowIso: unknown, deviceNow: number = Date.now()): void {
  if (typeof nowIso !== 'string') return;
  const at = Date.parse(nowIso);
  if (!Number.isFinite(at)) return;
  serverOffsetMs = at - deviceNow;
}

/** Server time minus device time, in ms, as last learnt. */
export function serverOffset(): number {
  return serverOffsetMs;
}

/** The device clock corrected by the last server stamp: what every timer, phase and expiry here reads. */
export function serverNow(): number {
  return Date.now() + serverOffsetMs;
}

/** Test seam. */
export function resetServerClockForTests(): void {
  serverOffsetMs = 0;
}

// ── The list ─────────────────────────────────────────────────────────────────────────────

export interface MentoringUpcoming {
  /** False while the feature is off: nothing mentoring-related is drawn anywhere. */
  enabled: boolean;
  byBooking: Map<string, MentoringUpcomingSession>;
}

const NO_SESSIONS: Map<string, MentoringUpcomingSession> = new Map();

/**
 * The signed-in person's sessions three hours back and three days ahead, by booking id — one
 * request for every Join button on a page. Keyed per user so an account switch never reads the
 * previous person's list; never persisted (its root is not in PERSISTED_PUBLIC_QUERY_ROOTS).
 */
export function useMentoringUpcoming(): MentoringUpcoming {
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const query = useQuery({
    queryKey: mentoringUpcomingKey(userId),
    queryFn: async () => {
      const data = await mentoringApi.upcoming();
      // The list's own stamp: the Join buttons draw by the server's clock, not the device's.
      noteServerClock(data.now);
      return data;
    },
    enabled: !!userId,
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
  });
  const data = query.data;
  return useMemo(() => {
    if (!data?.enabled) return { enabled: false, byBooking: NO_SESSIONS };
    const byBooking = new Map<string, MentoringUpcomingSession>();
    for (const session of data.sessions) byBooking.set(session.bookingId, session);
    return { enabled: true, byBooking };
  }, [data]);
}

// ── Phases ───────────────────────────────────────────────────────────────────────────────

export type SessionPhase = 'hidden' | 'upcoming' | 'open' | 'ended';

type SessionTimes = Pick<MentoringUpcomingSession, 'joinOpensAt' | 'endsAt'> & { status?: string | null };

/** What to draw for a session at `now` (server-corrected time): a line before the window, the button inside it, "ended" after. */
export function sessionPhase(session: SessionTimes | null | undefined, now: number = serverNow()): SessionPhase {
  if (!session) return 'hidden';
  const opens = Date.parse(session.joinOpensAt);
  const ends = Date.parse(session.endsAt);
  if (!Number.isFinite(opens) || !Number.isFinite(ends)) return 'hidden';
  if (session.status === 'closed' || now >= ends + LEAVE_GRACE_MS) return 'ended';
  if (now < opens) return 'upcoming';
  return 'open';
}

/** The next moment the phase changes by itself, or null when it never will. */
export function nextPhaseChangeAt(session: SessionTimes | null | undefined, now: number = serverNow()): number | null {
  const phase = sessionPhase(session, now);
  if (!session || phase === 'hidden' || phase === 'ended') return null;
  return phase === 'upcoming' ? Date.parse(session.joinOpensAt) : Date.parse(session.endsAt) + LEAVE_GRACE_MS;
}

/**
 * The phase, re-evaluated when it is due to change — one timer per button, not a ticking clock,
 * re-armed from its own callback: upcoming → open → ended are two changes, and a page left open
 * through a whole session sees both.
 */
export function useSessionPhase(session: SessionTimes | null | undefined): SessionPhase {
  const [now, setNow] = useState(() => serverNow());
  const joinOpensAt = session?.joinOpensAt;
  const endsAt = session?.endsAt;
  const status = session?.status ?? null;
  useEffect(() => {
    // The session object is rebuilt on every refetch; its times are what matter, so the timer reads those.
    const times: SessionTimes | null = joinOpensAt && endsAt ? { joinOpensAt, endsAt, status } : null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const arm = () => {
      const current = serverNow();
      setNow(current);
      const at = nextPhaseChangeAt(times, current);
      if (at === null) return;
      timer = setTimeout(arm, clampTimer(at - current + 250));
    };
    arm();
    return () => {
      if (timer !== null) clearTimeout(timer);
    };
  }, [joinOpensAt, endsAt, status]);
  return sessionPhase(session, now);
}

// ── Display ──────────────────────────────────────────────────────────────────────────────

/**
 * "14:30 WEST", or "qui., 16 out., 14:30 WEST" when it is not today: the viewer's own zone,
 * named, because a client in Luanda and a mentor in Lisbon see different hours for one session.
 */
export function formatSessionTime(
  startsAt: string,
  locale: string,
  options: { now?: number; timeZone?: string } = {},
): string {
  const at = Date.parse(startsAt);
  if (!Number.isFinite(at)) return '';
  const now = options.now ?? serverNow();
  const timeZone = options.timeZone;
  const dayOf = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
  const sameDay = dayOf(at) === dayOf(now);
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
      ...(sameDay ? {} : { weekday: 'short', day: 'numeric', month: 'short' }),
    }).format(at);
  } catch {
    // An unknown locale or zone: the clock still reads.
    return new Date(at).toISOString().slice(11, 16);
  }
}

// ── Asking again, and leaving ────────────────────────────────────────────────────────────

/**
 * Why the page is waiting to ask again: the window has not opened (425), the room is being
 * prepared (503 PREPARING), or an answer that a moment can change — the join limit (429), a
 * server fault, no network.
 */
export type JoinRetryReason = 'tooEarly' | 'preparing' | 'retry';

export interface JoinAttemptPlan {
  reason: JoinRetryReason;
  /** When to ask again by itself; null once enough automatic attempts were made and Retry is the person's. */
  delayMs: number | null;
}

/** The value of a ladder at `attempts`: consecutive answers climb it, the last step repeats. */
const step = (ladder: readonly number[], attempts: number): number => ladder[Math.min(Math.max(0, attempts), ladder.length - 1)];

/**
 * Whether a join answer is asked again by itself, and when. `attempts` is how many automatic
 * retries for that reason were already made in a row.
 *
 * The owner, 2026-10-17: "a sessão nunca pode falhar, NUNCA!". So the page never gives up on an
 * answer a moment can change: PREPARING, the join limit, a server fault and a lost network are
 * asked again for as long as the page is open, climbing a ladder slow enough for the join limit
 * (the Worker's own Retry-After is the floor, and a 429 waits exactly what it says). A 425 waits
 * for the opening moment by the server-corrected clock — never less than its backoff step — plus
 * jitter, ten times at most (a clock that cannot be corrected must not loop). Everything else is
 * final: null — ended, not approved, unavailable, off, signed out, locked, a bad request.
 */
export function nextJoinAttempt(
  result: MentoringJoinResult,
  attempts: number,
  now: number = serverNow(),
  random: () => number = Math.random,
): JoinAttemptPlan | null {
  if (result.kind === 'tooEarly') {
    if (attempts >= MAX_TOO_EARLY_ATTEMPTS) return { reason: 'tooEarly', delayMs: null };
    const opens = result.joinOpensAt ? Date.parse(result.joinOpensAt) : NaN;
    const untilOpen = Number.isFinite(opens) ? opens - now : 0;
    return { reason: 'tooEarly', delayMs: Math.max(untilOpen, step(TOO_EARLY_BACKOFF_MS, attempts)) + Math.floor(random() * RETRY_JITTER_MS) };
  }
  if (result.kind === 'preparing') {
    return { reason: 'preparing', delayMs: Math.max(Math.max(1, result.retryAfterSeconds) * 1000, step(PREPARING_BACKOFF_MS, attempts)) };
  }
  if (result.kind === 'error') {
    if (result.reason === 'rateLimited') {
      return { reason: 'retry', delayMs: Math.max(1, result.retryAfterSeconds ?? 60) * 1000 + Math.floor(random() * RATE_LIMIT_JITTER_MS) };
    }
    if (result.reason === 'server' || result.reason === 'network') {
      return { reason: 'retry', delayMs: Math.max((result.retryAfterSeconds ?? 0) * 1000, step(ERROR_BACKOFF_MS, attempts)) };
    }
  }
  return null;
}

export interface LeaveSchedule {
  /** Until the "ends soon" notice; 0 when it is due at once. */
  warnInMs: number;
  /** Until the page leaves the call by itself. */
  leaveInMs: number;
}

/**
 * When the call page says "ends soon" and when it leaves by itself, by the server-corrected
 * clock. A ready answer received at `readyAt` is honoured for FRESH_READY_GRACE_MS even where
 * leaveAt reads as already past: the server, not the device, said the window is open. Null when
 * leaveAt cannot be read — the page then sets no timer, and the server's 410 ends things.
 */
export function leaveSchedule(leaveAtIso: string, readyAt: number, now: number = serverNow()): LeaveSchedule | null {
  const leaveAt = Date.parse(leaveAtIso);
  if (!Number.isFinite(leaveAt)) return null;
  const leaveInMs = Math.max(leaveAt - now, readyAt + FRESH_READY_GRACE_MS - now, 0);
  return { warnInMs: Math.max(leaveInMs - LEAVE_WARNING_MS, 0), leaveInMs };
}

// ── The token, in memory ─────────────────────────────────────────────────────────────────

export type StoredJoin = Omit<MentoringJoinReady, 'kind'>;

/** Keyed `${userId}:${bookingId}`: a token is the signed-in person's own; another account on the same device gets nothing from it. */
const joins = new Map<string, StoredJoin>();
const joinKey = (userId: string, bookingId: string) => `${userId}:${bookingId}`;

const expired = (join: StoredJoin, now: number): boolean => {
  const leaveAt = Date.parse(join.leaveAt);
  return !Number.isFinite(leaveAt) || now >= leaveAt;
};

/**
 * Keeps a join answer for this tab: leaving the call and opening it again asks the Worker for
 * nothing before leaveAt. Nothing is kept without a signed-in owner to key it by, and answers
 * past their leaveAt are swept on the way in.
 */
export function rememberJoin(userId: string, bookingId: string, join: StoredJoin, now: number = serverNow()): void {
  if (!userId) return;
  for (const [key, kept] of joins) if (expired(kept, now)) joins.delete(key);
  joins.set(joinKey(userId, bookingId), join);
}

/** The remembered answer, for the same person, while it is still usable; an expired one is forgotten on the way out. */
export function recallJoin(userId: string, bookingId: string, now: number = serverNow()): StoredJoin | null {
  if (!userId) return null;
  const key = joinKey(userId, bookingId);
  const join = joins.get(key);
  if (!join) return null;
  if (expired(join, now)) {
    joins.delete(key);
    return null;
  }
  return join;
}

/** A token the room refused or retired (init failed, kicked, ended, leaveAt reached): the next open asks the Worker. */
export function forgetJoin(userId: string, bookingId: string): void {
  joins.delete(joinKey(userId, bookingId));
}

/**
 * Drops every remembered token. Called by AuthContext on sign-out and on an account switch,
 * beside clearPlaybackTokenCache: a token is authorization minted for the account that asked for
 * it, and left in memory it would let whoever signs in next walk into that account's call.
 */
export function clearMentoringJoins(): void {
  joins.clear();
}

// ── Device errors ────────────────────────────────────────────────────────────────────────

export type DeviceErrorKey =
  | 'mentoringErrPermissionDenied'
  | 'mentoringErrNoDevice'
  | 'mentoringErrDeviceBusy'
  | 'mentoringErrInsecure'
  | 'mentoringErrMedia'
  /** The microphone works; the call goes on without the camera. */
  | 'mentoringErrNoCamera'
  | 'mentoringErrCameraBlocked';

/**
 * A getUserMedia failure (DOMException names), or the SDK's own permission words
 * (`mediaPermissionError`: DENIED, SYSTEM_DENIED, NO_DEVICES_AVAILABLE, COULD_NOT_START), as the
 * i18n key of what the person can do about it. `secureContext: false` wins over everything: no
 * browser hands out a camera on plain http, whatever the error says.
 */
export function mapDeviceError(err: unknown, context: { secureContext?: boolean } = {}): DeviceErrorKey {
  if (context.secureContext === false) return 'mentoringErrInsecure';
  const name = typeof err === 'string' ? err : (err && typeof err === 'object' && typeof (err as { name?: unknown }).name === 'string' ? (err as { name: string }).name : '');
  const message = err && typeof err === 'object' && typeof (err as { message?: unknown }).message === 'string' ? (err as { message: string }).message : '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
    case 'DENIED':
    case 'SYSTEM_DENIED':
    case 'CANCELED':
      return 'mentoringErrPermissionDenied';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
    case 'NO_DEVICES_AVAILABLE':
      return 'mentoringErrNoDevice';
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
    case 'COULD_NOT_START':
      return 'mentoringErrDeviceBusy';
    default:
      return /secure|https/i.test(message) ? 'mentoringErrInsecure' : 'mentoringErrMedia';
  }
}

const CAMERA_ONLY_KEYS: ReadonlySet<DeviceErrorKey> = new Set(['mentoringErrNoCamera', 'mentoringErrCameraBlocked']);

/**
 * Whether the kit granting `kind` (`mediaPermissionUpdate` with ACCEPTED) answers the notice on
 * screen: a camera-only notice goes when the camera comes; any other goes when either device
 * does. Screen sharing is never a device notice.
 */
export function deviceErrorClearedBy(key: DeviceErrorKey, kind: 'audio' | 'video' | 'screenshare'): boolean {
  if (kind === 'screenshare') return false;
  return CAMERA_ONLY_KEYS.has(key) ? kind === 'video' : true;
}

/**
 * A link opened inside another app's web view (a social app's built-in browser, an Android WebView):
 * most of them refuse the camera or have no permission prompt at all, so the person is told to
 * open the page in the real browser. A hint beside the error, never a block.
 */
export function isInAppBrowser(userAgent: string): boolean {
  if (/\b(FBAN|FBAV|FB_IAB|Instagram|Line|Twitter|TikTok|BytedanceWebview|Snapchat|musical_ly|GSA)\b/i.test(userAgent)) return true;
  return /Android/i.test(userAgent) && /; wv\)/.test(userAgent);
}
