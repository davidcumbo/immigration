import { countryName, languageName } from './format';
import type { Targeting } from './types';

/** Readable one-line summaries of an ad set's (allowlisted, contextual) targeting. */
export function targetingParts(t: Targeting | null | undefined, contextLabels: Record<string, string> = {}): Array<[string, string]> {
  const list = (values: string[] | undefined, name: (v: string) => string) => (values?.length ? values.map(name).join(', ') : 'Any');
  return [
    ['Destinations', list(t?.destination_countries, countryName)],
    ['Viewer location', list(t?.current_countries, countryName)],
    ['Languages', list(t?.languages, languageName)],
    ['Contexts', list(t?.contexts, (c) => contextLabels[c] ?? c)],
  ];
}

export function targetingSentence(t: Targeting | null | undefined, contextLabels: Record<string, string> = {}): string {
  const parts = targetingParts(t, contextLabels).filter(([, v]) => v !== 'Any');
  return parts.length ? parts.map(([k, v]) => `${k}: ${v}`).join(' · ') : 'Everyone, contextual';
}
