import { COUNTRIES } from '../data/mockCountriesData';
import React, { useState } from 'react';
import { 
  Globe, Search, ChevronDown, Heart, ArrowRight, Star, Users, Sun, 
  DollarSign, TrendingUp, Briefcase, Home, Shield, Activity, Smile, 
  AlertTriangle, FileText, X, ChevronUp, Info, Filter
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useParams, Link } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { cn } from '../lib/utils';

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
    { label: t('availableCountries'), value: '43', color: 'text-white' },
    { label: t('continents'), value: '5', color: 'text-white' },
    { label: t('visaTypes'), value: '120+', color: 'text-white' },
    { label: t('successRate'), value: '85%', color: 'text-white' },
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
    <div className="min-h-screen bg-[#0a0a0b] text-white">
      <div className="max-w-7xl mx-auto px-4 relative z-10">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12 py-8 border-b border-[#343536]">
          <div className="flex items-center gap-6">
            <div className="w-16 h-16 bg-[#1d9bf0]/10 rounded-sm flex items-center justify-center border border-[#1d9bf0]/20">
              <Globe size={32} className="text-[#1d9bf0]" />
            </div>
            <div>
              <h1 className="text-[15px] font-black uppercase tracking-widest text-white mb-2 italic">
                {t('destinationCountries')}
              </h1>
              <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest italic leading-relaxed">
                {t('exploreDestinations')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4">
             <button 
               onClick={() => setSortByPopularity(!sortByPopularity)}
               className={cn(
                 "px-6 py-4 rounded-sm text-[10px] font-black uppercase tracking-widest border transition-all flex items-center gap-3 italic",
                 sortByPopularity 
                  ? "bg-[#1d9bf0] border-[#1d9bf0] text-black shadow-sm" 
                  : "bg-[#1a1a1b] border-[#343536] text-[#818384] hover:bg-white/5"
               )}
             >
               <TrendingUp size={16} />
               {t('popularFirst')}
             </button>
          </div>
        </div>

        {/* Filters */}
        <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-4 flex flex-col md:flex-row gap-4 items-center justify-between shadow-md mb-12">
          <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
            <span className="text-gray-400 text-xs font-bold flex items-center gap-1.5 bg-[#272729] px-3 py-1.5 rounded-sm border border-[#343536]">
              <Filter size={13} className="text-[#1d9bf0]" />
              {t('filters') || 'Filtrar por:'}
            </span>
            
            {/* Continent Filter */}
            <select 
              value={selectedContinent} 
              onChange={(e) => setSelectedContinent(e.target.value)}
              className="bg-[#1a1a1b] border border-[#343536] hover:border-gray-500 rounded-sm text-xs px-3 py-1.5 text-white focus:outline-none focus:ring-1 focus:ring-[#1d9bf0] cursor-pointer"
            >
              <option value="all">{t('allContinents') || 'Todos os Continentes'}</option>
              {continents.map(c => <option key={c} value={c}>{translateValue(c)}</option>)}
            </select>

            {/* Cost Filter */}
            <select 
              value={selectedCost} 
              onChange={(e) => setSelectedCost(e.target.value)}
              className="bg-[#1a1a1b] border border-[#343536] hover:border-gray-500 rounded-sm text-xs px-3 py-1.5 text-white focus:outline-none focus:ring-1 focus:ring-[#1d9bf0] cursor-pointer"
            >
              <option value="all">{t('anyCost') || 'Qualquer Custo'}</option>
              {costs.map(c => <option key={c} value={c}>{translateValue(c)}</option>)}
            </select>
          </div>

          {/* Search Bar */}
          <div className="relative w-full md:w-72">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input 
              type="text" 
              placeholder={t('searchCountries') || 'Procurar país...'}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-[#1a1a1b] border border-[#343536] hover:border-gray-500 focus:border-[#1d9bf0] focus:outline-none rounded-sm text-xs pl-9 pr-3 py-1.5 text-white transition-all placeholder:text-gray-500"
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white">
                <X size={12} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Stats Grid */}
      <div className="max-w-7xl mx-auto px-4 relative z-20 grid grid-cols-2 md:grid-cols-4 gap-4 mb-20">
        {STATS.map((stat, index) => (
          <motion.div
            key={stat.label}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.1 }}
            className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-8 hover:border-[#1d9bf0]/30 transition-all group shadow-sm"
          >
            <div className={`text-3xl font-black mb-1 group-hover:scale-105 transition-transform ${stat.color === 'text-blue-500' ? 'text-[#1d9bf0]' : stat.color}`}>{stat.value}</div>
            <div className="text-[#818384] text-[10px] font-black uppercase tracking-widest italic">{t(stat.label)}</div>
          </motion.div>
        ))}
      </div>

      <div className="max-w-7xl mx-auto px-4 pb-32 space-y-10">
        <div className="flex items-center justify-between mb-2 px-4 italic">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 bg-[#1d9bf0] rounded-full animate-pulse" />
            <span className="text-[#818384] text-[10px] font-black uppercase tracking-widest opacity-90">{filteredCountries.length} {t('countriesFound')}</span>
          </div>
        </div>

        {/* Country Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {filteredCountries.map((country, index) => (
          <motion.div
            layout
            key={country.id}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.05 }}
            className="group bg-[#1a1a1b] rounded-sm border border-[#343536] overflow-hidden hover:border-[#1d9bf0]/30 transition-all duration-300 flex flex-col shadow-sm"
          >
            <div 
              className="p-6 cursor-pointer flex flex-col gap-6 flex-grow"
              onClick={() => setExpandedCountry(country.id)}
            >
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-sm bg-[#1a1a1b] border border-[#343536] flex items-center justify-center text-2xl shadow-sm group-hover:scale-105 transition-transform duration-500 shrink-0 font-black italic text-white">
                  {country.code}
                </div>
                
                <div className="flex-1 min-w-0">
                  <h3 className="text-[13px] font-black uppercase tracking-widest text-white group-hover:text-[#1d9bf0] transition-colors truncate italic">
                    {translateCountryName(country.name)}
                  </h3>
                  <p className="text-[10px] font-black uppercase tracking-widest text-[#818384] truncate italic">{country.capital}</p>
                </div>

                <div className="w-10 h-10 rounded-sm flex items-center justify-center transition-all bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] text-[#818384] shrink-0">
                  <ChevronDown size={20} />
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <div className="flex items-center gap-1.5 px-3 py-1.5 bg-[#1a1a1b] border border-[#343536] rounded-sm">
                  <Globe size={12} className="text-[#1d9bf0]" />
                  <span className="text-[9px] font-black uppercase tracking-widest text-[#818384] italic">{translateValue(country.continent)}</span>
                </div>
                <div className="flex items-center gap-1.5 px-3 py-1.5 bg-[#1a1a1b] border border-[#343536] rounded-sm">
                  <DollarSign size={12} className="text-[#1d9bf0]" />
                  <span className="text-[9px] font-black uppercase tracking-widest text-[#818384] italic">{translateValue(country.cost)}</span>
                </div>
                <div className="flex items-center gap-1.5 px-3 py-1.5 bg-[#1a1a1b] border border-[#343536] rounded-sm">
                  <TrendingUp size={12} className="text-[#1d9bf0]" />
                  <span className="text-[9px] font-black uppercase tracking-widest text-[#818384] italic">{country.successRate}</span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-[#343536] mt-auto">
                <div className="flex gap-0.5">
                  {[...Array(5)].map((_, i) => (
                    <Star key={i} size={12} className={cn("fill-current", i < Math.floor(parseFloat(country.popularity)/2) ? "text-[#1d9bf0]" : "text-slate-800")} />
                  ))}
                </div>
                <span className="text-[9px] font-black text-[#818384] uppercase tracking-widest italic">{t('popularity')}</span>
              </div>
            </div>
          </motion.div>
        ))}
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
                className="bg-[#1a1a1b] border border-[#343536] w-full max-w-4xl max-h-[85vh] rounded-sm overflow-hidden flex flex-col text-left relative z-[1000] shadow-2xl"
              >
                <button 
                  onClick={() => setExpandedCountry(null)}
                  className="absolute right-5 top-5 z-10 p-3 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] rounded-sm text-[#818384] hover:text-white transition-colors"
                >
                  <X size={14} />
                </button>

                <div className="p-6 border-b border-[#343536] flex items-center gap-6 bg-[#1a1a1b] shrink-0">
                  <div className="w-16 h-16 rounded-sm bg-[#030303] border border-[#343536] flex items-center justify-center text-2xl font-black italic text-white shadow-md select-none">
                    {country.code}
                  </div>
                  <div>
                    <h2 className="text-sm font-black uppercase tracking-widest italic text-white leading-none">
                      {translateCountryName(country.name)}
                    </h2>
                    <div className="flex items-center gap-3 mt-2.5">
                      <span className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">{country.capital}</span>
                      <div className="w-1 h-1 bg-[#343536]" />
                      <span className="text-[10px] font-black uppercase tracking-widest text-[#1d9bf0] italic">{translateValue(country.continent)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex-grow overflow-y-auto p-6 custom-scrollbar bg-[#030303]">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                    {/* Cost of Living */}
                    <div className="space-y-3">
                      <div className="flex items-center gap-2.5 text-[#1d9bf0]">
                        <div className="w-7 h-7 rounded-sm bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 flex items-center justify-center shrink-0">
                          <DollarSign size={13} />
                        </div>
                        <h4 className="text-[10px] font-black uppercase tracking-widest italic">{t('costOfLiving')}</h4>
                      </div>
                      <div className="space-y-4 bg-[#1a1a1b] p-5 rounded-sm border border-[#343536] min-h-[155px] flex flex-col justify-center">
                        <div className="flex flex-col">
                          <span className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic mb-1">{t('monthlySingle')}</span>
                          <span className="text-xs font-black uppercase tracking-widest text-white italic">{country.details.costOfLiving.monthlySingle}</span>
                        </div>
                        <div className="flex flex-col mt-3">
                          <span className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic mb-1">{t('rentCenter')}</span>
                          <span className="text-xs font-black uppercase tracking-widest text-white italic">{country.details.costOfLiving.rentCenter}</span>
                        </div>
                      </div>
                    </div>

                    {/* Job Market */}
                    <div className="space-y-3">
                      <div className="flex items-center gap-2.5 text-[#1d9bf0]">
                        <div className="w-7 h-7 rounded-sm bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 flex items-center justify-center shrink-0">
                          <Briefcase size={13} />
                        </div>
                        <h4 className="text-[10px] font-black uppercase tracking-widest italic">{t('jobMarket')}</h4>
                      </div>
                      <div className="space-y-4 bg-[#1a1a1b] p-5 rounded-sm border border-[#343536] min-h-[155px] flex flex-col justify-center">
                        <div className="flex flex-col">
                          <span className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic mb-1">{t('averageSalary')}</span>
                          <span className="text-xs font-black uppercase tracking-widest text-white italic">{country.details.jobMarket.averageSalary}</span>
                        </div>
                        <div className="flex flex-col mt-3">
                          <span className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic mb-1">{t('requiredLanguage')}</span>
                          <span className="text-xs font-black uppercase tracking-widest text-white italic truncate" title={country.details.jobMarket.requiredLanguage}>{country.details.jobMarket.requiredLanguage}</span>
                        </div>
                      </div>
                    </div>

                    {/* Security */}
                    <div className="space-y-3">
                      <div className="flex items-center gap-2.5 text-[#1d9bf0]">
                        <div className="w-7 h-7 rounded-sm bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 flex items-center justify-center shrink-0">
                          <Shield size={13} />
                        </div>
                        <h4 className="text-[10px] font-black uppercase tracking-widest italic">{t('security')}</h4>
                      </div>
                      <div className="space-y-4 bg-[#1a1a1b] p-5 rounded-sm border border-[#343536] min-h-[155px] flex flex-col justify-center">
                        <div className="flex items-center justify-between">
                          <span className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic">{t('level')} (0-10)</span>
                          <span className="text-xl font-black italic text-[#1d9bf0]">{country.details.security.level}</span>
                        </div>
                      </div>
                    </div>

                    {/* Immigration */}
                    <div className="space-y-3">
                      <div className="flex items-center gap-2.5 text-[#1d9bf0]">
                        <div className="w-7 h-7 rounded-sm bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 flex items-center justify-center shrink-0">
                          <FileText size={13} />
                        </div>
                        <h4 className="text-[10px] font-black uppercase tracking-widest italic">{t('immigration')}</h4>
                      </div>
                      <div className="space-y-4 bg-[#1a1a1b] p-5 rounded-sm border border-[#343536] min-h-[155px] flex flex-col justify-center">
                        <div className="flex flex-col">
                          <span className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic mb-1">{t('ease')}</span>
                          <span className="text-xs font-black uppercase tracking-widest text-white italic">{translateValue(country.details.immigrationEase.level)}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="p-4 border-t border-[#343536] bg-[#1a1a1b] flex justify-center items-center">
                  <div className="flex gap-1">
                    {[...Array(5)].map((_, i) => (
                      <Star key={i} size={14} className={cn("fill-current", i < Math.floor(parseFloat(country.popularity)/2) ? "text-[#1d9bf0]" : "text-[#343536]")} />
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
