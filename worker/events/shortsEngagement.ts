/**
 * Shorts engagement — the edge half of the telemetry pipeline (architecture plan, phase 3).
 *
 * BEFORE
 * -------
 * Every Short a person watched cost one PostgREST call to shorts_record_engagement, which in
 * its own transaction upserted a rate-limit row, locked and updated the viewer's signal row,
 * inserted one short_view_events row PER EVENT, updated the Short's counters row and upserted
 * its daily-metrics row. The last two are the SAME row for every viewer of the same Short: a
 * viral Short serialised all of its viewers on one row lock, and the raw-event rows grew the
 * primary database by several rows per view. At 5 million active people that is hundreds of
 * millions of synchronous writes a day aimed at a handful of rows.
 *
 * NOW (only for accounts the ENGAGEMENT_PIPELINE switch includes)
 * ----------------------------------------------------------------
 *   browser ──202──▶ Worker: verify the caller, check the batch's shape and bounds,
 *                     write the raw events to Analytics Engine (telemetry store, not Postgres),
 *                     enqueue ONE message, answer at once — watching never waits for a database.
 *   queue ─────────▶ consumer (worker/events/consumer.ts): up to 100 messages per database call.
 *   database ──────▶ shorts_ingest_engagement_batch applies the per-viewer rules (the same SQL
 *                     the old path runs) and APPENDS the per-Short deltas; a fold on a schedule
 *                     adds them to the Short's row, so a viral Short's row is written once per
 *                     fold instead of once per viewer.
 *
 * What does not change: Postgres stays the source of truth for every counted fact, and the
 * counting rules (a view counts once per viewer per 24 h, watch time only grows, a completion
 * counts once) still live in one SQL function. This module only decides what is well-formed.
 *
 * Pure: no I/O. The route handler (worker/events/api.ts) does the I/O.
 */

export const SHORT_ENGAGEMENT_EVENT_TYPES = [
  'impression', 'view', 'watch', 'completed', 'replayed', 'skipped',
  'shared', 'profile_visit', 'followed', 'not_interested',
] as const;
export type ShortEngagementEventType = (typeof SHORT_ENGAGEMENT_EVENT_TYPES)[number];

export const SHORT_SURFACES = ['for_you', 'following', 'page', 'direct'] as const;
export type ShortSurface = (typeof SHORT_SURFACES)[number];

/**
 * The bounds a request must fit. They mirror the SQL function so the edge never accepts
 * something the database would silently cut, and they keep one request inside Analytics
 * Engine's 250 data points per invocation with room to spare.
 */
export const ENGAGEMENT_LIMITS = Object.freeze({
  /** A full request: 8 Shorts × 25 events of ~60 bytes each is ~13 KB of JSON. */
  maxBodyBytes: 16 * 1024,
  /** Shorts per request. The player sends one; the cap only bounds a hand-made request. */
  maxItems: 8,
  /** shorts_record_engagement reads at most 25 events per Short (its `LIMIT 25`). */
  maxEventsPerItem: 25,
  /** 8 × 25: one data point per event, under Analytics Engine's 250 per invocation. */
  maxEventsPerRequest: 200,
  /** Same clamp as the SQL: 15 minutes. */
  maxWatchMs: 900_000,
});

export interface ShortEngagementEvent {
  type: ShortEngagementEventType;
  watch_ms?: number;
  percent?: number;
}

export interface ShortEngagementItem {
  short_id: string;
  surface: ShortSurface;
  events: ShortEngagementEvent[];
}

/**
 * One queued unit of work. Versioned so a consumer can refuse a shape it does not know rather
 * than guess (the convention of ModerationJobV1/ChatHistoryJobV1 in worker/index.ts).
 *
 * `uid` is the VERIFIED account id — set by the Worker from the access token, never read from
 * the request body. `id` is the idempotency key: a client-supplied UUID when present, so a
 * retried request (same id) is applied at most once.
 */
export interface EngagementMessageV1 {
  v: 1;
  kind: 'shorts.engagement';
  id: string;
  uid: string;
  /** ISO time the Worker accepted it. */
  at: string;
  items: ShortEngagementItem[];
}

export type ParsedEngagement =
  | { ok: true; clientId: string | null; items: ShortEngagementItem[]; eventCount: number }
  | { ok: false; error: string };

// Same shape the rest of the Worker accepts (worker/index.ts UUID_RE): any id Postgres's uuid
// type would store, not only version 4.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVENT_TYPES = new Set<string>(SHORT_ENGAGEMENT_EVENT_TYPES);
const SURFACES = new Set<string>(SHORT_SURFACES);

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

