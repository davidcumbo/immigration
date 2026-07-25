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
    <div className="min-h-screen bg-background pb-20 text-foreground">
      <div className="max-w-7xl mx-auto px-4 relative z-10">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12 py-8 border-b border-border">
          <div className="flex items-center gap-6">
            <div className="w-16 h-16 bg-accent/10 rounded-sm flex items-center justify-center border border-accent/20">
              <GraduationCap size={32} className="text-accent" />
            </div>
            <div>
              <h1 className="text-[15px] font-semibold text-foreground mb-2">
                {t('eduInstitutions')}
              </h1>
              <p className="text-muted-foreground text-[10px] font-semibold leading-relaxed">
                {t('educationDesc')}
              </p>
            </div>
          </div>
        </div>

        {/* Search and Filters */}
        <div className="bg-surface border border-border rounded-sm p-4 flex flex-col md:flex-row gap-4 items-center justify-between shadow-md mb-6">
          <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
            <span className="text-gray-400 text-xs font-bold flex items-center gap-1.5 bg-surface-2 px-3 py-1.5 rounded-sm border border-border">
              <Filter size={13} className="text-accent" />
              {t('filters') || 'Filtrar por:'}
            </span>
            
            {/* Country Filter */}
            <select 
              value={selectedCountry} 
              onChange={(e) => setSelectedCountry(e.target.value)}
              className="bg-surface border border-border hover:border-gray-500 rounded-sm text-xs px-3 py-1.5 text-foreground focus:outline-none focus:ring-1 focus:ring-accent cursor-pointer"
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
              className="bg-surface border border-border hover:border-gray-500 rounded-sm text-xs px-3 py-1.5 text-foreground focus:outline-none focus:ring-1 focus:ring-accent cursor-pointer"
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
              className="w-full bg-surface border border-border hover:border-gray-500 focus:border-accent focus:outline-none rounded-sm text-xs pl-9 pr-3 py-1.5 text-foreground transition-all placeholder:text-gray-500"
            />
            {searchTerm && (
              <button onClick={() => setSearchTerm('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-foreground">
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
                "flex items-center gap-2 px-5 py-3 rounded-sm text-[10px] font-semibold transition-all whitespace-nowrap border shrink-0",
                selectedCategory === cat.id 
                  ? "bg-accent border-accent text-accent-foreground" 
                  : "bg-surface border-border text-muted-foreground hover:bg-surface-2"
              )}
            >
              <cat.icon size={14} className={cn(selectedCategory === cat.id ? "text-foreground" : "text-accent")} />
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
          <div className="py-24 text-center bg-surface rounded-sm border border-dashed border-border">
            <GraduationCap className="mx-auto text-muted-foreground mb-6 opacity-40" size={64} />
            <h3 className="text-xl font-semibold text-foreground mb-2">{t('noInstitutionFound')}</h3>
            <p className="text-muted-foreground text-[10px] font-semibold opacity-70">{t('tryChangingFilters')}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-8">
            {filteredInstitutions.map((inst, index) => (
              <motion.div 
                key={inst.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.05 }}
                className="group bg-surface rounded-sm overflow-hidden border border-border hover:border-accent/30 transition-all duration-300 flex flex-col shadow-sm"
              >
                <div className="p-6 flex-1 flex flex-col">
                  <div className="flex items-center justify-between mb-4">
                    <span className="bg-accent/10 text-accent text-[8px] font-semibold px-2 py-1 rounded-sm border border-accent/20">
                      {eduCategories.find(c => c.id === inst.category)?.label}
                    </span>
                    <span className="text-[10px] font-semibold text-muted-foreground">
                       {inst.price_level}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-accent text-[9px] font-semibold mb-3">
                    <MapPin size={14} />
                    <span>{inst.city}, {inst.country}</span>
                  </div>
                  <h3 className="text-[14px] font-semibold mb-4 line-clamp-1 group-hover:text-accent transition-colors text-foreground">
                    {inst.name}
                  </h3>
                  <p className="text-muted-foreground text-xs font-semibold line-clamp-4 mb-6 leading-relaxed opacity-85">
                    {inst.description}
                  </p>
                  
                  <div className="mt-auto space-y-2">
                    <button 
                      onClick={() => setSelectedInstitution(inst)}
                      className="w-full py-4 bg-surface-2 border border-border hover:bg-border text-foreground font-semibold text-[10px] rounded-sm transition-all flex items-center justify-center gap-2 focus:outline-none"
                    >
                      {t('viewDetails')}
                      <ArrowRight size={14} />
                    </button>
                    <a 
                      href={inst.official_link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full py-4 bg-accent hover:opacity-90 text-accent-foreground font-semibold text-[10px] rounded-sm transition-all flex items-center justify-center gap-2 focus:outline-none"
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
        className="relative w-full max-w-5xl bg-surface border border-border rounded-sm overflow-hidden max-h-[90vh] flex flex-col shadow-2xl"
      >
        <div className="p-6 border-b border-border flex items-center justify-between bg-surface">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-sm bg-accent/10 flex items-center justify-center border border-accent/20 shrink-0">
               {currentCategory && <currentCategory.icon size={24} className="text-accent" />}
            </div>
            <div>
              <h2 className="text-[16px] font-semibold text-foreground">
                {institution.name}
              </h2>
              <div className="flex items-center gap-2 text-muted-foreground text-[9px] font-semibold mt-1">
                <MapPin size={12} className="text-accent" />
                {institution.city}, {institution.country}
              </div>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="p-2 hover:bg-foreground/5 text-muted-foreground hover:text-foreground rounded-sm transition-all focus:outline-none border border-transparent hover:border-border"
          >
            <X size={24} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-8 lg:p-12 bg-surface custom-scrollbar">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-12">
            <div className="lg:col-span-2 space-y-10">
              <section className="space-y-4">
                <h4 className="text-[10px] font-semibold text-accent flex items-center gap-2">
                  <Building2 size={16} />
                  {t('aboutInstitution')}
                </h4>
                <p className="text-muted-foreground text-[11px] font-semibold leading-relaxed opacity-95">
                  {institution.description}
                </p>
                <div className="flex flex-wrap gap-2">
                   {institution.founded && (
                      <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-surface-2 border border-border rounded-sm text-[9px] font-semibold text-muted-foreground">
                          {t('foundedIn')}: {institution.founded}
                      </div>
                   )}
                   {institution.ranking && (
                      <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-accent/10 border border-accent/20 rounded-sm text-[9px] font-semibold text-accent">
                          {t('rankingLabel')}: {institution.ranking}
                      </div>
                   )}
                   {institution.curriculum && (
                      <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-surface-2 border border-border rounded-sm text-[9px] font-semibold text-muted-foreground">
                          {t('curriculumLabel')}: {institution.curriculum}
                      </div>
                   )}
                </div>
              </section>

              <section className="space-y-4">
                <h4 className="text-[10px] font-semibold text-accent flex items-center gap-2">
                   <Filter size={16} />
                   {t('admissionRequirements')}
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {institution.admission_requirements?.map((req, idx) => (
                    <div key={idx} className="flex items-center gap-3 p-4 rounded-sm bg-surface-2 border border-border">
                      <div className="w-1.5 h-1.5 rounded-full bg-accent" />
                      <span className="text-[9px] font-semibold text-foreground/90">{req}</span>
                    </div>
                  ))}
                </div>
              </section>

              <section className="space-y-4">
                <h4 className="text-[10px] font-semibold text-accent flex items-center gap-2">
                  <Languages size={16} />
                  {t('instructionLanguages')}
                </h4>
                <div className="flex flex-wrap gap-2">
                  {institution.languages?.map((lang, idx) => (
                    <span key={idx} className="px-3 py-1.5 rounded-sm bg-accent/10 border border-accent/20 text-[9px] font-semibold text-accent">
                       {lang}
                    </span>
                  ))}
                </div>
              </section>

              <section className="space-y-4">
                <h4 className="text-[10px] font-semibold text-accent flex items-center gap-2">
                  <Wrench size={16} />
                  {t('campusResources')}
                </h4>
                <div className="flex flex-wrap gap-2">
                  {institution.amenities.map((item, idx) => (
                    <span key={idx} className="px-3 py-1.5 rounded-sm bg-surface-2 border border-border text-[9px] font-semibold text-muted-foreground">
                       {item}
                    </span>
                  ))}
                </div>
              </section>
            </div>

            <div className="space-y-8">
              <div className="p-6 bg-surface-2 rounded-sm border border-border space-y-6 shadow-sm">
                <div>
                  <h5 className="text-[9px] font-semibold text-accent mb-3">{t('contactInfo')}</h5>
                  <div className="space-y-3">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-sm bg-surface border border-border flex items-center justify-center">
                        <Globe size={14} className="text-muted-foreground" />
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[8px] text-muted-foreground font-semibold">Email</span>
                        <span className="text-[10px] font-bold text-foreground break-all">{institution.contact_email}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-sm bg-surface border border-border flex items-center justify-center">
                        <Users size={14} className="text-muted-foreground" />
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[8px] text-muted-foreground font-semibold">{t('phone')}</span>
                        <span className="text-[10px] font-bold text-foreground">{institution.phone}</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div>
                  <h5 className="text-[9px] font-semibold text-accent mb-3">{t('nextDates')}</h5>
                  <div className="p-3 bg-surface rounded-sm border border-border flex items-center gap-3">
                    <Calendar size={16} className="text-accent" />
                    <span className="text-[10px] text-foreground font-semibold">{institution.application_dates}</span>
                  </div>
                </div>

                <a 
                  href={institution.official_link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-4 bg-accent hover:opacity-90 text-accent-foreground rounded-sm font-semibold text-[10px] transition-all flex items-center justify-center gap-2 focus:outline-none"
                >
                  {t('visitWebsite')}
                  <ExternalLink size={16} />
                </a>
              </div>

              <div className="p-6 bg-accent/5 rounded-sm border border-accent/10">
                <p className="text-[10px] font-semibold text-muted-foreground leading-relaxed text-center">
                   {t('needHelpApplication')}
                </p>
                <button 
                    onClick={onClose}
                    className="w-full mt-4 py-4 bg-surface hover:bg-surface-2 text-foreground text-[10px] font-semibold rounded-sm transition-all border border-border focus:outline-none"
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
