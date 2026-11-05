/**
 * "Report this ad" — the DSA's notice-and-action channel for advertising (art. 16).
 *
 * Goes through the Worker (POST /api/social/ad-report), which takes the reporter from the verified
 * token, rate-limits, cleans the text and files it with the service key. The report lands in a
 * staff-only table: the advertiser is never told who reported them.
 */

import { supabase } from '../supabase';
import { platformUrl } from '../platform';

export const AD_REPORT_REASONS = ['MISLEADING', 'SCAM', 'INAPPROPRIATE', 'ILLEGAL', 'IRRELEVANT', 'OTHER'] as const;
export type AdReportReason = (typeof AD_REPORT_REASONS)[number];

/** Same ceiling as the route and the database (`ad_unit_reports.details`). */
export const AD_REPORT_DETAILS_MAX = 500;

export type AdReportOutcome = 'sent' | 'limit' | 'unavailable' | 'tooLong' | 'failed';

/** Characters as a person counts them (an emoji is one), the way the server counts them. */
export function reportDetailsLength(details: string): number {
  return Array.from(details).length;
}

export async function reportAdUnit(unitId: string, reason: AdReportReason, details: string): Promise<AdReportOutcome> {
  if (reportDetailsLength(details) > AD_REPORT_DETAILS_MAX) return 'tooLong';
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return 'failed';
    const response = await fetch(platformUrl('/api/social/ad-report'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ unitId, reason, details: details.trim() || null }),
    });
    if (response.ok) return 'sent';
    const body = (await response.json().catch(() => null)) as { code?: string } | null;
    if (response.status === 404) return 'unavailable';
    // The database's 20-a-day cap (REPORT_LIMIT) and the Worker's hourly limiter read the same way.
    if (response.status === 429) return 'limit';
    if (body?.code === 'DETAILS_TOO_LONG') return 'tooLong';
    return 'failed';
  } catch {
    return 'failed';
  }
}
