import { describe, expect, it, vi } from 'vitest';
import type { Availability, AvailabilityInput, WeeklyRule } from '../../../lib/availability';

vi.mock('../../../lib/supabase', () => ({ supabase: {} }));

import {
  NOTICE_PRESETS, addInterval, addTimeOff, changeInterval, dayIntervals, draftFromAvailability, firstTopicWithError, topicErrorCounts,
  localDateIn, optionsIncluding, removeInterval, removeTimeOff, setDayOpen, validateAvailabilityDraft,
  zonesIncluding,
} from './availabilityDraft';

const SETTINGS = { minNoticeMinutes: 240, maxAdvanceDays: 90, bufferMinutes: 0, slotStepMinutes: 30 } as const;
const TODAY = '2026-10-17';

const interval = (weekday: WeeklyRule['weekday'], startMinute: number, endMinute: number): WeeklyRule => ({ weekday, startMinute, endMinute });

function draft(overrides: Partial<AvailabilityInput> = {}): AvailabilityInput {
  return { timeZone: 'Europe/Lisbon', settings: SETTINGS, rules: [interval(1, 540, 720)], timeOff: [], ...overrides };
}

describe('draftFromAvailability', () => {
  it('starts from the saved schedule, and from the viewer zone while the business has none', () => {
    const saved: Availability = {
      timeZone: null,
      ready: false,
      settings: SETTINGS,
      rules: [interval(2, 540, 720)],
      timeOff: [{ id: 'off-1', startsOn: '2026-12-24', endsOn: '2026-12-26', note: null }],
    };
    expect(draftFromAvailability(saved, 'Africa/Luanda')).toEqual({
      timeZone: 'Africa/Luanda',
      settings: SETTINGS,
      rules: [interval(2, 540, 720)],
      timeOff: [{ startsOn: '2026-12-24', endsOn: '2026-12-26', note: null }],
    });
    expect(draftFromAvailability({ ...saved, timeZone: 'Europe/Lisbon' }, 'UTC').timeZone).toBe('Europe/Lisbon');
  });
});

describe('weekly hours', () => {
  it('lists one day in order of its start', () => {
    const rules = [interval(1, 840, 900), interval(2, 540, 600), interval(1, 540, 600)];
    expect(dayIntervals(rules, 1)).toEqual([interval(1, 540, 600), interval(1, 840, 900)]);
  });

  it('opens a closed day with 09:00–18:00 and touches no other day', () => {
    const opened = setDayOpen([interval(2, 540, 600)], 1, true);
    expect(dayIntervals(opened, 1)).toEqual([interval(1, 540, 1080)]);
    expect(dayIntervals(opened, 2)).toEqual([interval(2, 540, 600)]);
  });

  it('leaves an open day as it is when it is opened again', () => {
    const rules = [interval(1, 600, 660)];
    expect(setDayOpen(rules, 1, true)).toEqual(rules);
  });

  it('closes a day by removing its intervals only', () => {
    const closed = setDayOpen([interval(1, 540, 600), interval(1, 660, 720), interval(3, 540, 600)], 1, false);
    expect(dayIntervals(closed, 1)).toEqual([]);
    expect(dayIntervals(closed, 3)).toEqual([interval(3, 540, 600)]);
  });

  it('adds an hour after the day’s last interval, and stops at the day’s end or at twelve', () => {
    expect(dayIntervals(addInterval([], 4) ?? [], 4)).toEqual([interval(4, 540, 600)]);
    expect(dayIntervals(addInterval([interval(4, 540, 720)], 4) ?? [], 4)).toEqual([interval(4, 540, 720), interval(4, 720, 780)]);
    expect(addInterval([interval(4, 1380, 1440)], 4)).toBeNull();
    expect(addInterval([interval(4, 1360, 1400)], 4)).toEqual([interval(4, 1360, 1400), interval(4, 1400, 1440)]);
    const twelve = Array.from({ length: 12 }, (_, index) => interval(5, index * 60, index * 60 + 30));
    expect(addInterval(twelve, 5)).toBeNull();
  });

  it('changes one interval of a day, by its place in that day’s order', () => {
    const rules = [interval(1, 540, 600), interval(1, 720, 780), interval(2, 540, 600)];
    const changed = changeInterval(rules, 1, 1, { endMinute: 810 });
    expect(dayIntervals(changed, 1)).toEqual([interval(1, 540, 600), interval(1, 720, 810)]);
    expect(dayIntervals(changed, 2)).toEqual([interval(2, 540, 600)]);
  });

  it('removes one interval; removing the last one closes the day', () => {
    const rules = [interval(1, 540, 600), interval(1, 720, 780)];
    expect(dayIntervals(removeInterval(rules, 1, 0), 1)).toEqual([interval(1, 720, 780)]);
    expect(dayIntervals(removeInterval(removeInterval(rules, 1, 0), 1, 0), 1)).toEqual([]);
  });

  it('never changes the rules it is given', () => {
    const rules = [interval(1, 540, 600)];
    addInterval(rules, 1);
    changeInterval(rules, 1, 0, { endMinute: 700 });
    removeInterval(rules, 1, 0);
    expect(rules).toEqual([interval(1, 540, 600)]);
  });
});

describe('days off', () => {
  it('keeps the ranges in date order and removes one by its place', () => {
    const first = { startsOn: '2026-12-24', endsOn: '2026-12-26', note: null };
    const early = { startsOn: '2026-11-02', endsOn: '2026-11-02', note: 'Feriado' };
    const added = addTimeOff([first], early);
    expect(added).toEqual([early, first]);
    expect(removeTimeOff(added, 0)).toEqual([first]);
  });
});

