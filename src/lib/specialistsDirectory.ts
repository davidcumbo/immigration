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
 *
 * One profile per person (owner, 2026-10-22): a card opens the owner's profile, /profile/<owner>,
 * never a page of its own — so a page nobody owns has nowhere to go and is not listed.
 */

export const SPECIALIST_COLUMNS = 'id, owner_id, business_name, categories, category, logo_url, address, is_verified, public_id';

export interface Specialist {
  id: string;
  /** The person the page belongs to: the profile a card opens. */
  ownerId: string;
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
  owner_id: string | null;
  business_name: string | null;
  categories: string[] | null;
  category: string | null;
  logo_url: string | null;
  address: string | null;
  is_verified: boolean | null;
  public_id: string | null;
}

type OwnedSpecialistRow = SpecialistRow & { owner_id: string };

/** The reads ask for pages with an owner; this is the type's word for it, so no card is ever built without one. */
function hasOwner(row: SpecialistRow): row is OwnedSpecialistRow {
  return typeof row.owner_id === 'string';
}

/** One card's data from a business_profiles row and its review summary (if it has reviews). */
export function toSpecialist(row: OwnedSpecialistRow, summary: ReviewSummary | undefined): Specialist {
  return {
    id: row.id,
    ownerId: row.owner_id,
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

/** The average of the ratings given, to one decimal, as SQL's round(avg(rating), 1): a missing rating is skipped, and none at all is null. */
export function roundedAverage(ratings: ReadonlyArray<number | null>): number | null {
  const given = ratings.filter((rating): rating is number => typeof rating === 'number' && Number.isFinite(rating));
  if (given.length === 0) return null;
  return Math.round((given.reduce((sum, rating) => sum + rating, 0) / given.length) * 10) / 10;
}

/** The fallback's arithmetic, the same as the SQL function's: the rounded average, and count. */
export function summarizeReviews(rows: ReadonlyArray<{ business_id: string; rating: number | null }>): Map<string, ReviewSummary> {
  const ratings = new Map<string, Array<number | null>>();
  for (const row of rows) ratings.set(row.business_id, [...(ratings.get(row.business_id) ?? []), row.rating]);
  const summaries = new Map<string, ReviewSummary>();
  ratings.forEach((given, businessId) => {
    summaries.set(businessId, { rating: roundedAverage(given), reviews: given.length });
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

export interface SpecialistFilters {
  /** A category key (`lawyer`, ...): in the specialist's categories, or their legacy single one. */
  category: string | null;
  /** The specialist's address, as listed. */
  location: string | null;
}

async function withRatings(rows: SpecialistRow[]): Promise<Specialist[]> {
  const owned = rows.filter(hasOwner);
  const summaries = await fetchReviewSummaries(owned.map((row) => row.id));
  return owned.map((row) => toSpecialist(row, summaries.get(row.id)));
}

/**
 * One page of the directory (hooks/useDirectoryList.ts): active specialists with an owner,
 * alphabetical, the category and location chosen applied by the database, each with their rating.
 */
export async function fetchSpecialistsPage(range: { from: number; to: number }, filters: SpecialistFilters): Promise<Specialist[]> {
  let query = supabase.from('business_profiles').select(SPECIALIST_COLUMNS).eq('status', 'active').not('owner_id', 'is', null);
  if (filters.category) query = query.or(`categories.cs.{"${filters.category}"},category.eq."${filters.category}"`);
  if (filters.location) query = query.eq('address', filters.location);
  const { data, error } = await query
    .order('business_name', { ascending: true })
    .order('id', { ascending: true })
    .range(range.from, range.to);
  if (error) throw error;
  return withRatings((data ?? []) as SpecialistRow[]);
}

/** The specialists a search ranked, read in full (the directory restores the search's order). */
export async function fetchSpecialistsByIds(ids: string[]): Promise<Specialist[]> {
  const { data, error } = await supabase
    .from('business_profiles')
    .select(SPECIALIST_COLUMNS)
    .eq('status', 'active')
    .not('owner_id', 'is', null)
    .in('id', ids);
  if (error) throw error;
  return withRatings((data ?? []) as SpecialistRow[]);
}
