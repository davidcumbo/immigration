/**
 * A country's page at /countries/<code>, as a search engine and a link preview read it.
 *
 * The app is a single-page app: before this, every /countries/<code> answered with the same
 * index.html (the home page's head, an empty <div id="root">), so Google saw one page for 244
 * countries — and, behind the login gate, not even that. Now each country has its own address, and
 * functions/countries/[[path]].ts answers it with the built index.html turned into that country's
 * page: its own title, description, canonical, share card, schema.org Country and the page's whole
 * text in the body (drawn above the empty #root until the app has painted the same page, which
 * then removes it — the mechanism of the blog articles and the institutional pages).
 *
 * Two callers, one source:
 *   - the Pages Function builds the static page per request;
 *   - CountryDetailPage (the browser) applies the same head once it draws, so moving between pages
 *     inside the app keeps it right.
 *
 * EVERYTHING HERE IS STATIC DATA the app already ships (the ISO list, the country facts, the 40
 * practical guides, the recommendations): the Function calls no Worker, no database and holds no
 * credential. The only input from a request is the code in the path, and it is looked up in the ISO
 * list — a code that is not in it never reaches the page. Every word written into the HTML is
 * escaped, and a link out must pass safeExternalHref.
 *
 * Pure strings and objects: no React, no DOM — the Function bundles this file.
 */

import { BRAND, SITE_ORIGIN } from '../content/legal/entity';
import { LEGAL_UI } from '../content/legal/ui';
import type { Lang } from '../content/legal/types';
import { COUNTRY_GUIDES } from '../data/countryGuides';
import type { CountryGuide } from '../data/countryGuides';
import { COUNTRY_CODE_PATTERN, countryPagePath } from './countryPaths';
import {
  capitalName, countryBlocs, countryFacts, countryGuideText, countryRecommendations, currencyNames, fill, joinList,
  languageNames, officialPortals, subregionName,
} from './countryGuide';
import { GEO_COUNTRIES } from './geo/countries.generated';
import { countryByCode } from './geo/countries';
import type { GeoContinent, GeoCountry, GeoLanguage } from './geo/types';
import { SEO_OVERLAY_CSS, clip, escapeHtml, replaceOnce, setMeta } from './headTransform';
import { serializeJsonLd } from './jobPostingSchema';
import { SOCIAL_IMAGE } from './pageHead';
import type { HeadSeo } from './pageHead';
import { safeExternalHref } from './safeUrl';

/** A country page exists for a code in the ISO list that also has its facts: the two always travel together. */
export function isCountryPageCode(value: unknown): value is string {
  return typeof value === 'string'
    && COUNTRY_CODE_PATTERN.test(value)
    && countryByCode(value.toUpperCase()) !== null
    && countryFacts(value.toUpperCase()) !== null;
}

// ---------------------------------------------------------------------------------------------
// Head
// ---------------------------------------------------------------------------------------------

const OG_LOCALES: Record<Lang, string> = { pt: 'pt_PT', en: 'en_US', fr: 'fr_FR', es: 'es_ES', sw: 'sw_TZ' };

const CONTINENT_NAME: Record<GeoLanguage, Record<GeoContinent, string>> = {
  pt: { africa: 'África', america: 'América', asia: 'Ásia', europe: 'Europa', oceania: 'Oceânia' },
  en: { africa: 'Africa', america: 'the Americas', asia: 'Asia', europe: 'Europe', oceania: 'Oceania' },
  es: { africa: 'África', america: 'América', asia: 'Asia', europe: 'Europa', oceania: 'Oceanía' },
  fr: { africa: 'Afrique', america: 'Amériques', asia: 'Asie', europe: 'Europe', oceania: 'Océanie' },
  sw: { africa: 'Afrika', america: 'Amerika', asia: 'Asia', europe: 'Ulaya', oceania: 'Oseania' },
};

