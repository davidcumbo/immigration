import { afterEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('./supabase', () => ({ supabase: { rpc } }));

import en from './i18n/locales/en';
import { STAFF_REFUSAL_KEYS, resolveReport, reviewActivation, setBusinessStatus } from './staffActions';

afterEach(() => rpc.mockReset());

describe('staff decisions', () => {
  it('call one server function each, never a table', async () => {
    rpc.mockResolvedValue({ data: { ok: true }, error: null });
    expect(await resolveReport('r1', 'ban')).toEqual({ ok: true });
    expect(await reviewActivation('q1', 'approve')).toEqual({ ok: true });
    expect(await setBusinessStatus('b1', 'deactivate', 'Spam', 2)).toEqual({ ok: true });
    expect(rpc.mock.calls).toEqual([
      ['staff_resolve_report', { p_report_id: 'r1', p_action: 'ban' }],
      ['staff_review_activation', { p_request_id: 'q1', p_action: 'approve' }],
      ['staff_set_business_status', { p_business_id: 'b1', p_action: 'deactivate', p_reason: 'Spam', p_months: 2 }],
    ]);
  });

  it.each([
    ['42501', 'not_allowed'],
    ['55000', 'already_decided'],
    ['P0002', 'not_found'],
    ['22023', 'invalid'],
    ['XX000', 'failed'],
    [undefined, 'failed'],
  ])('turn the database code %s into the refusal %s, which every locale can say', async (code, refusal) => {
    rpc.mockResolvedValue({ data: null, error: { code, message: 'refused' } });
    expect(await resolveReport('r1', 'dismiss')).toEqual({ ok: false, refusal });
    expect(en[STAFF_REFUSAL_KEYS[refusal as keyof typeof STAFF_REFUSAL_KEYS]]).toBeTruthy();
  });
});
