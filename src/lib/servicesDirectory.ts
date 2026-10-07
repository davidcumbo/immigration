import { supabase } from './supabase';
import { fetchReviewSummaries } from './specialistsDirectory';

/**
 * /services — the directory's data, a page at a time (hooks/useDirectoryList.ts).
 *
 * Only ACTIVE services of a page the reader may see (the inner join drops a service whose
 * business is not visible), and only the columns a card draws. The search index holds active
 * services only, so browsing and searching answer from the same set; a business's own pending
 * service is in its dashboard, not in the public directory.
 *
 * Two things the card used to invent:
 *   - a rating of "5.0" on every service: it read a `rating` the query never selected. The
 *     business's real average now, or no rating when it has no reviews;
 *   - "Profissional verificado" on every service. Shown now only for a verified business.
 */
export const SERVICE_COLUMNS = 'id, business_id, title, name, price, currency, duration, created_at, business_profiles!inner (id, business_name, name, is_verified, logo_url)';

export interface ServiceListing {
  id: string;
  businessId: string;
  title: string;
  price: number | null;
  currency: string | null;
  duration: string | null;
  businessName: string;
  businessLogo: string | null;
  businessVerified: boolean;
  /** The business's reviews: their average to one decimal, or null when it has none. */
  rating: number | null;
  reviews: number;
}

interface ServiceRow {
  id: string;
  business_id: string;
  title: string | null;
  name: string | null;
  price: number | null;
  currency: string | null;
  duration: string | null;
  business_profiles: { id: string; business_name: string | null; name: string | null; is_verified: boolean | null; logo_url: string | null } | null;
}

async function toListings(rows: ServiceRow[]): Promise<ServiceListing[]> {
  const summaries = await fetchReviewSummaries([...new Set(rows.map((row) => row.business_id))]);
  return rows.map((row) => {
    const summary = summaries.get(row.business_id);
    const business = row.business_profiles;
    return {
      id: row.id,
      businessId: row.business_id,
      title: (row.title ?? '').trim() || (row.name ?? ''),
      price: row.price,
      currency: row.currency,
      duration: row.duration,
      businessName: business?.business_name ?? business?.name ?? '',
      businessLogo: business?.logo_url ?? null,
      businessVerified: Boolean(business?.is_verified),
      rating: summary && summary.reviews > 0 ? summary.rating : null,
      reviews: summary?.reviews ?? 0,
    };
  });
}

/** One page of the directory: newest first, a service without a date last. */
export async function fetchServicesPage(range: { from: number; to: number }): Promise<ServiceListing[]> {
  const { data, error } = await supabase
    .from('services')
    .select(SERVICE_COLUMNS)
    .eq('status', 'active')
    .order('created_at', { ascending: false, nullsFirst: false })
    .order('id', { ascending: false })
    .range(range.from, range.to);
  if (error) throw error;
  return toListings((data ?? []) as unknown as ServiceRow[]);
}

/** The services a search ranked, read in full (the directory restores the search's order). */
export async function fetchServicesByIds(ids: string[]): Promise<ServiceListing[]> {
  const { data, error } = await supabase
    .from('services')
    .select(SERVICE_COLUMNS)
    .eq('status', 'active')
    .in('id', ids);
  if (error) throw error;
  return toListings((data ?? []) as unknown as ServiceRow[]);
}
