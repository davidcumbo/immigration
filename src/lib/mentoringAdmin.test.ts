import { describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({ supabase: { rpc: vi.fn() } }));

import { parseMentoringVideoState, parseSwitchAnswer } from './mentoringAdmin';

describe('the video switch answers', () => {
  it('reads the state the database returns', () => {
    expect(parseMentoringVideoState({ enabled: true, has_code: false, pilot_businesses: 0, updated_at: null, updated_by_name: null }))
      .toEqual({ enabled: true, hasCode: false, pilotBusinesses: 0, updatedAt: null, updatedByName: null });
  });

  it('refuses a shape the contract does not promise', () => {
    expect(() => parseMentoringVideoState({ enabled: 'yes', has_code: false, pilot_businesses: 0, updated_at: null, updated_by_name: null })).toThrow('enabled');
    expect(() => parseMentoringVideoState({ enabled: true, has_code: false, pilot_businesses: -1, updated_at: null, updated_by_name: null })).toThrow('pilot_businesses');
    expect(() => parseSwitchAnswer(null)).toThrow('ok');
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
