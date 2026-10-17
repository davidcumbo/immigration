/**
 * The pure model behind the slot picker: which instants a week offers, how they fall on the
 * customer's days, and which week navigation the server's horizon allows. No React, no I/O.
 *
 * Every comparison of instants is made on their epoch values: two ISO strings are never compared
 * as text, because the server may render the same instant with a different offset.
 */
import { groupByLocalDay, localDayOf, weekDays } from '../../lib/bookingTime';
import type { SlotsWindow } from '../../lib/bookings';

const DAY_MS = 86_400_000;
/**
 * Mirrors MAX_AHEAD_MS in worker/bookings/api.ts: the slots route refuses (400) a window that ends
 * more than 366 days after the Worker's clock.
 */
const SLOTS_REACH_MS = 366 * DAY_MS;
/** Kept an hour short of the Worker's limit, so the drift between this clock and the Worker's never turns into a 400. */
const REACH_MARGIN_MS = 3_600_000;

/** The last instant a slots window may end at, read from `now`. */
function slotsReach(now: number): number {
  return now + SLOTS_REACH_MS - REACH_MARGIN_MS;
}

/** The end of the slots window for a week: the week's own end, cut at the reach of the slots route. */
export function slotsWindowEnd(weekToIso: string, now: number): string {
  const reach = slotsReach(now);
  return Date.parse(weekToIso) > reach ? new Date(reach).toISOString() : weekToIso;
}

export interface SlotDay {
  /** 'YYYY-MM-DD' in the customer's zone. */
  day: string;
  /** The instants offered on that day, in the order the server sent them. */
  slots: string[];
  /** Before today in the customer's zone: shown on the strip, never offered. */
  past: boolean;
}

export interface SlotWeek {
  days: SlotDay[];
}

/**
 * The instants this modal may still offer. A refused instant is never shown again (A43). Refusals are
 * kept by epoch: two spellings of one instant are one instant.
 */
export function offeredSlots(slots: readonly string[], refused: ReadonlySet<number>): string[] {
  return slots.filter((slot) => !refused.has(Date.parse(slot)));
}

/** The seven days of the week that starts at `weekFromIso`, each with the instants it offers. */
export function buildSlotWeek(input: {
  weekFromIso: string;
  slots: readonly string[];
  refused: ReadonlySet<number>;
  viewerZone: string;
  now: number;
}): SlotWeek {
  const byDay = new Map(
    groupByLocalDay(offeredSlots(input.slots, input.refused), input.viewerZone, (slot) => slot)
      .map(({ day, items }) => [day, items] as const),
  );
  const today = localDayOf(input.now, input.viewerZone);
  return {
    days: weekDays(input.weekFromIso, input.viewerZone).map((day) => ({
      day,
      slots: byDay.get(day) ?? [],
      past: day < today,
    })),
  };
}

/** The day the picker opens on: the day chosen while it still offers a time, else the first day that does. */
export function defaultDay(week: SlotWeek, chosen: string | null): string | null {
  const offering = week.days.filter((day) => !day.past && day.slots.length > 0);
  if (chosen !== null && offering.some((day) => day.day === chosen)) return chosen;
  return offering[0]?.day ?? null;
}

/** The week before the current one may be opened only while it is still at or after this week (no past weeks). */
export function canGoBack(weekFromIso: string, currentWeekFromIso: string): boolean {
  return Date.parse(weekFromIso) > Date.parse(currentWeekFromIso);
}

/**
 * A week may be opened while it starts before the horizon, the last instant anyone can book (A28),
 * and before the reach of the slots route, so its window is never one the Worker refuses.
 */
export function canShowWeek(weekFromIso: string, horizonEndsAt: string | null, now: number): boolean {
  const from = Date.parse(weekFromIso);
  return horizonEndsAt !== null && from < Date.parse(horizonEndsAt) && from < slotsReach(now);
}

export type EmptyWeekNotice = 'nextWeek' | 'untilHorizon' | 'noSchedule' | 'unavailable';

/**
 * What an empty week says. A window the server calls unbookable says why, whatever the week holds.
 * Otherwise none when the week offers a time; else the week ahead, when the horizon allows it; else
 * the date the horizon reaches, because no later week can be booked at all.
 */
export function emptyWeekNotice(week: SlotWeek, nextWeekAllowed: boolean, reason: SlotsWindow['reason']): EmptyWeekNotice | null {
  if (reason === 'no_schedule') return 'noSchedule';
  if (reason === 'unavailable') return 'unavailable';
  if (week.days.some((day) => day.slots.length > 0)) return null;
  return nextWeekAllowed ? 'nextWeek' : 'untilHorizon';
}
