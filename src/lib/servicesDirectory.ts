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
export const SERVICE_COLUMNS = 'id, business_id, title, name, price, currency, duration, created_at, business_profiles!inner (id, business_name, name, is_verified, logo_url, categories, category, address)';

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
  /** The specialist's categories and address, for the filters ('' / [] when it has none). */
  businessCategories: string[];
  businessLocation: string;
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
  business_profiles: { id: string; business_name: string | null; name: string | null; is_verified: boolean | null; logo_url: string | null; categories?: string[] | null; category?: string | null; address?: string | null } | null;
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
      businessCategories: business?.categories ?? (business?.category ? [business.category] : []),
      businessLocation: (business?.address ?? '').trim(),
      rating: summary && summary.reviews > 0 ? summary.rating : null,
      reviews: summary?.reviews ?? 0,
    };
  });
}

/** The filters of /services (owner, 2026-10-17: "com filtros completos"). */
export type ServiceSort = 'newest' | 'price_asc' | 'price_desc';
export const SERVICE_SORTS: readonly ServiceSort[] = ['newest', 'price_asc', 'price_desc'];
export interface ServiceFilters {
  sort: ServiceSort;
  /** A specialist category, an address, a currency as stored — or null for any. */
  category: string | null;
  location: string | null;
  currency: string | null;
  maxPrice: number | null;
  /** Minutes; `duration` is free text in the table, so this one is applied to what was read. */
  maxDuration: number | null;
  verifiedOnly: boolean;
  /** The specialist's average; reviews live elsewhere, so this one too is applied to what was read. */
  minRating: number | null;
}
export const DEFAULT_SERVICE_FILTERS: ServiceFilters = {
  sort: 'newest', category: null, location: null, currency: null, maxPrice: null, maxDuration: null, verifiedOnly: false, minRating: null,
};

/** The minutes a duration says ("60", "60 min", "1h30"), or null when it says none. */
export function durationMinutes(duration: string | null): number | null {
  if (!duration) return null;
  const hours = /(\d+)\s*h(?:\s*(\d+))?/i.exec(duration);
  if (hours) return Number(hours[1]) * 60 + (hours[2] ? Number(hours[2]) : 0);
  const minutes = /\d+/.exec(duration);
  return minutes ? Number(minutes[0]) : null;
}

/** Every filter, on one service — what a search found, and what the database could not apply. */
export function matchesServiceFilters(service: ServiceListing, filters: ServiceFilters): boolean {
  if (filters.category && !service.businessCategories.includes(filters.category)) return false;
  if (filters.location && service.businessLocation !== filters.location) return false;
  if (filters.currency && service.currency !== filters.currency) return false;
  if (filters.maxPrice !== null && (service.price === null || service.price > filters.maxPrice)) return false;
  if (filters.verifiedOnly && !service.businessVerified) return false;
  if (filters.maxDuration !== null) {
    const minutes = durationMinutes(service.duration);
    if (minutes === null || minutes > filters.maxDuration) return false;
  }
  if (filters.minRating !== null && (service.rating === null || service.rating < filters.minRating)) return false;
  return true;
}

/** One page of the directory under `filters`: newest first (a service without a date last), or by price. */
export async function fetchServicesPage(range: { from: number; to: number }, filters: ServiceFilters = DEFAULT_SERVICE_FILTERS): Promise<ServiceListing[]> {
  let query = supabase
    .from('services')
    .select(SERVICE_COLUMNS)
    .eq('status', 'active');
  if (filters.category) query = query.contains('business_profiles.categories', [filters.category]);
  if (filters.location) query = query.eq('business_profiles.address', filters.location);
  if (filters.currency) query = query.eq('currency', filters.currency);
  if (filters.maxPrice !== null) query = query.lte('price', filters.maxPrice);
  if (filters.verifiedOnly) query = query.eq('business_profiles.is_verified', true);
  const ordered = filters.sort === 'newest'
    ? query.order('created_at', { ascending: false, nullsFirst: false })
    : query.order('price', { ascending: filters.sort === 'price_asc', nullsFirst: false });
  const { data, error } = await ordered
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
