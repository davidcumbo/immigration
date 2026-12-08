/**
 * Platform-seeded destination groups are stored as "Emigrantes Décisivos {país}" in Portuguese.
 * Draw them through i18n + a localized country name when the category or name matches.
 *
 * Social `t()` takes only a key — placeholders are replaced here with `{country}`.
 */

import { localizedCountryName } from './localizedPlaceName';

const PREFIX_RE = /^Emigrantes Décisivos\s+(.+)$/i;

export function isDecisiveEmigrantsGroup(
  groupName: string,
  category?: string | null,
): boolean {
  if (category === 'emigrantes_decisivos') return true;
  return PREFIX_RE.test(String(groupName ?? '').trim());
}

export function decisiveEmigrantsGroupLabel(
  groupName: string,
  category: string | null | undefined,
  uiLanguage: string | null | undefined,
  t: (key: string) => string,
): string {
  if (!isDecisiveEmigrantsGroup(groupName, category)) return groupName;
  const match = PREFIX_RE.exec(String(groupName ?? '').trim());
  const countryStored = match?.[1]?.trim() || '';
  const country = localizedCountryName(countryStored, uiLanguage) || countryStored;
  if (!country) return groupName;
  const template = t('decisiveEmigrantsGroupName');
  if (!template || template === 'decisiveEmigrantsGroupName') {
    return `Emigrantes Décisivos ${country}`;
  }
  return template.replace(/\{country\}/g, country);
}
