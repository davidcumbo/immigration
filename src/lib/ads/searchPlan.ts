/**
 * The sponsored result on Search (HIMMIH Ads delivery v2, placement SEARCH) — pure: no React, no
 * network, so the rules are tested directly (searchPlan.test.ts).
 *
 * At most one, at the top of the results, and only when an ad ANSWERS the search. The ad set's
 * targeting still has to hold for the reader, exactly as everywhere else; on top of it the search
 * has to be about what the ad is about, by at least one of:
 *   - a context: the search is about studying abroad, and the ad set targets that context or the
 *     ad's own copy is about it;
 *   - a country: the search names Portugal, and the ad set is aimed at people going to Portugal or
 *     the ad's copy names it — across the four app languages ("Spain" finds "Espanha");
 *   - its words: at least half of the search's meaningful words are in the ad's headline, text or
 *     advertiser name ("escola internacional" finds Escola Internacional de Lisboa).
 * A search for a person, or for anything no ad is about, gets no ad. What the reader searched never
 * widens who an ad reaches, and never leaves the browser: the delivery events carry the matched
 * context at most, as on every other surface.
 */

import { detectAdContexts, normalizeContextText } from './contexts';
import { chooseAdForSlot, deliverySession } from './delivery';
import { readAdDayCounts, readHiddenAds } from './readerState';
import type { AdInventory, AdMatchReason, AdSlotChoice, AdUnit, AdViewer } from './types';

/** geoNames.countriesInText, passed in: the country table is downloaded only when a search can carry an ad. */
export type CountriesInText = (text: string) => string[];

export interface SearchQuery {
  /** The search, normalized — this surface's identity in the delivery session. */
  key: string;
  contexts: string[];
  countries: string[];
  /** Its meaningful words (four letters or more, no stop words, plurals folded). */
  words: string[];
}

const MAX_QUERY = 200;
const MAX_WORDS = 8;
const MIN_WORD = 4;
/** The share of a search's meaningful words an ad's copy must contain to answer it. */
export const SEARCH_WORD_COVERAGE = 0.5;

/** Words of four letters or more that carry no topic — pt · en · es · fr, already normalized. */
const STOP_WORDS: ReadonlySet<string> = new Set([
  'para', 'como', 'mais', 'menos', 'sobre', 'entre', 'onde', 'quando', 'qual', 'quais', 'quem', 'porque',
  'pelo', 'pela', 'pelos', 'pelas', 'esta', 'este', 'estes', 'estas', 'esse', 'essa', 'esses', 'essas',
  'isso', 'isto', 'aqui', 'muito', 'muita', 'muitos', 'muitas', 'todo', 'toda', 'todos', 'todas', 'tudo',
  'numa', 'numas', 'nuns', 'dele', 'dela', 'deles', 'delas', 'minha', 'minhas', 'meus', 'teus', 'tuas',
  'seus', 'suas', 'nosso', 'nossa', 'nossos', 'nossas', 'voce', 'voces', 'depois', 'antes', 'ainda',
  'tambem', 'apenas', 'sempre', 'nunca', 'cada', 'outro', 'outra', 'outros', 'outras', 'mesmo', 'mesma',
  'qualquer', 'algum', 'alguma', 'alguns', 'algumas', 'agora', 'hoje', 'perto', 'desde', 'fazer', 'tenho',
  'with', 'from', 'that', 'this', 'what', 'where', 'when', 'which', 'about', 'your', 'have', 'does',
  'into', 'than', 'then', 'them', 'they', 'their', 'there', 'here', 'will', 'would', 'could', 'should',
  'some', 'more', 'most', 'very', 'much', 'many', 'also', 'just', 'only', 'over', 'under', 'after',
  'before', 'near', 'best',
  'donde', 'cuando', 'hasta', 'estos', 'pero', 'cual', 'cuales', 'quien', 'mucho', 'mucha', 'muchos',
  'muchas', 'solo', 'ahora', 'alli', 'usted', 'ustedes',
  'pour', 'avec', 'dans', 'sans', 'sous', 'comment', 'quoi', 'cette', 'votre', 'vous', 'nous', 'leur',
  'leurs', 'plus', 'moins', 'tres', 'tout', 'toute', 'tous', 'toutes', 'aussi', 'depuis', 'avant',
  'apres', 'chez', 'comme', 'quel', 'quelle', 'quels', 'quelles', 'donc', 'alors', 'etre', 'avoir', 'faire',
]);

