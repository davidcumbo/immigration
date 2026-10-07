import { supabase } from './supabase';

/**
 * /accommodations — the directory's data, a page at a time (hooks/useDirectoryList.ts), and one
 * listing for its own page.
 *
 * The list reads what a card draws; the listing's page reads what the page draws. Neither reads
 * the owner's contact e-mail or phone: no screen shows them (they are written by the listing
 * form only). Only ACTIVE listings are in the directory — the search index holds only those too.
 */
const CARD_COLUMNS = 'id, owner_id, created_at, title, price, currency, location_country, location_city, property_type, rooms, bathrooms, images';
const OWNER = 'profiles:owner_id(full_name, avatar_url)';
export const ACCOMMODATION_CARD_COLUMNS = `${CARD_COLUMNS}, ${OWNER}`;
export const ACCOMMODATION_PAGE_COLUMNS = `${CARD_COLUMNS}, description, amenities, expenses_included, rental_contract, security_deposit, status, ${OWNER}`;

/** The property types the filter offers (`all` is no filter). */
export const PROPERTY_TYPES = ['apartment', 'house', 'studio', 'shared_room'] as const;

export interface Accommodation {
  id: string;
  created_at: string;
  owner_id: string;
  title: string;
  description?: string;
  price: number;
  currency: string;
  location_country: string;
  location_city: string;
  property_type: string;
  rooms: number;
  bathrooms: number;
  images: string[];
  amenities?: string[];
  expenses_included?: boolean;
  rental_contract?: boolean;
  security_deposit?: number;
  // Free-text column in the DB; consumers compare against known values.
  status?: string;
  profiles?: {
    full_name: string;
    avatar_url: string;
  };
}

export function matchesType(accommodation: Pick<Accommodation, 'property_type'>, type: string): boolean {
  return type === 'all' || accommodation.property_type === type;
}

export async function fetchAccommodationsPage(range: { from: number; to: number }, type: string): Promise<Accommodation[]> {
  let query = supabase.from('accommodations').select(ACCOMMODATION_CARD_COLUMNS).eq('status', 'active');
  if ((PROPERTY_TYPES as readonly string[]).includes(type)) query = query.eq('property_type', type);
  const { data, error } = await query
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(range.from, range.to);
  if (error) throw error;
  return (data ?? []) as unknown as Accommodation[];
}

export async function fetchAccommodationsByIds(ids: string[]): Promise<Accommodation[]> {
  const { data, error } = await supabase
    .from('accommodations')
    .select(ACCOMMODATION_CARD_COLUMNS)
    .eq('status', 'active')
    .in('id', ids);
  if (error) throw error;
  return (data ?? []) as unknown as Accommodation[];
}

/** One listing for its page — whether or not it is on the directory page that was loaded. */
export async function fetchAccommodation(id: string): Promise<Accommodation | null> {
  const { data, error } = await supabase
    .from('accommodations')
    .select(ACCOMMODATION_PAGE_COLUMNS)
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return (data ?? null) as unknown as Accommodation | null;
}