function clampInt(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

/**
 * Validates a request body: `{ id?: uuid, items: [{ shortId, surface, events: [...] }] }`.
 *
 * Normalisation follows the SQL function exactly, so the queued batch means what the direct
 * RPC call would have meant: an unknown surface becomes 'for_you', an unknown event type is
 * skipped, watch time and percentage are clamped, and only the first 25 events of a Short
 * count. A Short id that is not a UUID, or a body that is not the expected shape, is refused.
 */
export function parseShortEngagementBody(body: unknown): ParsedEngagement {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'Body must be an object.' };
  const raw = body as Record<string, unknown>;
  const clientId = raw.id === undefined || raw.id === null ? null : raw.id;
  if (clientId !== null && !isUuid(clientId)) return { ok: false, error: 'id must be a UUID.' };

  if (!Array.isArray(raw.items) || raw.items.length === 0) return { ok: false, error: 'items must be a non-empty array.' };
  if (raw.items.length > ENGAGEMENT_LIMITS.maxItems) return { ok: false, error: `At most ${ENGAGEMENT_LIMITS.maxItems} items.` };

  const items: ShortEngagementItem[] = [];
  const seenShorts = new Set<string>();
  let eventCount = 0;
  for (const candidate of raw.items) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return { ok: false, error: 'Each item must be an object.' };
    const item = candidate as Record<string, unknown>;
    if (!isUuid(item.shortId)) return { ok: false, error: 'shortId must be a UUID.' };
    // One Short at most once per request: the budget is charged per Short, and a message that
    // named the same Short eight times would be eight times the direct call's impressions.
    if (seenShorts.has(item.shortId.toLowerCase())) return { ok: false, error: 'Duplicate shortId.' };
    seenShorts.add(item.shortId.toLowerCase());
    if (!Array.isArray(item.events)) return { ok: false, error: 'events must be an array.' };

    const surface = typeof item.surface === 'string' && SURFACES.has(item.surface) ? (item.surface as ShortSurface) : 'for_you';
    const events: ShortEngagementEvent[] = [];
    for (const rawEvent of item.events.slice(0, ENGAGEMENT_LIMITS.maxEventsPerItem)) {
      if (!rawEvent || typeof rawEvent !== 'object' || Array.isArray(rawEvent)) continue;
      const e = rawEvent as Record<string, unknown>;
      if (typeof e.type !== 'string' || !EVENT_TYPES.has(e.type)) continue;
      const event: ShortEngagementEvent = { type: e.type as ShortEngagementEventType };
      const watch = clampInt(e.watch_ms, 0, ENGAGEMENT_LIMITS.maxWatchMs);
      const percent = clampInt(e.percent, 0, 100);
      if (watch !== undefined && watch > 0) event.watch_ms = watch;
      if (percent !== undefined && percent > 0) event.percent = percent;
      events.push(event);
    }
    // A Short whose events were all unknown says nothing; it is dropped, not refused.
    if (events.length === 0) continue;
    eventCount += events.length;
    items.push({ short_id: item.shortId.toLowerCase(), surface, events });
  }

  if (items.length === 0) return { ok: false, error: 'No recognisable events.' };
  if (eventCount > ENGAGEMENT_LIMITS.maxEventsPerRequest) return { ok: false, error: 'Too many events.' };
  return { ok: true, clientId: clientId === null ? null : (clientId as string).toLowerCase(), items, eventCount };
}

export function buildEngagementMessage(input: {
  userId: string;
  clientId: string | null;
  items: ShortEngagementItem[];
  now: Date;
  newId: () => string;
}): EngagementMessageV1 {
  return {
    v: 1,
    kind: 'shorts.engagement',
    id: input.clientId ?? input.newId(),
    uid: input.userId,
    at: input.now.toISOString(),
    items: input.items,
  };
}

/**
 * The shape a consumer accepts. Anything else is acknowledged and logged, never retried: a
 * message that cannot be read now will not become readable on the fifth attempt (poison).
 */
export function isEngagementMessageV1(body: unknown): body is EngagementMessageV1 {
  if (!body || typeof body !== 'object') return false;
  const m = body as Record<string, unknown>;
  if (m.v !== 1 || m.kind !== 'shorts.engagement') return false;
  if (!isUuid(m.id) || !isUuid(m.uid) || typeof m.at !== 'string') return false;
  if (!Array.isArray(m.items) || m.items.length === 0 || m.items.length > ENGAGEMENT_LIMITS.maxItems) return false;
  return m.items.every((item) => {
    if (!item || typeof item !== 'object') return false;
    const i = item as Record<string, unknown>;
    return isUuid(i.short_id)
      && typeof i.surface === 'string' && SURFACES.has(i.surface)
      && Array.isArray(i.events)
      && i.events.length > 0
      && i.events.length <= ENGAGEMENT_LIMITS.maxEventsPerItem
      && i.events.every((e) => !!e && typeof e === 'object' && EVENT_TYPES.has((e as { type?: unknown }).type as string));
  });
}

/**
 * Raw events for Workers Analytics Engine — dataset `himmih_engagement`.
 *
 *   index1  Short id (Analytics Engine samples per index value, so per-Short totals stay
 *           accurate even when sampling kicks in)
 *   blob1   schema tag 'shorts.v1'
 *   blob2   event type
 *   blob3   surface
 *   blob4   viewer country from Cloudflare (two letters, or 'XX')
 *   double1 watch_ms   double2 percent   double3 1 (a count, so SUM(double3) = events)
 *
 * Deliberately NOT here: the viewer's account id, IP or anything that identifies a person.
 * Who watched what stays in Postgres (short_user_signals), under RLS; this store answers
 * "how much, where, on which surface", which needs no identity.
 */
export function engagementDataPoints(items: ShortEngagementItem[], country: string | null): AnalyticsEngineDataPoint[] {
  const where = country && /^[A-Z]{2}$/.test(country) ? country : 'XX';
  const points: AnalyticsEngineDataPoint[] = [];
  for (const item of items) {
    for (const event of item.events) {
      points.push({
        indexes: [item.short_id],
        blobs: ['shorts.v1', event.type, item.surface, where],
        doubles: [event.watch_ms ?? 0, event.percent ?? 0, 1],
      });
    }
  }
  return points;
}
