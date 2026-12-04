import { supabase } from './supabase';
import type { AdPlacement } from './ads/types';
import { platformUrl } from './platform';

/**
 * Reports ad delivery events to the server (HIMMIH Ads delivery v2): IMPRESSION when an ad reaches
 * the screen, VIEWABLE when it has really been seen, CLICK when it is opened, LINK_CLICK when the
 * reader leaves for the advertiser's site, VIDEO_COMPLETE when a video ad plays to the end,
 * NOT_RELEVANT when the reader says a Panfilo partner did not belong there (never billed).
 *
 * Every judgement — is the campaign running, is the placement switched on, is the reader inside
 * the targeting and under the caps, is there budget — is made by ingestion (`ads_ingest_events_v2`,
 * via worker/index.ts handleAdsEvents), from data it re-reads itself, with the reader taken from
 * the verified token and the country from Cloudflare. This module only notices an event, keys it so
 * a retry or a re-render cannot count it twice, and gets it there.
 */

const ENDPOINT = '/api/social/ad-events';
/** Under the RPC's own 50, and small enough to stay well inside the route's 16 KB body limit. */
const MAX_BATCH = 30;
/** Events of one gesture (an ad appearing, then becoming viewable) travel in one request. */
const FLUSH_DEBOUNCE_MS = 3000;
/** After a refused or failed send (rate limit, network), wait before trying again. */
const RETRY_DELAY_MS = 30_000;
const MAX_ATTEMPTS = 3;
/** A reader offline for a long time must not grow this without bound. */
const MAX_QUEUE = 200;

export type AdEventType = 'IMPRESSION' | 'VIEWABLE' | 'CLICK' | 'LINK_CLICK' | 'VIDEO_COMPLETE' | 'NOT_RELEVANT' | 'CONVERSION';

export interface AdEventInput {
  /** The signed-in reader the event belongs to. */
  viewerId: string;
  unitId: string;
  type: AdEventType;
  placement: AdPlacement;
  /** From the staff preview inventory: recorded, never billed. */
  preview: boolean;
  /** What the client matched on (targeting.ts matchSignals) — evidence, never trusted for billing. */
  signals?: Record<string, unknown>;
}

interface QueuedEvent {
  viewerId: string;
  preview: boolean;
  attempts: number;
  body: {
    unit_id: string;
    event_type: AdEventType;
    placement: AdPlacement;
    idempotency_key: string;
    signals?: Record<string, unknown>;
  };
}

let queue: QueuedEvent[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushing = false;

/**
 * One key per (ad, placement, event type, hour, reader). A card scrolled out of view and back, a
 * StrictMode double effect or a retried request all collapse into the row already written for that
 * hour — enforced by the table's unique key; this just keeps the common case from trying. The reader
 * is part of the key because the uniqueness is global: two people must never collide.
 */
export function adEventKey(input: Pick<AdEventInput, 'viewerId' | 'unitId' | 'type' | 'placement'>, now: number): string {
  const hourBucket = Math.floor(now / (60 * 60 * 1000));
  // The RPC keeps 200 characters; this is ~115, but its parts are not bounded here, so cut anyway.
  return `${input.unitId}:${input.placement}:${input.type}:${hourBucket}:${input.viewerId}`.slice(0, 200);
}

function scheduleFlush(delay = FLUSH_DEBOUNCE_MS): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flush();
  }, delay);
}

function requeue(events: QueuedEvent[]): void {
  const retry = events
    .map((event) => ({ ...event, attempts: event.attempts + 1 }))
    .filter((event) => event.attempts < MAX_ATTEMPTS);
  queue = [...retry, ...queue].slice(0, MAX_QUEUE);
  if (queue.length > 0) scheduleFlush(RETRY_DELAY_MS);
}

/** Sends what is queued. Never throws: a lost impression is not worth surfacing to the reader. */
async function flush(): Promise<void> {
  if (flushing || queue.length === 0) return;
  flushing = true;
  let retryLater = false;
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    const currentUser = data.session?.user?.id ?? null;

    // Events belong to the reader who saw them. If the account changed (or ended) since, they
    // are dropped — sending them now would attribute one person's views to someone else.
    queue = queue.filter((event) => event.viewerId === currentUser);
    if (!token || queue.length === 0) {
      queue = [];
      return;
    }

    // One request per kind (preview or not), never mixed: the flag applies to the whole batch.
    const preview = queue[0].preview;
    const batch: QueuedEvent[] = [];
    const rest: QueuedEvent[] = [];
    for (const event of queue) {
      if (event.preview === preview && batch.length < MAX_BATCH) batch.push(event);
      else rest.push(event);
    }
    queue = rest;

    let response: Response | null = null;
    try {
      // `keepalive`, not sendBeacon: a beacon cannot carry the Authorization header this API needs,
      // and keepalive gives the same "survives the page closing" guarantee.
      response = await fetch(platformUrl(ENDPOINT), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ events: batch.map((event) => event.body), preview }),
        keepalive: true,
      });
    } catch {
      response = null;
    }

    if (!response || response.status === 429 || response.status >= 500) {
      requeue(batch);
    }
    // Any other refusal (400, 401, 413) would be refused again: dropped, not retried.
  } catch {
    // getSession failing is treated like being offline: keep the queue for a later attempt.
    retryLater = true;
  } finally {
    flushing = false;
    if (queue.length > 0) scheduleFlush(retryLater ? RETRY_DELAY_MS : FLUSH_DEBOUNCE_MS);
  }
}

export const adEvents = {
  track(input: AdEventInput): void {
    if (!input.viewerId || !input.unitId) return;
    queue.push({
      viewerId: input.viewerId,
      preview: input.preview,
      attempts: 0,
      body: {
        unit_id: input.unitId,
        event_type: input.type,
        placement: input.placement,
        idempotency_key: adEventKey(input, Date.now()),
        ...(input.signals ? { signals: input.signals } : {}),
      },
    });
    if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);
    scheduleFlush();
  },
  /** Sends now rather than after the debounce — for page-hide and for a click that leaves the app. */
  flushNow(): void {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    void flush();
  },
};

/** Tests only. */
export function __adEventsQueueForTests(): QueuedEvent[] {
  return queue;
}

// A tab switch or a navigation away is exactly when a debounced timer would lose what is queued.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') adEvents.flushNow();
  });
}
