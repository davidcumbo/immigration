import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('./supabase', () => ({ supabase: { rpc } }));

import {
  TIME_OPTIONS, availabilityErrorMessageKey, copyDayToAll, describeWeeklyRules, fetchAvailability,
  hhmmToMinutes, isAvailabilityDirty, minutesToHHMM, parseAvailability, saveAvailability,
  validateTimeOff, validateTimeZone, validateWeeklyRules, weekdayLabels, type AvailabilityInput, type WeeklyRule,
} from './availability';

const SETTINGS = { minNoticeMinutes: 240, maxAdvanceDays: 90, bufferMinutes: 0, slotStepMinutes: 30 } as const;

/** availability_get as the database answers it. */
function availabilityRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    time_zone: 'Europe/Lisbon',
    ready: true,
    settings: { min_notice_minutes: 240, max_advance_days: 90, buffer_minutes: 0, slot_step_minutes: 30 },
    rules: [{ weekday: 1, start_minute: 540, end_minute: 720 }],
    time_off: [{ id: 'off-1', starts_on: '2026-12-24', ends_on: '2026-12-26', note: 'Natal' }],
    ...overrides,
  };
}

const MORNING = (weekday: WeeklyRule['weekday']): WeeklyRule => ({ weekday, startMinute: 540, endMinute: 720 });
const ALL_DAYS: WeeklyRule['weekday'][] = [1, 2, 3, 4, 5, 6, 7];
const WORKDAYS: WeeklyRule['weekday'][] = [1, 2, 3, 4, 5];

beforeEach(() => {
  rpc.mockReset();
});

describe('parseAvailability', () => {
  it('maps the schedule to camelCase', () => {
    expect(parseAvailability(availabilityRow())).toEqual({
      timeZone: 'Europe/Lisbon',
      ready: true,
      settings: SETTINGS,
      rules: [{ weekday: 1, startMinute: 540, endMinute: 720 }],
      timeOff: [{ id: 'off-1', startsOn: '2026-12-24', endsOn: '2026-12-26', note: 'Natal' }],
    });
  });

  it('refuses a slot step outside 15, 30 and 60, and a weekday outside 1 to 7', () => {
    expect(() => parseAvailability(availabilityRow({ settings: { min_notice_minutes: 0, max_advance_days: 1, buffer_minutes: 0, slot_step_minutes: 20 } }))).toThrow(/settings/);
    expect(() => parseAvailability(availabilityRow({ rules: [{ weekday: 8, start_minute: 0, end_minute: 60 }] }))).toThrow(/rules/);
  });

  it('refuses a time-off date that is not a calendar date', () => {
    expect(() => parseAvailability(availabilityRow({ time_off: [{ id: 'x', starts_on: '24/12/2026', ends_on: '2026-12-26', note: null }] }))).toThrow(/time_off/);
  });
});