/** What the title and description say, in the languages the app speaks. */
const HEAD_TEXT: Record<GeoLanguage, { title: string; capital: string; languages: string; currency: string; tail: string }> = {
  pt: {
    title: '{country}: guia para imigrar',
    capital: 'Capital', languages: 'Línguas', currency: 'Moeda',
    tail: 'Vistos, custo de vida, trabalho, saúde e fontes oficiais para quem quer imigrar.',
  },
  en: {
    title: '{country}: guide to immigrating',
    capital: 'Capital', languages: 'Languages', currency: 'Currency',
    tail: 'Visas, cost of living, work, health and official sources for anyone planning to move.',
  },
  es: {
    title: '{country}: guía para inmigrar',
    capital: 'Capital', languages: 'Idiomas', currency: 'Moneda',
    tail: 'Visados, coste de vida, trabajo, salud y fuentes oficiales para quien quiere emigrar.',
  },
  fr: {
    title: '{country} : guide pour immigrer',
    capital: 'Capitale', languages: 'Langues', currency: 'Monnaie',
    tail: 'Visas, coût de la vie, travail, santé et sources officielles pour qui veut s\'installer.',
  },
  sw: {
    title: '{country}: mwongozo wa kuhamia',
    capital: 'Mji mkuu', languages: 'Lugha', currency: 'Sarafu',
    tail: 'Viza, gharama ya maisha, kazi, afya na vyanzo rasmi kwa yeyote anayepanga kuhamia.',
  },
};

export function countryDescription(code: string, language: GeoLanguage): string {
  const country = countryByCode(code.toUpperCase());
  const facts = countryFacts(code.toUpperCase());
  if (!country || !facts) return '';
  const words = HEAD_TEXT[language];
  const parts = [
    capitalName(facts, language) ? `${words.capital}: ${capitalName(facts, language)}` : '',
    languageNames(facts, language).length ? `${words.languages}: ${joinList(languageNames(facts, language), language)}` : '',
    currencyNames(facts, language).length ? `${words.currency}: ${joinList(currencyNames(facts, language), language)}` : '',
  ].filter(Boolean);
  return clip(`${[country.names[language], ...parts].join('. ')}. ${words.tail}`, 160);
}

/**
 * The head of one country's page. The canonical never changes with the language or the query
 * (`?tab=comunidade` is the same page): one country, one address.
 */
