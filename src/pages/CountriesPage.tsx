import React, { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BadgeCheck, Briefcase, ChevronRight, ExternalLink, Home, Route, Users } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { PageHeader } from '../components/ui/PageHeader';
import { PageFilterBar, filterSelectClassName } from '../components/ui/PageFilters';
import { GEO_COUNTRIES } from '../lib/geo/countries.generated';
import { GEO_CONTINENTS, countryByCode, geoLanguage } from '../lib/geo/countries';
import type { GeoContinent, GeoLanguage } from '../lib/geo/types';
import {
  capitalName, countryBlocs, countryFacts, countryGuideText, countryRecommendations, currencyNames, fill,
  joinList, languageNames, officialPortals, subregionName,
} from '../lib/countryGuide';
import { COUNTRY_GUIDES, type CountryGuide } from '../data/countryGuides';
import { safeExternalHref } from '../lib/safeUrl';
import '../components/ui/listRows.css';

/**
 * Destinos (the owner, 2026-10-29): every country of the platform's ISO list — the same 244 codes
 * the profile, the groups and the database accept — and, for each, a professional page: its facts,
 * the agreements that change how one may move there, the practical guide where the HIMMIH team has
 * written one, recommendations for whoever emigrates, the official portals and what HIMMIH offers.
 *
 * No invented figure: no "success rate", popularity or safety mark. `/countries/:id` takes the ISO
 * code in either case (the old links used lower-case `pt`, `fr` …).
 */

const CONTINENT_LABEL: Record<GeoContinent, string> = {
  africa: 'geoContinentAfrica', america: 'geoContinentAmerica', asia: 'geoContinentAsia',
  europe: 'geoContinentEurope', oceania: 'geoContinentOceania',
};

