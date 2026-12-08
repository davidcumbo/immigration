import { describe, expect, it, vi } from 'vitest';
import { adsRevenueForStaff, parseAdsRevenueQuery } from './financeAdsRevenue';

describe('parseAdsRevenueQuery', () => {
  it('requires series bounds and a known bucket', () => {
    const url = new URL('https://example.test/api/admin/finance/ads-revenue?bucket=day');
    expect(parseAdsRevenueQuery(url)).toEqual({ error: 'series_from and series_to are required.' });
  });

  it('accepts null from/to with series window', () => {
    const url = new URL(
      'https://example.test/api/admin/finance/ads-revenue?series_from=2026-01-01T00:00:00.000Z&series_to=2026-01-31T00:00:00.000Z&bucket=week',
    );
    expect(parseAdsRevenueQuery(url)).toEqual({
      from: null,
      to: null,
      seriesFrom: '2026-01-01T00:00:00.000Z',
      seriesTo: '2026-01-31T00:00:00.000Z',
      bucket: 'week',
    });
  });
});

describe('adsRevenueForStaff', () => {
  it('returns summary and timeseries when both RPCs succeed', async () => {
    const userRpc = vi.fn(async (fn: string) => {
      if (fn === 'fin_ads_revenue_summary') {
        return { ok: true, status: 200, data: { spend_usd: 10, total_usd: 100 } };
      }
      return { ok: true, status: 200, data: [{ bucket: '2026-01-02T00:00:00Z', spend_usd: 5, spend_count: 1 }] };
    });
    const outcome = await adsRevenueForStaff(
      {
        from: null,
        to: null,
        seriesFrom: '2026-01-01T00:00:00.000Z',
        seriesTo: '2026-01-31T00:00:00.000Z',
        bucket: 'day',
      },
      userRpc,
    );
    expect(outcome.status).toBe(200);
    expect(outcome.body).toEqual({
      data: {
        summary: { spend_usd: 10, total_usd: 100 },
        timeseries: [{ bucket: '2026-01-02T00:00:00Z', spend_usd: 5, spend_count: 1 }],
      },
    });
  });

  it('surfaces fin_can_view refusal from the summary RPC', async () => {
    const userRpc = vi.fn(async () => ({
      ok: false,
      status: 400,
      data: { message: 'Financial staff only' },
    }));
    const outcome = await adsRevenueForStaff(
      {
        from: null,
        to: null,
        seriesFrom: '2026-01-01T00:00:00.000Z',
        seriesTo: '2026-01-31T00:00:00.000Z',
        bucket: 'day',
      },
      userRpc,
    );
    expect(outcome.status).toBe(403);
    expect(outcome.body).toEqual({ error: 'Financial staff only' });
  });
});
