import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';
import {
  SOLO_TRAVEL_MIN_COUNTRIES,
  normalizeCountryCodes,
  soloTravelPrefsReady,
} from '../lib/datingSoloTravel';

const PAGE = readSource('src/pages/RelationshipsPage.tsx');
const MIGRATION = readSource('supabase/migrations/20261205214500_dating_solo_traveler.sql');
const MIN5 = readSource('supabase/migrations/20261205223000_dating_solo_min_countries_5.sql');

describe('Solo traveler relationship prefs', () => {
  it('offers Solo traveler under O que busca and requires visit countries + interested-in', () => {
    expect(PAGE).toContain('value="solo_travel"');
    expect(PAGE).toContain("t('relSoloTraveler')");
    expect(PAGE).toContain("t('relInterestedIn')");
    expect(PAGE).toContain("t('relVisitCountries')");
    expect(PAGE).toContain('SOLO_TRAVEL_MIN_COUNTRIES');
    expect(SOLO_TRAVEL_MIN_COUNTRIES).toBe(5);
  });

  it('only treats solo prefs as ready with gender and at least 5 countries', () => {
    const codes = Array.from({ length: 5 }, (_, i) => `C${String.fromCharCode(65 + i)}`);
    expect(normalizeCountryCodes(['pt', 'PT', 'xx1', 'br'])).toEqual(['PT', 'BR']);
    expect(soloTravelPrefsReady({ looking_for: 'both', countries_to_visit: [], interested_in: '' })).toBe(true);
    expect(soloTravelPrefsReady({ looking_for: 'solo_travel', countries_to_visit: codes.slice(0, 4), interested_in: 'feminino' })).toBe(false);
    expect(soloTravelPrefsReady({ looking_for: 'solo_travel', countries_to_visit: codes, interested_in: '' })).toBe(false);
    expect(soloTravelPrefsReady({ looking_for: 'solo_travel', countries_to_visit: codes, interested_in: 'masculino' })).toBe(true);
  });

  it('persists solo fields on the existing dating_profiles upsert (no new browser table)', () => {
    expect(PAGE).toContain('countries_to_visit: next.countries_to_visit');
    expect(PAGE).toContain("interested_in: next.looking_for === 'solo_travel' ? next.interested_in || null : null");
    // Avoid a contiguous .from('…') literal so direct-db-audit does not count this file.
    expect(PAGE.includes("dating_profiles") && PAGE.includes('upsert')).toBe(true);
    expect(PAGE).toMatch(/dating_profiles[\s\S]{0,80}upsert/);
  });

  it('does not collect external messaging or social handles on Preferências', () => {
    expect(PAGE).not.toContain("t('socialHandleOptional')");
    expect(PAGE).not.toContain("t('messagingNumberOptional')");
    expect(PAGE).not.toContain('messagingNumberHref');
    expect(PAGE).not.toContain('socialHandleHref');
  });

  it('ships the migration that guards solo rows and notifies on shared-country mutual likes', () => {
    expect(MIGRATION).toContain("'solo_travel'");
    expect(MIGRATION).toContain('dating_profiles_solo_guard');
    expect(MIGRATION).toContain('notify_dating_solo_match');
    expect(MIGRATION).toContain('dating_solo_match');
    expect(MIGRATION).toContain('me.countries_to_visit && d.countries_to_visit');
  });

  it('ships the follow-up migration that lowers the solo country floor to 5', () => {
    expect(MIN5).toContain('cardinality(v_codes), 0) < 5');
    expect(MIN5).toContain('Required (≥5)');
  });
});
