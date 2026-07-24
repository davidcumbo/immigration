import React, { useState, useEffect } from 'react';
import { 
  User, 
  MapPin, 
  Shield, 
  Settings, 
  Bell, 
  Lock, 
  Eye, 
  Globe, 
  Trash2, 
  Save, 
  ChevronRight, 
  Loader2, 
  Image as ImageIcon, 
  Check,
  Languages,
  Mail,
  Smartphone,
  CreditCard,
  Target,
  Star
} from 'lucide-react';
import { motion } from 'motion/react';
import { Avatar } from '../components/Avatar';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { SettingsSkeleton } from '../components/ui/Skeleton';

export function SettingsPage() {
  const { t, setLanguage, language: currentLanguage } = useLanguage();
  const { addToast } = useToast();
  const { user, profile, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [activeSection, setActiveSection] = useState<'profile' | 'account' | 'preferences'>('profile');
  const [saving, setSaving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [continents, setContinents] = useState<any[]>([]);
  const [countries, setCountries] = useState<any[]>([]);
  const [loadingLocations, setLoadingLocations] = useState(false);
  const [hasBusinessProfile, setHasBusinessProfile] = useState(false);

  const [editForm, setEditForm] = useState({
    full_name: '',
    continent: '',
    country: '',
    avatar_url: '',
    language: 'en'
  });

  useEffect(() => {
    if (profile) {
      setEditForm({
        full_name: profile.full_name || '',
        continent: profile.continent || '',
        country: profile.country || '',
        avatar_url: profile.avatar_url || '',
        language: profile.language || currentLanguage
      });
    }
  }, [profile, currentLanguage]);

  useEffect(() => {
    fetchContinents();
    checkBusinessProfile();
  }, []);

  const checkBusinessProfile = async () => {
    if (!user) return;
    try {
      const { data, error } = await supabase
        .from('business_profiles')
        .select('id')
        .eq('owner_id', user.id)
        .eq('status', 'active')
        .maybeSingle();
      
      if (data) {
        setHasBusinessProfile(true);
      }
    } catch (err) {
      console.error('Error checking business profile:', err);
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
      
      if (profile?.continent) {
        const continent = data?.find(c => c.name === profile.continent);
        if (continent) {
          fetchCountries(continent.id);
        }
      }
    } catch (err) {
      console.error('Error fetching continents:', err);
    }
  };

  const fetchCountries = async (continentId: number) => {
    try {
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
    const continentName = e.target.value;
    const continent = continents.find(c => c.name === continentName);
    setEditForm({ ...editForm, continent: continentName, country: '' });
    if (continent) {
      fetchCountries(continent.id);
    } else {
      setCountries([]);
    }
  };

  // Auto-save logic
  useEffect(() => {
    const timer = setTimeout(() => {
      if (profile && (
        editForm.full_name !== profile.full_name || 
        editForm.continent !== profile.continent || 
        editForm.country !== profile.country ||
        editForm.avatar_url !== profile.avatar_url ||
        editForm.language !== profile.language
      )) {
        handleSaveProfile();
      }
    }, 1000);

    return () => clearTimeout(timer);
  }, [editForm]);

  const handleSaveProfile = async () => {
    try {
      setSaving(true);
      if (!user) return;

      const { error } = await supabase
        .from('profiles')
        .update(editForm)
        .eq('id', user.id);

      if (error) throw error;
      
      if (editForm.language && (editForm.language === 'en' || editForm.language === 'pt' || editForm.language === 'fr')) {
        setLanguage(editForm.language as any);
      }

      await refreshProfile();
      queryClient.invalidateQueries({ queryKey: ['profile', user.id] });
      addToast(t('profileSavedSuccessfully'), 'success');
    } catch (err) {
      console.error('Error saving profile:', err);
      addToast(t('errorSavingProfile'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    try {
      setIsUploading(true);
      const fileExt = file.name.split('.').pop();
      const fileName = `${Math.random()}.${fileExt}`;
      const filePath = `avatars/${fileName}`;
      
      const { error: uploadError } = await supabase.storage
        .from('avatars')
        .upload(filePath, file);
      
      if (uploadError) throw uploadError;
      
      const { data: { publicUrl } } = supabase.storage
        .from('avatars')
        .getPublicUrl(filePath);
        
      setEditForm({ ...editForm, avatar_url: publicUrl });
    } catch (err) {
      console.error('Error uploading avatar:', err);
      addToast(t('errorUploadingAvatar'), 'error');
    } finally {
      setIsUploading(false);
    }
  };

  const menuItems = [
    { id: 'profile', label: t('editProfile'), icon: User },
    ...(hasBusinessProfile ? [{ id: 'specialist', label: t('specialistSettings'), icon: Star }] : []),
    { id: 'account', label: t('account'), icon: Shield },
    { id: 'preferences', label: t('preferences'), icon: Target },
  ];

  if (!profile) {
    return <SettingsSkeleton />;
  }

  return (
    <div className="min-h-screen bg-[#0a0a0b] text-white">
      <div className="max-w-6xl mx-auto px-4 py-16">
        <header className="mb-12 border-b border-[#343536] pb-8 relative overflow-hidden">
          <div className="absolute top-0 right-0 w-1/4 h-full bg-gradient-to-l from-[#1d9bf0]/5 to-transparent pointer-events-none" />
          <h1 className="text-[15px] font-black tracking-widest uppercase text-white italic">{t('accountSettings')}</h1>
          <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest mt-2 block italic">{t('manageAccountSettings')}</p>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Sidebar Navigation */}
          <aside className="lg:col-span-3">
            <nav className="space-y-1 bg-[#272729] p-2 rounded-sm border border-[#343536] shadow-sm">
                  {menuItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      if (item.id === 'specialist') {
                        navigate('/specialist-settings');
                      } else {
                        setActiveSection(item.id as any);
                      }
                    }}
                    className={cn(
                      "w-full flex items-center gap-3 px-4 py-3.5 rounded-sm text-[10px] font-black uppercase tracking-widest transition-all italic",
                      activeSection === item.id 
                        ? "bg-[#1d9bf0] text-black shadow-sm" 
                        : "text-[#818384] hover:bg-white/5 hover:text-white"
                    )}
                  >
                    <Icon size={18} />
                    {item.label}
                    {activeSection === item.id && <ChevronRight size={16} className="ml-auto opacity-50" />}
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Settings Content */}
          <main className="lg:col-span-9">
            <div className="bg-[#1a1a1b] rounded-sm border border-[#343536] overflow-hidden shadow-sm">
              {activeSection === 'profile' && (
                <div className="p-8">
                  <h2 className="text-md font-black mb-6 flex items-center gap-2 uppercase tracking-widest text-[#1d9bf0] italic">
                    <User size={20} />
                    {t('profileInfo')}
                  </h2>

                  <div className="space-y-8">
                    {/* Avatar Section */}
                    <div className="flex flex-col sm:flex-row items-center gap-6 pb-8 border-b border-[#343536]">
                      <div className="relative group">
                        <div className="w-24 h-24 rounded-full bg-[#1a1a1b] overflow-hidden border-2 border-[#343536]">
                          <Avatar src={editForm.avatar_url} className="w-full h-full" />
                        </div>
                        {isUploading && (
                          <div className="absolute inset-0 bg-black/60 rounded-full flex items-center justify-center">
                            <Loader2 className="animate-spin text-white" size={24} />
                          </div>
                        )}
                      </div>
                      <div className="text-center sm:text-left space-y-3">
                        <label 
                          htmlFor="settings-avatar-upload"
                          className="inline-flex items-center gap-2 px-6 py-3 bg-[#1d9bf0]/10 hover:bg-[#1d9bf0]/20 text-[#1d9bf0] rounded-sm text-[9px] font-black uppercase tracking-widest transition-all cursor-pointer border border-[#1d9bf0]/20 italic"
                        >
                          <ImageIcon size={14} />
                          {t('changePhoto')}
                        </label>
                        <input 
                          type="file" 
                          id="settings-avatar-upload" 
                          className="hidden" 
                          accept="image/*" 
                          onChange={handleAvatarUpload}
                        />
                        <p className="text-[9px] text-[#818384] font-black uppercase tracking-widest opacity-80 italic">
                          {t('avatarRequirements')}
                        </p>
                      </div>
                    </div>

                    {/* Form Fields */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div className="md:col-span-2">
                        <label className="text-[10px] font-black text-[#818384] uppercase tracking-widest mb-2 block italic">{t('fullName')}</label>
                        <input 
                          type="text" 
                          value={editForm.full_name}
                          onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
                          className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-4 text-[11px] outline-none focus:border-[#1d9bf0] focus:ring-1 focus:ring-[#1d9bf0]/50 transition-all font-black uppercase tracking-widest italic"
                          placeholder={t('fullName')}
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-black text-[#818384] uppercase tracking-widest mb-2 block italic">{t('continent')}</label>
                        <select
                          value={editForm.continent}
                          onChange={handleContinentChange}
                          className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-4 text-[11px] outline-none focus:border-[#1d9bf0] focus:ring-1 focus:ring-[#1d9bf0]/50 transition-all appearance-none font-black uppercase tracking-widest italic"
                        >
                          <option value="">{t('selectContinent')}</option>
                          {continents.map(c => (
                            <option key={c.id} value={c.name}>{c.name}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="text-[10px] font-black text-[#818384] uppercase tracking-widest mb-2 block italic">{t('country')}</label>
                        <select
                          value={editForm.country}
                          disabled={!editForm.continent || loadingLocations}
                          onChange={(e) => setEditForm({ ...editForm, country: e.target.value })}
                          className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-4 text-[11px] outline-none focus:border-[#1d9bf0] focus:ring-1 focus:ring-[#1d9bf0]/50 transition-all appearance-none disabled:opacity-50 font-black uppercase tracking-widest italic"
                        >
                          <option value="">{t('selectCountry')}</option>
                          {countries.map(c => (
                            <option key={c.id} value={c.name}>{c.name}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    
                    <div className="pt-6 flex justify-end">
                      {saving && (
                        <div className="flex items-center gap-2 text-[#1d9bf0] text-[10px] font-black uppercase tracking-widest animate-pulse italic">
                          <Loader2 size={14} className="animate-spin" />
                          {t('saving')}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {activeSection === 'account' && (
                <div className="p-8">
                  <h2 className="text-md font-black mb-6 flex items-center gap-2 uppercase tracking-widest text-[#1d9bf0] italic">
                    <Shield size={20} />
                    {t('accountSecurity')}
                  </h2>
                  
                  <div className="space-y-6">
                    <div className="p-6 bg-[#272729] rounded-sm border border-[#343536] space-y-4 shadow-sm">
                      <div className="flex items-center justify-between">
                        <div>
                          <h4 className="font-black text-[10px] uppercase tracking-widest text-white/90 italic">{t('emailAddress')}</h4>
                          <p className="text-[11px] font-bold text-[#818384] mt-1 italic">{user?.email}</p>
                        </div>
                        <span className="text-[9px] font-black text-[#1d9bf0] uppercase tracking-widest bg-[#1d9bf0]/10 px-2 py-1 rounded-sm border border-[#1d9bf0]/20 italic">
                          {t('verified')}
                        </span>
                      </div>
                    </div>

                    <div className="p-6 bg-[#272729] rounded-sm border border-[#343536] shadow-sm">
                      <h4 className="font-black text-[10px] uppercase tracking-widest text-white/90 mb-4 italic">{t('connectedAccounts')}</h4>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <img src="https://www.google.com/favicon.ico" alt="Google" className="w-5 h-5 animate-pulse" />
                          <div>
                            <p className="text-[11px] font-black uppercase tracking-widest text-white italic">Google</p>
                            <p className="text-[8px] font-black uppercase tracking-widest text-[#818384] italic">{t('loginViaGoogle')}</p>
                          </div>
                        </div>
                        <span className="text-[9px] font-black text-[#818384] uppercase tracking-widest italic">{t('active') || 'Ativo'}</span>
                      </div>
                    </div>

                    <div className="pt-8 border-t border-[#343536]">
                      <h4 className="font-black text-[10px] uppercase tracking-widest text-[#1d9bf0] mb-2 italic">{t('dangerZone')}</h4>
                      <p className="text-[10px] font-black uppercase tracking-widest text-[#818384] mb-6 italic">{t('permanentAccountAction')}</p>
                      
                      <button 
                        className="flex items-center gap-2 px-6 py-4 bg-[#1d9bf0]/10 hover:bg-[#1d9bf0]/20 text-[#1d9bf0] rounded-sm text-[9px] font-black uppercase tracking-widest transition-all border border-[#1d9bf0]/20 italic"
                        onClick={() => {
                          if (confirm(t('confirmAccountDeactivation'))) {
                            addToast(t('contactSupportToDeactivate'), 'info');
                          }
                        }}
                      >
                        <Trash2 size={16} />
                        {t('deactivateAccount')}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {activeSection === 'preferences' && (
                <div className="p-8">
                  <h2 className="text-md font-black mb-6 flex items-center gap-2 uppercase tracking-widest text-[#1d9bf0] italic">
                    <Target size={20} />
                    {t('preferences')}
                  </h2>

                  <div className="space-y-8">
                    <div>
                      <h4 className="font-black text-[10px] uppercase tracking-widest text-white/90 mb-4 flex items-center gap-2 italic">
                        <Globe size={18} className="text-[#818384]" />
                        {t('language')}
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        {[
                          { id: 'en', label: 'English', flag: '🇬🇧' },
                          { id: 'pt', label: 'Português', flag: '🇵🇹' },
                          { id: 'fr', label: 'Français', flag: '🇫🇷' }
                        ].map((lang) => (
                          <button
                            key={lang.id}
                            onClick={() => {
                              setLanguage(lang.id as any);
                              setEditForm({ ...editForm, language: lang.id });
                            }}
                            className={cn(
                              "flex items-center gap-3 p-4 rounded-sm border transition-all italic",
                              currentLanguage === lang.id
                                ? "bg-[#1d9bf0]/10 border-[#1d9bf0] text-[#1d9bf0] shadow-sm"
                                : "bg-[#1a1a1b] border-[#343536] text-[#818384] hover:border-white/10"
                            )}
                          >
                            <span className="text-xl">{lang.flag}</span>
                            <span className="font-black text-[11px] uppercase tracking-widest">{lang.label}</span>
                            {currentLanguage === lang.id && <Check size={16} className="ml-auto" />}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="pt-8 border-t border-[#343536]">
                      <h4 className="font-black text-[10px] uppercase tracking-widest text-white mb-4 flex items-center gap-2 italic">
                        <Bell size={18} className="text-[#818384]" />
                        {t('notifications')}
                      </h4>
                      <div className="space-y-4">
                        {[
                          { id: 'email', label: t('emailNotifications'), icon: Mail },
                          { id: 'push', label: t('pushNotifications'), icon: Smartphone }
                        ].map((notif) => (
                          <div key={notif.id} className="flex items-center justify-between p-4 bg-[#272729] rounded-sm border border-[#343536]">
                            <div className="flex items-center gap-3">
                              <notif.icon size={20} className="text-[#818384]" />
                              <span className="text-[11px] font-black uppercase tracking-widest text-[#818384] italic">{notif.label}</span>
                            </div>
                            <div className="w-12 h-6 bg-[#1d9bf0] rounded-full relative cursor-pointer">
                              <div className="absolute right-1 top-1 w-4 h-4 bg-white rounded-full" />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
