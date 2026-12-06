import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { PageHeader } from '../components/ui/PageHeader';
import { PageFilterBar, filterSelectClassName } from '../components/ui/PageFilters';
import { GEO_COUNTRIES } from '../lib/geo/countries.generated';
import { GEO_CONTINENTS, geoLanguage } from '../lib/geo/countries';
import type { GeoContinent } from '../lib/geo/types';
import { CONTINENT_LABEL, capitalName, countryFacts, countryGuideText, fill, flagEmoji, subregionName } from '../lib/countryGuide';
import { COUNTRY_GUIDE_CODES } from '../data/countryGuideCodes';
import { CountryFlag } from '../components/ui/CountryFlag';
import '../components/ui/listRows.css';

/**
 * Destinos (the owner, 2026-10-29): every country of the platform's ISO list — the same 244 codes
 * the profile, the groups and the database accept — under its continent. A row opens the country's
 * own page (CountryDetailPage, `/countries/:id`). No invented figure: no "success rate",
 * popularity or safety mark.
 */

function normalize(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
}

export function CountriesPage() {
  const { t, language: appLanguage } = useLanguage();
  const language = geoLanguage(appLanguage);
  const text = countryGuideText(language);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [continent, setContinent] = useState<GeoContinent | 'all'>('all');

  const sections = useMemo(() => {
    const collator = new Intl.Collator(language);
    const query = normalize(searchQuery);
    const matches = GEO_COUNTRIES.filter((country) => {
      if (continent !== 'all' && country.continent !== continent) return false;
      if (!query) return true;
      const facts = countryFacts(country.code);
      const terms = [country.code, ...Object.values(country.names), facts?.capital ?? '', ...Object.values(facts?.capitalNames ?? {})];
      return terms.some((term) => normalize(term).includes(query));
    }).sort((a, b) => collator.compare(a.names[language], b.names[language]));
    return GEO_CONTINENTS
      .map((key) => ({ key, countries: matches.filter((country) => country.continent === key) }))
      .filter((section) => section.countries.length > 0);
  }, [continent, language, searchQuery]);
  const found = sections.reduce((sum, section) => sum + section.countries.length, 0);

  return (
    // One column of lists like a phone's settings (the owner, 2026-10-24): the search, then every
    // country under its continent, each a row that opens its page.
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="relative z-10 mx-auto max-w-2xl px-1 pb-32 sm:px-4">
        <PageHeader
          backTo="/"
          title={t('destinationCountries')}
          search={{
            open: showSearch,
            value: searchQuery,
            onValueChange: setSearchQuery,
            onOpenChange: setShowSearch,
            placeholder: t('searchCountries'),
            label: t('searchCountries'),
            closeLabel: t('close') || 'Close',
          }}
        />
        <div className="ui-list-page">
          <PageFilterBar label={t('filters')}>
            <select value={continent} onChange={(e) => setContinent(e.target.value as GeoContinent | 'all')} className={filterSelectClassName}>
              <option value="all">{t('allContinents')}</option>
              {GEO_CONTINENTS.map((key) => <option key={key} value={key}>{t(CONTINENT_LABEL[key])}</option>)}
            </select>
          </PageFilterBar>

          <p className="px-1 text-sm font-medium text-muted-foreground" aria-live="polite">
            {fill(text.countriesCount, { n: found })} · {fill(text.continentsCount, { n: sections.length })}
          </p>

          {sections.map((section) => (
            <section key={section.key} aria-labelledby={`continent-${section.key}`}>
              <h2 id={`continent-${section.key}`} className="ui-list-heading">{t(CONTINENT_LABEL[section.key])}</h2>
              <div className="ui-card">
                {section.countries.map((country) => {
                  const facts = countryFacts(country.code);
                  const capital = facts ? capitalName(facts, language) : null;
                  const region = facts ? subregionName(facts, language) : null;
                  return (
                    <Link key={country.code} to={`/countries/${country.code.toLowerCase()}`} className="ui-list-row">
                      <CountryFlag code={country.code} emoji={flagEmoji(country.code)} size="avatar" />
                      <span className="ui-list-main">
                        <span className="ui-list-title">{country.names[language]}</span>
                        <span className="ui-list-desc">{[capital, region].filter(Boolean).join(' · ')}</span>
                      </span>
                      {COUNTRY_GUIDE_CODES.has(country.code) && <span className="ui-list-badge">{text.guideBadge}</span>}
                      <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                    </Link>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
