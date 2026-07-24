import { mockInstitutions } from '../data/mockEducationData';
import React, { useState, useEffect } from 'react';
import { Search, MapPin, GraduationCap, Building2, Globe, ArrowRight, Filter, Loader2, ExternalLink, X, Baby, Book, Wrench, Award, Heart, BookOpen, Languages, Users, Calendar } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import { motion, AnimatePresence } from 'motion/react';
import { useSearchParams, Link } from 'react-router-dom';
import { CardSkeleton } from '../components/ui/Skeleton';

export interface Institution {
  id: string;
  name: string;
  category: string;
  description: string;
  country: string;
  city: string;
  price_level: string;
  official_link: string;
  amenities: string[];
  admission_requirements: string[];
  application_dates: string;
  contact_email: string;
  phone: string;
  founded?: string;
  ranking?: string;
  curriculum?: string;
  languages?: string[];
}

export function EducationPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const categoryParam = searchParams.get('category') || 'all';
  
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState(categoryParam);
  const [selectedCountry, setSelectedCountry] = useState('all');
  const [selectedPriceLevel, setSelectedPriceLevel] = useState('all');
  const [selectedInstitution, setSelectedInstitution] = useState<Institution | null>(null);
  
  const { t } = useLanguage();
  const { addToast } = useToast();

  const countries = Array.from(new Set(institutions.map(inst => inst.country))).filter(Boolean);

  const eduCategories = [
    { id: 'all', label: t('all'), icon: GraduationCap },
    { id: 'infantil', label: t('eduInfantil'), icon: Baby },
    { id: 'primaria', label: t('eduPrimaria'), icon: Book },
    { id: 'secundaria', label: t('eduSecundaria'), icon: BookOpen },
    { id: 'tecnico', label: t('eduTecnico'), icon: Wrench },
    { id: 'superior', label: t('eduSuperior'), icon: GraduationCap },
    { id: 'linguas', label: t('eduLinguas'), icon: Languages },
    { id: 'especializada', label: t('eduEspecializada'), icon: Award },
    { id: 'especial', label: t('eduEspecial'), icon: Heart },
    { id: 'adultos', label: t('eduAdultos'), icon: Users },
  ];

  const eduFilters = [
    { id: 'most_known', label: t('mostKnown') },
    { id: 'cheapest', label: t('cheapest') },
    { id: 'portuguesas', label: t('portuguesas') },
    { id: 'francesas', label: t('francesas') },
    { id: 'usa', label: t('usa') },
    { id: 'brazil', label: t('brazilian') },
    { id: 'canada', label: t('canadian') },
    { id: 'england', label: t('british') },
    { id: 'china', label: t('chinese') },
    { id: 'south_africa', label: t('southAfricanEduc') },
    { id: 'spain', label: t('spanish') },
    { id: 'germany', label: t('german') },
    { id: 'ireland', label: t('irish') },
  ];

  // Rich mock data imported from external file


  useEffect(() => {
    setInstitutions(mockInstitutions);
    setLoading(false);
  }, []);

  useEffect(() => {
    setSelectedCategory(categoryParam);
  }, [categoryParam]);

  const filteredInstitutions = institutions.filter(inst => {
    const matchesSearch = 
      inst.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      inst.city.toLowerCase().includes(searchTerm.toLowerCase()) ||
      inst.country.toLowerCase().includes(searchTerm.toLowerCase());
    
    const matchesCategory = selectedCategory === 'all' || inst.category === selectedCategory;
    const matchesCountry = selectedCountry === 'all' || inst.country === selectedCountry;
    const matchesPrice = selectedPriceLevel === 'all' || inst.price_level === selectedPriceLevel;
    
    return matchesSearch && matchesCategory && matchesCountry && matchesPrice;
  });

  return (
    <div className="min-h-screen bg-[#0a0a0b] pb-20 text-white">
      <div className="max-w-7xl mx-auto px-4 relative z-10">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12 py-8 border-b border-[#343536]">
          <div className="flex items-center gap-6">
            <div className="w-16 h-16 bg-[#1d9bf0]/10 rounded-sm flex items-center justify-center border border-[#1d9bf0]/20">
              <GraduationCap size={32} className="text-[#1d9bf0]" />
            </div>
            <div>
              <h1 className="text-[15px] font-black uppercase tracking-widest text-white mb-2 italic">
                {t('eduInstitutions')}
              </h1>
              <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest italic leading-relaxed">
                {t('educationDesc')}
              </p>
            </div>
          </div>
        </div>

        {/* Search and Filters */}
        <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-4 flex flex-col md:flex-row gap-4 items-center justify-between shadow-md mb-6">
          <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
            <span className="text-gray-400 text-xs font-bold flex items-center gap-1.5 bg-[#272729] px-3 py-1.5 rounded-sm border border-[#343536]">
              <Filter size={13} className="text-[#1d9bf0]" />
              {t('filters') || 'Filtrar por:'}
            </span>
            
            {/* Country Filter */}
            <select 
              value={selectedCountry} 
              onChange={(e) => setSelectedCountry(e.target.value)}
              className="bg-[#1a1a1b] border border-[#343536] hover:border-gray-500 rounded-sm text-xs px-3 py-1.5 text-white focus:outline-none focus:ring-1 focus:ring-[#1d9bf0] cursor-pointer"
            >
              <option value="all">{t('allCountries') || 'Todos os Países'}</option>
              {countries.map(country => (
                <option key={country} value={country}>{country}</option>
              ))}
            </select>

            {/* Price Level Filter */}
            <select 
              value={selectedPriceLevel} 
              onChange={(e) => setSelectedPriceLevel(e.target.value)}
              className="bg-[#1a1a1b] border border-[#343536] hover:border-gray-500 rounded-sm text-xs px-3 py-1.5 text-white focus:outline-none focus:ring-1 focus:ring-[#1d9bf0] cursor-pointer"
            >
              <option value="all">{t('anyCost') || 'Qualquer Custo'}</option>
              <option value="€">€ (Económico)</option>
              <option value="€€">€€ (Médio)</option>
              <option value="€€€">€€€ (Premium)</option>
            </select>
          </div>

          {/* Search Bar */}
          <div className="relative w-full md:w-72">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input 
              type="text" 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('searchInstitutions') || 'Pesquisar instituições...'}
              className="w-full bg-[#1a1a1b] border border-[#343536] hover:border-gray-500 focus:border-[#1d9bf0] focus:outline-none rounded-sm text-xs pl-9 pr-3 py-1.5 text-white transition-all placeholder:text-gray-500"
            />
            {searchTerm && (
              <button onClick={() => setSearchTerm('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white">
                <X size={12} />
              </button>
            )}
          </div>
        </div>
        
        <div className="mt-6 flex items-center gap-3 overflow-x-auto no-scrollbar pb-2 mb-12">
          {eduCategories.map((cat) => (
            <button
              key={cat.id}
              onClick={() => {
                setSelectedCategory(cat.id);
                setSearchParams({ category: cat.id });
              }}
              className={cn(
                "flex items-center gap-2 px-5 py-3 rounded-sm text-[10px] font-black uppercase tracking-widest transition-all whitespace-nowrap border shrink-0 italic",
                selectedCategory === cat.id 
                  ? "bg-[#1d9bf0] border-[#1d9bf0] text-black" 
                  : "bg-[#1a1a1b] border-[#343536] text-[#818384] hover:bg-[#272729]"
              )}
            >
              <cat.icon size={14} className={cn(selectedCategory === cat.id ? "text-white" : "text-[#1d9bf0]")} />
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 relative z-20">
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-8">
            {Array.from({ length: 6 }).map((_, i) => (
              <CardSkeleton key={i} />
            ))}
          </div>
        ) : filteredInstitutions.length === 0 ? (
          <div className="py-24 text-center bg-[#1a1a1b] rounded-sm border border-dashed border-[#343536]">
            <GraduationCap className="mx-auto text-[#818384] mb-6 opacity-40" size={64} />
            <h3 className="text-xl font-black text-white mb-2 uppercase tracking-widest italic">{t('noInstitutionFound')}</h3>
            <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest opacity-70 italic">{t('tryChangingFilters')}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-8">
            {filteredInstitutions.map((inst, index) => (
              <motion.div 
                key={inst.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.05 }}
                className="group bg-[#1a1a1b] rounded-sm overflow-hidden border border-[#343536] hover:border-[#1d9bf0]/30 transition-all duration-300 flex flex-col shadow-sm"
              >
                <div className="p-6 flex-1 flex flex-col">
                  <div className="flex items-center justify-between mb-4">
                    <span className="bg-[#1d9bf0]/10 text-[#1d9bf0] text-[8px] font-black uppercase tracking-widest px-2 py-1 rounded-sm border border-[#1d9bf0]/20 italic">
                      {eduCategories.find(c => c.id === inst.category)?.label}
                    </span>
                    <span className="text-[10px] font-black text-[#818384] uppercase tracking-widest italic">
                       {inst.price_level}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-[#1d9bf0] text-[9px] font-black uppercase tracking-widest mb-3 italic">
                    <MapPin size={14} />
                    <span>{inst.city}, {inst.country}</span>
                  </div>
                  <h3 className="text-[14px] font-black mb-4 line-clamp-1 group-hover:text-[#1d9bf0] transition-colors uppercase tracking-widest text-white italic">
                    {inst.name}
                  </h3>
                  <p className="text-[#818384] text-xs font-black uppercase tracking-wider line-clamp-4 mb-6 leading-relaxed opacity-85 italic">
                    {inst.description}
                  </p>
                  
                  <div className="mt-auto space-y-2">
                    <button 
                      onClick={() => setSelectedInstitution(inst)}
                      className="w-full py-4 bg-[#272729] border border-[#343536] hover:bg-[#343536] text-white font-black text-[10px] uppercase tracking-widest rounded-sm transition-all flex items-center justify-center gap-2 focus:outline-none italic"
                    >
                      {t('viewDetails')}
                      <ArrowRight size={14} />
                    </button>
                    <a 
                      href={inst.official_link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full py-4 bg-[#1d9bf0] hover:opacity-90 text-black font-black text-[10px] uppercase tracking-widest rounded-sm transition-all flex items-center justify-center gap-2 focus:outline-none italic"
                    >
                      {t('officialWebsite')}
                      <ExternalLink size={14} />
                    </a>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </div>

      <AnimatePresence>
        {selectedInstitution && (
          <InstitutionDetailModal 
            institution={selectedInstitution} 
            onClose={() => setSelectedInstitution(null)} 
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function InstitutionDetailModal({ institution, onClose }: { institution: Institution; onClose: () => void }) {
  const { t } = useLanguage();
  const categories = [
    { id: 'all', label: t('all'), icon: GraduationCap },
    { id: 'infantil', label: t('eduInfantil'), icon: Baby },
    { id: 'primaria', label: t('eduPrimaria'), icon: Book },
    { id: 'secundaria', label: t('eduSecundaria'), icon: BookOpen },
    { id: 'tecnico', label: t('eduTecnico'), icon: Wrench },
    { id: 'superior', label: t('eduSuperior'), icon: GraduationCap },
    { id: 'linguas', label: t('eduLinguas'), icon: Languages },
    { id: 'especializada', label: t('eduEspecializada'), icon: Award },
    { id: 'especial', label: t('eduEspecial'), icon: Heart },
    { id: 'adultos', label: t('eduAdultos'), icon: Users },
  ];
  
  const currentCategory = categories.find(c => c.id === institution.category);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <motion.div 
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/95 backdrop-blur-md"
      />
      <motion.div 
        initial={{ opacity: 0, scale: 0.9, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.9, y: 20 }}
        className="relative w-full max-w-5xl bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden max-h-[90vh] flex flex-col shadow-2xl"
      >
        <div className="p-6 border-b border-[#343536] flex items-center justify-between bg-[#1a1a1b]">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-sm bg-[#1d9bf0]/10 flex items-center justify-center border border-[#1d9bf0]/20 shrink-0">
               {currentCategory && <currentCategory.icon size={24} className="text-[#1d9bf0]" />}
            </div>
            <div>
              <h2 className="text-[16px] font-black text-white uppercase tracking-widest italic">
                {institution.name}
              </h2>
              <div className="flex items-center gap-2 text-[#818384] text-[9px] font-black uppercase tracking-widest italic mt-1">
                <MapPin size={12} className="text-[#1d9bf0]" />
                {institution.city}, {institution.country}
              </div>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="p-2 hover:bg-white/5 text-[#818384] hover:text-white rounded-sm transition-all focus:outline-none border border-transparent hover:border-[#343536]"
          >
            <X size={24} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-8 lg:p-12 bg-[#1a1a1b] custom-scrollbar">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-12">
            <div className="lg:col-span-2 space-y-10">
              <section className="space-y-4">
                <h4 className="text-[10px] font-black uppercase tracking-widest text-[#1d9bf0] flex items-center gap-2 italic">
                  <Building2 size={16} />
                  {t('aboutInstitution')}
                </h4>
                <p className="text-[#818384] text-[11px] font-black uppercase tracking-widest leading-relaxed opacity-95 italic">
                  {institution.description}
                </p>
                <div className="flex flex-wrap gap-2">
                   {institution.founded && (
                      <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-[#272729] border border-[#343536] rounded-sm text-[9px] font-black uppercase tracking-widest text-[#818384] italic">
                          {t('foundedIn')}: {institution.founded}
                      </div>
                   )}
                   {institution.ranking && (
                      <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 rounded-sm text-[9px] font-black uppercase tracking-widest text-[#1d9bf0] italic">
                          {t('rankingLabel')}: {institution.ranking}
                      </div>
                   )}
                   {institution.curriculum && (
                      <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-[#272729] border border-[#343536] rounded-sm text-[9px] font-black uppercase tracking-widest text-[#818384] italic">
                          {t('curriculumLabel')}: {institution.curriculum}
                      </div>
                   )}
                </div>
              </section>

              <section className="space-y-4">
                <h4 className="text-[10px] font-black uppercase tracking-widest text-[#1d9bf0] flex items-center gap-2 italic">
                   <Filter size={16} />
                   {t('admissionRequirements')}
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {institution.admission_requirements?.map((req, idx) => (
                    <div key={idx} className="flex items-center gap-3 p-4 rounded-sm bg-[#272729] border border-[#343536]">
                      <div className="w-1.5 h-1.5 rounded-full bg-[#1d9bf0]" />
                      <span className="text-[9px] font-black text-white/90 uppercase tracking-widest italic">{req}</span>
                    </div>
                  ))}
                </div>
              </section>

              <section className="space-y-4">
                <h4 className="text-[10px] font-black uppercase tracking-widest text-[#1d9bf0] flex items-center gap-2 italic">
                  <Languages size={16} />
                  {t('instructionLanguages')}
                </h4>
                <div className="flex flex-wrap gap-2">
                  {institution.languages?.map((lang, idx) => (
                    <span key={idx} className="px-3 py-1.5 rounded-sm bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 text-[9px] font-black text-[#1d9bf0] uppercase tracking-widest italic">
                       {lang}
                    </span>
                  ))}
                </div>
              </section>

              <section className="space-y-4">
                <h4 className="text-[10px] font-black uppercase tracking-widest text-[#1d9bf0] flex items-center gap-2 italic">
                  <Wrench size={16} />
                  {t('campusResources')}
                </h4>
                <div className="flex flex-wrap gap-2">
                  {institution.amenities.map((item, idx) => (
                    <span key={idx} className="px-3 py-1.5 rounded-sm bg-[#272729] border border-[#343536] text-[9px] font-black text-[#818384] uppercase tracking-widest italic">
                       {item}
                    </span>
                  ))}
                </div>
              </section>
            </div>

            <div className="space-y-8">
              <div className="p-6 bg-[#272729] rounded-sm border border-[#343536] space-y-6 shadow-sm">
                <div>
                  <h5 className="text-[9px] font-black uppercase tracking-widest text-[#1d9bf0] mb-3 italic">{t('contactInfo')}</h5>
                  <div className="space-y-3">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-sm bg-[#1a1a1b] border border-[#343536] flex items-center justify-center">
                        <Globe size={14} className="text-[#818384]" />
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[8px] text-[#818384] font-black uppercase tracking-widest italic">Email</span>
                        <span className="text-[10px] font-bold text-white break-all italic">{institution.contact_email}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-sm bg-[#1a1a1b] border border-[#343536] flex items-center justify-center">
                        <Users size={14} className="text-[#818384]" />
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[8px] text-[#818384] font-black uppercase tracking-widest italic">{t('phone')}</span>
                        <span className="text-[10px] font-bold text-white italic">{institution.phone}</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div>
                  <h5 className="text-[9px] font-black uppercase tracking-widest text-[#1d9bf0] mb-3 italic">{t('nextDates')}</h5>
                  <div className="p-3 bg-[#1a1a1b] rounded-sm border border-[#343536] flex items-center gap-3">
                    <Calendar size={16} className="text-[#1d9bf0]" />
                    <span className="text-[10px] text-white font-black uppercase tracking-widest italic">{institution.application_dates}</span>
                  </div>
                </div>

                <a 
                  href={institution.official_link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-4 bg-[#1d9bf0] hover:opacity-90 text-black rounded-sm font-black text-[10px] uppercase tracking-widest transition-all flex items-center justify-center gap-2 focus:outline-none italic"
                >
                  {t('visitWebsite')}
                  <ExternalLink size={16} />
                </a>
              </div>

              <div className="p-6 bg-[#1d9bf0]/5 rounded-sm border border-[#1d9bf0]/10">
                <p className="text-[10px] font-black text-[#818384] uppercase tracking-widest leading-relaxed text-center italic">
                   {t('needHelpApplication')}
                </p>
                <button 
                    onClick={onClose}
                    className="w-full mt-4 py-4 bg-[#1a1a1b] hover:bg-[#272729] text-white text-[10px] font-black uppercase tracking-widest rounded-sm transition-all border border-[#343536] focus:outline-none italic"
                >
                    {t('closeDetails')}
                </button>
              </div>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