/** The guide's values that have a translation key; the others are shown as written. */
const GUIDE_VALUE_KEYS: Readonly<Record<string, string>> = {
  'Médio': 'costMedium', 'Alto': 'costHigh', 'Muito Alto': 'costVeryHigh', 'Extremo': 'costExtreme', 'Baixo': 'costLow',
  'médio': 'costMedium', 'alto': 'costHigh', 'baixo': 'costLow',
  'Ensolarado': 'weatherSunny', 'Temperado': 'weatherTemperate', 'Frio/Temperado': 'weatherColdTemperate', 'Chuvoso': 'weatherRainy',
  'Frio/Alpino': 'weatherColdAlpine', 'Variável': 'weatherVariable', 'Diverso': 'weatherDiverse', 'Frio': 'weatherCold',
  'Tropical': 'weatherTropical', 'Desértico': 'weatherDesert',
  'média': 'moderate', 'difícil': 'difficult', 'muito difícil': 'veryDifficult', 'fácil': 'easy', 'fácil (com emprego)': 'easy',
  'Moderada': 'moderate', 'Muito difícil/Caro': 'housingExtremelyDifficult',
  'alta': 'healthHigh', 'excelente': 'healthExcellent', 'boa': 'healthGood', 'melhor do mundo': 'healthBestInWorld',
  'boa (NHS)': 'healthGood', 'alta (privada)': 'healthHigh', 'média (SUS)': 'healthAverageSUS', 'topo mundial': 'healthHigh',
  'Relaxado': 'lifestyleRelaxed', 'Vibrante, social': 'lifestyleVibrantSocial', 'Cultural, gastronómico': 'lifestyleCulturalGastronomic',
  'Organizado': 'lifestyleOrganized', 'La Dolce Vita': 'lifestyleDolceVita', 'Equilibrado, bicicletas': 'lifestyleBalancedBikes',
  'Natureza, luxo, ordem': 'lifestyleNatureLuxury', 'Amigável, pubs, natureza': 'lifestyleFriendlyPubs',
  'Cosmopolita, histórico': 'lifestyleCosmopolitanHistoric', 'Consumista, dinâmico': 'lifestyleDynamic',
  'Natureza, equilíbrio': 'lifestyleNatureBalance', 'Praia, outdoor, relaxado': 'lifestyleBeachOutdoor', 'Social, vibrante': 'lifestyleSocialVibrant',
  'Visto D7': 'vistoD7', 'Visto D2': 'vistoD2', 'Procura de Trabalho': 'procuraTrabalho', 'Nómada Digital': 'nomadaDigital',
  'Residência Não Lucrativa': 'residenciaNaoLucrativa', 'Trabalho': 'vistoTrabalho', 'Passeport Talent': 'passeportTalent',
  'Estudante': 'vistoEstudante', 'Blue Card': 'blueCard', 'Busca de Emprego': 'buscaEmprego', 'Chancenkarte': 'chancenkarte',
  'Trabalho Autónomo': 'trabalhoAutonomo', 'Investidor': 'investidor', 'Highly Skilled Migrant': 'highlySkilledMigrant', 'DAFT': 'daft',
  'Critical Skills': 'criticalSkills', 'Skilled Worker': 'skilledWorker', 'Health and Care': 'healthAndCare', 'H1-B': 'h1b', 'L1': 'l1',
  'EB-2 NIW': 'eb2niw', 'Green Card': 'greenCard', 'Express Entry': 'expressEntry', 'PNP': 'pnp', 'Estudo': 'vistoEstudo',
  'Skilled Independent': 'skilledIndependent', 'Employer Sponsored': 'employerSponsored', 'Working Holiday': 'workingHoliday',
  'Mercosul': 'mercosul', 'Golden Visa': 'goldenVisa', 'Work Visa': 'vistoTrabalho', 'Freelance': 'freelance',
  'Highly Skilled': 'highlySkilledMigrant', 'Student': 'vistoEstudante',
  'Burocracia lenta': 'slowBureaucracy', 'Salários baixos': 'lowSalaries', 'Custo de habitação': 'housingCost',
  'Desemprego jovem': 'youthUnemployment', 'Burocracia': 'bureaucracy', 'Calor extremo no verão': 'extremeSummerHeat',
  'Idioma difícil': 'difficultLanguage', 'Custo em Paris': 'costInParis', 'Greves frequentes': 'frequentStrikes',
  'Burocracia extrema': 'extremeBureaucracy', 'Idioma': 'language', 'Economia estagnada': 'stagnantEconomy',
  'Crise de habitação': 'housingCrisis', 'Custo de vida': 'costOfLiving', 'Clima cinzento': 'greyWeather',
  'Custo de vida extremo': 'extremeCostOfLiving', 'Integração social': 'socialIntegration', 'Regras rígidas': 'strictRules',
  'Transportes públicos': 'publicTransport', 'Processo de visto caro': 'expensiveVisaProcess', 'Clima': 'climate',
  'Custo de saúde': 'healthcareCost', 'Vistos complexos': 'complexVisas', 'Distâncias longas': 'longDistances',
  'Clima extremo': 'extremeClimate', 'Competição imigração': 'immigrationCompetition', 'Distância geográfica': 'geographicDistance',
  'Rigor imigratório': 'immigrationRigor', 'Insegurança': 'insecurity', 'Instabilidade económica': 'economicInstability',
  'Serviços públicos': 'publicServices', 'Leis locais rigorosas': 'strictLocalLaws', 'Idioma complexo': 'complexLanguage',
  'Cultura de trabalho exaustiva': 'exhaustingWorkCulture', 'Desastres naturais': 'naturalDisasters', 'Leis muito rígidas': 'veryStrictLaws',
  'Ritmo acelerado': 'fastPace', 'Calor extremo': 'extremeSummerHeat',
};

function normalize(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
}

export function CountriesPage() {
  const { id } = useParams();
  return id ? <CountryDetail code={id.toUpperCase()} /> : <CountryList />;
}