describe('API', () => {
  it('fetchAvailability reads availability_get', async () => {
    rpc.mockResolvedValue({ data: availabilityRow(), error: null });
    const schedule = await fetchAvailability();
    expect(rpc).toHaveBeenCalledWith('availability_get');
    expect(schedule.ready).toBe(true);
  });

  it('saveAvailability sends the whole schedule in the snake_case payload', async () => {
    rpc.mockResolvedValue({ data: { ...availabilityRow(), conflicts: [] }, error: null });
    const input: AvailabilityInput = {
      timeZone: 'Europe/Lisbon',
      settings: SETTINGS,
      rules: [MORNING(2)],
      timeOff: [{ startsOn: '2026-12-24', endsOn: '2026-12-26', note: null }],
    };
    await saveAvailability(input);
    expect(rpc).toHaveBeenCalledWith('availability_save', {
      p_payload: {
        time_zone: 'Europe/Lisbon',
        settings: { min_notice_minutes: 240, max_advance_days: 90, buffer_minutes: 0, slot_step_minutes: 30 },
        rules: [{ weekday: 2, start_minute: 540, end_minute: 720 }],
        time_off: [{ starts_on: '2026-12-24', ends_on: '2026-12-26', note: null }],
      },
    });
  });

  it('saveAvailability returns the saved schedule and the bookings that now fall outside it', async () => {
    rpc.mockResolvedValue({
      data: { ...availabilityRow(), conflicts: [{ booking_id: 'b1', starts_at: '2026-12-24T10:00:00+00:00', status: 'approved' }] },
      error: null,
    });
    const result = await saveAvailability({ timeZone: 'Europe/Lisbon', settings: SETTINGS, rules: [], timeOff: [] });
    expect(result.availability.timeZone).toBe('Europe/Lisbon');
    expect(result.conflicts).toEqual([{ bookingId: 'b1', startsAt: '2026-12-24T10:00:00+00:00', status: 'approved' }]);
  });

  it('saveAvailability refuses an answer that carries no conflicts list', async () => {
    rpc.mockResolvedValue({ data: availabilityRow(), error: null });
    await expect(saveAvailability({ timeZone: 'Europe/Lisbon', settings: SETTINGS, rules: [], timeOff: [] })).rejects.toThrow(/conflicts/);
  });
});

describe('time options', () => {
  it('lists every quarter hour of the day, midnight to the next midnight', () => {
    expect(TIME_OPTIONS).toHaveLength(97);
    expect(TIME_OPTIONS[0]).toBe(0);
    expect(TIME_OPTIONS[96]).toBe(1440);
    expect(minutesToHHMM(1440)).toBe('24:00');
    expect(minutesToHHMM(545)).toBe('09:05');
  });

  it('reads HH:MM back to minutes and refuses anything else', () => {
    expect(hhmmToMinutes('09:30')).toBe(570);
    expect(hhmmToMinutes('24:00')).toBe(1440);
    expect(hhmmToMinutes('24:30')).toBeNull();
    expect(hhmmToMinutes('23:60')).toBeNull();
    expect(hhmmToMinutes('9:30')).toBeNull();
  });
});

describe('validateWeeklyRules', () => {
  it('accepts intervals that touch but never overlap', () => {
    const result = validateWeeklyRules([
      { weekday: 1, startMinute: 540, endMinute: 720 },
      { weekday: 1, startMinute: 720, endMinute: 1080 },
    ]);
    expect(result).toEqual({ byDay: {}, total: null });
  });

  it('flags an overlap, an interval that ends before it starts, and a minute off the quarter hour', () => {
    expect(validateWeeklyRules([
      { weekday: 3, startMinute: 540, endMinute: 720 },
      { weekday: 3, startMinute: 690, endMinute: 900 },
    ]).byDay).toEqual({ 3: 'availabilityErrorOverlap' });
    expect(validateWeeklyRules([{ weekday: 3, startMinute: 720, endMinute: 540 }]).byDay).toEqual({ 3: 'availabilityErrorInterval' });
    expect(validateWeeklyRules([{ weekday: 3, startMinute: 541, endMinute: 720 }]).byDay).toEqual({ 3: 'availabilityErrorInterval' });
  });

  it('allows twelve intervals a day and eighty-four in the week, and no more', () => {
    const twelve = Array.from({ length: 12 }, (_, index): WeeklyRule => ({ weekday: 1, startMinute: index * 60, endMinute: index * 60 + 60 }));
    expect(validateWeeklyRules(twelve)).toEqual({ byDay: {}, total: null });
    const thirteen = [...twelve, { weekday: 1 as const, startMinute: 1200, endMinute: 1215 }];
    expect(validateWeeklyRules(thirteen).byDay).toEqual({ 1: 'availabilityErrorDayLimit' });

    const week = ALL_DAYS.flatMap((day) => twelve.map((rule) => ({ ...rule, weekday: day })));
    expect(validateWeeklyRules(week).total).toBeNull();
    expect(validateWeeklyRules([...week, { weekday: 7, startMinute: 1200, endMinute: 1215 }]).total).toBe('availabilityErrorTotalLimit');
  });
});

