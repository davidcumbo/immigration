import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, MapPin, Globe, Briefcase, Image as ImageIcon, Loader2, CheckCircle2, AlertCircle, X, ArrowRight, ArrowLeft } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { ImageUpload } from '../components/ImageUpload';

const BUSINESS_CATEGORIES = [
  'lawyer',
  'consultant',
  'travelAgency',
  'mentorshipCategory',
  'education',
  'realEstate',
  'translation',
  'taxAdvisor',
  'recruitment',
  'insurance',
  'logistics',
  'healthAndWellness',
  'relocation',
  'legalAdvisory',
  'visaSpecialist',
  'itServices',
  'accounting',
  'marketing',
  'investments',
  'digitalNomads',
  'internationalTaxation',
  'doubleTaxation',
  'expatFinances',
  'bankAccounts',
  'expatCoaching',
  'culturalIntegration',
  'psychologicalSupport',
  'expatConcierge',
  'networking',
  'internationalCareer',
  'localEmployability',
  'spouseSupport',
  'internationalBusiness',
  'housingRelocation',
  'temporaryRental',
  'homeSetup',
  'internationalSchools',
  'childcare',
  'internationalInsurance',
  'healthSystems',
  'internationalMoving',
  'petRelocation',
  'storage',
  'citizenship',
  'goldenVisa',
  'compliance',
  'remoteWork',
  'coworking',
  'digitalTools',
  'immigrationAutomation',
  'lifestylePlanning',
  'diversityInclusion'
];

