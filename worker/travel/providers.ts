/**
 * Travel and relocation providers — the contract every real integration implements, and the
 * registry of the ones configured.
 *
 * STATUS (2026-10-22): NO PROVIDER IS CONTRACTED OR CREDENTIALED. The platform has no flight,
 * hotel or insurance API agreement, so `configuredTravelProviders()` answers an empty list and
 * every search says so to the member ("pending"). Nothing here, and nothing calling it, invents
 * an itinerary, a price or a booking. Accommodation listings published on HIMMIH are real and
 * are searched by the `search_accommodation` tool, which does not go through this file.
 *
 * TO ADD A PROVIDER: implement TravelProvider in its own module under worker/travel/, read its
 * credential from a Wrangler secret declared in TravelEnv, register it in
 * configuredTravelProviders() behind `env.<SECRET>` being set, and cover it with a route-level
 * test. Card data never passes through this Worker: a provider's own hosted checkout (or a
 * PCI-scoped processor such as Stripe) takes payment; we store only its reference.
 */

export type TravelKind = "flight" | "lodging" | "insurance" | "ground";

export interface TravelSearchQuery {
  kind: TravelKind;
  origin?: string | null;
  destination: string;
  departOn?: string | null;
  returnOn?: string | null;
  travellers?: number | null;
  currency?: string | null;
}

export interface TravelOption {
  provider: string;
  kind: TravelKind;
  title: string;
  /** Total price as the provider quoted it; absent when the provider quotes later. */
  price?: { amount: number; currency: string } | null;
  /** The provider's own page for this option (always https, opened by the page through safeUrl). */
  url?: string | null;
  details?: Record<string, string | number | boolean | null>;
}

export interface TravelBookingStatus {
  provider: string;
  reference: string;
  status: "pending" | "confirmed" | "cancelled" | "unknown";
  details?: Record<string, string | number | boolean | null>;
}

export interface TravelProvider {
  id: string;
  name: string;
  kinds: readonly TravelKind[];
  search(query: TravelSearchQuery): Promise<TravelOption[]>;
  bookingStatus(reference: string): Promise<TravelBookingStatus | null>;
}

/** The secrets a provider would read. Declared so the Worker's Env can carry them; all optional. */
export interface TravelEnv {
  /** Reserved for the first flight provider's credential (Wrangler secret), when one is contracted. */
  TRAVEL_FLIGHTS_API_KEY?: string;
  /** Reserved for the first lodging provider's credential, when one is contracted. */
  TRAVEL_LODGING_API_KEY?: string;
  /** Reserved for the first travel-insurance provider's credential, when one is contracted. */
  TRAVEL_INSURANCE_API_KEY?: string;
}

/**
 * The providers that can answer a search right now. Empty until a provider module exists AND its
 * credential is set — a credential without an implementation, or the reverse, registers nothing.
 */
export function configuredTravelProviders(_env: TravelEnv): TravelProvider[] {
  return [];
}

export const TRAVEL_PENDING_MESSAGE =
  "A pesquisa de voos, estadias e seguros ainda não está ligada a nenhum fornecedor. Quando houver um acordo com um fornecedor, os resultados aparecem aqui — nada é inventado entretanto.";