describe('booking rules', () => {
  it('keeps the presets, and adds a saved value that is not one of them', () => {
    expect(optionsIncluding(NOTICE_PRESETS, 240)).toEqual([...NOTICE_PRESETS]);
    expect(optionsIncluding(NOTICE_PRESETS, 300)).toEqual([...NOTICE_PRESETS.slice(0, 4), 300, ...NOTICE_PRESETS.slice(4)]);
  });
});

describe('zonesIncluding', () => {
  it('offers the zone the editor opened on, even when the browser does not list it', () => {
    expect(zonesIncluding(['Asia/Calcutta', 'UTC'], 'Asia/Kolkata')).toEqual(['Asia/Calcutta', 'Asia/Kolkata', 'UTC']);
    expect(zonesIncluding(['Europe/Lisbon', 'UTC'], 'Europe/Lisbon')).toEqual(['Europe/Lisbon', 'UTC']);
  });
});

describe('validateAvailabilityDraft', () => {
  it('accepts a draft the server would save', () => {
    const errors = validateAvailabilityDraft(draft(), TODAY);
    expect(errors).toEqual({ timeZone: null, maxAdvanceDays: null, rules: { byDay: {}, total: null }, timeOff: [] });
    expect(firstTopicWithError(errors)).toBeNull();
  });

  it('accepts a current zone spelling the browser may not list, and leaves its existence to the server', () => {
    expect(validateAvailabilityDraft(draft({ timeZone: 'Asia/Kolkata' }), TODAY).timeZone).toBeNull();
    expect(validateAvailabilityDraft(draft({ timeZone: 'Europe/Kyiv' }), TODAY).timeZone).toBeNull();
  });

  it('refuses a zone of a shape the server refuses, and a window outside one to 365 days', () => {
    expect(validateAvailabilityDraft(draft({ timeZone: 'US/Eastern' }), TODAY).timeZone).toBe('availabilityErrorTimeZone');
    expect(validateAvailabilityDraft(draft({ timeZone: 'Asia/Calcutta-old' }), TODAY).timeZone).toBe('availabilityErrorTimeZone');
    expect(validateAvailabilityDraft(draft({ settings: { ...SETTINGS, maxAdvanceDays: 0 } }), TODAY).maxAdvanceDays).toBe('availabilityErrorMaxAdvance');
    expect(validateAvailabilityDraft(draft({ settings: { ...SETTINGS, maxAdvanceDays: 366 } }), TODAY).maxAdvanceDays).toBe('availabilityErrorMaxAdvance');
    expect(validateAvailabilityDraft(draft({ settings: { ...SETTINGS, maxAdvanceDays: 365 } }), TODAY).maxAdvanceDays).toBeNull();
  });

  it('reports the day that is wrong and the range that is wrong, and says the draft is not valid', () => {
    const errors = validateAvailabilityDraft(draft({
      rules: [interval(1, 540, 720), interval(1, 600, 660)],
      timeOff: [{ startsOn: '2026-10-01', endsOn: '2026-10-02', note: null }],
    }), TODAY);
    expect(errors.rules.byDay).toEqual({ 1: 'availabilityErrorOverlap' });
    expect(errors.timeOff).toEqual(['availabilityErrorTimeOffPast']);
    expect(firstTopicWithError(errors)).toBe('weekly');
  });
});

describe('the topics of the page', () => {
  const wrongEverywhere = () => validateAvailabilityDraft(draft({
    timeZone: 'US/Eastern',
    settings: { ...SETTINGS, maxAdvanceDays: 0 },
    rules: [interval(1, 540, 720), interval(1, 600, 660), interval(3, 540, 720), interval(3, 600, 660)],
    timeOff: [{ startsOn: '2026-10-01', endsOn: '2026-10-02', note: null }, { startsOn: '2026-12-01', endsOn: '2026-12-02', note: null }],
  }), TODAY);

  it('counts what is wrong in each topic: the zone and each day in the weekly hours, each range, the rules', () => {
    expect(topicErrorCounts(validateAvailabilityDraft(draft(), TODAY))).toEqual({ weekly: 0, daysOff: 0, rules: 0 });
    expect(topicErrorCounts(wrongEverywhere())).toEqual({ weekly: 3, daysOff: 1, rules: 1 });
  });

  it('names the first topic in the page order that has a mistake, and none for a valid draft', () => {
    expect(firstTopicWithError(wrongEverywhere())).toBe('weekly');
    expect(firstTopicWithError(validateAvailabilityDraft(draft({ settings: { ...SETTINGS, maxAdvanceDays: 0 } }), TODAY))).toBe('rules');
    expect(firstTopicWithError(validateAvailabilityDraft(draft({ timeOff: [{ startsOn: '2026-10-01', endsOn: '2026-10-02', note: null }] }), TODAY))).toBe('daysOff');
    expect(firstTopicWithError(validateAvailabilityDraft(draft(), TODAY))).toBeNull();
  });
});

describe('localDateIn', () => {
  it('reads the date in the zone, so a Lisbon evening is already the next day in UTC', () => {
    const lateInUtc = new Date('2026-10-24T23:30:00Z');
    expect(localDateIn('Europe/Lisbon', lateInUtc)).toBe('2026-10-25');
    expect(localDateIn('UTC', lateInUtc)).toBe('2026-10-24');
    expect(localDateIn('America/Sao_Paulo', lateInUtc)).toBe('2026-10-24');
  });

  it('falls back to UTC for a zone Intl refuses', () => {
    expect(localDateIn('Not/AZone', new Date('2026-10-24T23:30:00Z'))).toBe('2026-10-24');
  });
});
