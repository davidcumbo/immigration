/** Solo traveler prefs for relationship mode (`dating_profiles.looking_for`). */

export type SoloLookingFor = 'dating' | 'friendship' | 'both' | 'solo_travel';
export type SoloInterestedIn = 'masculino' | 'feminino' | '';

/** Solo traveler must name at least this many visit countries. */
export const SOLO_TRAVEL_MIN_COUNTRIES = 10;

export function toLookingFor(value?: string | null): SoloLookingFor {
  return value === 'dating' || value === 'friendship' || value === 'solo_travel' ? value : 'both';
}

export function toInterestedIn(value?: string | null): SoloInterestedIn {
  return value === 'masculino' || value === 'feminino' ? value : '';
}

export function normalizeCountryCodes(codes: string[] | null | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of codes || []) {
    const code = String(raw || '').trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(code) || seen.has(code)) continue;
    seen.add(code);
    out.push(code);
  }
  return out;
}

/** Whether solo-travel prefs are complete enough to persist. */
export function soloTravelPrefsReady(settings: {
  looking_for: SoloLookingFor;
  countries_to_visit: string[];
  interested_in: SoloInterestedIn;
}): boolean {
  if (settings.looking_for !== 'solo_travel') return true;
  return Boolean(settings.interested_in)
    && normalizeCountryCodes(settings.countries_to_visit).length >= SOLO_TRAVEL_MIN_COUNTRIES;
}
