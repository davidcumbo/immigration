import { describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({ supabase: { rpc: vi.fn() } }));

import { parseMentoringVideoState, parseSwitchAnswer } from './mentoringAdmin';

const ROW = { enabled: true, has_code: false, pilot_businesses: 0, updated_at: null, updated_by_name: null };
const SINCE = '2026-10-17T20:15:00.123456+00:00';
const CHECKED = '2026-10-17T20:20:00+00:00';

describe('the video switch answers', () => {
  it('reads the state the database returns', () => {
    expect(parseMentoringVideoState(ROW))
      .toEqual({ enabled: true, hasCode: false, pilotBusinesses: 0, updatedAt: null, updatedByName: null, providerHealth: null });
  });

  it('reads the provider’s health beside the switch, and none before the Worker first records it', () => {
    expect(parseMentoringVideoState({ ...ROW, provider_health: { ok: false, code: 'auth_error', since: SINCE, checked_at: CHECKED } }).providerHealth)
      .toEqual({ ok: false, code: 'auth_error', since: SINCE, checkedAt: CHECKED });
    expect(parseMentoringVideoState({ ...ROW, provider_health: { ok: true, code: 'ok', since: SINCE, checked_at: SINCE } }).providerHealth)
      .toMatchObject({ ok: true, code: 'ok' });
    expect(parseMentoringVideoState({ ...ROW, provider_health: { ok: false, code: 'config_error', since: SINCE, checked_at: CHECKED } }).providerHealth?.code)
      .toBe('config_error');
    // A database before 20261017160000 has no key at all; one where the Worker has not recorded yet says null.
    expect(parseMentoringVideoState({ ...ROW, provider_health: null }).providerHealth).toBeNull();
  });

  it('refuses a shape the contract does not promise', () => {
    expect(() => parseMentoringVideoState({ ...ROW, enabled: 'yes' })).toThrow('enabled');
    expect(() => parseMentoringVideoState({ ...ROW, pilot_businesses: -1 })).toThrow('pilot_businesses');
    expect(() => parseSwitchAnswer(null)).toThrow('ok');
    const health = (over: Record<string, unknown>) => ({ ...ROW, provider_health: { ok: false, code: 'auth_error', since: SINCE, checked_at: CHECKED, ...over } });
    expect(() => parseMentoringVideoState({ ...ROW, provider_health: 'auth_error' })).toThrow('provider_health');
    expect(() => parseMentoringVideoState(health({ code: 'timeout' }))).toThrow('provider_health.code');
    expect(() => parseMentoringVideoState(health({ ok: true }))).toThrow('provider_health.code');
    expect(() => parseMentoringVideoState(health({ ok: 'no' }))).toThrow('provider_health.code');
    expect(() => parseMentoringVideoState(health({ since: 'yesterday' }))).toThrow('provider_health.since');
    expect(() => parseMentoringVideoState(health({ checked_at: null }))).toThrow('provider_health.checked_at');
  });

  it('maps each refusal to its message, and an unknown one to the general error', () => {
    expect(parseSwitchAnswer({ ok: true, enabled: false })).toBeNull();
    expect(parseSwitchAnswer({ ok: false, reason: 'invalid_code' })).toBe('adminInvalidCode');
    expect(parseSwitchAnswer({ ok: false, reason: 'no_code' })).toBe('adminNoCodeSet');
    expect(parseSwitchAnswer({ ok: false, reason: 'locked' })).toBe('adminCodeLocked');
    expect(parseSwitchAnswer({ ok: false, reason: 'too_short' })).toBe('adminCodeTooShort');
    expect(parseSwitchAnswer({ ok: false, reason: 'something_new' })).toBe('adminModerationError');
  });
});
