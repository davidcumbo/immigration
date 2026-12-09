/**
 * Precomputed unread badge totals — the only source for message/notification badges.
 *
 * Updated on write via himmih-unread-counters (Worker queue → Redis/KV). Live digit:
 * notification Broadcast patches immediately; a short visible poll of
 * GET /api/session/unread-count catches anything Realtime missed (still edge-only —
 * never COUNT(*)). Session pulse is gone for badges.
 */

export interface UnreadCountsState {
  messages: number;
  notifications: number;
}

export const EMPTY_UNREAD_COUNTS: UnreadCountsState = Object.freeze({ messages: 0, notifications: 0 });

export const UNREAD_COUNT_TIMING = Object.freeze({
  /** Precomputed KV/Redis GET while the tab is visible — near-instant when Broadcast misses. */
  intervalMs: 12_000,
  minGapMs: 8_000,
  maxBackoffMs: 5 * 60_000,
  jitter: 0.1,
  /**
   * After an optimistic +N (broadcast / live message), ignore a lower GET for this long
   * so pg_net → Worker → himmih-unread-counters can catch up. Absolute SET / clear (0)
   * drops the hold immediately. No extra DB reads — edge-only.
   */
  optimisticHoldMs: 45_000,
});

export interface UnreadCountEnvironment {
  now(): number;
  random(): number;
  setTimer(callback: () => void, delayMs: number): unknown;
  clearTimer(handle: unknown): void;
  isVisible(): boolean;
  onVisible(callback: () => void): () => void;
  onReconnect(callback: () => void): () => void;
}

export type UnreadCountFetcher = (userId: string) => Promise<UnreadCountsState>;

export interface UnreadCountStore {
  getState(): UnreadCountsState;
  subscribe(listener: () => void): () => void;
  getUpdatedAt(): number;
  start(userId: string): void;
  reset(): void;
  seed(userId: string, counts: UnreadCountsState): void;
  refresh(options?: { force?: boolean }): Promise<void>;
  patch(partial: Partial<UnreadCountsState>): void;
}

function same(a: UnreadCountsState, b: UnreadCountsState): boolean {
  return a.messages === b.messages && a.notifications === b.notifications;
}

function clamp(n: unknown): number {
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : 0;
}

export function createUnreadCountStore(
  fetchCounts: UnreadCountFetcher,
  env: UnreadCountEnvironment,
): UnreadCountStore {
  let state: UnreadCountsState = EMPTY_UNREAD_COUNTS;
  let stateUserId: string | null = null;
  let activeUserId: string | null = null;
  let updatedAt = 0;
  let lastAttemptAt = 0;
  let failures = 0;
  let generation = 0;
  let holdUntil = { messages: 0, notifications: 0 };
  let inFlight: { userId: string; promise: Promise<void> } | null = null;
  let timer: unknown = null;
  let detachers: Array<() => void> = [];
  const listeners = new Set<() => void>();

  function commit(next: UnreadCountsState): void {
    const normalised = { messages: clamp(next.messages), notifications: clamp(next.notifications) };
    if (same(state, normalised)) return;
    state = Object.freeze(normalised);
    listeners.forEach((listener) => listener());
  }

  /** Keep a higher local digit while the write-path queue has not caught the edge store yet. */
  function mergeFetched(fetched: UnreadCountsState): UnreadCountsState {
    const now = env.now();
    const pick = (channel: keyof UnreadCountsState, server: number): number => {
      const local = state[channel];
      if (now < holdUntil[channel] && server < local) return local;
      if (server >= local) holdUntil[channel] = 0;
      return server;
    };
    return {
      messages: pick('messages', clamp(fetched.messages)),
      notifications: pick('notifications', clamp(fetched.notifications)),
    };
  }

  function forget(): void {
    state = EMPTY_UNREAD_COUNTS;
    holdUntil = { messages: 0, notifications: 0 };
    updatedAt = 0;
    lastAttemptAt = 0;
    failures = 0;
    generation += 1;
    listeners.forEach((listener) => listener());
  }

  function disarm(): void {
    if (timer !== null) {
      env.clearTimer(timer);
      timer = null;
    }
  }

  function nextDelay(): number {
    const { intervalMs, maxBackoffMs, jitter } = UNREAD_COUNT_TIMING;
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
    if (env.isVisible()) void refresh({ force: true });
    else arm();
  }

  async function refresh(options: { force?: boolean } = {}): Promise<void> {
    const userId = activeUserId;
    if (!userId) return;
    const now = env.now();
    if (!options.force && now - lastAttemptAt < UNREAD_COUNT_TIMING.minGapMs) return;
    if (inFlight && inFlight.userId === userId) return inFlight.promise;

    const startedGeneration = generation;
    lastAttemptAt = now;
    const promise = (async () => {
      try {
        const next = await fetchCounts(userId);
        if (activeUserId !== userId || startedGeneration !== generation) return;
        failures = 0;
        updatedAt = env.now();
        commit(mergeFetched(next));
      } catch {
        if (activeUserId !== userId) return;
        failures += 1;
      } finally {
        if (inFlight?.promise === promise) inFlight = null;
        if (activeUserId === userId) arm();
      }
    })();
    inFlight = { userId, promise };
    return promise;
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
      if (stateUserId !== userId) {
        forget();
        stateUserId = userId;
      }
      activeUserId = userId;
      detachers = [
        // Tab focus / foreground: force edge sync so a missed Broadcast still lights the bell
        // without leaving the platform (reconcile on return).
        env.onVisible(() => { void refresh({ force: true }); }),
        env.onReconnect(() => { void refresh({ force: true }); }),
      ];
      arm();
      void refresh({ force: true });
    },
    reset() {
      disarm();
      detachers.forEach((detach) => detach());
      detachers = [];
      activeUserId = null;
      stateUserId = null;
      forget();
    },
    seed(userId, counts) {
      if (activeUserId !== null && activeUserId !== userId) return;
      if (stateUserId !== userId) {
        forget();
        stateUserId = userId;
      }
      failures = 0;
      generation += 1;
      lastAttemptAt = env.now();
      updatedAt = lastAttemptAt;
      commit(counts);
      if (activeUserId === userId) arm();
    },
    refresh,
    patch(partial) {
      if (stateUserId === null) return;
      generation += 1;
      const now = env.now();
      const holdMs = UNREAD_COUNT_TIMING.optimisticHoldMs;
      const nextMessages = partial.messages !== undefined ? clamp(partial.messages) : state.messages;
      const nextNotifications = partial.notifications !== undefined ? clamp(partial.notifications) : state.notifications;
      if (partial.messages !== undefined) {
        holdUntil.messages = nextMessages > state.messages ? now + holdMs : 0;
      }
      if (partial.notifications !== undefined) {
        holdUntil.notifications = nextNotifications > state.notifications ? now + holdMs : 0;
      }
      updatedAt = now;
      commit({
        messages: nextMessages,
        notifications: nextNotifications,
      });
    },
  };
}
