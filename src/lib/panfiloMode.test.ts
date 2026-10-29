import { describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));

import { panfiloModeErrorKey, panfiloModePayload, parsePanfiloMode } from './panfiloMode';

const WIRE = {
  enabled: true,
  accepts_consultations: true,
  accepts_document_reviews: false,
  weekly_capacity: 5,
  paused_through: null,
  today: '2026-10-29',
  updated_at: null,
  readiness: 'ready',
  verified: false,
  requests_open: false,
  limits: { weekly_capacity_min: 1, weekly_capacity_max: 20, pause_max_days: 90 },
};

describe('Modo PANFILO.ai: what the server answers', () => {
  it('reads the state as the server sends it', () => {
    expect(parsePanfiloMode(WIRE)).toEqual({
      enabled: true,
      acceptsConsultations: true,
      acceptsDocumentReviews: false,
      weeklyCapacity: 5,
      pausedThrough: null,
      today: '2026-10-29',
      updatedAt: null,
      readiness: 'ready',
      verified: false,
      requestsOpen: false,
      limits: { weeklyCapacityMin: 1, weeklyCapacityMax: 20, pauseMaxDays: 90 },
    });
    expect(parsePanfiloMode({ ...WIRE, paused_through: '2026-11-20', readiness: 'paused', updated_at: '2026-10-29T10:00:00+00:00' }))
      .toMatchObject({ pausedThrough: '2026-11-20', readiness: 'paused', updatedAt: '2026-10-29T10:00:00+00:00' });
  });

  it('refuses a shape the contract does not promise: an error, never half a state on screen', () => {
    for (const broken of [
      null,
      [],
      { ...WIRE, enabled: 'true' },
      { ...WIRE, requests_open: undefined },
      { ...WIRE, weekly_capacity: 5.5 },
      { ...WIRE, paused_through: '20/11/2026' },
      { ...WIRE, today: '29/10/2026' },
      { ...WIRE, today: null },
      { ...WIRE, updated_at: 'yesterday' },
      { ...WIRE, readiness: 'maybe' },
      { ...WIRE, limits: { weekly_capacity_min: 1, weekly_capacity_max: 20 } },
    ]) {
      expect(() => parsePanfiloMode(broken), JSON.stringify(broken)).toThrow(/parsePanfiloMode: unexpected/);
    }
  });
});

describe('Modo PANFILO.ai: what a change sends', () => {
  it('sends only the settings it changes, under the server\'s own names', () => {
    expect(panfiloModePayload({ enabled: false })).toEqual({ enabled: false });
    expect(panfiloModePayload({ weeklyCapacity: 7, pausedThrough: null })).toEqual({ weekly_capacity: 7, paused_through: null });
    expect(panfiloModePayload({ acceptsConsultations: true, acceptsDocumentReviews: false, pausedThrough: '2026-11-20' }))
      .toEqual({ accepts_consultations: true, accepts_document_reviews: false, paused_through: '2026-11-20' });
    expect(panfiloModePayload({})).toEqual({});
  });
});

describe('Modo PANFILO.ai: what a refusal says', () => {
  const refusal = (hint: string, code = '422') => ({ code, hint, details: null, message: 'x' });

  it('reads the gates every scheduling RPC shares the same way', () => {
    expect(panfiloModeErrorKey({ code: '53400', message: 'Too many requests.' })).toBe('schedulingRateLimited');
    expect(panfiloModeErrorKey(refusal('compliance_pending', '423'))).toBe('schedulingErrorCompliance');
    expect(panfiloModeErrorKey(refusal('account_blocked', '403'))).toBe('schedulingErrorAccountBlocked');
    expect(panfiloModeErrorKey(refusal('auth_required', '401'))).toBe('schedulingErrorAuth');
  });

  it('says what this switch refused, and never the server\'s own text', () => {
    expect(panfiloModeErrorKey(refusal('panfilo_format_required'))).toBe('panfiloFormatRequired');
    expect(panfiloModeErrorKey(refusal('panfilo_pause_invalid'))).toBe('panfiloPauseInvalid');
    expect(panfiloModeErrorKey(refusal('panfilo_settings_invalid'))).toBe('panfiloErrorInvalid');
    expect(panfiloModeErrorKey(refusal('business_required', '404'))).toBe('serviceErrorBusinessRequired');
    expect(panfiloModeErrorKey(new Error('network down'))).toBe('panfiloErrorGeneric');
    expect(panfiloModeErrorKey(refusal('something_new'))).toBe('panfiloErrorGeneric');
  });
});
