/**
 * Search ads — the one sponsored result at the top of Search's results (HIMMIH Ads delivery v2,
 * placement SEARCH), shown only when an ad answers the search (ads/searchPlan.ts).
 *
 * The country-name table it needs is downloaded the first time a search can actually carry an ad
 * (signed in, a search typed, an ad on the Search placement) — never with the page itself.
 */

import { useEffect, useMemo, useState } from 'react';
import { useAuth } from './AuthContext';
import { releaseUnseenSlots } from './ads/delivery';
import { useAdInventory } from './ads/inventory';
import { useAdViewer } from './ads/viewer';
import { chooseSearchAd, searchSurfaceKey, type CountriesInText } from './ads/searchPlan';
import type { AdSlotChoice } from './ads/types';

let countriesInTextLoaded: CountriesInText | null = null;
let countriesInTextLoading: Promise<CountriesInText> | null = null;

function loadCountriesInText(): Promise<CountriesInText> {
  countriesInTextLoading ??= import('./ads/geoNames')
    .then((geo) => (countriesInTextLoaded = geo.countriesInText))
    .catch((error) => {
      countriesInTextLoading = null; // a failed chunk load is retried by the next search
      throw error;
    });
  return countriesInTextLoading;
}

function useCountriesInText(enabled: boolean): CountriesInText | null {
  const [loaded, setLoaded] = useState<CountriesInText | null>(() => countriesInTextLoaded);
  useEffect(() => {
    if (!enabled || loaded) return;
    let alive = true;
    loadCountriesInText()
      .then((fn) => { if (alive) setLoaded(() => fn); })
      .catch(() => { /* no table, no Search ad — the results are unaffected */ });
    return () => { alive = false; };
  }, [enabled, loaded]);
  return loaded;
}

/**
 * The sponsored result for `query`, or null. `enabled` is the page's say: results are on screen,
 * unfiltered — never while loading, on an error, on an empty search or inside a category tab.
 */
export function useSearchAd(options: { enabled: boolean; query: string }): AdSlotChoice | null {
  const { enabled, query } = options;
  const { session } = useAuth();
  const active = enabled && !!session && query.trim().length > 0;
  const { inventory } = useAdInventory(active);
  const viewer = useAdViewer(active);
  const servesSearch = !!inventory?.units.some((unit) => unit.placements.includes('SEARCH'));
  const countriesInText = useCountriesInText(active && servesSearch);
  const surfaceKey = searchSurfaceKey(query);
  // A new search, or leaving Search, lets go of the last search's ad if it was never seen.
  useEffect(() => (active ? () => releaseUnseenSlots(surfaceKey) : undefined), [active, surfaceKey]);

  return useMemo(
    () => (active && countriesInText
      ? chooseSearchAd({ inventory, viewer, query, now: Date.now(), countriesInText })
      : null),
    [active, countriesInText, inventory, viewer, query],
  );
}
