/**
 * Staff Financeiro → ads prepaid delivery revenue (ad_ledger_entries SPEND).
 * Browser must not add supabase.rpc calls (direct-db ceiling); the Worker calls
 * fin_ads_revenue_* as the signed-in staff member so fin_can_view() still applies.
 */

import type { RpcResult } from './supabaseRpc';

export type UserRpc = (fn: string, args: Record<string, unknown>) => Promise<RpcResult>;

export interface AdsRevenueQuery {
  from: string | null;
  to: string | null;
  seriesFrom: string;
  seriesTo: string;
  bucket: 'hour' | 'day' | 'week' | 'month';
}

function parseBucket(raw: string | null): AdsRevenueQuery['bucket'] | null {
  if (raw === 'hour' || raw === 'day' || raw === 'week' || raw === 'month') return raw;
  return null;
}

/** Parse query string; returns null when bounds/bucket are malformed. */
export function parseAdsRevenueQuery(url: URL): AdsRevenueQuery | { error: string } {
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  const seriesFrom = url.searchParams.get('series_from');
  const seriesTo = url.searchParams.get('series_to');
  const bucket = parseBucket(url.searchParams.get('bucket') ?? 'day');
  if (!bucket) return { error: 'Invalid bucket.' };
  if (!seriesFrom || !seriesTo) return { error: 'series_from and series_to are required.' };
  const fromMs = seriesFrom ? Date.parse(seriesFrom) : NaN;
  const toMs = seriesTo ? Date.parse(seriesTo) : NaN;
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) return { error: 'Invalid series bounds.' };
  if (from && !Number.isFinite(Date.parse(from))) return { error: 'Invalid from.' };
  if (to && !Number.isFinite(Date.parse(to))) return { error: 'Invalid to.' };
  return {
    from,
    to,
    seriesFrom,
    seriesTo,
    bucket,
  };
}

export async function adsRevenueForStaff(
  query: AdsRevenueQuery,
  userRpc: UserRpc,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const [summary, timeseries] = await Promise.all([
    userRpc('fin_ads_revenue_summary', { p_from: query.from, p_to: query.to }),
    userRpc('fin_ads_revenue_timeseries', {
      p_from: query.seriesFrom,
      p_to: query.seriesTo,
      p_bucket: query.bucket,
    }),
  ]);

  if (!summary.ok) {
    const message = typeof summary.data?.message === 'string'
      ? summary.data.message
      : typeof summary.data?.error === 'string'
        ? summary.data.error
        : 'Financial staff only';
    return { status: summary.status === 401 || summary.status === 403 ? summary.status : 403, body: { error: message } };
  }
  if (!timeseries.ok) {
    const message = typeof timeseries.data?.message === 'string'
      ? timeseries.data.message
      : 'Unavailable';
    return { status: timeseries.status >= 400 && timeseries.status < 600 ? timeseries.status : 502, body: { error: message } };
  }

  return {
    status: 200,
    body: {
      data: {
        summary: summary.data,
        timeseries: Array.isArray(timeseries.data) ? timeseries.data : [],
      },
    },
  };
}
