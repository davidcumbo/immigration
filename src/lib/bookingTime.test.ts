import { describe, expect, it } from 'vitest';
import {
  addLocalDays,
  fillCopy,
  formatBookingWhen,
  formatLocalDay,
  formatSlotTime,
  groupByLocalDay,
  localDayOf,
  sameOffsetAt,
  shiftWeek,
  supportedTimeZones,
  viewerTimeZone,
  weekDays,
  weekRange,
} from './bookingTime';

// Fixed instants only: no test reads today's date, so the suite passes whenever it runs.
const copy: Record<string, string> = {
  bookingWhenSpecialist: 'hora do especialista:',
  bookingWhenCustomer: 'cliente:',
  bookingTimeToConfirm: 'Hora a confirmar com o especialista',
};
const t = (key: string) => copy[key] ?? key;

describe('viewerTimeZone', () => {
  it('answers a zone name the server can read, never an empty string', () => {
    expect(viewerTimeZone().length).toBeGreaterThan(0);
  });
});

describe('supportedTimeZones', () => {
  it('offers UTC and region names, and never a name the server refuses', () => {
    const zones = supportedTimeZones();
    expect(zones).toContain('UTC');
    expect(zones).toContain('Europe/Lisbon');
    expect(zones).toContain('Africa/Luanda');
    for (const zone of zones) {
      expect(zone === 'UTC' || /^(Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc)\//.test(zone), zone).toBe(true);
    }
    expect(zones.some((zone) => zone.startsWith('posix/') || zone === 'Factory' || zone === 'EST')).toBe(false);
  });
});

describe('formatSlotTime', () => {
  const instant = '2026-10-21T09:30:00Z';

  it('reads the clock in the zone it is asked for', () => {
    expect(formatSlotTime(instant, 'UTC', 'en-GB')).toBe('09:30');
    // Lisbon is on summer time until 25 October 2026: UTC+1 on the 21st.
    expect(formatSlotTime(instant, 'Europe/Lisbon', 'en-GB')).toBe('10:30');
    // Luanda has no summer time: UTC+1 all year.
    expect(formatSlotTime(instant, 'Africa/Luanda', 'en-GB')).toBe('10:30');
  });

  it('never throws on a zone the runtime does not know: it reads UTC', () => {
    expect(formatSlotTime(instant, 'Mars/Olympus', 'en-GB')).toBe('09:30');
  });
});

describe('sameOffsetAt', () => {
  it('compares the clocks at that instant, not the zone names', () => {
    // Lagos and Luanda are both UTC+1.
    expect(sameOffsetAt('2026-10-21T09:30:00Z', 'Africa/Lagos', 'Africa/Luanda')).toBe(true);
    // Lisbon is UTC+1 in October and UTC+0 in January.
    expect(sameOffsetAt('2026-10-21T09:30:00Z', 'Europe/Lisbon', 'UTC')).toBe(false);
    expect(sameOffsetAt('2026-01-15T09:30:00Z', 'Europe/Lisbon', 'UTC')).toBe(true);
  });
});

describe('localDayOf and day arithmetic', () => {
  it('places an instant on the day its zone reads, not the day UTC reads', () => {
    // 23:30 UTC on the 21st is 00:30 on the 22nd in Lisbon (UTC+1).
    expect(localDayOf('2026-10-21T23:30:00Z', 'Europe/Lisbon')).toBe('2026-10-22');
    expect(localDayOf('2026-10-21T23:30:00Z', 'UTC')).toBe('2026-10-21');
  });

  it('counts calendar days across month and year boundaries', () => {
    expect(addLocalDays('2026-10-31', 1)).toBe('2026-11-01');
    expect(addLocalDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addLocalDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('groupByLocalDay', () => {
  it('groups by the local day, days ascending, items in the order they came', () => {
    const slots = ['2026-10-22T10:00:00Z', '2026-10-21T23:30:00Z', '2026-10-21T08:00:00Z', '2026-10-21T09:00:00Z'];
    const groups = groupByLocalDay(slots, 'Europe/Lisbon', (slot) => slot);
    expect(groups.map((group) => group.day)).toEqual(['2026-10-21', '2026-10-22']);
    // 23:30Z is 00:30 on the 22nd in Lisbon, so it joins the 22nd; within that day the input order holds.
    expect(groups[0].items).toEqual(['2026-10-21T08:00:00Z', '2026-10-21T09:00:00Z']);
    expect(groups[1].items).toEqual(['2026-10-22T10:00:00Z', '2026-10-21T23:30:00Z']);
  });
});

describe('weekRange', () => {
  it('spans the local week, Monday midnight to the next Monday midnight', () => {
    // Thursday 22 October 2026 in Lisbon (UTC+1): the week starts Monday 19 October at 00:00 UTC+1.
    expect(weekRange('2026-10-22T12:00:00Z', 'Europe/Lisbon')).toEqual({
      fromIso: '2026-10-18T23:00:00.000Z',
      toIso: '2026-10-26T00:00:00.000Z',
    });
  });

  it('is 169 hours in the autumn change week and 167 in the spring one, Lisbon', () => {
    const autumn = weekRange('2026-10-22T12:00:00Z', 'Europe/Lisbon');
    expect((Date.parse(autumn.toIso) - Date.parse(autumn.fromIso)) / 3_600_000).toBe(169);
    const spring = weekRange('2027-03-24T12:00:00Z', 'Europe/Lisbon');
    expect((Date.parse(spring.toIso) - Date.parse(spring.fromIso)) / 3_600_000).toBe(167);
  });

  it('starts on the local Monday even when UTC is still on the Sunday', () => {
    // Sunday 25 October 2026 at 23:30 UTC is already Monday 26 October in Luanda (UTC+1).
    const range = weekRange('2026-10-25T23:30:00Z', 'Africa/Luanda');
    expect(range.fromIso).toBe('2026-10-25T23:00:00.000Z');
  });
});

describe('weekDays and shiftWeek', () => {
  it('lists the seven local days of the week, Monday first', () => {
    expect(weekDays('2026-10-18T23:00:00.000Z', 'Europe/Lisbon')).toEqual([
      '2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25',
    ]);
  });

  it('moves a whole local week forward or back, across the autumn change', () => {
    const current = weekRange('2026-10-22T12:00:00Z', 'Europe/Lisbon');
    // Monday 26 October starts on winter time (UTC+0): the next week begins at 00:00Z.
    expect(shiftWeek(current.fromIso, 'Europe/Lisbon', 1)).toEqual({
      fromIso: '2026-10-26T00:00:00.000Z',
      toIso: '2026-11-02T00:00:00.000Z',
    });
    expect(shiftWeek(current.fromIso, 'Europe/Lisbon', -1)).toEqual({
      fromIso: '2026-10-11T23:00:00.000Z',
      toIso: '2026-10-18T23:00:00.000Z',
    });
  });
});

describe('formatLocalDay', () => {
  it('names the day itself, whatever zone the reader is in', () => {
    expect(formatLocalDay('2026-10-21', 'pt-PT', { day: 'numeric', month: 'long' })).toMatch(/21 de outubro/);
    expect(formatLocalDay('2026-10-21', 'en-GB', { day: 'numeric', month: 'long' })).toMatch(/21 October/);
  });
});

describe('formatBookingWhen', () => {
  const booking = {
    startsAt: '2026-10-21T09:30:00Z',
    endsAt: '2026-10-21T10:30:00Z',
    timeZone: 'Europe/Lisbon',
    customerTimeZone: null,
    zoneAssumed: false,
  };

  it('reads the time in the customer zone and adds the specialist clock when it differs', () => {
    const text = formatBookingWhen(booking, 'customer', 'UTC', 'en-GB', t);
    expect(text).toMatch(/09:30–10:30 UTC/);
    expect(text).toMatch(/\(hora do especialista: 10:30 /);
  });

  it('reads the time in the business zone for the specialist, and adds the customer clock when it differs', () => {
    const text = formatBookingWhen({ ...booking, customerTimeZone: 'America/Sao_Paulo' }, 'specialist', 'UTC', 'en-GB', t);
    expect(text).toMatch(/10:30–11:30/);
    expect(text).toMatch(/\(cliente: 06:30 /);
  });

  it('adds nothing when the two clocks agree at that instant', () => {
    const text = formatBookingWhen({ ...booking, customerTimeZone: 'Africa/Luanda' }, 'specialist', 'UTC', 'en-GB', t);
    expect(text).not.toMatch(/\(/);
  });

  it('prints the agreed wall clock with no zone while the booking waits for its zone (A18)', () => {
    const text = formatBookingWhen({ ...booking, timeZone: 'UTC', zoneAssumed: true }, 'customer', 'Europe/Lisbon', 'en-GB', t);
    expect(text).toMatch(/09:30–10:30 · Hora a confirmar com o especialista$/);
    expect(text).not.toMatch(/Lisbon|WEST|GMT|UTC/);
  });

  it('never throws on a stored zone the runtime does not know, and labels the clock it printed: UTC', () => {
    const text = formatBookingWhen({ ...booking, timeZone: 'Mars/Olympus' }, 'specialist', 'Europe/Lisbon', 'en-GB', t);
    expect(text).toMatch(/09:30–10:30 UTC$/);
    expect(text).not.toMatch(/Mars/);
  });

  it('always adds the other clock when a zone is unknown: its offset cannot be assumed to agree', () => {
    // The viewer reads UTC and the unknown zone also prints UTC; the bracket stays, labelled UTC too.
    const customer = formatBookingWhen({ ...booking, timeZone: 'Mars/Olympus' }, 'customer', 'UTC', 'en-GB', t);
    expect(customer).toMatch(/09:30–10:30 UTC \(hora do especialista: 09:30 UTC\)$/);
    const specialist = formatBookingWhen({ ...booking, timeZone: 'UTC', customerTimeZone: 'Mars/Olympus' }, 'specialist', 'UTC', 'en-GB', t);
    expect(specialist).toMatch(/\(cliente: 09:30 UTC\)$/);
  });
});

describe('fillCopy', () => {
  it('fills each placeholder where the language put it', () => {
    expect(fillCopy('{count} horários', { count: '3' })).toBe('3 horários');
    expect(fillCopy('Sem horários disponíveis até {date}', { date: '31 de dezembro' })).toBe('Sem horários disponíveis até 31 de dezembro');
  });

  it('writes a value as it is, never expanding replacement patterns', () => {
    expect(fillCopy('Fuso: {zone}', { zone: "$& $' $` $1" })).toBe("Fuso: $& $' $` $1");
  });

  it('leaves a placeholder with no value, or a prototype name, as written', () => {
    expect(fillCopy('{count} {toString}', { count: '1' })).toBe('1 {toString}');
  });
});
