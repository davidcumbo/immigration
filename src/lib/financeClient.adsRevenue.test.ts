import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  freshAccessToken: vi.fn(),
  fetch: vi.fn(),
  platformUrl: vi.fn((path: string) => `https://api.test${path}`),
}));

vi.mock('./freshAccessToken', () => ({
  freshAccessToken: mocks.freshAccessToken,
}));

vi.mock('./platform', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./platform')>();
  return { ...actual, platformUrl: mocks.platformUrl };
});

vi.mock('./supabase', () => ({
  supabase: { from: vi.fn(), rpc: vi.fn(), auth: { getSession: vi.fn() } },
}));

import { financeRangeToDates, getAdsRevenueDashboard } from './financeClient';

beforeEach(() => {
  mocks.freshAccessToken.mockReset();
  mocks.fetch.mockReset();
  mocks.platformUrl.mockClear();
  vi.stubGlobal('fetch', mocks.fetch);
});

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

describe('getAdsRevenueDashboard', () => {
  it('loads summary and timeseries through the Worker ads-revenue route', async () => {
    mocks.freshAccessToken.mockResolvedValue('tok');
    mocks.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        data: {
          summary: {
            spend_count: 3,
            spend_usd: 12.5,
            daily_usd: 4,
            weekly_usd: 8,
            monthly_usd: 10,
            total_usd: 100,
            account_count: 2,
            campaign_count: 1,
          },
          timeseries: [{ bucket: '2026-01-02T00:00:00Z', spend_usd: 5, spend_count: 2 }],
        },
      }),
    });

    const from = new Date('2026-01-01T00:00:00.000Z');
    const seriesTo = new Date('2026-01-31T23:59:59.000Z');
    const result = await getAdsRevenueDashboard(from, undefined, from, seriesTo, 'day');

    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = mocks.fetch.mock.calls[0];
    expect(String(url)).toContain('/api/admin/finance/ads-revenue?');
    expect(String(url)).toContain('series_from=2026-01-01T00%3A00%3A00.000Z');
    expect(String(url)).toContain('bucket=day');
    expect(init).toMatchObject({
      method: 'GET',
      headers: { Authorization: 'Bearer tok' },
    });
    expect(result.summary.spend_usd).toBe(12.5);
    expect(result.summary.campaign_count).toBe(1);
    expect(result.timeseries).toEqual([{ bucket: '2026-01-02T00:00:00Z', spend_usd: 5, spend_count: 2 }]);
  });
});
