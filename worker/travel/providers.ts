/**
 * Travel and relocation providers — the contract every real integration implements, and the
 * registry of the ones configured.
 *
 * A conversation does not start an Apify run. Public facts are written into the weekly base
 * by the cron. A flight or hotel price is not that base. Insurance stays unconnected.
 * Accommodation published on HIMMIH is a separate tool. Card data never passes through this Worker.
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
  /** Apify account token. The weekly base uses it. A conversation does not. */
  APIFY_TOKEN?: string;
}

/** No live provider is registered. A search stays pending and invents no price. */
export function configuredTravelProviders(_env: TravelEnv): TravelProvider[] {
  return [];
}

export const TRAVEL_PENDING_MESSAGE =
  "A pesquisa de voos, estadias e seguros ainda não está ligada a nenhum fornecedor. Quando houver um acordo com um fornecedor, os resultados aparecem aqui — nada é inventado entretanto.";
