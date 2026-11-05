import { parsePublicSpecialistProfile, type PublicSpecialistProfile } from './specialistWire';
import { platformUrl } from './platform';

/**
 * Client-side access to the five public SEO detail endpoints (specialist, blog article, job,
 * accommodation, event).
 *
 * Every fetcher here behaves identically for a signed-in and a signed-out caller — no
 * Authorization header is ever sent, because the Worker route accepts none and the response is
 * shared at the edge and in Redis for every visitor. Call it regardless of session state; do
 * not branch on `user` before calling it. What DOES still depend on session is everything these
 * pages layer on top (ownership checks, saved/registration state, messaging) — none of that
 * lives here.
 *
 * Returns `null` for both "the id/slug does not exist" and "it exists but is not public"
 * (draft, suspended, deactivated). The Worker deliberately serves the same 404 for both, so a
 * page cannot use this helper to distinguish hidden content from absent content — render a
 * standard "not found" for `null` either way.
 */

async function fetchPublicEntity<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(platformUrl(path));
    if (response.status === 404) return null;
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

/**
 * A specialist's public profile (public_specialist_profile, migration 20261023102000): the
 * person, and the professional extension of their profile — one profile per person, so the
 * identity is the profile's and the page adds only its professional facts (lib/specialistWire.ts).
 * Email and phone stay out, as on the public surface before. The id may be the profile's or a
 * legacy page's; only a listed page of an active owner answers.
 *
 * `v=2` names the envelope's shape in the address: the edge caches these answers by URL, so the
 * old page row an earlier Worker cached under the bare address can never answer this request.
 * Any other body still reads as "no public profile" — a profile that cannot be drawn is never
 * drawn from guesswork, and the caller shows what it shows for an unknown id.
 */
export async function fetchPublicSpecialistProfile(id: string): Promise<PublicSpecialistProfile | null> {
  const body = await fetchPublicEntity<unknown>(`/api/public/specialist?id=${encodeURIComponent(id)}&v=2`);
  if (body === null) return null;
  try {
    return parsePublicSpecialistProfile(body);
  } catch {
    return null;
  }
}

export interface PublicBlogPost {
  id: string;
  title: string;
  slug: string;
  content: string;
  summary: string | null;
  cover_image: string | null;
  category: string | null;
  author_name: string | null;
  read_time: number | null;
  urgency: string | null;
  created_at: string | null;
}

export function fetchPublicBlogPost(slug: string): Promise<PublicBlogPost | null> {
  return fetchPublicEntity(`/api/public/blog?slug=${encodeURIComponent(slug)}`);
}

export interface PublicJob {
  id: string;
  title: string;
  location: string | null;
  country: string | null;
  description: string | null;
  created_at: string | null;
  author: { full_name: string | null; avatar_url: string | null } | null;
}

export function fetchPublicJob(id: string): Promise<PublicJob | null> {
  return fetchPublicEntity(`/api/public/job?id=${encodeURIComponent(id)}`);
}

export interface PublicAccommodation {
  id: string;
  title: string;
  description: string | null;
  price: number | null;
  security_deposit: number | null;
  currency: string | null;
  location_country: string | null;
  location_city: string | null;
  property_type: string | null;
  rooms: number | null;
  bathrooms: number | null;
  amenities: string[] | null;
  expenses_included: boolean | null;
  rental_contract: boolean | null;
  images: string[] | null;
  created_at: string | null;
}

export function fetchPublicAccommodation(id: string): Promise<PublicAccommodation | null> {
  return fetchPublicEntity(`/api/public/accommodation?id=${encodeURIComponent(id)}`);
}

export interface PublicEvent {
  id: string;
  title: string;
  category: string | null;
  description: string | null;
  country_id: string | null;
  country_name: string | null;
  city: string | null;
  venue_name: string | null;
  address: string | null;
  event_date: string | null;
  start_time: string | null;
  end_time: string | null;
  timezone: string | null;
  max_participants: number | null;
  participant_count: number | null;
  contributions_enabled: boolean | null;
  contribution_currency: string | null;
  contribution_minimum: number | null;
  created_at: string | null;
  organizer: { full_name: string | null } | null;
}

export function fetchPublicEvent(id: string): Promise<PublicEvent | null> {
  return fetchPublicEntity(`/api/public/event?id=${encodeURIComponent(id)}`);
}
