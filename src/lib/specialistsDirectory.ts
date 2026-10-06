import { supabase } from './supabase';
import { isMissingRpc } from './rpcFallback';

/**
 * /specialists — the directory's data.
 *
 * Two things this replaces:
 *   - it downloaded EVERY review on the platform on every visit, to average them in the
 *     browser (its cost grew with the whole platform, at flat traffic);
 *   - a specialist with no reviews was shown a rating of 4.8, and one with no address was
 *     placed in "Portugal". Neither existed. On a platform whose readers act on what they
 *     see, a specialist with no reviews shows no rating, and one with no address shows none.
 *
 * Only the columns a card draws are read. `select('*')` also carried each specialist's
 * e-mail, phone, bio and moderation fields into every visitor's browser.
 */

export const SPECIALIST_COLUMNS = 'id, business_name, categories, category, logo_url, address, is_verified, public_id';

export interface Specialist {
  id: string;
  name: string;
  categories: string[];
  avatar: string;
  /** The specialist's own address, or '' — never a default country. */
  location: string;
  /** The average of their reviews, to one decimal, or null when they have none. */
  rating: number | null;
  reviews: number;
  isVerified: boolean;
  public_id?: string;
}

export interface ReviewSummary {
  rating: number;
  reviews: number;
}

interface SpecialistRow {
  id: string;
  business_name: string | null;
  categories: string[] | null;
  category: string | null;
  logo_url: string | null;
  address: string | null;
  is_verified: boolean | null;
  public_id: string | null;
}

/** One card's data from a business_profiles row and its review summary (if it has reviews). */
export function toSpecialist(row: SpecialistRow, summary: ReviewSummary | undefined): Specialist {
  return {
    id: row.id,
    name: row.business_name ?? '',
    categories: row.categories ?? (row.category ? [row.category] : []),
    avatar: row.logo_url ?? '',
    location: (row.address ?? '').trim(),
    rating: summary && summary.reviews > 0 ? summary.rating : null,
    reviews: summary?.reviews ?? 0,
    isVerified: !!row.is_verified,
    public_id: row.public_id ?? undefined,
  };
}

/** The fallback's arithmetic, the same as the SQL function's: average to one decimal, and count. */
export function summarizeReviews(rows: ReadonlyArray<{ business_id: string; rating: number }>): Map<string, ReviewSummary> {
  const totals = new Map<string, { sum: number; count: number }>();
  for (const row of rows) {
    const total = totals.get(row.business_id) ?? { sum: 0, count: 0 };
    total.sum += Number(row.rating) || 0;
    total.count += 1;
    totals.set(row.business_id, total);
  }
  const summaries = new Map<string, ReviewSummary>();
  totals.forEach(({ sum, count }, businessId) => {
    summaries.set(businessId, { rating: Math.round((sum / count) * 10) / 10, reviews: count });
  });
  return summaries;
}

/**
 * The review summaries of the listed specialists: one RPC (specialist_review_summaries), or —
 * until it is deployed — the listed specialists' reviews, averaged here.
 */
export async function fetchReviewSummaries(businessIds: readonly string[]): Promise<Map<string, ReviewSummary>> {
  if (businessIds.length === 0) return new Map();
  const { data, error } = await supabase.rpc('specialist_review_summaries', { p_business_ids: [...businessIds] });
  if (!error) {
    const summaries = new Map<string, ReviewSummary>();
    for (const row of data ?? []) summaries.set(row.business_id, { rating: Number(row.rating), reviews: Number(row.reviews) });
    return summaries;
  }
  if (!isMissingRpc(error)) throw error;
  const { data: rows, error: readError } = await supabase
    .from('reviews')
    .select('business_id, rating')
    .in('business_id', [...businessIds]);
  if (readError) throw readError;
  return summarizeReviews((rows ?? []) as Array<{ business_id: string; rating: number }>);
}

/** The directory: every active specialist, with their rating where they have one. */
export async function fetchSpecialistsDirectory(): Promise<Specialist[]> {
  const { data, error } = await supabase
    .from('business_profiles')
    .select(SPECIALIST_COLUMNS)
    .eq('status', 'active')
    .order('business_name', { ascending: true });
  if (error) throw error;
  const rows = (data ?? []) as SpecialistRow[];
  const summaries = await fetchReviewSummaries(rows.map((row) => row.id));
  return rows.map((row) => toSpecialist(row, summaries.get(row.id)));
}