export function buildCountryHeadSeo(code: string, language: GeoLanguage = 'pt'): HeadSeo {
  const iso = code.toUpperCase();
  const country = countryByCode(iso);
  const facts = countryFacts(iso);
  if (!country || !facts) throw new Error(`no country page for ${code}`);
  const name = country.names[language];
  const canonical = `${SITE_ORIGIN}${countryPagePath(iso)}`;
  const description = countryDescription(iso, language);
  const headline = fill(HEAD_TEXT[language].title, { country: name });
  const continent = country.continent ? CONTINENT_NAME[language][country.continent] : null;
  const image = `${SITE_ORIGIN}${SOCIAL_IMAGE.path}`;
  const englishName = country.names.en;
  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Country',
        '@id': `${canonical}#country`,
        name,
        ...(englishName !== name ? { alternateName: englishName } : {}),
        identifier: iso,
        url: canonical,
        description,
        ...(continent ? { containedInPlace: { '@type': 'Continent', name: continent } } : {}),
      },
      {
        '@type': 'WebPage',
        '@id': `${canonical}#webpage`,
        url: canonical,
        name: headline,
        description,
        inLanguage: language,
        about: { '@id': `${canonical}#country` },
        isPartOf: { '@type': 'WebSite', name: BRAND.name, url: `${SITE_ORIGIN}/` },
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${canonical}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: LEGAL_UI[language].home, item: `${SITE_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name, item: canonical },
        ],
      },
    ],
  };
  return {
    lang: language,
    canonical,
    title: `${clip(headline, 70)} | ${BRAND.name}`,
    description,
    imageUrl: image,
    imageAlt: name,
    ogLocale: OG_LOCALES[language],
    shareTitle: headline,
    jsonLd,
  };
}

// ---------------------------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------------------------

const BODY_LANGUAGE: GeoLanguage = 'pt';
const RELATED_LIMIT = 30;
/** A region with fewer other countries than this is topped up from its continent. */
const MIN_RELATED = 8;

const COUNTRY_CSS = [
  '#seo-static .seo-country{max-width:46rem;margin:0 auto;padding:1.5rem 1rem 4rem;line-height:1.65}',
  '#seo-static .seo-country h1{font-size:1.75rem;line-height:1.25;font-weight:700;margin:.75rem 0 .5rem}',
  '#seo-static .seo-country h2{font-size:1.25rem;font-weight:700;margin:2rem 0 .75rem}',
  '#seo-static .seo-country h3{font-size:1.0625rem;font-weight:700;margin:1.25rem 0 .5rem}',
  '#seo-static .seo-country p,#seo-static .seo-country li,#seo-static .seo-country dd,#seo-static .seo-country dt{font-size:1rem}',
  '#seo-static .seo-country p{margin:0 0 1rem}',
  '#seo-static .seo-country dl{margin:0 0 1rem}',
  '#seo-static .seo-country dt{font-weight:600;opacity:.7;margin-top:.75rem}',
  '#seo-static .seo-country dd{margin:.125rem 0 0}',
  '#seo-static .seo-country ul,#seo-static .seo-country ol{margin:0 0 1rem;padding-left:1.25rem}',
  '#seo-static .seo-country a{color:#1d9bf0}',
  '#seo-static .seo-crumbs{font-size:.875rem;opacity:.8}',
  '#seo-static .seo-meta{margin:0 0 1rem;font-size:.9375rem;opacity:.7}',
  '#seo-static .seo-related{display:flex;flex-wrap:wrap;gap:.5rem 1rem;list-style:none;padding:0}',
].join('');

const e = escapeHtml;

function termRow(label: string, valueHtml: string): string {
  return `<dt>${e(label)}</dt><dd>${valueHtml}</dd>`;
}

function countryLink(code: string): string {
  const country = countryByCode(code);
  return country ? `<a href="${e(countryPagePath(code))}">${e(country.names[BODY_LANGUAGE])}</a>` : '';
}

const collator = new Intl.Collator(BODY_LANGUAGE);
/** Every country, alphabetical in the page's language: the ring the previous/next links walk. */
const RING: readonly GeoCountry[] = [...GEO_COUNTRIES].sort((a, b) => collator.compare(a.names[BODY_LANGUAGE], b.names[BODY_LANGUAGE]));

/** The ring starting just after `self` and wrapping around — so a window of it is a different slice for each country. */
function ringAfter(self: string): GeoCountry[] {
  const at = RING.findIndex((country) => country.code === self);
  return [...RING.slice(at + 1), ...RING.slice(0, at)];
}

/**
 * Other countries a visitor — and a crawler — can go to from here: the rest of the region (or, when the
 * region is small, countries of the same continent) so the page links to pages of its own kind, and the
 * countries just before and after it in the alphabetical ring of all 244 — which is what guarantees that
 * EVERY country is linked from at least two other pages, however small its region. (The land neighbours
 * come with the facts and are linked from the facts.)
 */
export function relatedCountryCodes(code: string): string[] {
  const iso = code.toUpperCase();
  const self = countryByCode(iso);
  const facts = countryFacts(iso);
  if (!self || !facts) return [];
  const inRegion = (other: GeoCountry) => facts.subregion !== null && countryFacts(other.code)?.subregion === facts.subregion;
  const others = ringAfter(iso);
  const region = others.filter(inRegion).slice(0, RELATED_LIMIT);
  const continent = region.length >= MIN_RELATED || self.continent === null
    ? []
    : others.filter((other) => other.continent === self.continent && !inRegion(other)).slice(0, MIN_RELATED - region.length);
  const topical = [...region, ...continent].sort((a, b) => collator.compare(a.names[BODY_LANGUAGE], b.names[BODY_LANGUAGE]));
  return [...new Set([...topical, others[others.length - 1], others[0]].map((other) => other.code))];
}

function guideHtml(guide: CountryGuide, text: ReturnType<typeof countryGuideText>): string {
  const list = (items: string[]) => e(joinList(items, BODY_LANGUAGE));
  const card = (title: string, rows: string) => `<h3>${e(title)}</h3><dl>${rows}</dl>`;
  return [
    `<h2>${e(text.practicalGuide)}</h2>`,
    `<p>${e(text.practicalGuideNote)}</p>`,
    card(text.costOfLiving, [
      termRow(text.monthlySingle, e(guide.costOfLiving.monthlySingle)),
      termRow(text.monthlyFamily, e(guide.costOfLiving.monthlyFamily)),
      termRow(text.rentCenter, e(guide.costOfLiving.rentCenter)),
      termRow(text.rentOutside, e(guide.costOfLiving.rentOutside)),
    ].join('')),
    card(text.visas, [
      termRow(text.visaTypes, list(guide.immigrationEase.visaTypes)),
      termRow(text.visaDifficulty, e(guide.immigrationEase.level)),
      termRow(text.processingTime, e(guide.immigrationEase.averageTime)),
      termRow(text.firstSteps, list(guide.immigrationEase.basicRequirements)),
    ].join('')),
    card(text.work, [
      termRow(text.jobMarket, e(guide.jobMarket.ease)),
      termRow(text.inDemand, list(guide.jobMarket.topAreas)),
      termRow(text.salaryRange, e(guide.jobMarket.averageSalary)),
      termRow(text.workLanguage, e(guide.jobMarket.requiredLanguage)),
    ].join('')),
    card(text.housing, [
      termRow(text.housingAccess, e(guide.housing.ease)),
      termRow(text.typicalRent, e(guide.housing.averagePrice)),
      termRow(text.housingHurdles, list(guide.housing.mainDifficulties)),
    ].join('')),
    card(text.health, [
      termRow(text.healthQuality, e(guide.healthSystem.quality)),
      termRow(text.foreignerAccess, e(guide.healthSystem.foreignerAccess)),
      termRow(text.insurance, e(guide.healthSystem.needsInsurance ? text.insuranceNeeded : text.insuranceAdvised)),
    ].join('')),
    card(text.life, [
      termRow(text.lifestyle, e(guide.qualityOfLife.lifestyle)),
      termRow(text.climate, `${e(guide.qualityOfLife.climate)} · ${e(guide.weather)}`),
      termRow(text.integration, e(guide.qualityOfLife.integration)),
      termRow(text.challenges, list(guide.realChallenges)),
    ].join('')),
  ].join('');
}

function layerHtml(code: string, seo: HeadSeo): string {
  const iso = code.toUpperCase();
  const country = countryByCode(iso);
  const facts = countryFacts(iso);
  if (!country || !facts) throw new Error(`no country page for ${code}`);
  const language = BODY_LANGUAGE;
  const text = countryGuideText(language);
  const ui = LEGAL_UI[language];
  const name = country.names[language];
  const guide = COUNTRY_GUIDES[iso];
  const capital = capitalName(facts, language);
  const region = subregionName(facts, language);
  const continent = country.continent ? CONTINENT_NAME[language][country.continent] : null;
  const languages = joinList(languageNames(facts, language), language);
  const currencies = joinList(currencyNames(facts, language), language);
  const blocs = countryBlocs(iso);
  const portals = officialPortals(iso)
    .map((portal) => ({ label: portal.label, href: safeExternalHref(portal.url) }))
    .filter((portal): portal is { label: string; href: string } => Boolean(portal.href));
  const recommendations = countryRecommendations({ code: iso, country: name, facts, language, needsInsurance: guide?.healthSystem.needsInsurance });
  const numberFormat = new Intl.NumberFormat('pt-PT');
  const neighbours = facts.borders.map(countryLink).filter(Boolean);
  const related = relatedCountryCodes(iso).map(countryLink).filter(Boolean);
  const place = [region, continent].filter(Boolean).join(' · ');

  return [
    '<div id="seo-static">',
    '<header class="seo-topbar">',
    `<a class="seo-brand" href="/">${e(ui.home)}</a>`,
    `<a class="seo-signin" href="/auth">${e(ui.signIn)}</a>`,
    '</header>',
    '<main>',
    '<article class="seo-country">',
    `<nav class="seo-crumbs" aria-label="${e(ui.home)}"><a href="/">${e(ui.home)}</a> › ${e(name)}</nav>`,
    `<h1>${e(name)}</h1>`,
    place ? `<p class="seo-meta">${e(place)}</p>` : '',
    `<p>${e(seo.description)}</p>`,
    `<h2>${e(text.essentials)}</h2>`,
    '<dl>',
    termRow(text.capital, e(capital ?? text.noCapital)),
    languages ? termRow(text.officialLanguages, e(languages)) : '',
    currencies ? termRow(text.currency, e(currencies)) : '',
    facts.callingCode ? termRow(text.callingCode, e(facts.callingCode)) : '',
    facts.tld ? termRow(text.internetDomain, e(facts.tld)) : '',
    facts.area ? termRow(text.area, `${e(numberFormat.format(facts.area))} km²`) : '',
    place ? termRow(text.region, e(place)) : '',
    termRow(text.landBorders, neighbours.length ? `${neighbours.join(', ')}${facts.landlocked ? ` · ${e(text.landlocked)}` : ''}` : e(text.noLandBorders)),
    termRow(text.unMember, e(facts.unMember ? text.yes : text.no)),
    '</dl>',
    `<h2>${e(text.agreements)}</h2>`,
    blocs.length
      ? `<dl>${blocs.map((bloc) => termRow(text.blocs[bloc].name, e(text.blocs[bloc].body))).join('')}</dl>`
      : `<p>${e(text.noAgreements)}</p>`,
    guide ? guideHtml(guide, text) : '',
    `<h2>${e(text.recommendations)}</h2>`,
    `<p>${e(text.recommendationsNote)}</p>`,
    `<ol>${recommendations.map((item) => `<li><h3>${e(item.title)}</h3><p>${e(item.body)}</p></li>`).join('')}</ol>`,
    portals.length ? `<h2>${e(text.officialSources)}</h2><p>${e(fill(text.officialSourcesNote, { country: name }))}</p>` : '',
    portals.length
      ? `<ul>${portals.map((portal) => `<li><a href="${e(portal.href)}" rel="noopener noreferrer">${e(portal.label)}</a></li>`).join('')}</ul>`
      : '',
    related.length ? `<h2>${e(place ? `${text.region}: ${place}` : name)}</h2><ul class="seo-related">${related.map((link) => `<li>${link}</li>`).join('')}</ul>` : '',
    `<p>${e(text.sources)}</p>`,
    '</article>',
    '</main>',
    '</div>',
  ].join('');
}

// ---------------------------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------------------------

/**
 * The built index.html turned into the static page of one country. Every replacement must match
 * exactly once: if index.html is edited so that one stops matching, this throws and the caller
 * serves the plain app instead of a page with the wrong head.
 */
export function renderCountryPage(indexHtml: string, code: string): string {
  const seo = buildCountryHeadSeo(code, BODY_LANGUAGE);
  let html = indexHtml;
  const marketingShellStart = html.indexOf('<div id="marketing-lcp-shell"');
  if (marketingShellStart !== -1) {
    const rootStart = html.indexOf('<div id="root"></div>', marketingShellStart);
    if (rootStart === -1) throw new Error('index.html: marketing shell must precede the app root');
    html = html.slice(0, marketingShellStart) + html.slice(rootStart);
  }
  html = replaceOnce(html, '<html lang="pt">', `<html lang="${seo.lang}" data-seo-page>`, '<html lang="pt">');
  html = replaceOnce(html, /<title>[^<]*<\/title>/, `<title>${e(seo.title)}</title>`, '<title>');
  html = setMeta(html, 'name', 'description', seo.description);
  html = replaceOnce(html, /<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${e(seo.canonical)}" />`, '<link rel="canonical">');
  html = setMeta(html, 'property', 'og:title', seo.shareTitle);
  html = setMeta(html, 'property', 'og:description', seo.description);
  html = setMeta(html, 'property', 'og:image', seo.imageUrl);
  html = setMeta(html, 'property', 'og:url', seo.canonical);
  html = setMeta(html, 'property', 'og:locale', seo.ogLocale);
  html = setMeta(html, 'name', 'twitter:title', seo.shareTitle);
  html = setMeta(html, 'name', 'twitter:description', seo.description);
  html = setMeta(html, 'name', 'twitter:image', seo.imageUrl);

  const headExtras = [
    `<meta property="og:image:alt" content="${e(seo.imageAlt)}" />`,
    `<meta name="twitter:image:alt" content="${e(seo.imageAlt)}" />`,
    `<script type="application/ld+json" data-jsonld="page">${serializeJsonLd(seo.jsonLd)}</script>`,
    `<style id="seo-static-css">${COUNTRY_CSS}${SEO_OVERLAY_CSS}</style>`,
    '<script src="/seo-static.js"></script>',
  ].join('\n    ');
  html = replaceOnce(html, '</head>', `    ${headExtras}\n  </head>`, '</head>');
  html = replaceOnce(html, '<div id="root"></div>', `${layerHtml(code, seo)}\n    <div id="root"></div>`, '<div id="root"></div>');
  return html;
}