describe('copyDayToAll', () => {
  it('gives every day the intervals of the chosen day', () => {
    const copied = copyDayToAll([MORNING(1), { weekday: 1, startMinute: 840, endMinute: 1080 }, MORNING(4)], 1);
    expect(copied.filter((rule) => rule.weekday === 4)).toEqual([MORNING(4), { weekday: 4, startMinute: 840, endMinute: 1080 }]);
    expect(new Set(copied.map((rule) => rule.weekday))).toEqual(new Set([1, 2, 3, 4, 5, 6, 7]));
  });

  it('closes the whole week when the chosen day is closed', () => {
    expect(copyDayToAll([MORNING(4)], 1)).toEqual([]);
  });
});

describe('weekdayLabels', () => {
  it('names the seven weekdays Monday first, in the locale', () => {
    expect(weekdayLabels('pt-PT')).toEqual(['segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado', 'domingo']);
  });
});

describe('describeWeeklyRules', () => {
  const COPY: Record<string, string> = {
    availabilityPreview: 'Os clientes veem horários de {schedule}',
    availabilityDayRange: '{from} a {to}',
    availabilityPreviewEmpty: 'Ainda não há horários para mostrar.',
  };
  const t = (key: string) => COPY[key] ?? key;

  it('tells a run of days with the same hours as a range', () => {
    const rules = WORKDAYS.flatMap((day) => [
      { weekday: day, startMinute: 540, endMinute: 720 },
      { weekday: day, startMinute: 840, endMinute: 1080 },
    ]);
    expect(describeWeeklyRules(rules, 'pt-PT', t)).toBe(
      'Os clientes veem horários de segunda-feira a sexta-feira, 09:00–12:00 e 14:00–18:00',
    );
  });

  it('lists days with different hours on their own', () => {
    const rules = [MORNING(1), { weekday: 6 as const, startMinute: 600, endMinute: 660 }];
    expect(describeWeeklyRules(rules, 'pt-PT', t)).toBe('Os clientes veem horários de segunda-feira, 09:00–12:00; sábado, 10:00–11:00');
  });

  it('says so when there is no schedule yet', () => {
    expect(describeWeeklyRules([], 'pt-PT', t)).toBe('Ainda não há horários para mostrar.');
  });
});

describe('isAvailabilityDirty', () => {
  const saved: AvailabilityInput = {
    timeZone: 'Europe/Lisbon',
    settings: SETTINGS,
    rules: [MORNING(1), MORNING(2)],
    timeOff: [{ startsOn: '2026-12-24', endsOn: '2026-12-26', note: 'Natal' }],
  };
  const draft = (overrides: Partial<AvailabilityInput> = {}): AvailabilityInput => ({
    timeZone: 'Europe/Lisbon',
    settings: SETTINGS,
    rules: [MORNING(1), MORNING(2)],
    timeOff: [{ startsOn: '2026-12-24', endsOn: '2026-12-26', note: 'Natal' }],
    ...overrides,
  });

  it('is clean when the draft holds the saved schedule, in any order', () => {
    expect(isAvailabilityDirty(saved, draft({ rules: [MORNING(2), MORNING(1)] }))).toBe(false);
  });

  it('is dirty for a zone, a rule, a setting or a day off that differs', () => {
    expect(isAvailabilityDirty(saved, draft({ timeZone: 'Africa/Luanda' }))).toBe(true);
    expect(isAvailabilityDirty(saved, draft({ rules: [MORNING(1)] }))).toBe(true);
    expect(isAvailabilityDirty(saved, draft({ settings: { ...SETTINGS, bufferMinutes: 10 } }))).toBe(true);
    expect(isAvailabilityDirty(saved, draft({ timeOff: [] }))).toBe(true);
  });

  it('treats a note that differs only by spaces as no change', () => {
    expect(isAvailabilityDirty(saved, draft({ timeOff: [{ startsOn: '2026-12-24', endsOn: '2026-12-26', note: '  Natal ' }] }))).toBe(false);
  });
});