export function RegisterBusinessPage() {
  const { t, translateValue } = useLanguage();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [session, setSession] = useState<any>(null);
  const [continents, setContinents] = useState<any[]>([]);
  const [countries, setCountries] = useState<any[]>([]);
  const [loadingLocations, setLoadingLocations] = useState(false);
  const [isCategoriesExpanded, setIsCategoriesExpanded] = useState(false);
  
  const [step, setStep] = useState(1);
  const [formData, setFormData] = useState({
    business_name: '',
    categories: [] as string[],
    bio: '',
    address: '',
    email: '',
    phone: '',
    logo_url: '',
    cover_url: '',
    continent_id: '',
    country_id: ''
  });

  const [categoryInput, setCategoryInput] = useState('');

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (!session) {
        navigate('/auth');
      } else {
        checkExistingBusiness(session.user.id);
      }
    });

    fetchContinents();
  }, []);

  const checkExistingBusiness = async (userId: string) => {
    const { data, error } = await supabase
      .from('business_profiles')
      .select('id, status')
      .eq('owner_id', userId)
      .maybeSingle();
    
    if (data) {
      addToast(t('alreadyHaveBusiness'), 'info');
      navigate('/profile');
    }
  };

  const fetchContinents = async () => {
    try {
      const { data, error } = await supabase
        .from('continents')
        .select('*')
        .order('name');
      if (error) throw error;
      setContinents(data || []);
    } catch (err) {
      console.error('Error fetching continents:', err);
    }
  };

  const fetchCountries = async (continentId: string) => {
    try {
      if (!continentId) return;
      setLoadingLocations(true);
      const { data, error } = await supabase
        .from('countries')
        .select('*')
        .eq('continent_id', continentId)
        .order('name');
      if (error) throw error;
      setCountries(data || []);
    } catch (err) {
      console.error('Error fetching countries:', err);
    } finally {
      setLoadingLocations(false);
    }
  };

  const handleContinentChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const continentId = e.target.value;
    setFormData({ ...formData, continent_id: continentId, country_id: '' });
    if (continentId) {
      fetchCountries(continentId);
    } else {
      setCountries([]);
    }
  };

  const toggleCategory = (cat: string) => {
    setFormData(prev => {
      const isSelected = prev.categories.includes(cat);
      if (!isSelected && prev.categories.length >= 5) {
        addToast(t('maxCategoriesReached'), 'warning');
        return prev;
      }
      
      const newCategories = isSelected
        ? prev.categories.filter(c => c !== cat)
        : [...prev.categories, cat];
        
      if (newCategories.length === 5 && !isSelected) {
        setIsCategoriesExpanded(false);
      }
      
      return {
        ...prev,
        categories: newCategories
      };
    });
  };

  const handleSubmit = async () => {
    if (!formData.business_name || !formData.continent_id || !formData.country_id || formData.categories.length === 0) {
      addToast(t('fillAllRequiredFields'), 'error');
      return;
    }

    try {
      setLoading(true);
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not authenticated');

      // Generate a public_id (EDXIMMIG-USR-XXXXXX)
      const randomId = Math.floor(100000 + Math.random() * 900000);
      const publicId = `EDXIMMIG-USR-${randomId}`;

      const { error } = await supabase
        .from('business_profiles')
        .insert({
          owner_id: user.id,
          business_name: formData.business_name,
          categories: formData.categories,
          bio: formData.bio,
          address: formData.address,
          email: formData.email,
          phone: formData.phone,
          logo_url: formData.logo_url,
          cover_url: formData.cover_url,
          continent_id: formData.continent_id,
          country_id: formData.country_id,
          status: 'pending',
          public_id: publicId,
          is_verified: false
        });

      if (error) throw error;

      addToast(t('businessRegistrationSuccess'), 'success');
      navigate('/profile');
    } catch (err) {
      console.error('Error registering business:', err);
      addToast(t('errorRegisteringBusiness'), 'error');
    } finally {
      setLoading(false);
    }
  };

  const nextStep = () => setStep(step + 1);
  const prevStep = () => setStep(step - 1);

  return (
    <div className="min-h-screen bg-[#0a0a0b] pt-24 pb-24 px-4">
      <div className="max-w-2xl mx-auto">
        
        {/* Header */}
        <div className="text-center mb-10">
          <div className="inline-flex p-3 rounded-2xl bg-[#D93A00]/10 border border-[#D93A00]/20 text-[#D93A00] mb-4">
            <Briefcase size={32} />
          </div>
          <h1 className="text-3xl font-black tracking-tight text-white mb-2 uppercase italic">{t('registerAsSpecialist')}</h1>
          <p className="text-sm text-[#818384] max-w-md mx-auto leading-relaxed">
            {t('registerBusinessDesc')}
          </p>
        </div>

        {/* Professional Stepper Flow */}
        <div className="mb-10 max-w-md mx-auto">
          <div className="flex items-center justify-between relative">
            {/* Background Line */}
            <div className="absolute left-0 right-0 top-5 h-[2px] bg-[#272729] z-0" />
            <div 
              className="absolute left-0 top-5 h-[2px] bg-[#D93A00] z-0 transition-all duration-500" 
              style={{ width: `${((step - 1) / 3) * 100}%` }}
            />
            
            {/* Step 1 */}
            <div className="relative z-10 flex flex-col items-center">
              <button 
                type="button"
                onClick={() => step > 1 && setStep(1)}
                className={`w-10 h-10 rounded-full flex items-center justify-center font-black text-sm border-2 transition-all duration-500 ${
                  step > 1 
                    ? 'bg-[#D93A00] border-[#D93A00] text-white cursor-pointer' 
                    : step === 1 
                      ? 'bg-black border-[#D93A00] text-white shadow-[0_0_15px_rgba(217,58,0,0.3)]' 
                      : 'bg-black border-[#343536] text-[#818384]'
                }`}
              >
                {step > 1 ? <CheckCircle2 size={16} /> : '1'}
              </button>
              <span className={`text-[9px] uppercase tracking-widest font-black mt-2 transition-all italic ${
                step >= 1 ? 'text-[#d7dadc]' : 'text-slate-500'
              }`}>{t('basicInfo')}</span>
            </div>

            {/* Step 2 */}
            <div className="relative z-10 flex flex-col items-center">
              <button 
                type="button"
                onClick={() => step > 2 && setStep(2)}
                disabled={step < 2}
                className={`w-10 h-10 rounded-full flex items-center justify-center font-black text-sm border-2 transition-all duration-500 ${
                  step > 2 
                    ? 'bg-[#D93A00] border-[#D93A00] text-white cursor-pointer' 
                    : step === 2 
                      ? 'bg-black border-[#D93A00] text-white shadow-[0_0_15px_rgba(217,58,0,0.3)]' 
                      : 'bg-black border-[#343536] text-[#818384]'
                }`}
              >
                {step > 2 ? <CheckCircle2 size={16} /> : '2'}
              </button>
              <span className={`text-[9px] uppercase tracking-widest font-black mt-2 transition-all italic ${
                step >= 2 ? 'text-[#d7dadc]' : 'text-slate-500'
              }`}>{t('locationAndContact')}</span>
            </div>

            {/* Step 3 */}
            <div className="relative z-10 flex flex-col items-center">
              <button 
                type="button"
                onClick={() => step > 3 && setStep(3)}
                disabled={step < 3}
                className={`w-10 h-10 rounded-full flex items-center justify-center font-black text-sm border-2 transition-all duration-500 ${
                  step > 3 
                    ? 'bg-[#D93A00] border-[#D93A00] text-white cursor-pointer' 
                    : step === 3 
                      ? 'bg-black border-[#D93A00] text-white shadow-[0_0_15px_rgba(217,58,0,0.3)]' 
                      : 'bg-black border-[#343536] text-[#818384]'
                }`}
              >
                {step > 3 ? <CheckCircle2 size={16} /> : '3'}
              </button>
              <span className={`text-[9px] uppercase tracking-widest font-black mt-2 transition-all italic ${
                step >= 3 ? 'text-[#d7dadc]' : 'text-slate-500'
              }`}>{t('visualIdentity')}</span>
            </div>

            {/* Step 4 */}
            <div className="relative z-10 flex flex-col items-center">
              <div className={`w-10 h-10 rounded-full flex items-center justify-center font-black text-sm border-2 transition-all duration-500 ${
                step === 4 
                  ? 'bg-black border-[#D93A00] text-white shadow-[0_0_15px_rgba(217,58,0,0.3)]' 
                  : 'bg-black border-[#343536] text-[#818384]'
              }`}>
                4
              </div>
              <span className={`text-[9px] uppercase tracking-widest font-black mt-2 transition-all italic ${
                step === 4 ? 'text-[#d7dadc]' : 'text-slate-500'
              }`}>{t('reviewAndSubmit')}</span>
            </div>
          </div>
        </div>

        {/* Card Form */}
        <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden shadow-2xl">
          <div className="p-8">
            <AnimatePresence mode="wait">
              {step === 1 && (
                <motion.div 
                  key="step1"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  className="space-y-6"
                >
                  <div className="space-y-6">
                    <h2 className="text-xl font-black text-white flex items-center gap-2 uppercase tracking-wider italic">
                      <Building2 className="text-[#D93A00]" size={20} /> {t('basicInfo')}
                    </h2>
                    
                    <div>
                      <label className="text-[10px] font-bold text-[#818384] uppercase tracking-widest mb-2 block">{t('businessName')} *</label>
                      <input 
                        type="text" 
                        value={formData.business_name}
                        onChange={(e) => setFormData({ ...formData, business_name: e.target.value })}
                        className="w-full bg-[#0a0a0b] border border-[#343536] rounded-sm p-4 text-sm text-[#d7dadc] outline-none focus:border-[#D93A00] focus:ring-1 focus:ring-[#D93A00]/30 transition-all font-medium placeholder-slate-600 shadow-inner"
                        placeholder="Ex: Consultoria Edx"
                      />
                    </div>

                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-bold text-[#818384] uppercase tracking-widest block">
                          {t('categories')} * <span className="lowercase font-medium opacity-60">({t('selectMultiple')} - max 5)</span>
                          <span className={`ml-2 font-black ${formData.categories.length === 5 ? 'text-amber-500' : 'text-[#D93A00]'}`}>
                            {formData.categories.length}/5
                          </span>
                        </label>
                        <button
                          type="button"
                          onClick={() => setIsCategoriesExpanded(!isCategoriesExpanded)}
                          className="text-[10px] uppercase tracking-widest font-black text-[#D93A00] bg-[#D93A00]/10 px-3 py-1.5 rounded-sm border border-[#D93A00]/20 hover:bg-[#D93A00]/20 transition-all italic"
                        >
                          {isCategoriesExpanded ? t('collapse') : t('expand')}
                        </button>
                      </div>

                      {formData.categories.length > 0 && !isCategoriesExpanded && (
                        <div className="flex flex-wrap gap-2 mb-2 p-3 bg-black border border-[#343536] rounded-sm">
                          {formData.categories.map(catKey => (
                            <span 
                              key={catKey}
                              className="px-2.5 py-1 bg-[#D93A00]/10 text-white border border-[#D93A00]/20 rounded-sm text-[9px] uppercase font-black tracking-widest flex items-center gap-1.5 italic"
                            >
                              {t(catKey)}
                              <X 
                                size={11} 
                                className="cursor-pointer text-slate-400 hover:text-white" 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleCategory(catKey);
                                }} 
                              />
                            </span>
                          ))}
                        </div>
                      )}

                      <AnimatePresence>
                        {isCategoriesExpanded && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            className="overflow-hidden"
                          >
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 pb-4">
                              {BUSINESS_CATEGORIES.map((catKey) => {
                                const isSelected = formData.categories.includes(catKey);
                                return (
                                  <button
                                    key={catKey}
                                    type="button"
                                    onClick={() => toggleCategory(catKey)}
                                    className={`px-3 py-2.5 rounded-sm text-left transition-all border ${
                                      isSelected 
                                        ? 'bg-[#D93A00]/10 border-[#D93A00]/30 text-white font-bold' 
                                        : 'bg-black border-[#343536] text-slate-400 hover:border-white/20'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-2 overflow-hidden">
                                      <span className="text-[10px] uppercase tracking-wider truncate">
                                        {t(catKey)}
                                      </span>
                                      {isSelected && <CheckCircle2 size={12} className="shrink-0 text-[#D93A00]" />}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>

                    <div>
                      <label className="text-[10px] font-bold text-[#818384] uppercase tracking-widest mb-2 block">{t('aboutBusiness')} *</label>
                      <textarea 
                        value={formData.bio}
                        onChange={(e) => setFormData({ ...formData, bio: e.target.value })}
                        className="w-full bg-[#0a0a0b] border border-[#343536] rounded-sm p-4 text-sm text-[#d7dadc] outline-none focus:border-[#D93A00] focus:ring-1 focus:ring-[#D93A00]/30 transition-all min-h-[140px] font-medium placeholder-slate-600 shadow-inner"
                        placeholder={t('aboutBusinessPlaceholder')}
                      />
                    </div>
                  </div>

                  <button 
                    onClick={nextStep}
                    disabled={!formData.business_name || formData.categories.length === 0 || !formData.bio}
                    className="w-full py-4.5 bg-[#D93A00] text-white font-black uppercase tracking-widest rounded-sm hover:bg-[#FF4500] transition-all flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98] shadow-lg shadow-[#D93A00]/10 italic text-xs"
                  >
                    {t('next')} <ArrowRight size={16} />
                  </button>
                </motion.div>
              )}

              {step === 2 && (
                <motion.div 
                  key="step2"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  className="space-y-6"
                >
                  <div className="space-y-6">
                    <h2 className="text-xl font-black text-white flex items-center gap-2 uppercase tracking-wider italic">
                      <MapPin className="text-[#D93A00]" size={20} /> {t('locationAndContact')}
                    </h2>
                    
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="text-[10px] font-bold text-[#818384] uppercase tracking-widest mb-2 block">{t('continent')} *</label>
                        <select
                          value={formData.continent_id}
                          onChange={handleContinentChange}
                          className="w-full bg-[#0a0a0b] border border-[#343536] rounded-sm p-4 text-sm text-[#d7dadc] outline-none focus:border-[#D93A00] focus:ring-1 focus:ring-[#D93A00]/30 transition-all appearance-none font-medium"
                        >
                          <option value="">{t('selectContinent')}</option>
                          {continents.map(c => (
                            <option key={c.id} value={c.id} className="bg-black">{c.name}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-[#818384] uppercase tracking-widest mb-2 block">{t('country')} *</label>
                        <select
                          value={formData.country_id}
                          disabled={!formData.continent_id || loadingLocations}
                          onChange={(e) => setFormData({ ...formData, country_id: e.target.value })}
                          className="w-full bg-[#0a0a0b] border border-[#343536] rounded-sm p-4 text-sm text-[#d7dadc] outline-none focus:border-[#D93A00] focus:ring-1 focus:ring-[#D93A00]/30 transition-all appearance-none disabled:opacity-50 font-medium"
                        >
                          <option value="">{t('selectCountry')}</option>
                          {countries.map(c => (
                            <option key={c.id} value={c.id} className="bg-black">{c.name}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="text-[10px] font-bold text-[#818384] uppercase tracking-widest mb-2 block">{t('fullAddress')}</label>
                      <input 
                        type="text" 
                        value={formData.address}
                        onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                        className="w-full bg-[#0a0a0b] border border-[#343536] rounded-sm p-4 text-sm text-[#d7dadc] outline-none focus:border-[#D93A00] focus:ring-1 focus:ring-[#D93A00]/30 transition-all font-medium placeholder-slate-600 shadow-inner"
                        placeholder="Rua das Camelias, 123..."
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="text-[10px] font-bold text-[#818384] uppercase tracking-widest mb-2 block">{t('emailContact')}</label>
                        <input 
                          type="email" 
                          value={formData.email}
                          onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                          className="w-full bg-[#0a0a0b] border border-[#343536] rounded-sm p-4 text-sm text-[#d7dadc] outline-none focus:border-[#D93A00] focus:ring-1 focus:ring-[#D93A00]/30 transition-all font-medium placeholder-slate-600 shadow-inner"
                          placeholder="contato@negocio.com"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-[#818384] uppercase tracking-widest mb-2 block">{t('phoneContact')}</label>
                        <input 
                          type="tel" 
                          value={formData.phone}
                          onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                          className="w-full bg-[#0a0a0b] border border-[#343536] rounded-sm p-4 text-sm text-[#d7dadc] outline-none focus:border-[#D93A00] focus:ring-1 focus:ring-[#D93A00]/30 transition-all font-medium placeholder-slate-600 shadow-inner"
                          placeholder="+351 912 345 678"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex gap-4">
                    <button 
                      onClick={prevStep}
                      className="flex-1 py-4 bg-[#272729] text-[#818384] border border-[#343536] font-black uppercase tracking-widest rounded-sm hover:bg-[#343536] hover:text-white transition-all flex items-center justify-center gap-2 text-xs italic"
                    >
                      <ArrowLeft size={16} /> {t('back')}
                    </button>
                    <button 
                      onClick={nextStep}
                      disabled={!formData.continent_id || !formData.country_id}
                      className="flex-[2] py-4 bg-[#D93A00] text-white font-black uppercase tracking-widest rounded-sm hover:bg-[#FF4500] transition-all flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98] shadow-lg shadow-[#D93A00]/10 text-xs italic"
                    >
                      {t('next')} <ArrowRight size={16} />
                    </button>
                  </div>
                </motion.div>
              )}

              {step === 3 && (
                <motion.div 
                  key="step3"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  className="space-y-6"
                >
                  <div className="space-y-6">
                    <h2 className="text-xl font-black text-white flex items-center gap-2 uppercase tracking-wider italic">
                      <ImageIcon className="text-[#D93A00]" size={20} /> {t('visualIdentity')}
                    </h2>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                      <div className="space-y-4">
                        <label className="text-[10px] font-bold text-[#818384] uppercase tracking-widest block">{t('logo')}</label>
                        <div className="flex flex-col items-center gap-4 p-6 bg-black border border-[#343536] rounded-sm">
                          <div className="w-28 h-28 rounded-full bg-[#0a0a0b] border-2 border-[#343536] overflow-hidden flex items-center justify-center shadow-inner">
                            {formData.logo_url ? (
                              <img src={formData.logo_url} alt="Logo" className="w-full h-full object-cover" />
                            ) : (
                              <Building2 size={36} className="text-[#818384]" />
                            )}
                          </div>
                          <ImageUpload 
                            bucket="business_profile_images" 
                            onUpload={(url) => setFormData({ ...formData, logo_url: url })}
                          />
                        </div>
                      </div>

                      <div className="space-y-4">
                        <label className="text-[10px] font-bold text-[#818384] uppercase tracking-widest block">{t('coverImage')}</label>
                        <div className="flex flex-col items-center gap-4 p-6 bg-black border border-[#343536] rounded-sm">
                          <div className="w-full h-28 rounded-sm bg-[#0a0a0b] border border-[#343536] overflow-hidden flex items-center justify-center shadow-inner">
                            {formData.cover_url ? (
                              <img src={formData.cover_url} alt="Cover" className="w-full h-full object-cover" />
                            ) : (
                              <ImageIcon size={36} className="text-[#818384]" />
                            )}
                          </div>
                          <ImageUpload 
                            bucket="business_profile_images" 
                            onUpload={(url) => setFormData({ ...formData, cover_url: url })}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="p-4 bg-[#D93A00]/5 border border-[#D93A00]/10 rounded-sm flex gap-3">
                      <AlertCircle className="text-[#D93A00] shrink-0" size={18} />
                      <p className="text-[11px] text-[#D93A00]/80 leading-relaxed italic uppercase font-black tracking-wider">
                        {t('verificationNotice')}
                      </p>
                    </div>
                  </div>

                  <div className="flex gap-4">
                    <button 
                      onClick={prevStep}
                      className="flex-1 py-4 bg-[#272729] text-[#818384] border border-[#343536] font-black uppercase tracking-widest rounded-sm hover:bg-[#343536] hover:text-white transition-all flex items-center justify-center gap-2 text-xs italic"
                    >
                      <ArrowLeft size={16} /> {t('back')}
                    </button>
                    <button 
                      onClick={nextStep}
                      disabled={loading}
                      className="flex-[2] py-4 bg-[#D93A00] text-white font-black uppercase tracking-widest rounded-sm hover:bg-[#FF4500] transition-all flex items-center justify-center gap-2 shadow-lg shadow-[#D93A00]/15 disabled:opacity-50 active:scale-[0.98] text-xs italic"
                    >
                      {t('next')} <ArrowRight size={16} />
                    </button>
                  </div>
                </motion.div>
              )}

              {step === 4 && (
                <motion.div 
                  key="step4"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  className="space-y-6"
                >
                  <div className="space-y-6">
                    <h2 className="text-xl font-black text-white flex items-center gap-2 uppercase tracking-wider italic">
                      <CheckCircle2 className="text-[#D93A00]" size={20} /> {t('reviewTitle')}
                    </h2>
                    <p className="text-xs text-[#818384] leading-relaxed italic">
                      {t('reviewDesc')}
                    </p>

                    <div className="space-y-4 divide-y divide-[#343536]">
                      {/* Basic Info Summary */}
                      <div className="pt-0 pb-4 space-y-3">
                        <h3 className="text-xs font-black text-[#D93A00] uppercase tracking-wider italic">{t('basicInfo')}</h3>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                          <span className="text-[10px] font-black text-[#818384] uppercase tracking-widest">{t('businessName')}:</span>
                          <span className="text-xs text-white font-bold md:col-span-2">{formData.business_name}</span>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                          <span className="text-[10px] font-black text-[#818384] uppercase tracking-widest">{t('categories')}:</span>
                          <div className="flex flex-wrap gap-1.5 md:col-span-2">
                            {formData.categories.map(catKey => (
                              <span 
                                key={catKey}
                                className="px-2 py-0.5 bg-[#D93A00]/10 text-white border border-[#D93A00]/20 rounded-sm text-[9px] uppercase font-black tracking-widest italic"
                              >
                                {t(catKey)}
                              </span>
                            ))}
                          </div>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                          <span className="text-[10px] font-black text-[#818384] uppercase tracking-widest">{t('aboutBusiness')}:</span>
                          <p className="text-xs text-[#d7dadc] whitespace-pre-line leading-relaxed md:col-span-2 bg-[#0a0a0b] p-3 rounded-sm border border-[#343536] font-medium">{formData.bio}</p>
                        </div>
                      </div>

                      {/* Location & Contact Summary */}
                      <div className="py-4 space-y-3">
                        <h3 className="text-xs font-black text-[#D93A00] uppercase tracking-wider italic">{t('locationAndContact')}</h3>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                          <span className="text-[10px] font-black text-[#818384] uppercase tracking-widest">{t('continent')} / {t('country')}:</span>
                          <span className="text-xs text-white font-bold md:col-span-2">
                            {continents.find(c => c.id === formData.continent_id)?.name || ''} / {countries.find(c => c.id === formData.country_id)?.name || ''}
                          </span>
                        </div>
                        {formData.address && (
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                            <span className="text-[10px] font-black text-[#818384] uppercase tracking-widest">{t('fullAddress')}:</span>
                            <span className="text-xs text-white font-medium md:col-span-2">{formData.address}</span>
                          </div>
                        )}
                        {formData.email && (
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                            <span className="text-[10px] font-black text-[#818384] uppercase tracking-widest">{t('emailContact')}:</span>
                            <span className="text-xs text-white font-medium md:col-span-2">{formData.email}</span>
                          </div>
                        )}
                        {formData.phone && (
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                            <span className="text-[10px] font-black text-[#818384] uppercase tracking-widest">{t('phoneContact')}:</span>
                            <span className="text-xs text-white font-medium md:col-span-2">{formData.phone}</span>
                          </div>
                        )}
                      </div>

                      {/* Visual Identity Summary */}
                      <div className="py-4 space-y-3">
                        <h3 className="text-xs font-black text-[#D93A00] uppercase tracking-wider italic">{t('visualIdentity')}</h3>
                        <div className="flex flex-col md:flex-row gap-6">
                          <div className="flex items-center gap-3">
                            <span className="text-[10px] font-black text-[#818384] uppercase tracking-widest">{t('logo')}:</span>
                            <div className="w-12 h-12 rounded-full bg-[#0a0a0b] border border-[#343536] overflow-hidden flex items-center justify-center shrink-0">
                              {formData.logo_url ? (
                                <img src={formData.logo_url} alt="Logo" className="w-full h-full object-cover" />
                              ) : (
                                <Building2 size={20} className="text-[#818384]" />
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-3 flex-1">
                            <span className="text-[10px] font-black text-[#818384] uppercase tracking-widest">{t('coverImage')}:</span>
                            <div className="w-full max-w-[120px] h-12 rounded-sm bg-[#0a0a0b] border border-[#343536] overflow-hidden flex items-center justify-center">
                              {formData.cover_url ? (
                                <img src={formData.cover_url} alt="Cover" className="w-full h-full object-cover" />
                              ) : (
                                <ImageIcon size={20} className="text-[#818384]" />
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="p-4 bg-[#D93A00]/5 border border-[#D93A00]/10 rounded-sm flex gap-3">
                      <AlertCircle className="text-[#D93A00] shrink-0" size={18} />
                      <p className="text-[11px] text-[#D93A00]/80 leading-relaxed italic uppercase font-black tracking-wider">
                        {t('verificationNotice')}
                      </p>
                    </div>
                  </div>

                  <div className="flex gap-4">
                    <button 
                      onClick={prevStep}
                      className="flex-1 py-4 bg-[#272729] text-[#818384] border border-[#343536] font-black uppercase tracking-widest rounded-sm hover:bg-[#343536] hover:text-white transition-all flex items-center justify-center gap-2 text-xs italic"
                    >
                      <ArrowLeft size={16} /> {t('back')}
                    </button>
                    <button 
                      onClick={handleSubmit}
                      disabled={loading}
                      className="flex-[2] py-4 bg-[#D93A00] text-white font-black uppercase tracking-widest rounded-sm hover:bg-[#FF4500] transition-all flex items-center justify-center gap-2 shadow-lg shadow-[#D93A00]/15 disabled:opacity-50 active:scale-[0.98] text-xs italic"
                    >
                      {loading ? <Loader2 className="animate-spin" size={16} /> : <CheckCircle2 size={16} />}
                      {t('completeRegistration')}
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}
