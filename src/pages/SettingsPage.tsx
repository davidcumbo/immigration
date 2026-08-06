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
  Star,
  Sun,
  Moon,
  Briefcase,
  Heart
} from 'lucide-react';
import { motion } from 'motion/react';
import { Avatar } from '../components/Avatar';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useTheme } from '../lib/ThemeContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { uploadToR2 } from '../lib/storage';
import { useAuth } from '../lib/AuthContext';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { SettingsSkeleton } from '../components/ui/Skeleton';

const LANGUAGE_OPTIONS = ['Português', 'Inglês', 'Francês', 'Espanhol', 'Árabe', 'Mandarim', 'Suaíli', 'Lingala', 'Africâner'];

const INTEREST_OPTIONS = [
  'interestEmployment',
  'interestStudy',
  'interestTourism',
  'interestInvestment',
  'interestEntrepreneurship',
  'interestImmigration',
  'interestFamily',
  'interestBusiness',
  'interestTechnology',
  'interestOther'
];

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((v, i) => v === b[i]);
}

function MultiSelectGrid({ options, selected, onToggle, renderLabel }: {
  options: string[];
  selected: string[];
  onToggle: (value: string) => void;
  renderLabel: (value: string) => string;
}) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
      {options.map((value) => {
        const isSelected = selected.includes(value);
        return (
          <button
            key={value}
            type="button"
            onClick={() => onToggle(value)}
            className={cn(
              "flex items-center justify-between gap-2 px-3 py-2.5 rounded-md border text-sm font-medium transition-all",
              isSelected
                ? "bg-accent/10 border-accent text-accent"
                : "bg-surface-2 border-border text-muted-foreground hover:border-accent/40"
            )}
          >
            <span className="truncate">{renderLabel(value)}</span>
            {isSelected && <Check size={14} className="shrink-0" />}
          </button>
        );
      })}
    </div>
  );
}

