/**
 * A feed card's place, whole: "Porto, Portugal", "Portugal" or "Porto" — never a leading or
 * trailing comma when the city or the country is missing, and never cut short (the owner,
 * 2026-10-30: "a localização deve aparecer completa").
 */
export function feedLocation(row: { city?: string | null; country_name?: string | null }): string {
  return [row.city, row.country_name].map((part) => part?.trim()).filter(Boolean).join(', ');
}