describe('validateTimeZone', () => {
  it('accepts UTC and the current region/city spellings, even those a browser does not list', () => {
    for (const zone of ['UTC', 'Europe/Lisbon', 'Asia/Kolkata', 'Europe/Kyiv', 'America/Argentina/Buenos_Aires', 'Asia/Kathmandu', 'Asia/Ho_Chi_Minh', 'America/Nuuk']) {
      expect(validateTimeZone(zone), zone).toBeNull();
    }
  });

  it('refuses a shape the server refuses, and a name this browser cannot show clocks in', () => {
    for (const zone of ['', 'US/Eastern', 'Cuba', 'posix/Europe/Lisbon', 'Europe/Not_A_Zone_Anywhere']) {
      expect(validateTimeZone(zone), zone).toBe('availabilityErrorTimeZone');
    }
  });
});

describe('validateTimeOff', () => {
  it('accepts a range that ends today or later', () => {
    expect(validateTimeOff({ startsOn: '2026-12-24', endsOn: '2026-12-26', note: null }, '2026-10-17')).toBeNull();
    expect(validateTimeOff({ startsOn: '2026-10-17', endsOn: '2026-10-17', note: null }, '2026-10-17')).toBeNull();
  });

  it('refuses dates that are not dates, a range that ends before it starts, and one over 366 days', () => {
    expect(validateTimeOff({ startsOn: '2026-02-30', endsOn: '2026-03-01', note: null }, '2026-01-01')).toBe('availabilityErrorTimeOffDates');
    expect(validateTimeOff({ startsOn: '2026-12-26', endsOn: '2026-12-24', note: null }, '2026-10-17')).toBe('availabilityErrorTimeOffDates');
    expect(validateTimeOff({ startsOn: '2026-01-01', endsOn: '2027-12-31', note: null }, '2026-01-01')).toBe('availabilityErrorTimeOffLength');
  });

  it('refuses a range that already ended, and a note over 120 characters', () => {
    expect(validateTimeOff({ startsOn: '2026-10-01', endsOn: '2026-10-02', note: null }, '2026-10-17')).toBe('availabilityErrorTimeOffPast');
    expect(validateTimeOff({ startsOn: '2026-12-24', endsOn: '2026-12-26', note: 'x'.repeat(121) }, '2026-10-17')).toBe('availabilityErrorTimeOffNote');
    expect(validateTimeOff({ startsOn: '2026-12-24', endsOn: '2026-12-26', note: 'x'.repeat(120) }, '2026-10-17')).toBeNull();
  });
});

describe('availabilityErrorMessageKey', () => {
  it('names the settings field a refusal is about, by its column', () => {
    expect(availabilityErrorMessageKey({ code: '422', hint: 'availability_settings_invalid', details: 'max_advance_days' }))
      .toEqual({ key: 'availabilityErrorSettings', field: 'maxAdvanceDays' });
  });

  it('points a refused zone at the time-zone field', () => {
    expect(availabilityErrorMessageKey({ code: '422', hint: 'timezone_invalid' })).toEqual({ key: 'availabilityErrorTimeZone', field: 'timeZone' });
  });

  it('maps the rules and days-off refusals, the shared gates, and falls back to the generic message', () => {
    expect(availabilityErrorMessageKey({ code: '422', hint: 'availability_rules_invalid' })).toEqual({ key: 'availabilityErrorRules' });
    expect(availabilityErrorMessageKey({ code: '422', hint: 'availability_time_off_invalid' })).toEqual({ key: 'availabilityErrorTimeOff' });
    expect(availabilityErrorMessageKey({ code: '403', hint: 'account_blocked' })).toEqual({ key: 'schedulingErrorAccountBlocked' });
    expect(availabilityErrorMessageKey({ code: '503', message: 'boom' })).toEqual({ key: 'availabilityErrorGeneric' });
  });
});
