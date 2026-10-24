import { COUNTRIES } from '../data/mockCountriesData';
import React, { useState } from 'react';
import { 
  Globe, Search, ChevronDown, Heart, ArrowRight, Star, Users, Sun, 
  DollarSign, TrendingUp, Briefcase, Home, Shield, Activity, Smile, 
  AlertTriangle, FileText, X, ChevronUp, ChevronRight, Info, Filter
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useParams, Link } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { cn } from '../lib/utils';
import { PageHeader } from '../components/ui/PageHeader';
import '../components/ui/listRows.css';
import { PageFilterBar, filterSelectClassName } from '../components/ui/PageFilters';

export interface CountryDetails {
  costOfLiving: {
    monthlySingle: string;
    monthlyFamily: string;
    rentCenter: string;
    rentOutside: string;
    classification: string;
  };
  immigrationEase: {
    level: string;
    visaTypes: string[];
    averageTime: string;
    basicRequirements: string[];
  };
  jobMarket: {
    ease: string;
    topAreas: string[];
    averageSalary: string;
    requiredLanguage: string;
  };
  housing: {
    ease: string;
    averagePrice: string;
    mainDifficulties: string[];
  };
  security: {
    level: number;
    nightSecurity: string;
    generalLevel: string;
  };
  healthSystem: {
    quality: string;
    foreignerAccess: string;
    needsInsurance: boolean;
  };
  qualityOfLife: {
    lifestyle: string;
    climate: string;
    integration: string;
  };
  realChallenges: string[];
}

export interface Country {
  id: string;
  name: string;
  capital: string;
  continent: string;
  code: string;
  cost: string;
  successRate: string;
  popularity: string;
  languages: string[];
  currency: string;
  weather: string;
  details: CountryDetails;
}

