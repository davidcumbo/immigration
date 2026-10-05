import type { CSSProperties } from 'react';
import type { AdCta, AdMatchReason, AdTargeting } from '../../lib/ads/types';

type Translate = (key: string) => string;

/**
 * Words for an ad, in the reader's language. The CTA and context labels are the same ones the
 * advertiser picked from in the Ads Manager (src/ads/i18n `cta.*`, `context.*`), so what the reader
 * sees is exactly what the advertiser previewed.
 */

export function adCtaLabel(t: Translate, cta: AdCta): string {
  return t(`adsCta_${cta}`) || t('visitAdvertiser') || 'Saber mais';
}

export function adContextLabel(t: Translate, code: string): string {
  return t(`adsContext_${code}`) || code;
}

function displayName(type: 'region' | 'language', code: string, language: string): string {
  try {
    return new Intl.DisplayNames([language], { type }).of(code) ?? code;
  } catch {
    return code;
  }
}

export const regionName = (code: string, language: string) => displayName('region', code, language);
export const languageName = (code: string, language: string) => displayName('language', code, language);

/** One line of "Why am I seeing this ad?" per reason the ad matched. */
export function adReasonText(t: Translate, reason: AdMatchReason, language: string): string {
  switch (reason.kind) {
    case 'viewerCountry':
      return t('adsWhyViewerCountry').replace('{country}', regionName(reason.country, language));
    case 'destination':
      return t('adsWhyDestination').replace('{country}', regionName(reason.country, language));
    case 'language':
      return t('adsWhyLanguage').replace('{language}', languageName(reason.language, language));
    case 'context':
      return t('adsWhyContext').replace('{context}', adContextLabel(t, reason.context));
    case 'search': {
      const topic = reason.context
        ? adContextLabel(t, reason.context)
        : reason.country ? regionName(reason.country, language) : null;
      return topic ? t('adsWhySearchTopic').replace('{topic}', topic) : t('adsWhySearch');
    }
    case 'broad':
    default:
      return t('adsWhyBroad');
  }
}

/**
 * The audience the advertiser chose, in words — the "main parameters" the DSA (art. 26) requires
 * every ad to disclose. Always true, wherever the ad was opened from.
 */
export function adAudienceLines(t: Translate, targeting: AdTargeting, language: string): string[] {
  const list = (codes: string[], name: (code: string) => string) => codes.map(name).join(', ');
  const lines: string[] = [];
  if (targeting.destinations.length > 0) {
    lines.push(t('adsAudienceDestinations').replace('{list}', list(targeting.destinations, (c) => regionName(c, language))));
  }
  if (targeting.viewerCountries.length > 0) {
    lines.push(t('adsAudienceViewerCountries').replace('{list}', list(targeting.viewerCountries, (c) => regionName(c, language))));
  }
  if (targeting.languages.length > 0) {
    lines.push(t('adsAudienceLanguages').replace('{list}', list(targeting.languages, (c) => languageName(c, language))));
  }
  if (targeting.contexts.length > 0) {
    lines.push(t('adsAudienceContexts').replace('{list}', list(targeting.contexts, (c) => adContextLabel(t, c))));
  }
  return lines.length > 0 ? lines : [t('adsAudienceBroad')];
}

/** The advertiser's initial, for the round mark that stands in for a logo. */
export function advertiserInitial(name: string): string {
  const letter = Array.from(name.trim())[0] ?? '?';
  return letter.toLocaleUpperCase();
}

/**
 * The round mark that stands in for the advertiser's logo, drawn inline on purpose: the surface
 * compatibility layer gives any `bg-surface-2` + border element the 14px card radius and, inside a
 * card, flattens it — classes cannot keep this a circle in every place it sits.
 */
export const AD_MARK_STYLE: CSSProperties = {
  borderRadius: 9999,
  background: 'var(--color-surface-2)',
  boxShadow: 'inset 0 0 0 1px var(--color-border)',
};
