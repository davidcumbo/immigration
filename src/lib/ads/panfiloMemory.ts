/**
 * What this device remembers about Panfilo's sponsored partners (the rules are panfiloPlan.ts):
 * the cards it showed — for the gap between cards, the daily limit and "never the same partner
 * twice in a conversation" — and the topics the reader called not relevant.
 *
 * Stored through userCache, like readerState.ts: namespaced by user id, wiped on sign-out and on
 * an account switch. Nothing here is billing: the server keeps its own counts. A second device
 * starts from nothing and so may show one card more than these rules allow — never one that the
 * moment, the safety rules or the targeting would refuse.
 */

import { cacheGet, cacheSet } from '../userCache';

// ── Cards shown ─────────────────────────────────────────────────────────────────────────────

export interface PanfiloCardRecord {
  /** The chat: 'PANFILO:discovery' or 'PANFILO:prep'. */
  surface: string;
  /** The answer the card followed (panfiloMoments.ts PanfiloAnswerRef.key). */
  answer: string;
  /** That answer's place in its conversation. */
  ordinal: number;
  unit: string;
  /** The partner: its advertiser (panfiloPlan.ts partnerOf). */
  partner: string;
  /** UTC day, the day boundary every cap of the engine uses. */
  day: string;
}

const CARDS_NAME = 'ads-panfilo-cards';
const CARDS_TTL_MS = 120 * 24 * 60 * 60 * 1000;
/** Far more than a conversation can hold at one card every six answers, two a day. */
const MAX_CARDS = 60;

const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 200;

function isCardRecord(value: unknown): value is PanfiloCardRecord {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return isText(record.surface) && isText(record.answer) && isText(record.unit) && isText(record.partner)
    && isText(record.day) && typeof record.ordinal === 'number' && Number.isFinite(record.ordinal);
}

export function readPanfiloCards(userId: string | null | undefined): PanfiloCardRecord[] {
  const stored = cacheGet<unknown>(userId, CARDS_NAME);
  return Array.isArray(stored) ? stored.filter(isCardRecord) : [];
}

/** Remembers a card once per answer: a re-render, a reload or a second effect run adds nothing. */
export function recordPanfiloCard(userId: string, record: PanfiloCardRecord): void {
  const cards = readPanfiloCards(userId);
  if (cards.some((card) => card.surface === record.surface && card.answer === record.answer)) return;
  cacheSet(userId, CARDS_NAME, [...cards, record].slice(-MAX_CARDS), CARDS_TTL_MS);
}

// ── "Not relevant" ──────────────────────────────────────────────────────────────────────────

export interface PanfiloMute {
  /** The ad the reader said did not belong; the mute holds only while it stays hidden. */
  unit: string;
  contexts: string[];
  until: number;
}

const MUTES_NAME = 'ads-panfilo-muted';
/** How long a topic the reader called not relevant stays out of Panfilo (the toast says so). */
export const PANFILO_MUTE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_MUTES = 50;

function isMute(value: unknown): value is PanfiloMute {
  if (typeof value !== 'object' || value === null) return false;
  const mute = value as Record<string, unknown>;
  return isText(mute.unit) && Array.isArray(mute.contexts) && mute.contexts.every(isText)
    && typeof mute.until === 'number' && Number.isFinite(mute.until);
}

export function readPanfiloMutes(userId: string | null | undefined, now: number): PanfiloMute[] {
  const stored = cacheGet<unknown>(userId, MUTES_NAME);
  return Array.isArray(stored) ? stored.filter(isMute).filter((mute) => mute.until > now) : [];
}

export function mutePanfiloContexts(userId: string, unitId: string, contexts: readonly string[], now: number): void {
  if (contexts.length === 0) return;
  const mutes = readPanfiloMutes(userId, now).filter((mute) => mute.unit !== unitId);
  const next: PanfiloMute = { unit: unitId, contexts: [...new Set(contexts)], until: now + PANFILO_MUTE_MS };
  cacheSet(userId, MUTES_NAME, [...mutes, next].slice(-MAX_MUTES), PANFILO_MUTE_MS);
}

/**
 * The topics out of Panfilo for now — each only while its ad stays hidden, so "Undo" on the card
 * brings the topic back with the ad.
 */
export function mutedPanfiloContexts(mutes: readonly PanfiloMute[], hiddenUnits: readonly string[]): Set<string> {
  const hidden = new Set(hiddenUnits);
  return new Set(mutes.filter((mute) => hidden.has(mute.unit)).flatMap((mute) => mute.contexts));
}
