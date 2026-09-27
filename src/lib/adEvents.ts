import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

/**
 * Reports feed-ad impressions and clicks to the server — the other half of `feedAds.ts`. See
 * worker/index.ts `handleAdsEvents` and `ads_ingest_events`
 * (supabase/migrations/20260927090000_himmih_ads_delivery_feed.sql) for what happens with
 * these: every judgement (is the campaign still active, is there budget, has this viewer hit
 * the frequency cap) is made server-side, from data re-read at ingestion time — this module's
 * job is only to notice an exposure, key it so a retry or a re-render can't double-count it,
 * and get it there.
 */

const ENDPOINT = '/api/social/ad-events';
/** Matches the RPC's own cap (`ads_ingest_events` rejects a batch bigger than this). */
const MAX_BATCH = 50;
/** How long a queued batch waits for more events before it sends, so several ads becoming
 *  viewable in the same scroll gesture go in one request rather than one each. */
const FLUSH_DEBOUNCE_MS = 1500;

export type AdEventType = 'IMPRESSION' | 'VIEWABLE' | 'CLICK';

interface QueuedEvent {
  unit_id: string;
  event_type: AdEventType;
  idempotency_key: string;
}

let queue: QueuedEvent[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * One key per (viewer, ad, event type, hour): the IntersectionObserver in AdFeedCard can fire
 * VIEWABLE again if the reader scrolls the same card out of view and back within one session,
 * and StrictMode/a re-render can repeat a call outright. Both collapse into the row already
 * written for that hour instead of a second (billable) row — enforced server-side by the
 * table's own unique constraint, this just makes the common case not bother trying.
 *
 * Deliberately keys by VIEWER, not just by ad+hour: two different viewers on the same ad in
 * the same hour must NOT collide (the table's uniqueness is global, not per-user), and a
 * signed-out impression is not reported at all — feedAds.ts already restricts this whole
 * module to a signed-in Feed render (see its own top-of-file comment).
 */
function idempotencyKey(viewerId: string, unitId: string, type: AdEventType): string {
  const hourBucket = Math.floor(Date.now() / (60 * 60 * 1000));
  // 200-char ceiling matches the RPC's own `left(..., 200)` — this key is always far shorter,
  // but the ids feeding it are not bounded by this module, so truncate defensively rather
  // than trust that assumption forever.
  return `${unitId}:${viewerId}:${type}:${hourBucket}`.slice(0, 200);
}

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flush();
  }, FLUSH_DEBOUNCE_MS);
}

/** Sends whatever is queued right now. Never throws — a lost impression is not worth
 *  surfacing to the reader, and every judgement that matters is re-checked server-side
 *  on the next successful batch regardless of what this one did. */
async function flush(): Promise<void> {
  if (queue.length === 0) return;
  const batch = queue.splice(0, MAX_BATCH);
  // More than one batch queued: let the rest go on the next tick rather than drop it.
  if (queue.length > 0) scheduleFlush();

  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return; // Session ended between queueing and sending — nothing to attribute it to.

    // `keepalive` is the reason this is `fetch` and not `navigator.sendBeacon`: a beacon
    // cannot carry a custom header, and this app authenticates with a bearer token, not a
    // cookie. `keepalive` gives the same "survives page unload" guarantee beacon is known for,
    // while still letting the Authorization header go along with it.
    await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ events: batch }),
      keepalive: true,
    });
  } catch {
    // Network failure, tab closing mid-request, etc. — the exposure is simply not counted.
  }
}

function enqueue(viewerId: string, unitId: string, type: AdEventType): void {
  queue.push({ unit_id: unitId, event_type: type, idempotency_key: idempotencyKey(viewerId, unitId, type) });
  scheduleFlush();
}

/** The three moments AdFeedCard (and, later, any other ad-bearing surface) reports. */
export const adEvents = {
  impression: (session: Session | null, unitId: string) => {
    if (session) enqueue(session.user.id, unitId, 'IMPRESSION');
  },
  viewable: (session: Session | null, unitId: string) => {
    if (session) enqueue(session.user.id, unitId, 'VIEWABLE');
  },
  click: (session: Session | null, unitId: string) => {
    if (session) enqueue(session.user.id, unitId, 'CLICK');
  },
  /** Flushes immediately rather than waiting out the debounce — call this on the
   *  page-hide/visibility-change path, where there will be no "later" to flush on. */
  flushNow: () => { if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; } void flush(); },
};

// A tab switch or a real navigation away is exactly when a debounced timer would otherwise
// lose whatever is still queued. `keepalive` fetch (not sendBeacon, see above) is what makes
// firing this from 'hidden' actually deliver the request instead of being cancelled with it.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') adEvents.flushNow();
  });
}
