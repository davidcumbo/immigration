/**
 * The session pulse store — framework-free, so it can be tested without React or a network.
 *
 * WHAT A PULSE IS
 * ----------------
 * Three facts about the signed-in account that the app shell shows on every screen:
 * "do I have unread messages", "do I have unread notifications", and "is an admin-issued
 * compliance demand pending". A pulse answers all three in ONE request.
 *
 * WHY THIS EXISTS
 * ----------------
 * Each of those used to be kept current by a different mechanism:
 *
 *   - the badges held SIX Realtime `postgres_changes` subscriptions per signed-in user, on
 *     every page (hooks/useUnreadCounts.ts), plus three `count: 'exact'` requests whenever
 *     one of them fired;
 *   - the compliance gate polled its own table every 60 seconds per user.
 *
 * Realtime is the one tier that does not scale with compute: every database change is
 * authorised once per subscriber, on a single thread, and concurrent connections are capped
 * per plan. Six subscriptions for every online user, most of whom are reading a feed, spent
 * that budget on badges. The owner's rule (2026-10-05) is that Realtime belongs to chats
 * only — so everything else rides this pulse instead, and the request the compliance gate
 * was already making once a minute now carries the badges too. Net periodic load per tab
 * does not go up; the Realtime connection outside a chat goes away entirely.
 *
 * BEHAVIOUR
 * ----------
 * - One request per interval, only while the tab is visible. A hidden tab asks nothing.
 * - Coming back to the tab, or coming back online, asks immediately — throttled, so the
 *   burst of focus/visibility events a mobile browser fires costs one request, not five.
 * - Single-flight: overlapping triggers share the request already in the air.
 * - A failed request backs off (doubling, capped) instead of retrying at full rate. A
 *   client must never be the thing that keeps a struggling database down.
 * - Timers carry jitter, so tabs that all reconnected at the same instant (after an
 *   outage, after a deploy) drift apart instead of pulsing in step for the rest of the day.
 * - What the user just did in this tab wins over an answer that was already in flight:
 *   see `patch`.
 * - After this tab changed one of the facts itself (a `patch`, or a refresh asked with
 *   `fresh`), the next request says so, and the server answers it from the database rather
 *   than from the cache in front of it (worker/session/pulse.ts) — a cached answer from
 *   before the change must not be allowed to undo it.
 */

import { sameNextSession, type NextSession } from './nextSession';

export interface SessionPulse {
  unreadMessages: boolean;
  unreadNotifications: boolean;
  pendingCompliance: boolean;
  /**
   * Precomputed totals from the edge unread counters (Redis/KV via himmih-unread-counters).
   * Null when the Worker has no counter yet — UI keeps the boolean dot until a bump/set lands.
   */
  unreadMessagesCount: number | null;
  unreadNotificationsCount: number | null;
  /**
   * The next booked session, as the customer or the specialist, within the next day (lib/nextSession.ts):
   * the countdown five minutes before it. Null when there is none — or from a database or Worker
   * that does not send it yet.
   */
  nextSession: NextSession | null;
}

export const EMPTY_SESSION_PULSE: SessionPulse = Object.freeze({
  unreadMessages: false,
  unreadNotifications: false,
  pendingCompliance: false,
  unreadMessagesCount: null,
  unreadNotificationsCount: null,
  nextSession: null,
});

export const SESSION_PULSE_TIMING = Object.freeze({
  /** One request per visible tab per interval. Same budget the compliance poll had on its own. */
  intervalMs: 60_000,
  /** Floor between two unforced requests — absorbs focus + visibilitychange firing together. */
  minGapMs: 20_000,
  /** Ceiling for the failure backoff. */
  maxBackoffMs: 5 * 60_000,
  /** Each delay is scaled by a random factor in [1 - jitter, 1 + jitter]. */
  jitter: 0.1,
});

/** Everything the store needs from the outside world. Injected, so tests own the clock. */
export interface SessionPulseEnvironment {
  now(): number;
  /** Uniform in [0, 1). */
  random(): number;
  setTimer(callback: () => void, delayMs: number): unknown;
  clearTimer(handle: unknown): void;
  isVisible(): boolean;
  /** Calls back when the tab becomes visible or the window regains focus. Returns the unsubscribe. */
  onVisible(callback: () => void): () => void;
  /** Calls back on the offline -> online transition. Returns the unsubscribe. */
  onReconnect(callback: () => void): () => void;
}

