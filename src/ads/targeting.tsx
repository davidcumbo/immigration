import { contextLabel, countryName, languageName } from './format';
import { t } from './i18n/runtime';
import type { Targeting } from './types';

/** Targeting dimensions, as stable codes. */
export type TargetingKey = 'destinations' | 'viewerLocation' | 'languages' | 'contexts' | 'engagedPages';
const ORDER: readonly TargetingKey[] = ['destinations', 'viewerLocation', 'languages', 'contexts', 'engagedPages'];

/**
 * Each dimension's display value, or null when it is unrestricted — keyed by a stable CODE, never
 * by its label. Callers used to index the result of `targetingParts` by the English label
 * (`parts['Viewer location']`), which silently turns into `undefined` the moment that label is
 * translated; this is what they read now.
 *
 * Context names prefer the translated label for their code and fall back to the label the
 * database holds (`ad_context_categories.label`), so a category added in the database before a
 * release still reads as words rather than as a raw code.
 */
export function targetingValues(targeting: Targeting | null | undefined, contextLabels: Record<string, string> = {}): Record<TargetingKey, string | null> {
  const list = (values: string[] | undefined, name: (v: string) => string) => (values?.length ? values.map(name).join(', ') : null);
  return {
    destinations: list(targeting?.destination_countries, countryName),
    viewerLocation: list(targeting?.current_countries, countryName),
    languages: list(targeting?.languages, languageName),
    contexts: list(targeting?.contexts, (code) => contextLabel(code, contextLabels[code])),
    engagedPages: targeting?.engaged_page_ids?.length
      ? t('targeting.engagedPagesOn', { count: targeting.engaged_page_ids.length })
      : null,
  };
}

/** Readable [label, value] pairs, in the reader's language; an unrestricted dimension reads "Any". */
export function targetingParts(targeting: Targeting | null | undefined, contextLabels: Record<string, string> = {}): Array<[string, string]> {
  const values = targetingValues(targeting, contextLabels);
  return ORDER.map((key) => [t(`targeting.${key}`), values[key] ?? t('common.any')]);
}

/** One line for a table cell: only the dimensions that are actually restricted. */
export function targetingSentence(targeting: Targeting | null | undefined, contextLabels: Record<string, string> = {}): string {
  const values = targetingValues(targeting, contextLabels);
  // Structural, not `value !== 'Any'` as this used to be: comparing against an English word stops
  // filtering anything once "Any" is translated, and every row would list "Qualquer" for each field.
  const set = ORDER.filter((key) => values[key] !== null).map((key) => t('targeting.pair', { label: t(`targeting.${key}`), value: values[key] ?? '' }));
  return set.length ? set.join(' · ') : t('targeting.everyone');
}
