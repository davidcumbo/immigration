import { describe, expect, it } from 'vitest';
import { buildSlotWeek, canGoBack, canShowWeek, defaultDay, emptyWeekNotice, offeredSlots } from './slotWeek';

// Monday 19 October 2026 in Lisbon (UTC+1) starts at 2026-10-18T23:00Z.
const WEEK = '2026-10-18T23:00:00.000Z';
const NOW = Date.parse('2026-10-20T08:00:00Z');
const NONE: ReadonlySet<number> = new Set();

describe('buildSlotWeek', () => {
  it('places each instant on the customer day it falls on, and marks the days before today', () => {
    const week = buildSlotWeek({
      weekFromIso: WEEK,
      slots: ['2026-10-19T09:30:00Z', '2026-10-21T08:00:00Z', '2026-10-21T23:30:00Z'],
      refused: NONE,
      viewerZone: 'Europe/Lisbon',
      now: NOW,
    });
    expect(week.days.map((day) => day.day)).toEqual([
      '2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25',
    ]);
    expect(week.days[0]).toMatchObject({ past: true, slots: ['2026-10-19T09:30:00Z'] });
    expect(week.days[2]).toMatchObject({ past: false, slots: ['2026-10-21T08:00:00Z'] });
    // 23:30Z is 00:30 on the 22nd in Lisbon: the customer's day, not the UTC one.
    expect(week.days[3].slots).toEqual(['2026-10-21T23:30:00Z']);
  });

  it('never offers an instant the server refused, whatever the cached week still says', () => {
    const week = buildSlotWeek({
      weekFromIso: WEEK,
      slots: ['2026-10-21T08:00:00Z', '2026-10-21T09:00:00Z'],
      refused: new Set([Date.parse('2026-10-21T08:00:00Z')]),
      viewerZone: 'Europe/Lisbon',
      now: NOW,
    });
    expect(week.days[2].slots).toEqual(['2026-10-21T09:00:00Z']);
    expect(offeredSlots(['2026-10-21T08:00:00Z', '2026-10-21T09:00:00Z'], new Set([Date.parse('2026-10-21T08:00:00+00:00')]))).toEqual(['2026-10-21T09:00:00Z']);
  });
});

describe('defaultDay', () => {
  const week = buildSlotWeek({
    weekFromIso: WEEK,
    slots: ['2026-10-21T08:00:00Z', '2026-10-23T08:00:00Z'],
    refused: NONE,
    viewerZone: 'Europe/Lisbon',
    now: NOW,
  });

  it('opens on the first day that offers a time, and keeps a chosen day while it still does', () => {
    expect(defaultDay(week, null)).toBe('2026-10-21');
    expect(defaultDay(week, '2026-10-23')).toBe('2026-10-23');
    expect(defaultDay(week, '2026-10-22')).toBe('2026-10-21');
  });

  it('is null when no day in the week offers anything', () => {
    const empty = buildSlotWeek({ weekFromIso: WEEK, slots: [], refused: NONE, viewerZone: 'Europe/Lisbon', now: NOW });
    expect(defaultDay(empty, null)).toBeNull();
  });
});

describe('week navigation', () => {
  it('goes back only while the week is after the current one', () => {
    expect(canGoBack(WEEK, WEEK)).toBe(false);
    expect(canGoBack('2026-10-25T23:00:00.000Z', WEEK)).toBe(true);
  });

  it('shows a week only while it starts before the horizon', () => {
    const horizon = '2026-11-01T00:00:00.000Z';
    expect(canShowWeek('2026-10-25T23:00:00.000Z', horizon)).toBe(true);
    expect(canShowWeek('2026-11-01T00:00:00.000Z', horizon)).toBe(false);
    expect(canShowWeek(WEEK, null)).toBe(false);
  });

  it('says what an empty week means: nothing this week, or nothing until the horizon', () => {
    const empty = buildSlotWeek({ weekFromIso: WEEK, slots: [], refused: NONE, viewerZone: 'Europe/Lisbon', now: NOW });
    const busy = buildSlotWeek({ weekFromIso: WEEK, slots: ['2026-10-21T08:00:00Z'], refused: NONE, viewerZone: 'Europe/Lisbon', now: NOW });
    expect(emptyWeekNotice(empty, true)).toBe('nextWeek');
    expect(emptyWeekNotice(empty, false)).toBe('untilHorizon');
    expect(emptyWeekNotice(busy, true)).toBeNull();
  });
});
