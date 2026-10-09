import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import en from './i18n/locales/en';
import es from './i18n/locales/es';
import fr from './i18n/locales/fr';
import pt from './i18n/locales/pt';
import { PROFILE_INTEREST_KEYS } from './profileInterests';

/**
 * The profile's interests are travel and migration only (owner, 2026-10-09), and each one has to
 * mean something twice: a label in every language the member can read, and a translation into the
 * content graph — or ticking it would recommend nothing (the very defect 20260905220350 fixed).
 */

/** Every interest key the engine's map has ever been given, across all migrations. */
function mappedInterestKeys(): { topics: Set<string>; goals: Set<string> } {
  const dir = path.join(process.cwd(), 'supabase', 'migrations');
  const topics = new Set<string>();
  const goals = new Set<string>();
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.sql'))) {
    const source = fs.readFileSync(path.join(dir, file), 'utf8');
    if (!source.includes('profile_interest_map')) continue;
    // 'interestvisas', jsonb_build_array(...)  → a topics entry;  'interestvisas', 'understand_visa' → a goal.
    for (const match of source.matchAll(/'(interest[a-z]+)',\s*jsonb_build_array\(/g)) topics.add(match[1]);
    for (const match of source.matchAll(/'(interest[a-z]+)',\s*'([a-z_]+)'/g)) goals.add(match[1]);
  }
  return { topics, goals };
}

describe('profile interests', () => {
  it('are the travel and migration list, with no retired key', () => {
    expect(PROFILE_INTEREST_KEYS).toHaveLength(10);
    for (const retired of ['interestTechnology', 'interestOther', 'interestInvestment', 'interestEntrepreneurship']) {
      expect(PROFILE_INTEREST_KEYS as readonly string[]).not.toContain(retired);
    }
  });

  it('have a label in every language', () => {
    for (const [language, dictionary] of Object.entries({ pt, en, es, fr })) {
      for (const key of PROFILE_INTEREST_KEYS) {
        expect(dictionary[key]?.trim(), `${language}: ${key}`).toBeTruthy();
      }
    }
  });

  it('each translate into the content graph: topics and an intent', () => {
    const { topics, goals } = mappedInterestKeys();
    for (const key of PROFILE_INTEREST_KEYS) {
      // The engine looks keys up through paths_normalize_text, i.e. lower-cased.
      const mapKey = key.toLowerCase();
      expect(topics.has(mapKey), `${key} has topics`).toBe(true);
      expect(goals.has(mapKey), `${key} has an intent`).toBe(true);
    }
  });

  it('are what the editor offers', () => {
    const page = fs.readFileSync(path.join(process.cwd(), 'src/pages/ProfileEditPage.tsx'), 'utf8');
    expect(page).toContain('PROFILE_INTEREST_KEYS');
    expect(page).not.toMatch(/'interest(Technology|Other|Investment|Entrepreneurship)'/);
  });
});
