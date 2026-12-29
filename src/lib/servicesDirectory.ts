import { supabase } from './supabase';
import { fetchReviewSummaries } from './specialistsDirectory';
import { parseServicePublic, type ServicePublic } from './serviceCatalog';
import { isWireRecord, wireShapeError, type WireRecord } from './schedulingWire';

/**
 * /services — the directory's data, a page at a time (hooks/useDirectoryList.ts).
 *
 * Only LISTED services reach the page: active, not paused, not archived, of a business that is
 * listed (active and not deactivated for the time being). That is the rule the database applies
 * (service_is_listed and business_is_listed), so the directory, its search and the booking screen
 * agree. And only services that can be booked now: the computed field takes_bookings is the booking's
 * own rule (a specialist who has not set a time zone and weekly hours yet is hidden until they do —
 * the owner, 2026-10-17: "Escondidos até configurar"; migration 20261017150000). Two things the card used to invent are gone: a "5.0" rating on every service (now the
 * business's real average, or none), and "Profissional verificado" on every service (now shown only
 * for a verified business).
 */
export const SERVICE_COLUMNS = [
  'id',
  'business_id',
  'title',
  'description',
  'includes',
  'requirements',
  'excludes',
  'session_minutes',
  'turnaround_value',
  'turnaround_unit',
  'price',
  'currency',
  'confirmation',
  'video_mode',
  'status',
  'paused',
  'created_at',
  'business_profiles!inner (id, owner_id, business_name, name, is_verified, logo_url, status, deactivated_until, categories, category, address)',
].join(', ');

/** A directory row: a service as the booking screen reads it, plus the business it belongs to. Its bookable is null (E27). */
export interface ServiceListing extends ServicePublic {
  businessId: string;
  /** The person the business belongs to: the profile a card opens (one profile per person). */
  businessOwnerId: string;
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

/**
 * The listing rule, written once for both reads. The embedded filters are the business's; the time
 * test matches business_is_listed. A business nobody owns has no profile for its card to open, so
 * its services are not listed either.
 */
function listedServices() {
  return supabase
    .from('services')
    .select(SERVICE_COLUMNS)
    .eq('status', 'active')
    .eq('paused', false)
    .is('archived_at', null)
    // A computed field (a function of the row), so not in the generated column types.
    .filter('takes_bookings', 'eq', true)
    .eq('business_profiles.status', 'active')
    .not('business_profiles.owner_id', 'is', null)
    .or(`deactivated_until.is.null,deactivated_until.lt.${new Date().toISOString()}`, { referencedTable: 'business_profiles' });
}

/** The business a row belongs to, as the embedded join returns it. A row without it is a contract bug. */
function businessOf(row: WireRecord): WireRecord {
  if (!isWireRecord(row.business_profiles)) throw wireShapeError('servicesDirectory', 'business_profiles');
  return row.business_profiles;
}

/** The business's owner. The read asked for one, so a business without it is a contract bug. */
function ownerOf(business: WireRecord): string {
  if (typeof business.owner_id !== 'string') throw wireShapeError('servicesDirectory', 'owner_id');
  return business.owner_id;
}

function categoriesOf(business: WireRecord): string[] {
  if (Array.isArray(business.categories)) return business.categories.filter((value): value is string => typeof value === 'string');
  return typeof business.category === 'string' && business.category !== '' ? [business.category] : [];
}

async function toListings(rows: unknown[]): Promise<ServiceListing[]> {
  const listed = rows.map((row) => {
    if (!isWireRecord(row) || typeof row.business_id !== 'string') throw wireShapeError('servicesDirectory', 'business_id');
    return { service: parseServicePublic(row), businessId: row.business_id, business: businessOf(row) };
  });
  const summaries = await fetchReviewSummaries([...new Set(listed.map((entry) => entry.businessId))]);
  return listed.map(({ service, businessId, business }) => {
    const summary = summaries.get(businessId);
    const name = typeof business.business_name === 'string' && business.business_name !== '' ? business.business_name : business.name;
    return {
      ...service,
      businessId,
      businessOwnerId: ownerOf(business),
      businessName: typeof name === 'string' ? name : '',
      businessLogo: typeof business.logo_url === 'string' ? business.logo_url : null,
      businessVerified: business.is_verified === true,
      businessCategories: categoriesOf(business),
      businessLocation: typeof business.address === 'string' ? business.address.trim() : '',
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
  /** The longest session, in minutes. */
  maxDuration: number | null;
  verifiedOnly: boolean;
  /** The specialist's average; reviews live elsewhere, so this one is applied to what was read. */
  minRating: number | null;
}
export const DEFAULT_SERVICE_FILTERS: ServiceFilters = {
  sort: 'newest', category: null, location: null, currency: null, maxPrice: null, maxDuration: null, verifiedOnly: false, minRating: null,
};

/** Every filter, on one service — what a search found, and what the database could not apply. */
export function matchesServiceFilters(service: ServiceListing, filters: ServiceFilters): boolean {
  if (filters.category && !service.businessCategories.includes(filters.category)) return false;
  if (filters.location && service.businessLocation !== filters.location) return false;
  if (filters.currency && service.currency !== filters.currency) return false;
  if (filters.maxPrice !== null && service.price > filters.maxPrice) return false;
  if (filters.verifiedOnly && !service.businessVerified) return false;
  if (filters.maxDuration !== null && service.sessionMinutes > filters.maxDuration) return false;
  if (filters.minRating !== null && (service.rating === null || service.rating < filters.minRating)) return false;
  return true;
}

/** One page of the directory under `filters`: newest first (a service without a date last), or by price. */
export async function fetchServicesPage(range: { from: number; to: number }, filters: ServiceFilters = DEFAULT_SERVICE_FILTERS): Promise<ServiceListing[]> {
  let query = listedServices();
  if (filters.category) query = query.contains('business_profiles.categories', [filters.category]);
  if (filters.location) query = query.eq('business_profiles.address', filters.location);
  if (filters.currency) query = query.eq('currency', filters.currency);
  if (filters.maxPrice !== null) query = query.lte('price', filters.maxPrice);
  if (filters.maxDuration !== null) query = query.lte('session_minutes', filters.maxDuration);
  if (filters.verifiedOnly) query = query.eq('business_profiles.is_verified', true);
  const ordered = filters.sort === 'newest'
    ? query.order('created_at', { ascending: false, nullsFirst: false })
    : query.order('price', { ascending: filters.sort === 'price_asc', nullsFirst: false });
  const { data, error } = await ordered
    .order('id', { ascending: false })
    .range(range.from, range.to);
  if (error) throw error;
  return toListings(data ?? []);
}

/** The services a search ranked, read in full (the directory restores the search's order). */
export async function fetchServicesByIds(ids: string[]): Promise<ServiceListing[]> {
  const { data, error } = await listedServices().in('id', ids);
  if (error) throw error;
  return toListings(data ?? []);
}