function CountryList() {
  const { t, language: appLanguage } = useLanguage();
  const language = geoLanguage(appLanguage);
  const text = countryGuideText(language);
  const [searchQuery, setSearchQuery] = useState('');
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
        <PageHeader backTo="/" title={t('destinationCountries')} />
        <div className="ui-list-page">
          <PageFilterBar
            label={t('filters')}
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={t('searchCountries')}
          >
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
                      <span className="my-group-flag text-sm font-bold" aria-hidden="true">{country.code}</span>
                      <span className="ui-list-main">
                        <span className="ui-list-title">{country.names[language]}</span>
                        <span className="ui-list-desc">{[capital, region].filter(Boolean).join(' · ')}</span>
                      </span>
                      {COUNTRY_GUIDES[country.code] && <span className="ui-list-badge">{text.guideBadge}</span>}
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

function FactRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="ui-list-row">
      <span className="ui-list-main">
        <span className="ui-list-desc">{label}</span>
        <span className="ui-list-title">{children}</span>
      </span>
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="ui-list-heading">{title}</h2>
      {note && <p className="mx-1 mb-3 text-sm font-medium leading-relaxed text-muted-foreground">{note}</p>}
      {children}
    </section>
  );
}

function CountryDetail({ code }: { code: string }) {
  const { t, language: appLanguage } = useLanguage();
  const language = geoLanguage(appLanguage);
  const text = countryGuideText(language);
  const country = countryByCode(code);
  const facts = countryFacts(code);

  if (!country || !facts) {
    return (
      <div className="ui-page min-h-screen bg-background text-foreground">
        <div className="relative z-10 mx-auto max-w-2xl px-1 pb-32 sm:px-4">
          <PageHeader backTo="/countries" title={t('destinationCountries')} />
          <div className="ui-list-page">
            <p className="px-1 text-base font-medium text-muted-foreground">{text.notFound}</p>
            <Link to="/countries" className="ui-list-link">{text.backToList}</Link>
          </div>
        </div>
      </div>
    );
  }

  const name = country.names[language];
  const guide: CountryGuide | undefined = COUNTRY_GUIDES[code];
  const blocs = countryBlocs(code);
  const portals = officialPortals(code);
  const recommendations = countryRecommendations({ code, country: name, facts, language, needsInsurance: guide?.healthSystem.needsInsurance });
  const capital = capitalName(facts, language);
  const region = subregionName(facts, language);
  const continentLabel = country.continent ? t(CONTINENT_LABEL[country.continent]) : null;
  const numberFormat = new Intl.NumberFormat(language === 'pt' ? 'pt-PT' : language);
  const value = (raw: string) => (GUIDE_VALUE_KEYS[raw] ? t(GUIDE_VALUE_KEYS[raw]) || raw : raw);
  const list = (raw: string[]) => joinList(raw.map(value), language);
  // The databases keep country names in Portuguese (jobs, accommodation), so the searches use it.
  const storedName = country.names.pt;

  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="relative z-10 mx-auto max-w-2xl px-1 pb-32 sm:px-4">
        <PageHeader backTo="/countries" title={name} />
        <div className="ui-list-page">
          <header className="flex items-center gap-4 px-1">
            <span className="my-group-flag !h-14 !w-14 text-lg font-bold" aria-hidden="true">{code}</span>
            <div className="min-w-0">
              <p className="text-2xl font-bold leading-tight text-foreground">{name}</p>
              <p className="mt-1 text-sm font-medium text-muted-foreground">{[region, continentLabel].filter(Boolean).join(' · ')}</p>
            </div>
          </header>

          <Section title={text.essentials}>
            <div className="ui-card">
              <FactRow label={text.capital}>{capital ?? text.noCapital}</FactRow>
              {facts.languages.length > 0 && <FactRow label={text.officialLanguages}>{joinList(languageNames(facts, language), language)}</FactRow>}
              {facts.currencies.length > 0 && <FactRow label={text.currency}>{joinList(currencyNames(facts, language), language)}</FactRow>}
              {facts.callingCode && <FactRow label={text.callingCode}>{facts.callingCode}</FactRow>}
              {facts.tld && <FactRow label={text.internetDomain}>{facts.tld}</FactRow>}
              {facts.area && <FactRow label={text.area}>{numberFormat.format(facts.area)} km²</FactRow>}
              <FactRow label={text.landBorders}>
                {facts.borders.length === 0 ? text.noLandBorders : facts.borders.map((neighbour, index) => (
                  <React.Fragment key={neighbour}>
                    {index > 0 && ', '}
                    <Link to={`/countries/${neighbour.toLowerCase()}`} className="font-semibold text-[#1d9bf0] hover:text-[#1a8cd8]">
                      {countryByCode(neighbour)?.names[language] ?? neighbour}
                    </Link>
                  </React.Fragment>
                ))}
                {facts.landlocked && <span className="text-muted-foreground"> · {text.landlocked}</span>}
              </FactRow>
              <FactRow label={text.unMember}>{facts.unMember ? text.yes : text.no}</FactRow>
            </div>
          </Section>

          <Section title={text.agreements}>
            <div className="ui-card">
              {blocs.length === 0 ? (
                <div className="ui-list-row"><span className="ui-list-desc">{text.noAgreements}</span></div>
              ) : blocs.map((bloc) => (
                <div key={bloc} className="ui-list-row">
                  <span className="ui-list-main">
                    <span className="ui-list-title font-semibold">{text.blocs[bloc].name}</span>
                    <span className="ui-list-desc">{text.blocs[bloc].body}</span>
                  </span>
                </div>
              ))}
            </div>
          </Section>

          {guide && (
            <Section title={text.practicalGuide} note={text.practicalGuideNote}>
              <div className="flex flex-col gap-4">
                <div className="ui-card" aria-label={text.costOfLiving}>
                  <div className="ui-list-row"><span className="ui-list-title font-semibold">{text.costOfLiving}</span></div>
                  <FactRow label={text.monthlySingle}>{guide.costOfLiving.monthlySingle}</FactRow>
                  <FactRow label={text.monthlyFamily}>{guide.costOfLiving.monthlyFamily}</FactRow>
                  <FactRow label={text.rentCenter}>{guide.costOfLiving.rentCenter}</FactRow>
                  <FactRow label={text.rentOutside}>{guide.costOfLiving.rentOutside}</FactRow>
                </div>
                <div className="ui-card" aria-label={text.visas}>
                  <div className="ui-list-row"><span className="ui-list-title font-semibold">{text.visas}</span></div>
                  <FactRow label={text.visaTypes}>{list(guide.immigrationEase.visaTypes)}</FactRow>
                  <FactRow label={text.visaDifficulty}>{value(guide.immigrationEase.level)}</FactRow>
                  <FactRow label={text.processingTime}>{guide.immigrationEase.averageTime}</FactRow>
                  <FactRow label={text.firstSteps}>{list(guide.immigrationEase.basicRequirements)}</FactRow>
                </div>
                <div className="ui-card" aria-label={text.work}>
                  <div className="ui-list-row"><span className="ui-list-title font-semibold">{text.work}</span></div>
                  <FactRow label={text.jobMarket}>{value(guide.jobMarket.ease)}</FactRow>
                  <FactRow label={text.inDemand}>{list(guide.jobMarket.topAreas)}</FactRow>
                  <FactRow label={text.salaryRange}>{guide.jobMarket.averageSalary}</FactRow>
                  <FactRow label={text.workLanguage}>{guide.jobMarket.requiredLanguage}</FactRow>
                </div>
                <div className="ui-card" aria-label={text.housing}>
                  <div className="ui-list-row"><span className="ui-list-title font-semibold">{text.housing}</span></div>
                  <FactRow label={text.housingAccess}>{value(guide.housing.ease)}</FactRow>
                  <FactRow label={text.typicalRent}>{guide.housing.averagePrice}</FactRow>
                  <FactRow label={text.housingHurdles}>{list(guide.housing.mainDifficulties)}</FactRow>
                </div>
                <div className="ui-card" aria-label={text.health}>
                  <div className="ui-list-row"><span className="ui-list-title font-semibold">{text.health}</span></div>
                  <FactRow label={text.healthQuality}>{value(guide.healthSystem.quality)}</FactRow>
                  <FactRow label={text.foreignerAccess}>{guide.healthSystem.foreignerAccess}</FactRow>
                  <FactRow label={text.insurance}>{guide.healthSystem.needsInsurance ? text.insuranceNeeded : text.insuranceAdvised}</FactRow>
                </div>
                <div className="ui-card" aria-label={text.life}>
                  <div className="ui-list-row"><span className="ui-list-title font-semibold">{text.life}</span></div>
                  <FactRow label={text.lifestyle}>{value(guide.qualityOfLife.lifestyle)}</FactRow>
                  <FactRow label={text.climate}>{value(guide.qualityOfLife.climate)} · {value(guide.weather)}</FactRow>
                  <FactRow label={text.integration}>{guide.qualityOfLife.integration}</FactRow>
                  <FactRow label={text.challenges}>{list(guide.realChallenges)}</FactRow>
                </div>
              </div>
            </Section>
          )}

          <Section title={text.recommendations} note={text.recommendationsNote}>
            <ol className="ui-card">
              {recommendations.map((item, index) => (
                <li key={item.id} className="ui-list-row !items-start">
                  <span className="mt-0.5 flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[#1d9bf0] text-sm font-black text-black" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span className="ui-list-main">
                    <span className="ui-list-title font-semibold">{item.title}</span>
                    <span className="ui-list-desc leading-relaxed">{item.body}</span>
                  </span>
                </li>
              ))}
            </ol>
          </Section>

          <Section title={text.officialSources} note={fill(text.officialSourcesNote, { country: name })}>
            {portals.length > 0 && (
              <div className="ui-card">
                {portals.map((portal) => (
                  <a key={portal.url} href={safeExternalHref(portal.url)} target="_blank" rel="noopener noreferrer" className="ui-list-row">
                    <ExternalLink className="ui-list-icon ui-list-icon--accent" aria-hidden="true" />
                    <span className="ui-list-main">
                      <span className="ui-list-title">{portal.label}</span>
                      <span className="ui-list-desc">{portal.url.replace(/^https:\/\//, '').replace(/\/$/, '')}</span>
                    </span>
                  </a>
                ))}
              </div>
            )}
          </Section>

          <Section title={text.onHimmih}>
            <div className="ui-card">
              {[
                { to: '/community', icon: Users, label: text.communities, desc: fill(text.communitiesDesc, { country: name }) },
                { to: '/specialists', icon: BadgeCheck, label: text.specialists, desc: text.specialistsDesc },
                { to: `/jobs?location=${encodeURIComponent(storedName)}`, icon: Briefcase, label: text.jobs, desc: text.jobsDesc },
                { to: `/accommodations?q=${encodeURIComponent(storedName)}`, icon: Home, label: text.accommodation, desc: text.accommodationDesc },
                { to: '/my-journey', icon: Route, label: text.myJourney, desc: text.myJourneyDesc },
              ].map(({ to, icon: Icon, label, desc }) => (
                <Link key={label} to={to} className="ui-list-row">
                  <Icon className="ui-list-icon" aria-hidden="true" />
                  <span className="ui-list-main">
                    <span className="ui-list-title">{label}</span>
                    <span className="ui-list-desc">{desc}</span>
                  </span>
                  <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                </Link>
              ))}
            </div>
          </Section>

          <p className="px-1 text-xs font-medium leading-relaxed text-muted-foreground">{text.sources}</p>
        </div>
      </div>
    </div>
  );
}
