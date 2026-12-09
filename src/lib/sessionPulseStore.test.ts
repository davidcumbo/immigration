import { describe, expect, it, vi } from 'vitest';
import {
  EMPTY_SESSION_PULSE,
  SESSION_PULSE_TIMING,
  createSessionPulseStore,
  type SessionPulse,
  type SessionPulseEnvironment,
} from './sessionPulseStore';
import type { NextSession } from './nextSession';

/**
 * The session pulse is the only thing a signed-in tab asks the server routinely, and it
 * replaced six Realtime subscriptions per user. These tests pin down exactly WHEN it asks
 * — that is the whole value of the design, and the easiest thing to erode by accident.
 */

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

const LIT: SessionPulse = { unreadMessages: true, unreadNotifications: false, pendingCompliance: false, unreadMessagesCount: null, unreadNotificationsCount: null, nextSession: null };

interface Harness {
  env: SessionPulseEnvironment;
  /** Advances the fake clock; fires timers whose time has come, in order. */
  advance(ms: number): void;
  /** The tab becomes visible / the window regains focus. */
  becomeVisible(): void;
  hide(): void;
  reconnect(): void;
  timers(): number;
}

function harness(): Harness {
  let now = 1_000_000;
  let visible = true;
  const timers: Array<{ at: number; callback: () => void }> = [];
  const visibleListeners = new Set<() => void>();
  const reconnectListeners = new Set<() => void>();

  const env: SessionPulseEnvironment = {
    now: () => now,
    random: () => 0.5, // no jitter: delays are exact
    setTimer: (callback, delayMs) => {
      const handle = { at: now + delayMs, callback };
      timers.push(handle);
      return handle;
    },
    clearTimer: (handle) => {
      const index = timers.indexOf(handle as { at: number; callback: () => void });
      if (index !== -1) timers.splice(index, 1);
    },
    isVisible: () => visible,
    onVisible: (callback) => {
      visibleListeners.add(callback);
      return () => { visibleListeners.delete(callback); };
    },
    onReconnect: (callback) => {
      reconnectListeners.add(callback);
      return () => { reconnectListeners.delete(callback); };
    },
  };

  return {
    env,
    advance(ms) {
      const until = now + ms;
      // Fire due timers one at a time, earliest first; a callback may schedule another.
      for (;;) {
        const due = timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        timers.splice(timers.indexOf(due), 1);
        now = due.at;
        due.callback();
      }
      now = until;
    },
    becomeVisible() {
      visible = true;
      visibleListeners.forEach((listener) => listener());
    },
    hide() { visible = false; },
    reconnect() { reconnectListeners.forEach((listener) => listener()); },
    timers: () => timers.length,
  };
}

