import { supabase } from './supabase';
import { rpcRefusal } from './rpcFallback';
import { isWireInstantOrNull, isWireInteger, isWireRecord, isWireStringOrNull, wireOneOf, wireShapeError } from './schedulingWire';
import { sharedSchedulingErrorKey } from './serviceCatalog';

/**
 * Modo PANFILO.ai for the specialist (Professional Hub › Panfilo.ai). Two RPCs, both resolving the
 * caller's own page from the session — the browser never sends a page id
 * (supabase/migrations/20261029100000_panfilo_mode.sql):
 *   - panfilo_mode_state(): the page's choices (the defaults when never saved), and why requests can
 *     or cannot reach it — the server decides that, the screen only says it;
 *   - panfilo_mode_set(p_payload): changes any of the five settings; switching off always works.
 */

/** Why requests can or cannot reach the page, as the server decides it (in its order of precedence, reversed). */
export const PANFILO_READINESS = ['ready', 'no_schedule', 'paused', 'off', 'unverified', 'unavailable'] as const;
export type PanfiloReadiness = (typeof PANFILO_READINESS)[number];

export interface PanfiloMode {
  enabled: boolean;
  acceptsConsultations: boolean;
  acceptsDocumentReviews: boolean;
  weeklyCapacity: number;
  /** The last day of a pause still running, YYYY-MM-DD in the page's own calendar; null when not paused. */
  pausedThrough: string | null;
  /** The page's own calendar day, YYYY-MM-DD, as the server sees it: the first day a pause may end. */
  today: string;
  updatedAt: string | null;
  readiness: PanfiloReadiness;
  verified: boolean;
  /** Whether member requests may reach the page now (the platform's opening); false until it opens. */
  requestsOpen: boolean;
  limits: { weeklyCapacityMin: number; weeklyCapacityMax: number; pauseMaxDays: number };
}

/** What a change sends: only the settings it changes. */
export interface PanfiloModePatch {
  enabled?: boolean;
  acceptsConsultations?: boolean;
  acceptsDocumentReviews?: boolean;
  weeklyCapacity?: number;
  pausedThrough?: string | null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function parsePanfiloMode(raw: unknown): PanfiloMode {
  const parser = 'parsePanfiloMode';
  if (!isWireRecord(raw)) throw wireShapeError(parser, 'state');
  for (const key of ['enabled', 'accepts_consultations', 'accepts_document_reviews', 'verified', 'requests_open']) {
    if (typeof raw[key] !== 'boolean') throw wireShapeError(parser, key);
  }
  if (!isWireInteger(raw.weekly_capacity)) throw wireShapeError(parser, 'weekly_capacity');
  if (!isWireStringOrNull(raw.paused_through) || (raw.paused_through !== null && !DAY.test(raw.paused_through))) {
    throw wireShapeError(parser, 'paused_through');
  }
  if (typeof raw.today !== 'string' || !DAY.test(raw.today)) throw wireShapeError(parser, 'today');
  if (!isWireInstantOrNull(raw.updated_at)) throw wireShapeError(parser, 'updated_at');
  const readiness = wireOneOf(PANFILO_READINESS, raw.readiness);
  if (!readiness) throw wireShapeError(parser, 'readiness');
  const limits = raw.limits;
  if (!isWireRecord(limits) || !isWireInteger(limits.weekly_capacity_min) || !isWireInteger(limits.weekly_capacity_max) || !isWireInteger(limits.pause_max_days)) {
    throw wireShapeError(parser, 'limits');
  }
  return {
    enabled: raw.enabled === true,
    acceptsConsultations: raw.accepts_consultations === true,
    acceptsDocumentReviews: raw.accepts_document_reviews === true,
    weeklyCapacity: raw.weekly_capacity,
    pausedThrough: raw.paused_through,
    today: raw.today,
    updatedAt: raw.updated_at,
    readiness,
    verified: raw.verified === true,
    requestsOpen: raw.requests_open === true,
    limits: { weeklyCapacityMin: limits.weekly_capacity_min, weeklyCapacityMax: limits.weekly_capacity_max, pauseMaxDays: limits.pause_max_days },
  };
}

/** The payload panfilo_mode_set reads: its own key names, and only the keys the patch carries. */
export function panfiloModePayload(patch: PanfiloModePatch): Record<string, boolean | number | string | null> {
  return {
    ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
    ...(patch.acceptsConsultations !== undefined ? { accepts_consultations: patch.acceptsConsultations } : {}),
    ...(patch.acceptsDocumentReviews !== undefined ? { accepts_document_reviews: patch.acceptsDocumentReviews } : {}),
    ...(patch.weeklyCapacity !== undefined ? { weekly_capacity: patch.weeklyCapacity } : {}),
    ...(patch.pausedThrough !== undefined ? { paused_through: patch.pausedThrough } : {}),
  };
}

export async function fetchPanfiloMode(): Promise<PanfiloMode> {
  const { data, error } = await supabase.rpc('panfilo_mode_state');
  if (error) throw error;
  return parsePanfiloMode(data);
}

/** Changes the caller's own page; answers the state the server now holds. */
export async function savePanfiloMode(patch: PanfiloModePatch): Promise<PanfiloMode> {
  const { data, error } = await supabase.rpc('panfilo_mode_set', { p_payload: panfiloModePayload(patch) });
  if (error) throw error;
  return parsePanfiloMode(data);
}

const PANFILO_HINT_KEYS: Readonly<Record<string, string>> = {
  panfilo_settings_invalid: 'panfiloErrorInvalid',
  panfilo_pause_invalid: 'panfiloPauseInvalid',
  panfilo_format_required: 'panfiloFormatRequired',
  business_required: 'serviceErrorBusinessRequired',
};

/** What to tell the specialist about a refused change: the gates every scheduling RPC shares, then this one's. */
export function panfiloModeErrorKey(error: unknown): string {
  return sharedSchedulingErrorKey(error) ?? PANFILO_HINT_KEYS[rpcRefusal(error)?.hint ?? ''] ?? 'panfiloErrorGeneric';
}