/** A plural folded back, crudely but symmetrically on both sides: "vistos" → "visto", "études" → "etude". */
function fold(word: string): string {
  return word.length >= 5 && word.endsWith('s') ? word.slice(0, -1) : word;
}

/** The meaningful words of a text, in order, each once. */
export function searchWords(text: string): string[] {
  const words: string[] = [];
  for (const word of normalizeContextText(text).trim().split(' ')) {
    if (word.length < MIN_WORD || STOP_WORDS.has(word)) continue;
    const folded = fold(word);
    if (!words.includes(folded)) words.push(folded);
  }
  return words;
}

/** The delivery-session surface of one search: a new search is a new surface, with its own slot. */
export function searchSurfaceKey(query: string): string {
  return `SEARCH:${normalizeContextText(query.slice(0, MAX_QUERY)).trim()}`;
}

export function readSearchQuery(
  query: string,
  allowedContexts: ReadonlySet<string> | undefined,
  countriesInText: CountriesInText,
): SearchQuery | null {
  const text = query.slice(0, MAX_QUERY);
  const key = normalizeContextText(text).trim();
  if (!key) return null;
  return {
    key,
    contexts: detectAdContexts(text, allowedContexts),
    countries: countriesInText(text),
    words: searchWords(text).slice(0, MAX_WORDS),
  };
}

/**
 * The reasons `unit` answers `search` with — the targeting reasons it already matched, with the
 * search in place of "context"/"broad" — or null when it does not answer the search.
 */
export function searchRelevance(
  unit: AdUnit,
  reasons: AdMatchReason[],
  search: SearchQuery,
  countriesInText: CountriesInText,
): AdMatchReason[] | null {
  const copy = `${unit.headline} ${unit.body ?? ''} ${unit.advertiser.name}`;

  // Targeting already checked that a targeted context is one the search is about.
  let context: string | undefined;
  for (const reason of reasons) if (reason.kind === 'context') context = reason.context;
  if (!context && search.contexts.length > 0) {
    context = detectAdContexts(copy).find((code) => search.contexts.includes(code));
  }

  let country: string | undefined;
  if (search.countries.length > 0) {
    const named = countriesInText(copy);
    country = search.countries.find((code) => unit.targeting.destinations.includes(code) || named.includes(code));
  }

  let words = false;
  if (search.words.length > 0) {
    const copyWords = new Set(searchWords(copy));
    const hits = search.words.filter((word) => copyWords.has(word)).length;
    words = hits / search.words.length >= SEARCH_WORD_COVERAGE;
  }

  if (!context && !country && !words) return null;
  const answer: AdMatchReason = { kind: 'search', ...(context ? { context } : {}), ...(country ? { country } : {}) };
  return [...reasons.filter((reason) => reason.kind !== 'context' && reason.kind !== 'broad'), answer];
}

/** The sponsored result for `query`, or null — no ad answers it, or a cap says not now. */
export function chooseSearchAd(input: {
  inventory: AdInventory | null;
  viewer: AdViewer | null;
  query: string;
  now: number;
  countriesInText: CountriesInText;
}): AdSlotChoice | null {
  const { inventory, viewer, query, now, countriesInText } = input;
  if (!inventory || !viewer) return null;
  if (!inventory.units.some((unit) => unit.placements.includes('SEARCH'))) return null;
  const allowed = inventory.config.contexts.length > 0 ? new Set(inventory.config.contexts.map((c) => c.code)) : undefined;
  const search = readSearchQuery(query, allowed, countriesInText);
  if (!search) return null;
  return chooseAdForSlot(deliverySession(viewer.userId, now), {
    inventory,
    viewer,
    placement: 'SEARCH',
    surfaceKey: searchSurfaceKey(query),
    slotIndex: 0,
    surface: { contexts: search.contexts },
    hidden: readHiddenAds(viewer.userId),
    counts: readAdDayCounts(viewer.userId, now),
    now,
    relevance: (unit, reasons) => searchRelevance(unit, reasons, search, countriesInText),
  });
}
