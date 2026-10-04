/**
 * What this reader's device remembers about ads: the ones they hid, and how many they have seen
 * today (in total and per ad set, for the daily cap and the advertiser's frequency cap).
 *
 * Stored through userCache (localStorage, namespaced by user id), which is wiped on sign-out and on
 * an account switch — so on a shared computer nothing here outlives the session, and one person's
 * hidden ads or counts never leak into another's. The server keeps its own authoritative counts for
 * billing (ingestion caps); these local ones only stop the client from SHOWING an ad that would no
 * longer be counted.
 */

import { useSyncExternalStore } from 'react';
import { cacheGet, cacheSet } from '../userCache';
import type { AdUnit } from './types';

// ── Hidden ads ───────────────────────────────────────────────────────────────────────────────

export interface HiddenAds {
  units: string[];
  advertisers: string[];
}

const HIDDEN_NAME = 'ads-hidden';
const HIDDEN_TTL_MS = 180 * 24 * 60 * 60 * 1000;
const MAX_HIDDEN_UNITS = 300;
const MAX_HIDDEN_ADVERTISERS = 100;

const listeners = new Set<() => void>();
let version = 0;

function notify(): void {
  version += 1;
  for (const listener of listeners) listener();
}

const isIdList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

export function readHiddenAds(userId: string | null | undefined): HiddenAds {
  const stored = cacheGet<HiddenAds>(userId, HIDDEN_NAME);
  if (!stored || !isIdList(stored.units) || !isIdList(stored.advertisers)) return { units: [], advertisers: [] };
  return stored;
}

function writeHiddenAds(userId: string, next: HiddenAds): void {
  cacheSet(userId, HIDDEN_NAME, {
    // Newest last; the oldest fall off rather than the list growing forever.
    units: next.units.slice(-MAX_HIDDEN_UNITS),
    advertisers: next.advertisers.slice(-MAX_HIDDEN_ADVERTISERS),
  }, HIDDEN_TTL_MS);
  notify();
}

export function setAdUnitHidden(userId: string, unitId: string, hidden: boolean): void {
  const current = readHiddenAds(userId);
  const units = current.units.filter((id) => id !== unitId);
  writeHiddenAds(userId, { ...current, units: hidden ? [...units, unitId] : units });
}

export function setAdvertiserHidden(userId: string, advertiserId: string, hidden: boolean): void {
  const current = readHiddenAds(userId);
  const advertisers = current.advertisers.filter((id) => id !== advertiserId);
  writeHiddenAds(userId, { ...current, advertisers: hidden ? [...advertisers, advertiserId] : advertisers });
}

export function isAdHidden(hidden: HiddenAds, unit: AdUnit): boolean {
  return hidden.units.includes(unit.id) || (!!unit.advertiser.id && hidden.advertisers.includes(unit.advertiser.id));
}

/** Re-renders the caller whenever this tab hides or un-hides an ad. */
export function useHiddenAdsVersion(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => version,
    () => version,
  );
}

// ── Today's exposure counts ─────────────────────────────────────────────────────────────────

export interface AdDayCounts {
  /** UTC day, the same day boundary the server's caps use. */
  day: string;
  total: number;
  bySet: Record<string, number>;
}

const COUNTS_NAME = 'ads-frequency';

export function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

function untilNextUtcDay(now: number): number {
  const next = new Date(now);
  next.setUTCHours(24, 0, 0, 0);
  return next.getTime() - now + 60 * 60 * 1000;
}

export function readAdDayCounts(userId: string | null | undefined, now: number): AdDayCounts {
  const today = utcDay(now);
  const stored = cacheGet<AdDayCounts>(userId, COUNTS_NAME);
  if (
    !stored || stored.day !== today || typeof stored.total !== 'number'
    || typeof stored.bySet !== 'object' || stored.bySet === null
  ) {
    return { day: today, total: 0, bySet: {} };
  }
  return stored;
}

/** One viewable exposure of an ad from `adSetId`, counted toward today's caps. */
export function recordAdExposure(userId: string, adSetId: string, now: number): AdDayCounts {
  const counts = readAdDayCounts(userId, now);
  const next: AdDayCounts = {
    day: counts.day,
    total: counts.total + 1,
    bySet: { ...counts.bySet, [adSetId]: (counts.bySet[adSetId] ?? 0) + 1 },
  };
  cacheSet(userId, COUNTS_NAME, next, untilNextUtcDay(now));
  return next;
}
