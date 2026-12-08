import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: { rpc: mocks.rpc } }));

import {
  financeRangeToDates,
  getAdsRevenueSummary,
  getAdsRevenueTimeseries,
} from './financeClient';

beforeEach(() => mocks.rpc.mockReset());

describe('financeRangeToDates', () => {
  it('maps month range to the first day of the current month', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
    const { from, to } = financeRangeToDates('month');
    expect(to).toBeUndefined();
    expect(from?.getFullYear()).toBe(2026);
    expect(from?.getMonth()).toBe(2);
    expect(from?.getDate()).toBe(1);
    vi.useRealTimers();
  });

  it('maps week range to Monday at local midnight', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-11T15:00:00Z')); // Wednesday
    const { from } = financeRangeToDates('week');
    expect(from?.getDay()).toBe(1);
    expect(from?.getHours()).toBe(0);
    vi.useRealTimers();
  });
});

describe('getAdsRevenueSummary', () => {
  it('calls fin_ads_revenue_summary with ISO bounds from the range', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-10T10:00:00Z'));
    const { from } = financeRangeToDates('today');
    mocks.rpc.mockResolvedValue({
      data: {
        spend_count: 3,
        spend_usd: 12.5,
        daily_usd: 4,
        weekly_usd: 8,
        monthly_usd: 10,
        total_usd: 100,
        account_count: 2,
        campaign_count: 1,
      },
      error: null,
    });
    const result = await getAdsRevenueSummary(from);
    expect(mocks.rpc).toHaveBeenCalledWith('fin_ads_revenue_summary', {
      p_from: from?.toISOString() ?? null,
      p_to: null,
    });
    expect(result.spend_usd).toBe(12.5);
    expect(result.campaign_count).toBe(1);
    vi.useRealTimers();
  });
});

describe('getAdsRevenueTimeseries', () => {
  it('passes bucket and bounds to fin_ads_revenue_timeseries', async () => {
    const from = new Date('2026-01-01T00:00:00.000Z');
    const to = new Date('2026-01-31T23:59:59.000Z');
    mocks.rpc.mockResolvedValue({
      data: [{ bucket: '2026-01-02T00:00:00Z', spend_usd: 5, spend_count: 2 }],
      error: null,
    });
    const rows = await getAdsRevenueTimeseries(from, to, 'day');
    expect(mocks.rpc).toHaveBeenCalledWith('fin_ads_revenue_timeseries', {
      p_from: from.toISOString(),
      p_to: to.toISOString(),
      p_bucket: 'day',
    });
    expect(rows).toEqual([{ bucket: '2026-01-02T00:00:00Z', spend_usd: 5, spend_count: 2 }]);
  });
});