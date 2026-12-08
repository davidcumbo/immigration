/**
 * Community group titles are stored in Portuguese ("Angolanos em Portugal",
 * "Emigrantes Décisivos França"). The UI draws a localized title from codes + i18n
 * without rewriting the database.
 */

import { getNationalityLabel } from './communityGeo';
import { decisiveEmigrantsGroupLabel, isDecisiveEmigrantsGroup } from './decisiveEmigrantsGroupLabel';
import { countryName, geoLanguage } from './geo/countries';
import { localizedCountryName } from './localizedPlaceName';

const EM_HOST_RE = /^(.+?)\s+em\s+(.+)$/i;

export type CommunityGroupLabelInput = {
  name: string;
  category?: string | null;
  country_code?: string | null;
  host_country_code?: string | null;
};

function nationalityInHost(
  nationality: string,
  host: string,
  t: (key: string) => string,
): string {
  const template = t('communityNationalityInHost');
  if (!template || template === 'communityNationalityInHost') {
    return `${nationality} em ${host}`;
  }
  return template.replace(/\{nationality\}/g, nationality).replace(/\{host\}/g, host);
}

/**
 * Localized display title for a community group.
 * Prefer ISO codes on the row; fall back to parsing the stored Portuguese name.
 */
export function communityGroupDisplayName(
  group: CommunityGroupLabelInput,
  uiLanguage: string | null | undefined,
  t: (key: string) => string,
): string {
  const name = String(group.name ?? '').trim();
  if (!name) return '';

  if (isDecisiveEmigrantsGroup(name, group.category)) {
    return decisiveEmigrantsGroupLabel(name, group.category, uiLanguage, t);
  }

  const geoLang = geoLanguage(uiLanguage);
  const hostFromCode = group.host_country_code
    ? countryName(group.host_country_code, geoLang)
    : '';
  const nationalityFromCode = group.country_code
    ? getNationalityLabel(group.country_code, uiLanguage)
    : '';

  if (nationalityFromCode && hostFromCode) {
    return nationalityInHost(nationalityFromCode, hostFromCode, t);
  }

  const match = EM_HOST_RE.exec(name);
  if (match) {
    const nationality = nationalityFromCode || match[1].trim();
    const host = hostFromCode || localizedCountryName(match[2].trim(), uiLanguage) || match[2].trim();
    if (nationality && host) return nationalityInHost(nationality, host, t);
  }

  if (hostFromCode && !nationalityFromCode) {
    // Name may still be Portuguese while the host code is known — swap the trailing country.
    const trailing = EM_HOST_RE.exec(name);
    if (trailing) return nationalityInHost(trailing[1].trim(), hostFromCode, t);
  }

  return name;
}