/** A fetcher whose answers the test hands out, one per call, in order. */
function fetcher(answers: Array<SessionPulse | Error> = []) {
  const calls: string[] = [];
  const pending: Array<{ resolve: (p: SessionPulse) => void; reject: (e: Error) => void }> = [];
  const fetchPulse = (userId: string) => new Promise<SessionPulse>((resolve, reject) => {
    calls.push(userId);
    const answer = answers.shift();
    if (answer instanceof Error) reject(answer);
    else if (answer) resolve(answer);
    else pending.push({ resolve, reject });
  });
  return { fetchPulse, calls, pending };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('what a pulse costs', () => {
  it('starting asks nothing by itself; the first request is a tick, one interval later', () => {
    const h = harness();
    const f = fetcher([LIT]);
    const store = createSessionPulseStore(f.fetchPulse, h.env);
    store.start(A);
    expect(f.calls).toEqual([]);
    h.advance(SESSION_PULSE_TIMING.intervalMs - 1);
    expect(f.calls).toEqual([]);
    h.advance(1);
    expect(f.calls).toEqual([A]);
  });

  it('ticks once per interval while visible', async () => {
    const h = harness();
    const f = fetcher([LIT, LIT, LIT]);
    const store = createSessionPulseStore(f.fetchPulse, h.env);
    store.start(A);
    for (let i = 1; i <= 3; i += 1) {
      h.advance(SESSION_PULSE_TIMING.intervalMs);
      await flush();
      expect(f.calls).toHaveLength(i);
    }
  });

  it('a hidden tab spends no request, and catches up the moment it is looked at', async () => {
    const h = harness();
    const f = fetcher([LIT, LIT]);
    const store = createSessionPulseStore(f.fetchPulse, h.env);
    store.start(A);
    h.hide();
    h.advance(SESSION_PULSE_TIMING.intervalMs * 5);
    await flush();
    expect(f.calls).toEqual([]);
    expect(h.timers()).toBe(1); // still armed, so it resumes without needing an event
    h.becomeVisible();
    await flush();
    expect(f.calls).toEqual([A]);
  });

  it('a burst of focus/visibility events is one request, not five', async () => {
    const h = harness();
    const f = fetcher([LIT, LIT, LIT, LIT, LIT]);
    const store = createSessionPulseStore(f.fetchPulse, h.env);
    store.start(A);
    h.becomeVisible();
    await flush();
    for (let i = 0; i < 4; i += 1) h.becomeVisible();
    await flush();
    expect(f.calls).toHaveLength(1);
    // ...until the gap has passed.
    h.advance(SESSION_PULSE_TIMING.minGapMs);
    h.becomeVisible();
    await flush();
    expect(f.calls).toHaveLength(2);
  });

  it('a refresh pushes the next tick a full interval out instead of letting the timer fire moments later', async () => {
    const h = harness();
    const f = fetcher([LIT, LIT, LIT]);
    const store = createSessionPulseStore(f.fetchPulse, h.env);
    store.start(A);
    h.advance(SESSION_PULSE_TIMING.intervalMs - 1_000);
    await store.refresh({ force: true });
    expect(f.calls).toHaveLength(1);
    h.advance(1_000); // the original tick's moment
    await flush();
    expect(f.calls).toHaveLength(1);
    h.advance(SESSION_PULSE_TIMING.intervalMs - 1_000);
    await flush();
    expect(f.calls).toHaveLength(2);
  });

  it('overlapping triggers share the request in the air', async () => {
    const h = harness();
    const f = fetcher();
    const store = createSessionPulseStore(f.fetchPulse, h.env);
    store.start(A);
    const first = store.refresh({ force: true });
    const second = store.refresh({ force: true });
    h.reconnect();
    expect(f.calls).toHaveLength(1);
    f.pending[0].resolve(LIT);
    await Promise.all([first, second]);
    expect(store.getState()).toEqual(LIT);
  });

  it('coming back online asks at once, even inside the throttle gap', async () => {
    const h = harness();
    const f = fetcher([LIT, LIT]);
    const store = createSessionPulseStore(f.fetchPulse, h.env);
    store.start(A);
    await store.refresh({ force: true });
    h.reconnect();
    await flush();
    expect(f.calls).toHaveLength(2);
  });
});

describe('when the server is struggling', () => {
  it('backs off after failures — doubling, capped — and keeps the last good answer', async () => {
    const h = harness();
    const f = fetcher([LIT, new Error('503'), new Error('503'), new Error('503'), new Error('503'), LIT]);
    const store = createSessionPulseStore(f.fetchPulse, h.env);
    store.start(A);
    h.advance(SESSION_PULSE_TIMING.intervalMs);
    await flush();
    expect(store.getState()).toEqual(LIT);

    const { intervalMs, maxBackoffMs } = SESSION_PULSE_TIMING;
    // 1st failure
    h.advance(intervalMs);
    await flush();
    expect(f.calls).toHaveLength(2);
    expect(store.getState()).toEqual(LIT); // kept
    // after 1 failure the next attempt waits 2x
    h.advance(intervalMs);
    await flush();
    expect(f.calls).toHaveLength(2);
    h.advance(intervalMs);
    await flush();
    expect(f.calls).toHaveLength(3);
    // after 2 failures, 4x
    h.advance(intervalMs * 3);
    await flush();
    expect(f.calls).toHaveLength(3);
    h.advance(intervalMs);
    await flush();
    expect(f.calls).toHaveLength(4);
    // after 3 failures, 8x would be 480s; it is capped at maxBackoffMs (300s)
    h.advance(maxBackoffMs - 1);
    await flush();
    expect(f.calls).toHaveLength(4);
    h.advance(1);
    await flush();
    expect(f.calls).toHaveLength(5);
    // a success resets the cadence
    h.advance(maxBackoffMs);
    await flush();
    expect(f.calls).toHaveLength(6);
    h.advance(intervalMs);
    await flush();
    expect(f.calls).toHaveLength(7);
  });

  it('jitter spreads the ticks within ±10% of the interval, so reconnected tabs drift apart', async () => {
    const h = harness();
    let roll = 0;
    const env = { ...h.env, random: () => roll };
    const f = fetcher([LIT, LIT, LIT]);
    const store = createSessionPulseStore(f.fetchPulse, env);
    store.start(A);
    const { intervalMs, jitter } = SESSION_PULSE_TIMING;
    // Lowest roll: 10% early.
    h.advance(Math.round(intervalMs * (1 - jitter)) - 1);
    expect(f.calls).toHaveLength(0);
    h.advance(1);
    await flush();
    expect(f.calls).toHaveLength(1);
    // Highest roll: 10% late.
    roll = 1;
    await store.refresh({ force: true }); // re-arms with the new roll
    h.advance(Math.round(intervalMs * (1 + jitter)) - 1);
    await flush();
    expect(f.calls).toHaveLength(2);
    h.advance(1);
    await flush();
    expect(f.calls).toHaveLength(3);
  });
});

describe('what the flags mean', () => {
  it('a seed from the bootstrap counts as a fresh answer: no request, and the throttle starts from it', async () => {
    const h = harness();
    const f = fetcher([LIT]);
    const store = createSessionPulseStore(f.fetchPulse, h.env);
    store.start(A);
    store.seed(A, LIT);
    expect(store.getState()).toEqual(LIT);
    expect(store.getUpdatedAt()).toBe(h.env.now());
    h.becomeVisible();
    await flush();
    expect(f.calls).toEqual([]);
  });

  it('a seed that arrives before start() is kept for that account', () => {
    const h = harness();
    const store = createSessionPulseStore(fetcher().fetchPulse, h.env);
    store.seed(A, LIT);
    store.start(A);
    expect(store.getState()).toEqual(LIT);
  });

  it('a seed for an account that is no longer active is ignored', () => {
    const h = harness();
    const store = createSessionPulseStore(fetcher().fetchPulse, h.env);
    store.start(B);
    store.seed(A, LIT);
    expect(store.getState()).toEqual(EMPTY_SESSION_PULSE);
  });

  it('what this tab learned first-hand beats an answer already in flight', async () => {
    const h = harness();
    const f = fetcher();
    const store = createSessionPulseStore(f.fetchPulse, h.env);
    store.start(A);
    store.seed(A, LIT);
    const inFlight = store.refresh({ force: true });
    // The notifications page was just read while the request was in the air.
    store.patch({ unreadMessages: false });
    f.pending[0].resolve({ ...LIT, unreadMessages: true });
    await inFlight;
    expect(store.getState().unreadMessages).toBe(false);
  });

  it('the state object is the same reference until a flag changes — not once per pulse', async () => {
    const h = harness();
    const f = fetcher([LIT, LIT, { ...LIT, pendingCompliance: true }]);
    const store = createSessionPulseStore(f.fetchPulse, h.env);
    const listener = vi.fn();
    store.subscribe(listener);
    store.start(A);
    h.advance(SESSION_PULSE_TIMING.intervalMs);
    await flush();
    const first = store.getState();
    const notifications = listener.mock.calls.length;
    h.advance(SESSION_PULSE_TIMING.intervalMs);
    await flush();
    expect(store.getState()).toBe(first);
    expect(listener.mock.calls.length).toBe(notifications);
    h.advance(SESSION_PULSE_TIMING.intervalMs);
    await flush();
    expect(store.getState()).not.toBe(first);
    expect(store.getState().pendingCompliance).toBe(true);
  });

  it('the next session: the same one in a new pulse changes nothing, a badge keeps its object, a new time replaces it', async () => {
    const session: NextSession = {
      bookingId: '33333333-3333-4333-8333-333333333333', startsAt: '2026-10-22T15:00:00.000Z', endsAt: '2026-10-22T15:30:00.000Z',
      mode: 'standard', role: 'client', businessId: '44444444-4444-4444-8444-444444444444', counterpartId: B,
      counterpartName: 'Ana', serviceTitle: 'Consulta de visto',
    };
    const h = harness();
    const f = fetcher([
      { ...LIT, nextSession: session },
      { ...LIT, nextSession: { ...session } },
      { ...LIT, unreadMessages: false, nextSession: { ...session } },
      { ...LIT, unreadMessages: false, nextSession: { ...session, startsAt: '2026-10-22T15:15:00.000Z' } },
    ]);
    const store = createSessionPulseStore(f.fetchPulse, h.env);
    const listener = vi.fn();
    store.subscribe(listener);
    store.start(A);
    h.advance(SESSION_PULSE_TIMING.intervalMs);
    await flush();
    const first = store.getState();
    expect(first.nextSession).toEqual(session);
    const notifications = listener.mock.calls.length;
    h.advance(SESSION_PULSE_TIMING.intervalMs);
    await flush();
    expect(store.getState()).toBe(first);
    expect(listener.mock.calls.length).toBe(notifications);
    h.advance(SESSION_PULSE_TIMING.intervalMs);
    await flush();
    expect(store.getState()).not.toBe(first);
    expect(store.getState().nextSession).toBe(first.nextSession);
    h.advance(SESSION_PULSE_TIMING.intervalMs);
    await flush();
    expect(store.getState().nextSession).not.toBe(first.nextSession);
    expect(store.getState().nextSession?.startsAt).toBe('2026-10-22T15:15:00.000Z');
    // A badge this tab learned first-hand leaves the session as it is.
    const before = store.getState().nextSession;
    store.patch({ unreadNotifications: true });
    expect(store.getState().nextSession).toBe(before);
  });
});

describe('accounts', () => {
  it("one account's flags are never shown under another", async () => {
    const h = harness();
    const f = fetcher();
    const store = createSessionPulseStore(f.fetchPulse, h.env);
    store.start(A);
    store.seed(A, LIT);
    // An answer for A still in the air when B takes over...
    const stale = store.refresh({ force: true });
    store.start(B);
    expect(store.getState()).toEqual(EMPTY_SESSION_PULSE);
    f.pending[0].resolve({ unreadMessages: true, unreadNotifications: true, pendingCompliance: true, unreadMessagesCount: null, unreadNotificationsCount: null, nextSession: null });
    await stale;
    // ...is dropped, not painted over B.
    expect(store.getState()).toEqual(EMPTY_SESSION_PULSE);
  });

  it('reset stops the timers, drops the listeners and clears the flags', async () => {
    const h = harness();
    const f = fetcher([LIT]);
    const store = createSessionPulseStore(f.fetchPulse, h.env);
    store.start(A);
    store.seed(A, LIT);
    store.reset();
    expect(store.getState()).toEqual(EMPTY_SESSION_PULSE);
    expect(h.timers()).toBe(0);
    h.becomeVisible();
    h.reconnect();
    h.advance(SESSION_PULSE_TIMING.intervalMs * 2);
    await flush();
    expect(f.calls).toEqual([]);
    await store.refresh({ force: true });
    expect(f.calls).toEqual([]);
  });

  it('start() is idempotent for the account already running', () => {
    const h = harness();
    const store = createSessionPulseStore(fetcher().fetchPulse, h.env);
    store.start(A);
    store.seed(A, LIT);
    store.start(A);
    expect(store.getState()).toEqual(LIT);
    expect(h.timers()).toBe(1);
  });
});

/**
 * The Worker answers the pulse from a cache the database invalidates (worker/session/pulse.ts).
 * After this tab changed one of the facts itself, the next request must say so (`fresh`), so a
 * cached answer from before the change is not allowed to undo it — and only until one such
 * answer has arrived, or every later pulse would skip the cache.
 */
describe('asking past the edge cache after this tab wrote', () => {
  function recordingFetcher(answers: SessionPulse[]) {
    const options: Array<boolean | undefined> = [];
    const pending: Array<(pulse: SessionPulse) => void> = [];
    const fetchPulse = (_userId: string, opts?: { fresh?: boolean }) => new Promise<SessionPulse>((resolve) => {
      options.push(opts?.fresh);
      const answer = answers.shift();
      if (answer) resolve(answer);
      else pending.push(resolve);
    });
    return { fetchPulse, options, pending };
  }

  it('an ordinary tick is not fresh', async () => {
    const h = harness();
    const f = recordingFetcher([LIT]);
    const store = createSessionPulseStore(f.fetchPulse, h.env);
    store.start(A);
    h.advance(SESSION_PULSE_TIMING.intervalMs);
    await flush();
    expect(f.options).toEqual([false]);
  });

  it('refresh({ fresh: true }) asks fresh, even inside the throttle gap; the tick after it does not', async () => {
    const h = harness();
    const f = recordingFetcher([LIT, LIT, LIT]);
    const store = createSessionPulseStore(f.fetchPulse, h.env);
    store.start(A);
    await store.refresh({ force: true });
    await store.refresh({ fresh: true });
    expect(f.options).toEqual([false, true]);
    h.advance(SESSION_PULSE_TIMING.intervalMs);
    await flush();
    expect(f.options).toEqual([false, true, false]);
  });

  it('a patch makes the NEXT request fresh, once', async () => {
    const h = harness();
    const f = recordingFetcher([LIT, LIT]);
    const store = createSessionPulseStore(f.fetchPulse, h.env);
    store.start(A);
    store.seed(A, LIT);
    store.patch({ unreadMessages: false });
    h.advance(SESSION_PULSE_TIMING.intervalMs);
    await flush();
    h.advance(SESSION_PULSE_TIMING.intervalMs);
    await flush();
    expect(f.options).toEqual([true, false]);
  });

  it('fresh asked while a plain request is in the air: that answer is discarded and the next one is fresh', async () => {
    const h = harness();
    const f = recordingFetcher([]);
    const store = createSessionPulseStore(f.fetchPulse, h.env);
    store.start(A);
    const inFlight = store.refresh({ force: true });
    store.patch({ unreadMessages: false });
    // Shares the request in the air (single-flight), but marks the next one fresh.
    expect(store.refresh({ fresh: true })).toBe(inFlight);
    f.pending.shift()!(LIT); // the plain answer predates the patch
    await inFlight;
    expect(store.getState().unreadMessages).toBe(false);
    void store.refresh({ force: true });
    await flush();
    expect(f.options).toEqual([false, true]);
  });

  it('reset forgets a pending fresh', async () => {
    const h = harness();
    const f = recordingFetcher([LIT]);
    const store = createSessionPulseStore(f.fetchPulse, h.env);
    store.start(A);
    store.seed(A, LIT);
    store.patch({ unreadMessages: false });
    store.reset();
    store.start(B);
    await store.refresh({ force: true });
    expect(f.options).toEqual([false]);
  });
});
