import { normalizeUserText } from './textSecurity';

/**
 * The signed-in person's next booked session — the one booking, as the customer or as the
 * specialist, that is approved and runs within the next day — carried by the session pulse
 * (session_pulse().next_session, migration 20261022150000). The pulse is one request a minute per
 * visible tab, answered at the edge from a per-account cache, so the countdown costs the platform
 * nothing of its own: the times arrive once, and the screen counts by the server-corrected clock.
 *
 * The owner, 2026-10-22: five minutes before the start, a glass countdown with the red number and
 * "Entrar" on both screens; a session that is not video opens in the existing chat, with the
 * time still counting; nothing starts before the time; the time bar turns red as the end nears;
 * at the end the call hangs up by itself.
 */

export type NextSessionMode = 'video' | 'standard';
export type NextSessionRole = 'client' | 'mentor';

export interface NextSession {
  bookingId: string;
  startsAt: string;
  endsAt: string;
  mode: NextSessionMode;
  /** This person's side of the booking. */
  role: NextSessionRole;
  businessId: string;
  /** The other party's account (the specialist's owner for a client, the client for a specialist). */
  counterpartId: string;
  counterpartName: string;
  serviceTitle: string;
}

/** The countdown shows from this long before the start. */
export const COUNTDOWN_LEAD_MS = 5 * 60_000;
/** The time bar turns red, and the call warns, this long before the end. */
export const ENDING_WARNING_MS = 5 * 60_000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TEXT_MAX = 120;

const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID_RE.test(value);
const isInstant = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));

/**
 * The pulse's `next_session`, read as untrusted data: null (none), or every field present and
 * well formed — a booking that cannot be read whole is no countdown (never half of one). Names
 * are cleaned and bounded here, whatever the server sent.
 */
export function parseNextSession(raw: unknown): NextSession | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (!isUuid(row.booking_id) || !isUuid(row.business_id) || !isUuid(row.counterpart_id)) return null;
  if (!isInstant(row.starts_at) || !isInstant(row.ends_at) || Date.parse(row.ends_at) <= Date.parse(row.starts_at)) return null;
  if (row.mode !== 'video' && row.mode !== 'standard') return null;
  if (row.role !== 'client' && row.role !== 'mentor') return null;
  return {
    bookingId: row.booking_id.toLowerCase(),
    startsAt: new Date(Date.parse(row.starts_at)).toISOString(),
    endsAt: new Date(Date.parse(row.ends_at)).toISOString(),
    mode: row.mode,
    role: row.role,
    businessId: row.business_id.toLowerCase(),
    counterpartId: row.counterpart_id.toLowerCase(),
    counterpartName: normalizeUserText(row.counterpart_name, TEXT_MAX).trim(),
    serviceTitle: normalizeUserText(row.service_title, TEXT_MAX).trim(),
  };
}

/** Two readings of the same session — so a pulse that says the same thing re-renders nothing. */
export function sameNextSession(a: NextSession | null, b: NextSession | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.bookingId === b.bookingId && a.startsAt === b.startsAt && a.endsAt === b.endsAt && a.mode === b.mode
    && a.role === b.role && a.businessId === b.businessId && a.counterpartId === b.counterpartId
    && a.counterpartName === b.counterpartName && a.serviceTitle === b.serviceTitle;
}

/** A session's booked times, as ISO instants — all the clock below needs. */
export type SessionTimes = Pick<NextSession, 'startsAt' | 'endsAt'>;

/**
 * Where the session stands at `now` (server-corrected):
 *   idle       more than five minutes before the start — nothing on screen;
 *   countdown  the last five minutes before the start — the glass countdown, "Entrar";
 *   live       from the start — the session runs;
 *   ending     the last five minutes — the bar turns red;
 *   over       the end has passed — the call hangs up by itself, the chat closes.
 */
export type SessionPhase = 'idle' | 'countdown' | 'live' | 'ending' | 'over';

export function sessionPhaseAt(session: SessionTimes, now: number): SessionPhase {
  const starts = Date.parse(session.startsAt);
  const ends = Date.parse(session.endsAt);
  if (now >= ends) return 'over';
  if (now >= ends - ENDING_WARNING_MS) return 'ending';
  if (now >= starts) return 'live';
  if (now >= starts - COUNTDOWN_LEAD_MS) return 'countdown';
  return 'idle';
}

/** The next moment the phase changes by itself, or null once it is over. */
export function nextPhaseChangeAt(session: SessionTimes, now: number): number | null {
  const starts = Date.parse(session.startsAt);
  const ends = Date.parse(session.endsAt);
  const marks = [starts - COUNTDOWN_LEAD_MS, starts, ends - ENDING_WARNING_MS, ends].filter((at) => at > now);
  return marks.length ? Math.min(...marks) : null;
}

/**
 * How much of the session has run, 0 to 1 — the story's progress bar read as the session's own
 * clock. Null when the times cannot be read (the bar is then not drawn).
 */
export function sessionProgress(session: SessionTimes, now: number): number | null {
  const starts = Date.parse(session.startsAt);
  const ends = Date.parse(session.endsAt);
  if (!Number.isFinite(starts) || !Number.isFinite(ends) || ends <= starts) return null;
  return Math.min(1, Math.max(0, (now - starts) / (ends - starts)));
}

/** "4:07" — minutes and seconds, never negative; "1:02:03" past an hour. */
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

/**
 * The session's chat: the existing conversation with the other party, marked with the booking so
 * the page shows the session's countdown and opens the conversation only at the start.
 */
export function sessionChatPath(session: Pick<NextSession, 'counterpartId' | 'bookingId'>): string {
  return `/messages?type=user&id=${encodeURIComponent(session.counterpartId)}&session=${encodeURIComponent(session.bookingId)}`;
}
