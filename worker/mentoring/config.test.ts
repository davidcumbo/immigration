/**
 * The switch, the numbers and the secrets (worker/mentoring/config.ts).
 *
 * What has to stay true: the flag reads as off for anything but "pilot" and "on"; a missing or
 * malformed secret keeps the feature off — a seal key is 32 bytes of base64 or it is nothing, and
 * the one line it earns names a code, never the value; the numbers never exceed their ceilings,
 * and the budget's ceiling is the token's own global limit.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  businessServed, isConfigured, MENTORING_CEILINGS, MENTORING_DEFAULTS, mentoringEnabled, mentoringMode, mentoringNumbers, pilotBusinessIds,
  resetConfigReportsForTests, type MentoringEnv,
} from './config';

const KEY = Buffer.from(new Uint8Array(32).fill(1)).toString('base64');
const OTHER_KEY = Buffer.from(new Uint8Array(32).fill(2)).toString('base64');
const SHORT_KEY = Buffer.from(new Uint8Array(16).fill(3)).toString('base64');
const BUSINESS = '00000000-0000-4000-8000-000000000003';

function env(overrides: Partial<MentoringEnv> = {}): MentoringEnv {
  return {
    MENTORING_VIDEO: 'on',
    REALTIMEKIT_API_TOKEN: 'rtk-admin-secret',
    REALTIMEKIT_APP_ID: 'app-1',
    CLOUDFLARE_ACCOUNT_ID: 'acct-1',
    REALTIMEKIT_PRESET_MENTOR: 'mentor',
    REALTIMEKIT_PRESET_CLIENT: 'client',
    MENTORING_TOKEN_KEY: KEY,
    SUPABASE_URL: 'https://db.test',
    SUPABASE_ANON_KEY: 'anon',
    ...overrides,
  };
}

let errors: string[] = [];
beforeEach(() => {
  resetConfigReportsForTests();
  errors = [];
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => { errors.push(args.map(String).join(' ')); });
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('the switch', () => {
  it('reads as off for anything but the exact words, and serves a business only as the mode says', () => {
    expect(['on', 'ON ', ' pilot', 'Pilot'].map((v) => mentoringMode({ MENTORING_VIDEO: v }))).toEqual(['on', 'on', 'pilot', 'pilot']);
    expect(['off', 'yes', 'true', '', undefined].map((v) => mentoringMode({ MENTORING_VIDEO: v }))).toEqual(['off', 'off', 'off', 'off', 'off']);
    expect(pilotBusinessIds({ MENTORING_VIDEO_PILOT_BUSINESSES: ` ${BUSINESS.toUpperCase()}, nope, ,${BUSINESS}` })).toEqual(new Set([BUSINESS]));
    // "on" serves everyone — the id only matters while "pilot", where a missing one is never served.
    expect(businessServed({ MENTORING_VIDEO: 'on' }, 'anything')).toBe(true);
    expect(businessServed({ MENTORING_VIDEO: 'on' }, undefined)).toBe(true);
    expect(businessServed({ MENTORING_VIDEO: 'pilot', MENTORING_VIDEO_PILOT_BUSINESSES: BUSINESS }, undefined)).toBe(false);
    expect(businessServed({ MENTORING_VIDEO: 'pilot', MENTORING_VIDEO_PILOT_BUSINESSES: BUSINESS }, BUSINESS.toUpperCase())).toBe(true);
    expect(businessServed({ MENTORING_VIDEO: 'pilot', MENTORING_VIDEO_PILOT_BUSINESSES: BUSINESS }, '00000000-0000-4000-8000-000000000004')).toBe(false);
    expect(businessServed({ MENTORING_VIDEO: 'off', MENTORING_VIDEO_PILOT_BUSINESSES: BUSINESS }, BUSINESS)).toBe(false);
  });
});

describe('isConfigured', () => {
  it('needs every secret, var and preset', () => {
    expect(isConfigured(env())).toBe(true);
    expect(mentoringEnabled(env())).toBe(true);
    for (const missing of ['REALTIMEKIT_API_TOKEN', 'REALTIMEKIT_APP_ID', 'CLOUDFLARE_ACCOUNT_ID', 'REALTIMEKIT_PRESET_MENTOR', 'REALTIMEKIT_PRESET_CLIENT', 'MENTORING_TOKEN_KEY'] as const) {
      expect(isConfigured(env({ [missing]: '' })), missing).toBe(false);
      expect(isConfigured(env({ [missing]: undefined })), missing).toBe(false);
    }
    expect(mentoringEnabled(env({ MENTORING_VIDEO: 'off' }))).toBe(false);
    expect(errors).toHaveLength(0);
  });

  it('refuses a seal key that is not 32 bytes of base64, reported once by code and never by value', () => {
    for (const bad of [SHORT_KEY, 'not-a-key', `${KEY}${KEY}`, 'AAAA']) {
      resetConfigReportsForTests();
      errors = [];
      expect(isConfigured(env({ MENTORING_TOKEN_KEY: bad })), bad).toBe(false);
      expect(isConfigured(env({ MENTORING_TOKEN_KEY: bad }))).toBe(false);
      expect(errors).toHaveLength(1);
      expect(JSON.parse(errors[0])).toEqual({ msg: 'mentoring_config', code: 'seal_key_malformed' });
      expect(errors[0]).not.toContain(bad);
    }
  });

  it('checks the previous key only when it is set — and then to the same standard', () => {
    expect(isConfigured(env({ MENTORING_TOKEN_KEY_PREVIOUS: undefined }))).toBe(true);
    expect(isConfigured(env({ MENTORING_TOKEN_KEY_PREVIOUS: '' }))).toBe(true);
    expect(isConfigured(env({ MENTORING_TOKEN_KEY_PREVIOUS: OTHER_KEY }))).toBe(true);
    expect(isConfigured(env({ MENTORING_TOKEN_KEY_PREVIOUS: KEY }))).toBe(true);
    expect(errors).toHaveLength(0);
    expect(isConfigured(env({ MENTORING_TOKEN_KEY_PREVIOUS: SHORT_KEY }))).toBe(false);
    expect(isConfigured(env({ MENTORING_TOKEN_KEY_PREVIOUS: SHORT_KEY }))).toBe(false);
    expect(errors).toHaveLength(1);
    expect(JSON.parse(errors[0])).toEqual({ msg: 'mentoring_config', code: 'seal_key_previous_malformed' });
    expect(errors[0]).not.toContain(SHORT_KEY);
    // A different problem is a different line, once as well.
    expect(isConfigured(env({ MENTORING_TOKEN_KEY: 'nope', MENTORING_TOKEN_KEY_PREVIOUS: SHORT_KEY }))).toBe(false);
    expect(errors).toHaveLength(2);
    expect(JSON.parse(errors[1]).code).toBe('seal_key_malformed');
  });
});

describe('the numbers', () => {
  it('defaults to 200 per tick, 900 per five minutes and 200 per day', () => {
    expect(MENTORING_DEFAULTS).toEqual({ provisionBatch: 200, apiBudgetPer5Min: 900, dailyCap: 200 });
    expect(mentoringNumbers({})).toEqual({ provisionBatch: 200, apiBudgetPer5Min: 900, dailyCap: 200 });
    expect(mentoringNumbers({ MENTORING_PROVISION_BATCH: ' 50 ', MENTORING_API_BUDGET_PER_5MIN: '300', MENTORING_DAILY_CAP: '1000' }))
      .toEqual({ provisionBatch: 50, apiBudgetPer5Min: 300, dailyCap: 1000 });
  });

  it('never exceeds the ceilings — the budget’s is the token’s own global limit, 1 200 — and ignores garbage', () => {
    expect(MENTORING_CEILINGS.apiBudgetPer5Min).toBe(1_200);
    expect(mentoringNumbers({ MENTORING_API_BUDGET_PER_5MIN: '3500' }).apiBudgetPer5Min).toBe(1_200);
    expect(mentoringNumbers({ MENTORING_API_BUDGET_PER_5MIN: '1200' }).apiBudgetPer5Min).toBe(1_200);
    expect(mentoringNumbers({ MENTORING_PROVISION_BATCH: '99999' }).provisionBatch).toBe(MENTORING_CEILINGS.provisionBatch);
    expect(mentoringNumbers({ MENTORING_DAILY_CAP: '1e9' }).dailyCap).toBe(MENTORING_CEILINGS.dailyCap);
    for (const garbage of ['0', '-5', 'abc', '1.5', '', '  ']) {
      expect(mentoringNumbers({ MENTORING_PROVISION_BATCH: garbage, MENTORING_API_BUDGET_PER_5MIN: garbage, MENTORING_DAILY_CAP: garbage }), garbage)
        .toEqual({ provisionBatch: 200, apiBudgetPer5Min: 900, dailyCap: 200 });
    }
  });
});
