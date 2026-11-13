/** Flight and lodging snapshots from Apify. A row is a quote, not a booking. */

import { SourceUnavailable, runApifyActor } from "./apify";
import type { TravelOption, TravelProvider, TravelSearchQuery } from "./providers";

function iata(value: string | null | undefined): string | null {
  const code = (value ?? "").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : null;
}

function httpsUrl(value: unknown): string | null {
  return typeof value === "string" && value.startsWith("https://") ? value.slice(0, 300) : null;
}

function quotedPrice(row: Record<string, unknown>): TravelOption["price"] {
  const raw = row.price ?? row.amount ?? row.total;
  const amount = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isFinite(amount)) return null;
  const currency = typeof row.currency === "string" ? row.currency.slice(0, 5).toUpperCase() : "EUR";
  return { amount, currency };
}

function titleOf(row: Record<string, unknown>, fallback: string): string {
  const text = row.title ?? row.name ?? row.airline ?? row.hotel;
  return typeof text === "string" && text.trim() ? text.trim().slice(0, 120) : fallback;
}

export function googleFlightsProvider(token: string): TravelProvider {
  return {
    id: "apify-google-flights",
    name: "Google Flights",
    kinds: ["flight"],
    async search(query: TravelSearchQuery): Promise<TravelOption[]> {
      const origin = iata(query.origin);
      const destination = iata(query.destination);
      if (!origin || !destination || !query.departOn) throw new SourceUnavailable("needs_airport_code");
      const run = await runApifyActor(token, "lergassy/google-flights-scraper", {
        origin,
        destination,
        departureDate: query.departOn,
        returnDate: query.returnOn ?? undefined,
        adults: query.travellers ?? 1,
        currency: "EUR",
        maxResults: 5,
        calendarDays: 0,
        resolveBookingOptions: false,
        kayakWhenGoogleEmpty: false,
        fillMissingPricesFromKayak: false,
        includeRunSummary: false,
        includePriceInsights: false,
      });
      if (!run.ok) throw new SourceUnavailable(run.reason);
      return run.items.slice(0, 5).map((row) => ({
        provider: "Google Flights",
        kind: "flight" as const,
        title: titleOf(row, `${origin}–${destination}`),
        price: quotedPrice(row),
        url: httpsUrl(row.url ?? row.link),
        details: { snapshot: true, booked: false },
      }));
    },
    async bookingStatus() {
      return null;
    },
  };
}

export function bookingLodgingProvider(token: string): TravelProvider {
  return {
    id: "apify-booking",
    name: "Booking.com",
    kinds: ["lodging"],
    async search(query: TravelSearchQuery): Promise<TravelOption[]> {
      const destination = query.destination.trim();
      if (destination.length < 2) return [];
      const run = await runApifyActor(token, "voyager/booking-scraper", {
        search: destination,
        maxItems: 5,
        currency: "EUR",
        language: "pt-pt",
        checkIn: query.departOn ?? undefined,
        checkOut: query.returnOn ?? undefined,
        adults: query.travellers ?? 1,
        extractAdditionalHotelData: false,
      });
      if (!run.ok) throw new SourceUnavailable(run.reason);
      return run.items.slice(0, 5).map((row) => ({
        provider: "Booking.com",
        kind: "lodging" as const,
        title: titleOf(row, destination),
        price: quotedPrice(row),
        url: httpsUrl(row.url),
        details: { snapshot: true, booked: false },
      }));
    },
    async bookingStatus() {
      return null;
    },
  };
}