export function SettingsPage() {
  const { t, setLanguage, language: currentLanguage } = useLanguage();
  const { theme, setTheme } = useTheme();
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
  const [originContinents, setOriginContinents] = useState<any[]>([]);
  const [originCountries, setOriginCountries] = useState<any[]>([]);
  const [loadingOriginLocations, setLoadingOriginLocations] = useState(false);
  const [hasBusinessProfile, setHasBusinessProfile] = useState(false);

  const [editForm, setEditForm] = useState({
    full_name: '',
    username: '',
    continent: '',
    country: '',
    current_city: '',
    avatar_url: '',
    language: 'en',
    gender: '',
    birth_date: '',
    bio: '',
    origin_continent: '',
    origin_country: '',
    origin_city: '',
    profession: '',
    spoken_languages: [] as string[],
    interests: [] as string[]
  });

  useEffect(() => {
    if (profile) {
      setEditForm({
        full_name: profile.full_name || '',
        username: profile.username || '',
        continent: profile.continent || '',
        country: profile.country || '',
        current_city: profile.current_city || '',
        avatar_url: profile.avatar_url || '',
        language: profile.language || currentLanguage,
        gender: profile.gender || '',
        birth_date: profile.birth_date || '',
        bio: profile.bio || '',
        origin_continent: profile.origin_continent || '',
        origin_country: profile.origin_country || '',
        origin_city: profile.origin_city || '',
        profession: profile.profession || '',
        spoken_languages: profile.spoken_languages || [],
        interests: profile.interests || []
      });
    }
  }, [profile, currentLanguage]);

  useEffect(() => {
    fetchContinents();
    fetchOriginContinents();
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

  const fetchCountries = async (continentId: string) => {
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

  const fetchOriginContinents = async () => {
    try {
      const { data, error } = await supabase
        .from('continents')
        .select('*')
        .order('name');
      if (error) throw error;
      setOriginContinents(data || []);

      if (profile?.origin_continent) {
        const continent = data?.find(c => c.name === profile.origin_continent);
        if (continent) {
          fetchOriginCountries(continent.id);
        }
      }
    } catch (err) {
      console.error('Error fetching origin continents:', err);
    }
  };

  const fetchOriginCountries = async (continentId: string) => {
    try {
      setLoadingOriginLocations(true);
      const { data, error } = await supabase
        .from('countries')
        .select('*')
        .eq('continent_id', continentId)
        .order('name');
      if (error) throw error;
      setOriginCountries(data || []);
    } catch (err) {
      console.error('Error fetching origin countries:', err);
    } finally {
      setLoadingOriginLocations(false);
    }
  };

  const handleOriginContinentChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const continentName = e.target.value;
    const continent = originContinents.find(c => c.name === continentName);
    setEditForm({ ...editForm, origin_continent: continentName, origin_country: '' });
    if (continent) {
      fetchOriginCountries(continent.id);
    } else {
      setOriginCountries([]);
    }
  };

  // Auto-save logic
  useEffect(() => {
    const timer = setTimeout(() => {
      if (profile && (
        editForm.full_name !== profile.full_name ||
        editForm.username !== profile.username ||
        editForm.continent !== profile.continent ||
        editForm.country !== profile.country ||
        editForm.current_city !== (profile.current_city || '') ||
        editForm.avatar_url !== profile.avatar_url ||
        editForm.language !== profile.language ||
        editForm.gender !== (profile.gender || '') ||
        editForm.birth_date !== (profile.birth_date || '') ||
        editForm.bio !== (profile.bio || '') ||
        editForm.origin_continent !== (profile.origin_continent || '') ||
        editForm.origin_country !== (profile.origin_country || '') ||
        editForm.origin_city !== (profile.origin_city || '') ||
        editForm.profession !== (profile.profession || '') ||
        !arraysEqual(editForm.spoken_languages, profile.spoken_languages || []) ||
        !arraysEqual(editForm.interests, profile.interests || [])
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

      const payload = {
        ...editForm,
        // "date" and unique-constrained columns reject '' — unset means null, not empty string.
        birth_date: editForm.birth_date || null,
        username: editForm.username || null
      };

      const { error } = await supabase
        .from('profiles')
        .update(payload)
        .eq('id', user.id);

      if (error) throw error;
      
      if (editForm.language && ['en', 'pt', 'fr', 'es'].includes(editForm.language)) {
        setLanguage(editForm.language as any);
      }

      await refreshProfile();
      queryClient.invalidateQueries({ queryKey: ['profile', user.id] });
      addToast(t('profileSavedSuccessfully'), 'success');
    } catch (err: any) {
      console.error('Error saving profile:', err);
      if (err?.code === '23505' && err?.message?.includes('username')) {
        addToast(t('usernameTaken'), 'error');
      } else {
        addToast(t('errorSavingProfile'), 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    try {
      setIsUploading(true);
      const { url: publicUrl } = await uploadToR2('avatars', file);
      setEditForm({ ...editForm, avatar_url: publicUrl });
    } catch (err) {
      console.error('Error uploading avatar:', err);
      addToast(t('errorUploadingAvatar'), 'error');
    } finally {
      setIsUploading(false);
    }
  };

  const toggleLanguage = (lang: string) => {
    setEditForm(prev => ({
      ...prev,
      spoken_languages: prev.spoken_languages.includes(lang)
        ? prev.spoken_languages.filter(l => l !== lang)
        : [...prev.spoken_languages, lang]
    }));
  };

  const toggleInterest = (key: string) => {
    setEditForm(prev => ({
      ...prev,
      interests: prev.interests.includes(key)
        ? prev.interests.filter(i => i !== key)
        : [...prev.interests, key]
    }));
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
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-6xl mx-auto px-4 py-16">
        <header className="mb-12 border-b border-border pb-8 relative overflow-hidden">
          <div className="absolute top-0 right-0 w-1/4 h-full bg-gradient-to-l from-accent/5 to-transparent pointer-events-none" />
          <h1 className="text-2xl font-sans font-semibold text-foreground">{t('accountSettings')}</h1>
          <p className="text-muted-foreground text-sm mt-2 block">{t('manageAccountSettings')}</p>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Sidebar Navigation */}
          <aside className="lg:col-span-3">
            <nav className="space-y-1 bg-surface-2 p-2 rounded-lg border border-border">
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
                      "w-full flex items-center gap-3 px-4 py-3.5 rounded-md text-sm font-medium transition-all",
                      activeSection === item.id
                        ? "bg-accent text-accent-foreground"
                        : "text-muted-foreground hover:bg-surface hover:text-foreground"
                    )}
                  >
                    <Icon size={18} />
                    {item.label}
                    {activeSection === item.id && <ChevronRight size={16} className="ml-auto opacity-70" />}
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Settings Content */}
          <main className="lg:col-span-9">
            <div className="bg-surface rounded-lg border border-border overflow-hidden">
              {activeSection === 'profile' && (
                <div className="p-8">
                  <h2 className="text-lg font-sans font-semibold mb-6 flex items-center gap-2 text-foreground">
                    <User size={20} className="text-accent" />
                    {t('profileInfo')}
                  </h2>

                  <div className="space-y-8">
                    {/* Avatar Section */}
                    <div className="flex flex-col sm:flex-row items-center gap-6 pb-8 border-b border-border">
                      <div className="relative group">
                        <div className="w-24 h-24 rounded-full bg-surface-2 overflow-hidden border-2 border-border">
                          <Avatar src={editForm.avatar_url} className="w-full h-full" />
                        </div>
                        {isUploading && (
                          <div className="absolute inset-0 bg-black/60 rounded-full flex items-center justify-center">
                            <Loader2 className="animate-spin text-foreground" size={24} />
                          </div>
                        )}
                      </div>
                      <div className="text-center sm:text-left space-y-3">
                        <label
                          htmlFor="settings-avatar-upload"
                          className="inline-flex items-center gap-2 px-6 py-3 bg-accent/10 hover:bg-accent/20 text-accent rounded-md text-sm font-medium transition-all cursor-pointer border border-accent/20"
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
                        <p className="text-xs text-muted-foreground">
                          {t('avatarRequirements')}
                        </p>
                      </div>
                    </div>

                    {/* Informações Pessoais */}
                    <div>
                      <h3 className="text-sm font-semibold text-foreground mb-4">{t('personalInfo')}</h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div className="md:col-span-2">
                          <label className="text-xs font-medium text-muted-foreground mb-2 block">{t('fullName')} *</label>
                          <input
                            type="text"
                            value={editForm.full_name}
                            onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
                            className="w-full bg-surface-2 border border-border rounded-md p-4 text-sm outline-none focus:border-accent focus:ring-1 focus:ring-accent/50 transition-all"
                            placeholder={t('fullName')}
                          />
                        </div>

                        <div>
                          <label className="text-xs font-medium text-muted-foreground mb-2 block">{t('username')}</label>
                          <input
                            type="text"
                            value={editForm.username}
                            onChange={(e) => setEditForm({ ...editForm, username: e.target.value })}
                            className="w-full bg-surface-2 border border-border rounded-md p-4 text-sm outline-none focus:border-accent focus:ring-1 focus:ring-accent/50 transition-all"
                            placeholder={t('username')}
                          />
                        </div>

                        <div>
                          <label className="text-xs font-medium text-muted-foreground mb-2 block">{t('birthDate')}</label>
                          <input
                            type="date"
                            value={editForm.birth_date}
                            onChange={(e) => setEditForm({ ...editForm, birth_date: e.target.value })}
                            className="w-full bg-surface-2 border border-border rounded-md p-4 text-sm outline-none focus:border-accent focus:ring-1 focus:ring-accent/50 transition-all"
                          />
                        </div>

                        <div className="md:col-span-2">
                          <label className="text-xs font-medium text-muted-foreground mb-2 block">{t('gender')} *</label>
                          <div className="grid grid-cols-2 gap-4">
                            {[
                              { id: 'masculino', label: t('male') },
                              { id: 'feminino', label: t('female') }
                            ].map((option) => (
                              <button
                                key={option.id}
                                type="button"
                                onClick={() => setEditForm({ ...editForm, gender: option.id })}
                                className={cn(
                                  "flex items-center gap-3 p-4 rounded-md border transition-all",
                                  editForm.gender === option.id
                                    ? "bg-accent/10 border-accent text-accent"
                                    : "bg-surface-2 border-border text-muted-foreground hover:border-accent/40"
                                )}
                              >
                                <span className="font-medium text-sm">{option.label}</span>
                                {editForm.gender === option.id && <Check size={16} className="ml-auto" />}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="md:col-span-2">
                          <label className="text-xs font-medium text-muted-foreground mb-2 block">{t('bio')}</label>
                          <textarea
                            rows={3}
                            value={editForm.bio}
                            onChange={(e) => setEditForm({ ...editForm, bio: e.target.value })}
                            className="w-full bg-surface-2 border border-border rounded-md p-4 text-sm outline-none focus:border-accent focus:ring-1 focus:ring-accent/50 transition-all resize-none"
                            placeholder={t('bio')}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Local de Origem */}
                    <div className="pt-8 border-t border-border">
                      <h3 className="text-sm font-semibold text-foreground mb-4 flex items-center gap-2">
                        <MapPin size={16} className="text-muted-foreground" />
                        {t('placeOfOrigin')}
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div>
                          <label className="text-xs font-medium text-muted-foreground mb-2 block">{t('continent')}</label>
                          <select
                            value={editForm.origin_continent}
                            onChange={handleOriginContinentChange}
                            className="w-full bg-surface-2 border border-border rounded-md p-4 text-sm outline-none focus:border-accent focus:ring-1 focus:ring-accent/50 transition-all appearance-none"
                          >
                            <option value="">{t('selectContinent')}</option>
                            {originContinents.map(c => (
                              <option key={c.id} value={c.name}>{c.name}</option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="text-xs font-medium text-muted-foreground mb-2 block">{t('originCountry')} *</label>
                          <select
                            value={editForm.origin_country}
                            disabled={!editForm.origin_continent || loadingOriginLocations}
                            onChange={(e) => setEditForm({ ...editForm, origin_country: e.target.value })}
                            className="w-full bg-surface-2 border border-border rounded-md p-4 text-sm outline-none focus:border-accent focus:ring-1 focus:ring-accent/50 transition-all appearance-none disabled:opacity-50"
                          >
                            <option value="">{t('selectCountry')}</option>
                            {originCountries.map(c => (
                              <option key={c.id} value={c.name}>{c.name}</option>
                            ))}
                          </select>
                        </div>

                        <div className="md:col-span-2">
                          <label className="text-xs font-medium text-muted-foreground mb-2 block">{t('originCity')}</label>
                          <input
                            type="text"
                            value={editForm.origin_city}
                            onChange={(e) => setEditForm({ ...editForm, origin_city: e.target.value })}
                            className="w-full bg-surface-2 border border-border rounded-md p-4 text-sm outline-none focus:border-accent focus:ring-1 focus:ring-accent/50 transition-all"
                            placeholder={t('originCity')}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Localização Atual */}
                    <div className="pt-8 border-t border-border">
                      <h3 className="text-sm font-semibold text-foreground mb-4 flex items-center gap-2">
                        <Globe size={16} className="text-muted-foreground" />
                        {t('currentLocationLabel')}
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div>
                          <label className="text-xs font-medium text-muted-foreground mb-2 block">{t('continent')}</label>
                          <select
                            value={editForm.continent}
                            onChange={handleContinentChange}
                            className="w-full bg-surface-2 border border-border rounded-md p-4 text-sm outline-none focus:border-accent focus:ring-1 focus:ring-accent/50 transition-all appearance-none"
                          >
                            <option value="">{t('selectContinent')}</option>
                            {continents.map(c => (
                              <option key={c.id} value={c.name}>{c.name}</option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="text-xs font-medium text-muted-foreground mb-2 block">{t('country')} *</label>
                          <select
                            value={editForm.country}
                            disabled={!editForm.continent || loadingLocations}
                            onChange={(e) => setEditForm({ ...editForm, country: e.target.value })}
                            className="w-full bg-surface-2 border border-border rounded-md p-4 text-sm outline-none focus:border-accent focus:ring-1 focus:ring-accent/50 transition-all appearance-none disabled:opacity-50"
                          >
                            <option value="">{t('selectCountry')}</option>
                            {countries.map(c => (
                              <option key={c.id} value={c.name}>{c.name}</option>
                            ))}
                          </select>
                        </div>

                        <div className="md:col-span-2">
                          <label className="text-xs font-medium text-muted-foreground mb-2 block">{t('currentCity')} *</label>
                          <input
                            type="text"
                            value={editForm.current_city}
                            onChange={(e) => setEditForm({ ...editForm, current_city: e.target.value })}
                            className="w-full bg-surface-2 border border-border rounded-md p-4 text-sm outline-none focus:border-accent focus:ring-1 focus:ring-accent/50 transition-all"
                            placeholder={t('currentCity')}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Idiomas */}
                    <div className="pt-8 border-t border-border">
                      <h3 className="text-sm font-semibold text-foreground mb-4 flex items-center gap-2">
                        <Languages size={16} className="text-muted-foreground" />
                        {t('spokenLanguages')}
                      </h3>
                      <MultiSelectGrid
                        options={LANGUAGE_OPTIONS}
                        selected={editForm.spoken_languages}
                        onToggle={toggleLanguage}
                        renderLabel={(v) => v}
                      />
                    </div>

                    {/* Profissão */}
                    <div className="pt-8 border-t border-border">
                      <h3 className="text-sm font-semibold text-foreground mb-4 flex items-center gap-2">
                        <Briefcase size={16} className="text-muted-foreground" />
                        {t('profession')}
                      </h3>
                      <input
                        type="text"
                        value={editForm.profession}
                        onChange={(e) => setEditForm({ ...editForm, profession: e.target.value })}
                        className="w-full bg-surface-2 border border-border rounded-md p-4 text-sm outline-none focus:border-accent focus:ring-1 focus:ring-accent/50 transition-all"
                        placeholder={t('profession')}
                      />
                    </div>

                    {/* Área de Interesse */}
                    <div className="pt-8 border-t border-border">
                      <h3 className="text-sm font-semibold text-foreground mb-4 flex items-center gap-2">
                        <Heart size={16} className="text-muted-foreground" />
                        {t('areaOfInterest')}
                      </h3>
                      <MultiSelectGrid
                        options={INTEREST_OPTIONS}
                        selected={editForm.interests}
                        onToggle={toggleInterest}
                        renderLabel={(v) => t(v)}
                      />
                    </div>

                    <div className="pt-6 flex justify-end">
                      {saving && (
                        <div className="flex items-center gap-2 text-accent text-sm font-medium animate-pulse">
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
                  <h2 className="text-lg font-sans font-semibold mb-6 flex items-center gap-2 text-foreground">
                    <Shield size={20} className="text-accent" />
                    {t('accountSecurity')}
                  </h2>

                  <div className="space-y-6">
                    <div className="p-6 bg-surface-2 rounded-lg border border-border space-y-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <h4 className="font-medium text-sm text-foreground">{t('emailAddress')}</h4>
                          <p className="text-sm text-muted-foreground mt-1">{user?.email}</p>
                        </div>
                        <span className="text-xs font-medium text-accent bg-accent/10 px-2 py-1 rounded-md border border-accent/20">
                          {t('verified')}
                        </span>
                      </div>
                    </div>

                    <div className="p-6 bg-surface-2 rounded-lg border border-border">
                      <h4 className="font-medium text-sm text-foreground mb-4">{t('connectedAccounts')}</h4>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <img src="https://www.google.com/favicon.ico" alt="Google" className="w-5 h-5" />
                          <div>
                            <p className="text-sm font-medium text-foreground">Google</p>
                            <p className="text-xs text-muted-foreground">{t('loginViaGoogle')}</p>
                          </div>
                        </div>
                        <span className="text-xs text-muted-foreground">{t('active') || 'Ativo'}</span>
                      </div>
                    </div>

                    <div className="pt-8 border-t border-border">
                      <h4 className="font-medium text-sm text-danger mb-2">{t('dangerZone')}</h4>
                      <p className="text-sm text-muted-foreground mb-6">{t('permanentAccountAction')}</p>

                      <button
                        className="flex items-center gap-2 px-6 py-4 bg-danger/10 hover:bg-danger/20 text-danger rounded-md text-sm font-medium transition-all border border-danger/20"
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
                  <h2 className="text-lg font-sans font-semibold mb-6 flex items-center gap-2 text-foreground">
                    <Target size={20} className="text-accent" />
                    {t('preferences')}
                  </h2>

                  <div className="space-y-8">
                    <div>
                      <h4 className="font-medium text-sm text-foreground mb-4 flex items-center gap-2">
                        <Globe size={18} className="text-muted-foreground" />
                        {t('language')}
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        {[
                          { id: 'en', label: 'English', flag: '🇬🇧' },
                          { id: 'pt', label: 'Português', flag: '🇵🇹' },
                          { id: 'fr', label: 'Français', flag: '🇫🇷' },
                          { id: 'es', label: 'Español', flag: '🇪🇸' }
                        ].map((lang) => (
                          <button
                            key={lang.id}
                            onClick={() => {
                              setLanguage(lang.id as any);
                              setEditForm({ ...editForm, language: lang.id });
                            }}
                            className={cn(
                              "flex items-center gap-3 p-4 rounded-md border transition-all",
                              currentLanguage === lang.id
                                ? "bg-accent/10 border-accent text-accent"
                                : "bg-surface-2 border-border text-muted-foreground hover:border-accent/40"
                            )}
                          >
                            <span className="text-xl">{lang.flag}</span>
                            <span className="font-medium text-sm">{lang.label}</span>
                            {currentLanguage === lang.id && <Check size={16} className="ml-auto" />}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="pt-8 border-t border-border">
                      <h4 className="font-medium text-sm text-foreground mb-4 flex items-center gap-2">
                        <Sun size={18} className="text-muted-foreground" />
                        {t('appearance')}
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {[
                          { id: 'dark' as const, label: t('darkMode'), icon: Moon },
                          { id: 'light' as const, label: t('lightMode'), icon: Sun }
                        ].map((mode) => (
                          <button
                            key={mode.id}
                            onClick={() => setTheme(mode.id)}
                            className={cn(
                              "flex items-center gap-3 p-4 rounded-md border transition-all",
                              theme === mode.id
                                ? "bg-accent/10 border-accent text-accent"
                                : "bg-surface-2 border-border text-muted-foreground hover:border-accent/40"
                            )}
                          >
                            <mode.icon size={18} />
                            <span className="font-medium text-sm">{mode.label}</span>
                            {theme === mode.id && <Check size={16} className="ml-auto" />}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="pt-8 border-t border-border">
                      <h4 className="font-medium text-sm text-foreground mb-4 flex items-center gap-2">
                        <Bell size={18} className="text-muted-foreground" />
                        {t('notifications')}
                      </h4>
                      <div className="space-y-4">
                        {[
                          { id: 'email', label: t('emailNotifications'), icon: Mail },
                          { id: 'push', label: t('pushNotifications'), icon: Smartphone }
                        ].map((notif) => (
                          <div key={notif.id} className="flex items-center justify-between p-4 bg-surface-2 rounded-md border border-border">
                            <div className="flex items-center gap-3">
                              <notif.icon size={20} className="text-muted-foreground" />
                              <span className="text-sm font-medium text-foreground">{notif.label}</span>
                            </div>
                            <div className="w-12 h-6 bg-accent rounded-full relative cursor-pointer">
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
