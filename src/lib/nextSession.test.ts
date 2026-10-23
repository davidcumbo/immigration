import { describe, expect, it } from 'vitest';
import {
  COUNTDOWN_LEAD_MS, ENDING_WARNING_MS, formatRemaining, nextPhaseChangeAt, parseNextSession, sameNextSession,
  sessionChatPath, sessionPhaseAt, sessionProgress, type NextSession,
} from './nextSession';

const BOOKING = '33333333-3333-4333-8333-333333333333';
const BUSINESS = '44444444-4444-4444-8444-444444444444';
const OTHER = '55555555-5555-4555-8555-555555555555';

const RAW = {
  booking_id: BOOKING,
  starts_at: '2026-10-22T15:00:00+00:00',
  ends_at: '2026-10-22T15:30:00+00:00',
  mode: 'standard',
  role: 'client',
  business_id: BUSINESS,
  counterpart_id: OTHER,
  counterpart_name: 'Ana Silva',
  service_title: 'Consulta de visto',
};

const SESSION: NextSession = {
  bookingId: BOOKING,
  startsAt: '2026-10-22T15:00:00.000Z',
  endsAt: '2026-10-22T15:30:00.000Z',
  mode: 'standard',
  role: 'client',
  businessId: BUSINESS,
  counterpartId: OTHER,
  counterpartName: 'Ana Silva',
  serviceTitle: 'Consulta de visto',
};

const at = (iso: string) => Date.parse(iso);

describe('parseNextSession: the pulse\'s next session, read as untrusted data', () => {
  it('reads a whole one, with the instants in one form and the ids in lower case', () => {
    expect(parseNextSession(RAW)).toEqual(SESSION);
    expect(parseNextSession({ ...RAW, booking_id: BOOKING.toUpperCase() })?.bookingId).toBe(BOOKING);
  });

  it('none is none', () => {
    for (const raw of [null, undefined, 'soon', 42, [], [RAW]]) expect(parseNextSession(raw)).toBeNull();
  });

  it('a session that cannot be read whole is no countdown — never half of one', () => {
    const broken: Array<Record<string, unknown>> = [
      { ...RAW, booking_id: 'not-a-uuid' },
      { ...RAW, business_id: null },
      { ...RAW, counterpart_id: `${OTHER}x` },
      { ...RAW, starts_at: 'tomorrow' },
      { ...RAW, ends_at: undefined },
      { ...RAW, ends_at: RAW.starts_at },
      { ...RAW, ends_at: '2026-10-22T14:00:00Z' },
      { ...RAW, mode: 'audio' },
      { ...RAW, role: 'admin' },
    ];
    for (const raw of broken) expect(parseNextSession(raw)).toBeNull();
  });

  it('names are cleaned and bounded whatever the server sent; a missing one is empty', () => {
    const parsed = parseNextSession({ ...RAW, counterpart_name: '‮Ana\u0000', service_title: 'x'.repeat(500) });
    expect(parsed?.counterpartName).toBe('Ana');
    expect(parsed?.serviceTitle).toHaveLength(120);
    expect(parseNextSession({ ...RAW, counterpart_name: null, service_title: 7 })).toMatchObject({ counterpartName: '', serviceTitle: '' });
  });
});

describe('sameNextSession', () => {
  it('compares the reading, not the object', () => {
    expect(sameNextSession(SESSION, { ...SESSION })).toBe(true);
    expect(sameNextSession(null, null)).toBe(true);
    expect(sameNextSession(SESSION, null)).toBe(false);
    expect(sameNextSession(SESSION, { ...SESSION, startsAt: '2026-10-22T15:15:00.000Z' })).toBe(false);
    expect(sameNextSession(SESSION, { ...SESSION, mode: 'video' })).toBe(false);
    expect(sameNextSession(SESSION, { ...SESSION, serviceTitle: 'Outra' })).toBe(false);
  });
});

describe('the session\'s clock', () => {
  it('idle → countdown five minutes before → live at the start → ending five minutes before the end → over', () => {
    const starts = at(SESSION.startsAt);
    const ends = at(SESSION.endsAt);
    expect(sessionPhaseAt(SESSION, starts - COUNTDOWN_LEAD_MS - 1)).toBe('idle');
    expect(sessionPhaseAt(SESSION, starts - COUNTDOWN_LEAD_MS)).toBe('countdown');
    expect(sessionPhaseAt(SESSION, starts - 1)).toBe('countdown');
    expect(sessionPhaseAt(SESSION, starts)).toBe('live');
    expect(sessionPhaseAt(SESSION, ends - ENDING_WARNING_MS - 1)).toBe('live');
    expect(sessionPhaseAt(SESSION, ends - ENDING_WARNING_MS)).toBe('ending');
    expect(sessionPhaseAt(SESSION, ends - 1)).toBe('ending');
    expect(sessionPhaseAt(SESSION, ends)).toBe('over');
  });

  it('the next change is the next of those marks; none once it is over', () => {
    const starts = at(SESSION.startsAt);
    const ends = at(SESSION.endsAt);
    expect(nextPhaseChangeAt(SESSION, starts - 3_600_000)).toBe(starts - COUNTDOWN_LEAD_MS);
    expect(nextPhaseChangeAt(SESSION, starts - COUNTDOWN_LEAD_MS)).toBe(starts);
    expect(nextPhaseChangeAt(SESSION, starts)).toBe(ends - ENDING_WARNING_MS);
    expect(nextPhaseChangeAt(SESSION, ends - 1)).toBe(ends);
    expect(nextPhaseChangeAt(SESSION, ends)).toBeNull();
  });

  it('the progress line is the elapsed share, clamped; no line for times it cannot read', () => {
    expect(sessionProgress(SESSION, at('2026-10-22T14:55:00Z'))).toBe(0);
    expect(sessionProgress(SESSION, at('2026-10-22T15:15:00Z'))).toBe(0.5);
    expect(sessionProgress(SESSION, at('2026-10-22T15:40:00Z'))).toBe(1);
    expect(sessionProgress({ startsAt: 'nope', endsAt: SESSION.endsAt }, 0)).toBeNull();
    expect(sessionProgress({ startsAt: SESSION.endsAt, endsAt: SESSION.startsAt }, 0)).toBeNull();
  });

  it('the time reads as the leader and the story bar show it, never negative', () => {
    expect(formatRemaining(4 * 60_000 + 7_000)).toBe('4:07');
    expect(formatRemaining(59_001)).toBe('1:00');
    expect(formatRemaining(1)).toBe('0:01');
    expect(formatRemaining(0)).toBe('0:00');
    expect(formatRemaining(-5_000)).toBe('0:00');
    expect(formatRemaining(3_723_000)).toBe('1:02:03');
  });
});

describe('sessionChatPath', () => {
  it('opens the conversation with the other person, marked with the booking', () => {
    expect(sessionChatPath(SESSION)).toBe(`/messages?type=user&id=${OTHER}&session=${BOOKING}`);
    const params = new URLSearchParams(sessionChatPath({ counterpartId: 'a&b=c', bookingId: 'x y' }).split('?')[1]);
    expect(params.get('id')).toBe('a&b=c');
    expect(params.get('session')).toBe('x y');
  });
});