export interface SessionPulseFetchOptions {
  /** The answer must come from the database, not from a cache in front of it. */
  fresh?: boolean;
}

export type SessionPulseFetcher = (userId: string, options?: SessionPulseFetchOptions) => Promise<SessionPulse>;

export interface SessionPulseStore {
  /** The current flags. Same object reference until a flag actually changes. */
  getState(): SessionPulse;
  subscribe(listener: () => void): () => void;
  /** Epoch ms of the last server-provided value for the current account; 0 if none yet. */
  getUpdatedAt(): number;
  /** Begins pulsing for this account. Idempotent for the same id; switches cleanly to another. */
  start(userId: string): void;
  /** Stops pulsing and forgets everything. Call on sign-out. */
  reset(): void;
  /** Adopts a server-provided pulse that arrived by another route (the session bootstrap). */
  seed(userId: string, pulse: SessionPulse): void;
  /**
   * Asks the server now. Unforced calls are throttled; all calls are single-flight. `fresh`
   * (implies `force`): this tab just wrote one of these facts itself, so the answer must come
   * from the database — if a request is already in flight, the next one is fresh instead.
   */
  refresh(options?: { force?: boolean; fresh?: boolean }): Promise<void>;
  /** Applies something this tab knows first-hand (it just read its notifications, a chat message just arrived). */
  patch(partial: Partial<SessionPulse>): void;
}

function sameFlags(a: SessionPulse, b: SessionPulse): boolean {
  return a.unreadMessages === b.unreadMessages
    && a.unreadNotifications === b.unreadNotifications
    && a.pendingCompliance === b.pendingCompliance
    && a.unreadMessagesCount === b.unreadMessagesCount
    && a.unreadNotificationsCount === b.unreadNotificationsCount
    && sameNextSession(a.nextSession, b.nextSession);
}

