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
  Heart,
  ShieldOff,
  Download
} from 'lucide-react';
import { motion } from 'motion/react';
import { Avatar } from '../components/Avatar';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useInstallPrompt } from '../lib/InstallPromptContext';
import { useTheme } from '../lib/ThemeContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { fetchContinents as fetchContinentsReference, fetchCountriesByContinent } from '../lib/referenceGeo';
import { uploadToR2 } from '../lib/storage';
import { useImageCropper } from '../components/useImageCropper';
import { useAuth } from '../lib/AuthContext';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient, useQuery } from '@tanstack/react-query';
import { COIN_NAME } from '../lib/panfiloCoins';
import { CoinAmount } from '../components/CoinAmount';
import { queryKeys } from '../lib/queryKeys';
import { SettingsSkeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { TwoFactorSettings } from '../components/settings/TwoFactorSettings';
import { BlockedAccounts } from '../components/settings/BlockedAccounts';
import { ContentPreferences } from '../components/settings/ContentPreferences';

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

// Field styling shared with the RelationshipsPage "Meu Perfil" card, so both
// profile forms in the app look and feel identical.
const FIELD_LABEL = "text-sm font-semibold text-gray-400";
const FIELD_BOX = "w-full bg-surface border border-border focus:border-accent focus:outline-none rounded-sm text-xs px-3.5 py-2.5 text-foreground transition-all";
const FIELD_SELECT = "w-full bg-surface border border-border hover:border-gray-500 rounded-sm text-xs px-3.5 py-2.5 text-foreground focus:outline-none focus:ring-1 focus:ring-accent cursor-pointer appearance-none disabled:opacity-50";
const FIELD_ROW = "grid grid-cols-1 sm:grid-cols-2 gap-4";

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
              "flex items-center justify-between gap-2 px-3 py-2.5 rounded-sm border text-sm font-medium transition-all",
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
  // "Contas Conectadas" should only surface a provider the user actually
  // signed in with — Supabase records that on user.identities.
  const hasGoogleIdentity =
    user?.identities?.some((identity) => identity.provider === 'google') ?? false;
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // The digital wallet, surfaced in account settings as well as in the Market.
  // Balance only: the wallet itself owns the full picture, and repeating
  // earned/spent here would show three figures that do not reconcile (free
  // grants land in the balance without counting as earned).
  const { data: coinWallet } = useQuery({
    queryKey: ['settings', 'coin-wallet', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('market_wallets')
        .select('balance')
        .eq('id', user!.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!user?.id,
  });
  const [searchParams] = useSearchParams();
  // ?section=preferences lets other pages (e.g. Relationships) deep-link straight
  // to the preference that lives here.
  const requestedSection = searchParams.get('section');
  const [activeSection, setActiveSection] = useState<'profile' | 'account' | 'preferences'>(
    requestedSection === 'preferences' || requestedSection === 'account' ? requestedSection : 'profile',
  );
  const { installed: pwaInstalled, openManually: openInstallPrompt } = useInstallPrompt();
  const [datingParticipating, setDatingParticipating] = useState<boolean | null>(null);
  const [savingDating, setSavingDating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const { requestCrop, cropper } = useImageCropper();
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

  // Relationship mode = dating_profiles.participating, the switch that decides
  // whether this account appears in other people's Discover tab. It lives here
  // rather than inside the Relationships page because it is an account-level
  // privacy preference, not something you set while browsing.
  useEffect(() => {
    if (!user) {
      setDatingParticipating(null);
      return;
    }
    let cancelled = false;
    supabase
      .from('dating_profiles')
      .select('participating')
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled) setDatingParticipating(data?.participating ?? false);
      });
    return () => { cancelled = true; };
  }, [user]);

  const toggleRelationshipMode = async () => {
    if (!user || datingParticipating === null || savingDating) return;
    const next = !datingParticipating;
    setSavingDating(true);
    // Optimistic, then reverted if the write fails — this is a visibility
    // switch, so the UI must never claim a state the database does not hold.
    setDatingParticipating(next);
    const { error } = await supabase
      .from('dating_profiles')
      .upsert({ user_id: user.id, participating: next }, { onConflict: 'user_id' });
    setSavingDating(false);
    if (error) {
      setDatingParticipating(!next);
      addToast(t('errorSavingProfile'), 'error');
      return;
    }
    window.dispatchEvent(new Event('dating_participating_updated'));
    addToast(next ? t('relationshipModeOnToast') : t('relationshipModeOffToast'), 'info');
  };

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
      const data = await fetchContinentsReference();
      setContinents(data);

      if (profile?.continent) {
        const continent = data.find(c => c.name === profile.continent);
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
      setCountries(await fetchCountriesByContinent(continentId));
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
      const data = await fetchContinentsReference();
      setOriginContinents(data);

      if (profile?.origin_continent) {
        const continent = data.find(c => c.name === profile.origin_continent);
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
      setOriginCountries(await fetchCountriesByContinent(continentId));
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
      queryClient.invalidateQueries({ queryKey: queryKeys.profiles.detail(user.id) });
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
    e.target.value = '';
    if (!file) return;

    // Avatars render in a circle everywhere, so they are framed square before upload.
    const cropped = await requestCrop(file, 'avatar');
    if (!cropped) return;

    try {
      setIsUploading(true);
      const { url: publicUrl } = await uploadToR2('avatars', cropped);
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
      <div className="max-w-6xl mx-auto px-1 sm:px-4 pb-16">
        <PageHeader
          backTo="/"
          icon={<Settings className="text-accent shrink-0" size={28} />}
          title={t('accountSettings')}
          subtitle={t('manageAccountSettings')}
        />
        <header className="hidden">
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
                        ? "bg-cta text-cta-foreground"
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
                      <div className="space-y-4">
                        <div className={FIELD_ROW}>
                          <div className="space-y-1.5">
                            <label className={FIELD_LABEL}>{t('fullName')} *</label>
                            <input
                              type="text"
                              value={editForm.full_name}
                              onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
                              className={FIELD_BOX}
                              placeholder={t('fullName')}
                            />
                          </div>

                          <div className="space-y-1.5">
                            <label className={FIELD_LABEL}>{t('username')}</label>
                            <input
                              type="text"
                              value={editForm.username}
                              onChange={(e) => setEditForm({ ...editForm, username: e.target.value })}
                              className={FIELD_BOX}
                              placeholder={t('username')}
                            />
                          </div>
                        </div>

                        <div className={FIELD_ROW}>
                          <div className="space-y-1.5">
                            <label className={FIELD_LABEL}>{t('birthDate')}</label>
                            <input
                              type="date"
                              value={editForm.birth_date}
                              onChange={(e) => setEditForm({ ...editForm, birth_date: e.target.value })}
                              className={FIELD_BOX}
                            />
                          </div>

                          <div className="space-y-1.5">
                            <label className={FIELD_LABEL}>{t('gender')} *</label>
                            <select
                              value={editForm.gender}
                              onChange={(e) => setEditForm({ ...editForm, gender: e.target.value })}
                              className={FIELD_SELECT}
                            >
                              <option value="masculino">{t('male')}</option>
                              <option value="feminino">{t('female')}</option>
                            </select>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <label className={FIELD_LABEL}>{t('bio')}</label>
                          <textarea
                            rows={4}
                            value={editForm.bio}
                            onChange={(e) => setEditForm({ ...editForm, bio: e.target.value })}
                            className={cn(FIELD_BOX, "resize-none leading-relaxed")}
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
                      <div className="space-y-4">
                        <div className={FIELD_ROW}>
                          <div className="space-y-1.5">
                            <label className={FIELD_LABEL}>{t('continent')}</label>
                            <select
                              value={editForm.origin_continent}
                              onChange={handleOriginContinentChange}
                              className={FIELD_SELECT}
                            >
                              <option value="">{t('selectContinent')}</option>
                              {originContinents.map(c => (
                                <option key={c.id} value={c.name}>{c.name}</option>
                              ))}
                            </select>
                          </div>

                          <div className="space-y-1.5">
                            <label className={FIELD_LABEL}>{t('originCountry')} *</label>
                            <select
                              value={editForm.origin_country}
                              disabled={!editForm.origin_continent || loadingOriginLocations}
                              onChange={(e) => setEditForm({ ...editForm, origin_country: e.target.value })}
                              className={FIELD_SELECT}
                            >
                              <option value="">{t('selectCountry')}</option>
                              {originCountries.map(c => (
                                <option key={c.id} value={c.name}>{c.name}</option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <label className={FIELD_LABEL}>{t('originCity')}</label>
                          <input
                            type="text"
                            value={editForm.origin_city}
                            onChange={(e) => setEditForm({ ...editForm, origin_city: e.target.value })}
                            className={FIELD_BOX}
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
                      <div className="space-y-4">
                        <div className={FIELD_ROW}>
                          <div className="space-y-1.5">
                            <label className={FIELD_LABEL}>{t('continent')}</label>
                            <select
                              value={editForm.continent}
                              onChange={handleContinentChange}
                              className={FIELD_SELECT}
                            >
                              <option value="">{t('selectContinent')}</option>
                              {continents.map(c => (
                                <option key={c.id} value={c.name}>{c.name}</option>
                              ))}
                            </select>
                          </div>

                          <div className="space-y-1.5">
                            <label className={FIELD_LABEL}>{t('country')} *</label>
                            <select
                              value={editForm.country}
                              disabled={!editForm.continent || loadingLocations}
                              onChange={(e) => setEditForm({ ...editForm, country: e.target.value })}
                              className={FIELD_SELECT}
                            >
                              <option value="">{t('selectCountry')}</option>
                              {countries.map(c => (
                                <option key={c.id} value={c.name}>{c.name}</option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <label className={FIELD_LABEL}>{t('currentCity')} *</label>
                          <input
                            type="text"
                            value={editForm.current_city}
                            onChange={(e) => setEditForm({ ...editForm, current_city: e.target.value })}
                            className={FIELD_BOX}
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
                        className={FIELD_BOX}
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
                      <button
                        type="button"
                        onClick={handleSaveProfile}
                        disabled={saving}
                        className="flex items-center gap-2 px-6 py-3 bg-cta text-cta-foreground rounded-md text-sm font-medium transition-all hover:opacity-90 disabled:opacity-50"
                      >
                        {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                        {t('saveChanges')}
                      </button>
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
                    {/* Matches the rounded-lg siblings in this legacy section on
                        purpose -- a lone rounded-sm card here would read as a
                        mistake rather than as the newer standard. */}
                    <div className="p-6 bg-surface-2 rounded-lg border border-border">
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div className="min-w-0">
                          <h4 className="font-medium text-sm text-foreground">{t('yourDigitalWallet') || 'Sua Carteira Digital'}</h4>
                          <p className="text-2xl font-semibold text-foreground mt-1 tabular-nums">
                            <CoinAmount value={coinWallet?.balance} />
                          </p>
                          <p className="text-xs text-muted-foreground mt-1">{COIN_NAME}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => navigate('/carteira')}
                          className="px-4 py-2.5 rounded-md border border-border bg-surface text-foreground text-xs font-semibold hover:bg-surface-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          {t('hubOpenWallet') || 'Abrir carteira'}
                        </button>
                      </div>
                    </div>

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

                    {hasGoogleIdentity && (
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
                    )}

                    {/* Two-factor authentication (TOTP) — enroll/manage. The login-time challenge
                        that enforces it lives in App.tsx / MfaChallengeGate. */}
                    <div>
                      <h4 className="font-medium text-sm text-foreground mb-4 flex items-center gap-2">
                        <Lock size={16} className="text-muted-foreground" />
                        {t('mfaSectionTitle') || 'Autenticação de dois fatores'}
                      </h4>
                      <TwoFactorSettings />
                    </div>

                    {/* Blocked/muted profiles — moved here from Settings > Preferences: this
                        is a privacy and safety control, not a content-personalization one. */}
                    <div>
                      <h4 className="font-medium text-sm text-foreground mb-4 flex items-center gap-2">
                        <ShieldOff size={16} className="text-muted-foreground" />
                        {t('recBlockedLabel')}
                      </h4>
                      <BlockedAccounts />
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
                        <Heart size={18} className="text-muted-foreground" />
                        {t('relationshipMode')}
                      </h4>
                      <div className="flex items-center justify-between gap-4 p-4 bg-surface-2 rounded-md border border-border">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground">
                            {datingParticipating ? t('relationshipModeVisible') : t('relationshipModeHidden')}
                          </p>
                          <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                            {t('relationshipModeDesc')}
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={datingParticipating === true}
                          aria-label={t('relationshipMode')}
                          onClick={toggleRelationshipMode}
                          disabled={!user || datingParticipating === null || savingDating}
                          className={cn(
                            'w-12 h-6 rounded-full relative shrink-0 transition-colors disabled:opacity-50',
                            datingParticipating ? 'bg-accent' : 'bg-border'
                          )}
                        >
                          <span
                            className={cn(
                              'absolute top-1 w-4 h-4 bg-white rounded-full transition-all',
                              datingParticipating ? 'left-7' : 'left-1'
                            )}
                          />
                        </button>
                      </div>
                    </div>

                    <ContentPreferences />

                    {/* Permanent manual entry point for the install sheet (InstallPromptSheet.tsx) —
                        it also shows itself automatically on mobile, but this stays available
                        regardless of that flow's session-scoped dismissal state. Hidden once
                        actually installed: there is nothing left for this row to do then. */}
                    {!pwaInstalled && (
                      <div className="pt-8 border-t border-border">
                        <div className="flex items-center justify-between gap-3 p-4 bg-surface-2 rounded-md border border-border">
                          <div className="flex items-center gap-3 min-w-0">
                            <Download size={20} className="text-muted-foreground shrink-0" />
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-foreground">{t('settingsInstallApp')}</p>
                              <p className="text-xs text-muted-foreground truncate">{t('settingsInstallAppSubtitle')}</p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={openInstallPrompt}
                            className="shrink-0 px-3 py-2 bg-accent text-accent-foreground border border-accent font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90"
                          >
                            {t('installSheetInstallButton')}
                          </button>
                        </div>
                      </div>
                    )}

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
      {cropper}
    </div>
  );
}
