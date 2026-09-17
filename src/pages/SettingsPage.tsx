import React, { useState, useEffect } from 'react';
import { 
  User, 
  Shield, 
  Settings, 
  Bell, 
  Lock, 
  Eye, 
  Globe, 
  Trash2, 
  ChevronRight, 
  Check,
  Mail,
  Smartphone,
  CreditCard,
  Target,
  Star,
  Sun,
  Moon,
  Heart,
  ShieldOff,
  Download
} from 'lucide-react';
import { motion } from 'motion/react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useInstallPrompt } from '../lib/InstallPromptContext';
import { useTheme } from '../lib/ThemeContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { COIN_NAME } from '../lib/panfiloCoins';
import { CoinAmount } from '../components/CoinAmount';
import { SettingsSkeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { TwoFactorSettings } from '../components/settings/TwoFactorSettings';
import { BlockedAccounts } from '../components/settings/BlockedAccounts';
import { ContentPreferences } from '../components/settings/ContentPreferences';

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
  // The profile form now lives on its own page (/profile/edit), so Settings opens
  // on the account section and the "profile" menu item navigates away.
  const [activeSection, setActiveSection] = useState<'account' | 'preferences'>(
    requestedSection === 'preferences' ? 'preferences' : 'account',
  );
  const { installed: pwaInstalled, openManually: openInstallPrompt } = useInstallPrompt();
  const [datingParticipating, setDatingParticipating] = useState<boolean | null>(null);
  const [savingDating, setSavingDating] = useState(false);
  const [hasBusinessProfile, setHasBusinessProfile] = useState(false);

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
                      if (item.id === 'specialist') navigate('/specialist-settings');
                      else if (item.id === 'profile') navigate('/profile/edit');
                      else setActiveSection(item.id as any);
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
                            onClick={async () => {
                              setLanguage(lang.id as any);
                              if (!user) return;
                              const { error } = await supabase
                                .from('profiles')
                                .update({ language: lang.id })
                                .eq('id', user.id);
                              if (error) {
                                console.error('Error saving language:', error);
                                return;
                              }
                              await refreshProfile();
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
    </div>
  );
}