export function createSessionPulseStore(
  fetchPulse: SessionPulseFetcher,
  env: SessionPulseEnvironment,
): SessionPulseStore {
  let state: SessionPulse = EMPTY_SESSION_PULSE;
  /** Whose flags `state` holds. Never rendered for a different account — see start(). */
  let stateUserId: string | null = null;
  /** Who the scheduler is running for. */
  let activeUserId: string | null = null;
  let updatedAt = 0;
  let lastAttemptAt = 0;
  let failures = 0;
  /**
   * Bumped by every local change. A request that started before a bump describes the world
   * before that change, so its answer is discarded rather than allowed to undo it.
   */
  let generation = 0;
  /**
   * This tab changed one of the facts itself and no answer since has come from the database.
   * Set by `patch` and by `refresh({ fresh: true })`, cleared by the first such answer.
   */
  let freshPending = false;
  let inFlight: { userId: string; promise: Promise<void> } | null = null;
  let timer: unknown = null;
  let detachers: Array<() => void> = [];
  const listeners = new Set<() => void>();

  function commit(next: SessionPulse): void {
    if (sameFlags(state, next)) return;
    state = Object.freeze({
      unreadMessages: next.unreadMessages,
      unreadNotifications: next.unreadNotifications,
      pendingCompliance: next.pendingCompliance,
      unreadMessagesCount: next.unreadMessagesCount ?? null,
      unreadNotificationsCount: next.unreadNotificationsCount ?? null,
      // The same object while the session is the same, so a reader of it alone re-renders only when it changes.
      nextSession: sameNextSession(state.nextSession, next.nextSession) ? state.nextSession : next.nextSession,
    });
    listeners.forEach((listener) => listener());
  }

  function disarm(): void {
    if (timer !== null) {
      env.clearTimer(timer);
      timer = null;
    }
  }

  function nextDelay(): number {
    const { intervalMs, maxBackoffMs, jitter } = SESSION_PULSE_TIMING;
    const base = failures === 0 ? intervalMs : Math.min(intervalMs * 2 ** failures, maxBackoffMs);
    return Math.round(base * (1 - jitter + 2 * jitter * env.random()));
  }

  function arm(): void {
    disarm();
    if (!activeUserId) return;
    timer = env.setTimer(tick, nextDelay());
  }

  function tick(): void {
    timer = null;
    if (!activeUserId) return;
    // A hidden tab has nobody to show a badge to. It keeps the timer (so it resumes without
    // needing an event) but spends no request; onVisible catches it up the moment it matters.
    if (env.isVisible()) void refresh({ force: true });
    else arm();
  }

  function refresh({ force = false, fresh = false }: { force?: boolean; fresh?: boolean } = {}): Promise<void> {
    const userId = activeUserId;
    if (!userId) return Promise.resolve();
    if (fresh) freshPending = true;
    if (inFlight && inFlight.userId === userId) return inFlight.promise;
    if (!force && !fresh && env.now() - lastAttemptAt < SESSION_PULSE_TIMING.minGapMs) return Promise.resolve();

    lastAttemptAt = env.now();
    const startedAtGeneration = generation;
    const askedFresh = freshPending;
    const promise = fetchPulse(userId, { fresh: askedFresh }).then(
      (pulse) => {
        // The account changed, or this tab learned something newer, while the request was
        // in the air: the answer is about a world that no longer exists.
        if (activeUserId !== userId) return;
        failures = 0;
        if (generation !== startedAtGeneration) return;
        if (askedFresh) freshPending = false;
        updatedAt = env.now();
        commit(pulse);
      },
      () => {
        if (activeUserId === userId) failures += 1;
      },
    ).finally(() => {
      if (inFlight?.promise === promise) inFlight = null;
      // Re-arm from the END of every attempt: a refresh triggered by focus pushes the next
      // tick a full interval out, rather than letting the timer fire again seconds later.
      if (activeUserId === userId) arm();
    });
    inFlight = { userId, promise };
    return promise;
  }

  function forget(): void {
    updatedAt = 0;
    lastAttemptAt = 0;
    failures = 0;
    generation += 1;
    freshPending = false;
    commit(EMPTY_SESSION_PULSE);
  }

  return {
    getState: () => state,
    getUpdatedAt: () => updatedAt,

    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    start(userId) {
      if (activeUserId === userId) return;
      disarm();
      detachers.forEach((detach) => detach());
      // Flags are personal. Whatever is held for a previous account is dropped BEFORE the
      // new id becomes active, so one account's badge can never paint under another's.
      // A seed for THIS account that arrived first (the bootstrap can win the race) is kept.
      if (stateUserId !== userId) {
        forget();
        stateUserId = userId;
      }
      activeUserId = userId;
      detachers = [
        env.onVisible(() => { void refresh(); }),
        env.onReconnect(() => { void refresh({ force: true }); }),
      ];
      arm();
    },

    reset() {
      disarm();
      detachers.forEach((detach) => detach());
      detachers = [];
      activeUserId = null;
      stateUserId = null;
      forget();
    },

    seed(userId, pulse) {
      // A seed for an account that is no longer the active one is a late answer to a
      // bootstrap that lost the race with a sign-out or an account switch.
      if (activeUserId !== null && activeUserId !== userId) return;
      if (stateUserId !== userId) {
        forget();
        stateUserId = userId;
      }
      failures = 0;
      generation += 1;
      lastAttemptAt = env.now();
      updatedAt = lastAttemptAt;
      commit(pulse);
      if (activeUserId === userId) arm();
    },

    refresh,

    patch(partial) {
      if (stateUserId === null) return;
      generation += 1;
      // What this tab just learned first-hand is newer than any cached copy on the server.
      freshPending = true;
      const next: Partial<SessionPulse> = { ...partial };
      // Clearing the boolean clears the digit on this tab immediately (queue set follows).
      if (partial.unreadMessages === false && partial.unreadMessagesCount === undefined) {
        next.unreadMessagesCount = 0;
      }
      if (partial.unreadNotifications === false && partial.unreadNotificationsCount === undefined) {
        next.unreadNotificationsCount = 0;
      }
      commit({ ...state, ...next });
    },
  };
}
