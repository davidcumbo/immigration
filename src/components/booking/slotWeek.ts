/**
 * The pure model behind the slot picker: which instants a week offers, how they fall on the
 * customer's days, and which week navigation the server's horizon allows. No React, no I/O.
 *
 * Every comparison of instants is made on their epoch values: two ISO strings are never compared
 * as text, because the server may render the same instant with a different offset.
 */
import { groupByLocalDay, localDayOf, weekDays } from '../../lib/bookingTime';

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

/** A week may be opened while it starts before the horizon: the last instant anyone can book (A28). */
export function canShowWeek(weekFromIso: string, horizonEndsAt: string | null): boolean {
  return horizonEndsAt !== null && Date.parse(weekFromIso) < Date.parse(horizonEndsAt);
}

/**
 * What an empty week says. None when it offers a time. Otherwise the week ahead, when the horizon
 * allows it; else the date the horizon reaches, because no later week can be booked at all.
 */
export function emptyWeekNotice(week: SlotWeek, nextWeekAllowed: boolean): 'nextWeek' | 'untilHorizon' | null {
  if (week.days.some((day) => day.slots.length > 0)) return null;
  return nextWeekAllowed ? 'nextWeek' : 'untilHorizon';
}