export function CountriesPage() {
  const { t } = useLanguage();
  const [expandedCountry, setExpandedCountry] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedContinent, setSelectedContinent] = useState<string>('all');
  const [selectedCost, setSelectedCost] = useState<string>('all');
  const [sortByPopularity, setSortByPopularity] = useState(false);

  // Helper to translate dynamic values from the COUNTRIES data
  const translateValue = (value: string | string[]) => {
    if (Array.isArray(value)) {
      return value.map(v => translateValue(v)).join(', ');
    }

    if (!value) return value;

    const mapping: Record<string, string> = {
      // Continents
      'Europa': 'europe',
      'América do Norte': 'northAmerica',
      'Oceânia': 'oceania',
      'América do Sul': 'southAmerica',
      'Ásia': 'asia',
      // Cost
      'Médio': 'costMedium',
      'Alto': 'costHigh',
      'Muito Alto': 'costVeryHigh',
      'Extremo': 'costExtreme',
      'Baixo': 'costLow',
      'médio': 'costMedium',
      'alto': 'costHigh',
      'baixo': 'costLow',
      // Weather
      'Ensolarado': 'weatherSunny',
      'Temperado': 'weatherTemperate',
      'Frio/Temperado': 'weatherColdTemperate',
      'Chuvoso': 'weatherRainy',
      'Frio/Alpino': 'weatherColdAlpine',
      'Variável': 'weatherVariable',
      'Diverso': 'weatherDiverse',
      'Frio': 'weatherCold',
      'Tropical': 'weatherTropical',
      'Desértico': 'weatherDesert',
      // Immigration Level
      'média': 'moderate',
      'difícil': 'difficult',
      'muito difícil': 'veryDifficult',
      'fácil': 'easy',
      'fácil (com emprego)': 'easy',
      // Job Market Ease
      'Moderada': 'moderate',
      'Muito difícil/Caro': 'housingExtremelyDifficult',
      // Health Quality
      'alta': 'healthHigh',
      'excelente': 'healthExcellent',
      'boa': 'healthGood',
      'melhor do mundo': 'healthBestInWorld',
      'boa (NHS)': 'healthGood',
      'alta (privada)': 'healthHigh',
      'média (SUS)': 'healthAverageSUS',
      'topo mundial': 'healthHigh',
      // Lifestyle
      'Relaxado': 'lifestyleRelaxed',
      'Vibrante, social': 'lifestyleVibrantSocial',
      'Cultural, gastronómico': 'lifestyleCulturalGastronomic',
      'Organizado': 'lifestyleOrganized',
      'La Dolce Vita': 'lifestyleDolceVita',
      'Equilibrado, bicicletas': 'lifestyleBalancedBikes',
      'Natureza, luxo, ordem': 'lifestyleNatureLuxury',
      'Amigável, pubs, natureza': 'lifestyleFriendlyPubs',
      'Cosmopolita, histórico': 'lifestyleCosmopolitanHistoric',
      'Consumista, dinâmico': 'lifestyleDynamic',
      'Natureza, equilíbrio': 'lifestyleNatureBalance',
      'Praia, outdoor, relaxado': 'lifestyleBeachOutdoor',
      'Social, vibrante': 'lifestyleSocialVibrant',
      // Visa Types
      'Visto D7': 'vistoD7',
      'Visto D2': 'vistoD2',
      'Procura de Trabalho': 'procuraTrabalho',
      'Nómada Digital': 'nomadaDigital',
      'Residência Não Lucrativa': 'residenciaNaoLucrativa',
      'Trabalho': 'vistoTrabalho',
      'Passeport Talent': 'passeportTalent',
      'Estudante': 'vistoEstudante',
      'Blue Card': 'blueCard',
      'Busca de Emprego': 'buscaEmprego',
      'Chancenkarte': 'chancenkarte',
      'Trabalho Autónomo': 'trabalhoAutonomo',
      'Investidor': 'investidor',
      'Highly Skilled Migrant': 'highlySkilledMigrant',
      'DAFT': 'daft',
      'Critical Skills': 'criticalSkills',
      'Skilled Worker': 'skilledWorker',
      'Health and Care': 'healthAndCare',
      'H1-B': 'h1b',
      'L1': 'l1',
      'EB-2 NIW': 'eb2niw',
      'Green Card': 'greenCard',
      'Express Entry': 'expressEntry',
      'PNP': 'pnp',
      'Estudo': 'vistoEstudo',
      'Skilled Independent': 'skilledIndependent',
      'Employer Sponsored': 'employerSponsored',
      'Working Holiday': 'workingHoliday',
      'Mercosul': 'mercosul',
      'Golden Visa': 'goldenVisa',
      'Work Visa': 'vistoTrabalho',
      'Freelance': 'freelance',
      'Highly Skilled': 'highlySkilledMigrant',
      'Student': 'vistoEstudante',
      'Employment Pass': 'highlySkilledMigrant',
      'S Pass': 'vistoTrabalho',
      'EntrePass': 'investidor',
      // Challenges
      'Burocracia lenta': 'slowBureaucracy',
      'Salários baixos': 'lowSalaries',
      'Custo de habitação': 'housingCost',
      'Desemprego jovem': 'youthUnemployment',
      'Burocracia': 'bureaucracy',
      'Calor extremo no verão': 'extremeSummerHeat',
      'Idioma difícil': 'difficultLanguage',
      'Custo em Paris': 'costInParis',
      'Greves frequentes': 'frequentStrikes',
      'Burocracia extrema': 'extremeBureaucracy',
      'Idioma': 'language',
      'Economia estagnada': 'stagnantEconomy',
      'Crise de habitação': 'housingCrisis',
      'Custo de vida': 'costOfLiving',
      'Clima cinzento': 'greyWeather',
      'Custo de vida extremo': 'extremeCostOfLiving',
      'Integração social': 'socialIntegration',
      'Regras rígidas': 'strictRules',
      'Transportes públicos': 'publicTransport',
      'Processo de visto caro': 'expensiveVisaProcess',
      'Clima': 'climate',
      'Custo de saúde': 'healthcareCost',
      'Vistos complexos': 'complexVisas',
      'Distâncias longas': 'longDistances',
      'Clima extremo': 'extremeClimate',
      'Competição imigração': 'immigrationCompetition',
      'Distância geográfica': 'geographicDistance',
      'Rigor imigratório': 'immigrationRigor',
      'Insegurança': 'insecurity',
      'Instabilidade económica': 'economicInstability',
      'Serviços públicos': 'publicServices',
      'Leis locais rigorosas': 'strictLocalLaws',
      'Idioma complexo': 'complexLanguage',
      'Cultura de trabalho exaustiva': 'exhaustingWorkCulture',
      'Desastres naturais': 'naturalDisasters',
      'Leis muito rígidas': 'veryStrictLaws',
      'Ritmo acelerado': 'fastPace',
      'Calor extremo': 'extremeSummerHeat',
    };

    const key = mapping[value] || value;
    return t(key) || value;
  };

  const translateCountryName = (name: string) => {
    const mapping: Record<string, string> = {
      'Portugal': 'portugal',
      'Espanha': 'spain',
      'França': 'france',
      'Alemanha': 'germany',
      'Itália': 'italy',
      'Países Baixos': 'netherlands',
      'Suíça': 'switzerland',
      'Irlanda': 'ireland',
      'Reino Unido': 'unitedKingdom',
      'Estados Unidos': 'unitedStates',
      'Canadá': 'canada',
      'Austrália': 'australia',
      'Brasil': 'brazil',
      'Emirados Árabes Unidos': 'uae',
      'Japão': 'japan',
      'Singapura': 'singapore',
      'Bélgica': 'belgium',
    };
    const key = mapping[name];
    return key ? t(key) : name;
  };

  const STATS = [
    { label: t('availableCountries'), value: '43', color: 'text-foreground' },
    { label: t('continents'), value: '5', color: 'text-foreground' },
    { label: t('visaTypes'), value: '120+', color: 'text-foreground' },
    { label: t('successRate'), value: '85%', color: 'text-foreground' },
  ];

  // Countries data imported from external file
    const filteredCountries = COUNTRIES.filter(country => {
    const matchesSearch = country.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
                         country.capital.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesContinent = selectedContinent === 'all' || country.continent === selectedContinent;
    const matchesCost = selectedCost === 'all' || country.cost.includes(selectedCost);
    
    return matchesSearch && matchesContinent && matchesCost;
  }).sort((a, b) => {
    if (sortByPopularity) {
      return parseFloat(b.popularity) - parseFloat(a.popularity);
    }
    return 0;
  });

  const continents = Array.from(new Set(COUNTRIES.map(c => c.continent)));
  const costs = ['Baixo', 'Médio', 'Alto', 'Extremo'];

  return (
    // One column of lists like a phone's settings (the owner, 2026-10-24): the filters, the
    // numbers, then every destination as a row that opens its details.
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="relative z-10 mx-auto max-w-2xl px-1 pb-32 sm:px-4">
        <PageHeader
          backTo="/"
          title={t('destinationCountries')}
          right={
            <button
              type="button"
              onClick={() => setSortByPopularity(!sortByPopularity)}
              aria-pressed={sortByPopularity}
              aria-label={t('popularFirst')}
              title={t('popularFirst')}
              className={cn('ui-control', sortByPopularity && 'ui-control--primary')}
            >
              <TrendingUp size={18} />
            </button>
          }
        />
        <div className="ui-list-page">
        <PageFilterBar
          label={t('filters') || 'Filtrar por:'}
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={t('searchCountries') || 'Procurar país...'}
        >
          <select value={selectedContinent} onChange={(e) => setSelectedContinent(e.target.value)} className={filterSelectClassName}>
            <option value="all">{t('allContinents') || 'Todos os Continentes'}</option>
            {continents.map(c => <option key={c} value={c}>{translateValue(c)}</option>)}
          </select>
          <select value={selectedCost} onChange={(e) => setSelectedCost(e.target.value)} className={filterSelectClassName}>
            <option value="all">{t('anyCost') || 'Qualquer Custo'}</option>
            {costs.map(c => <option key={c} value={c}>{translateValue(c)}</option>)}
          </select>
        </PageFilterBar>

        <section>
          <h2 className="ui-list-heading">{t('hubStatistics')}</h2>
          <div className="ui-card">
            {STATS.map((stat, index) => (
              <div key={index} className="ui-list-row">
                <span className="ui-list-main ui-list-title">{t(stat.label)}</span>
                <span className="ui-list-value">{stat.value}</span>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h2 className="ui-list-heading">{filteredCountries.length} {t('countriesFound')}</h2>
          <div className="ui-card">
            {filteredCountries.map((country) => (
              <button key={country.id} type="button" className="ui-list-row" onClick={() => setExpandedCountry(country.id)}>
                <span className="my-group-flag text-sm font-bold" aria-hidden="true">{country.code}</span>
                <span className="ui-list-main">
                  <span className="ui-list-title">{translateCountryName(country.name)}</span>
                  <span className="ui-list-desc">{country.capital} — {translateValue(country.continent)}</span>
                  <span className="ui-list-desc">{translateValue(country.cost)} — {country.successRate}</span>
                </span>
                <ChevronRight className="ui-list-chevron" aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>
        </div>

        {/* Details Modal */}
        <AnimatePresence>
          {COUNTRIES.filter(c => c.id === expandedCountry).map(country => (
            <div key={country.id} className="fixed inset-0 z-[999] flex items-center justify-center p-4 md:p-6 bg-black/85 backdrop-blur-sm">
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 20 }}
                transition={{ type: 'spring', damping: 25, stiffness: 300 }}
                className="ui-liquid-dialog w-full max-w-4xl max-h-[85vh] overflow-hidden flex flex-col text-left relative z-[1000]"
              >
                <button 
                  onClick={() => setExpandedCountry(null)}
                  className="absolute right-5 top-5 z-10 p-3 bg-surface border border-border hover:bg-surface-2 rounded-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                  <X size={14} />
                </button>

                <div className="p-6 border-b border-border flex items-center gap-6 shrink-0">
                  <div className="w-16 h-16 rounded-sm bg-background border border-border flex items-center justify-center text-2xl font-semibold text-foreground select-none">
                    {country.code}
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-foreground leading-none">
                      {translateCountryName(country.name)}
                    </h2>
                    <div className="flex items-center gap-3 mt-2.5">
                      <span className="text-sm font-semibold text-muted-foreground">{country.capital}</span>
                      <div className="w-1 h-1 bg-border" />
                      <span className="text-sm font-semibold text-accent">{translateValue(country.continent)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex-grow overflow-y-auto p-6 custom-scrollbar">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                    {/* Cost of Living */}
                    <div className="space-y-3">
                      <div className="flex items-center gap-2.5 text-accent">
                        <div className="w-7 h-7 rounded-sm bg-accent/10 border border-accent/20 flex items-center justify-center shrink-0">
                          <DollarSign size={13} />
                        </div>
                        <h4 className="text-sm font-semibold">{t('costOfLiving')}</h4>
                      </div>
                      <div className="space-y-4 bg-surface p-5 rounded-sm border border-border min-h-[155px] flex flex-col justify-center">
                        <div className="flex flex-col">
                          <span className="text-xs text-muted-foreground font-semibold mb-1">{t('monthlySingle')}</span>
                          <span className="text-xs font-semibold text-foreground">{country.details.costOfLiving.monthlySingle}</span>
                        </div>
                        <div className="flex flex-col mt-3">
                          <span className="text-xs text-muted-foreground font-semibold mb-1">{t('rentCenter')}</span>
                          <span className="text-xs font-semibold text-foreground">{country.details.costOfLiving.rentCenter}</span>
                        </div>
                      </div>
                    </div>

                    {/* Job Market */}
                    <div className="space-y-3">
                      <div className="flex items-center gap-2.5 text-accent">
                        <div className="w-7 h-7 rounded-sm bg-accent/10 border border-accent/20 flex items-center justify-center shrink-0">
                          <Briefcase size={13} />
                        </div>
                        <h4 className="text-sm font-semibold">{t('jobMarket')}</h4>
                      </div>
                      <div className="space-y-4 bg-surface p-5 rounded-sm border border-border min-h-[155px] flex flex-col justify-center">
                        <div className="flex flex-col">
                          <span className="text-xs text-muted-foreground font-semibold mb-1">{t('averageSalary')}</span>
                          <span className="text-xs font-semibold text-foreground">{country.details.jobMarket.averageSalary}</span>
                        </div>
                        <div className="flex flex-col mt-3">
                          <span className="text-xs text-muted-foreground font-semibold mb-1">{t('requiredLanguage')}</span>
                          <span className="text-xs font-semibold text-foreground truncate" title={country.details.jobMarket.requiredLanguage}>{country.details.jobMarket.requiredLanguage}</span>
                        </div>
                      </div>
                    </div>

                    {/* Security */}
                    <div className="space-y-3">
                      <div className="flex items-center gap-2.5 text-accent">
                        <div className="w-7 h-7 rounded-sm bg-accent/10 border border-accent/20 flex items-center justify-center shrink-0">
                          <Shield size={13} />
                        </div>
                        <h4 className="text-sm font-semibold">{t('security')}</h4>
                      </div>
                      <div className="space-y-4 bg-surface p-5 rounded-sm border border-border min-h-[155px] flex flex-col justify-center">
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-muted-foreground font-semibold">{t('level')} (0-10)</span>
                          <span className="text-xl font-semibold text-accent">{country.details.security.level}</span>
                        </div>
                      </div>
                    </div>

                    {/* Immigration */}
                    <div className="space-y-3">
                      <div className="flex items-center gap-2.5 text-accent">
                        <div className="w-7 h-7 rounded-sm bg-accent/10 border border-accent/20 flex items-center justify-center shrink-0">
                          <FileText size={13} />
                        </div>
                        <h4 className="text-sm font-semibold">{t('immigration')}</h4>
                      </div>
                      <div className="space-y-4 bg-surface p-5 rounded-sm border border-border min-h-[155px] flex flex-col justify-center">
                        <div className="flex flex-col">
                          <span className="text-xs text-muted-foreground font-semibold mb-1">{t('ease')}</span>
                          <span className="text-xs font-semibold text-foreground">{translateValue(country.details.immigrationEase.level)}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="p-4 border-t border-border flex justify-center items-center">
                  <div className="flex gap-1">
                    {[...Array(5)].map((_, i) => (
                      <Star key={i} size={14} className={cn("fill-current", i < Math.floor(parseFloat(country.popularity)/2) ? "text-accent" : "text-border")} />
                    ))}
                  </div>
                </div>
              </motion.div>
            </div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
