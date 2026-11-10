import React, { useState, useEffect } from 'react';
import { User, Shield, Settings, Trash2, ChevronRight, Target, Star } from 'lucide-react';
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
import { UiPage, UiShell, UiSectionLabel, UiCard, UiField, UiRow, UiChips } from '../components/ui/Surface';
import { PageHeader } from '../components/ui/PageHeader';
import { TwoFactorSettings } from '../components/settings/TwoFactorSettings';
import { BlockedAccounts } from '../components/settings/BlockedAccounts';
import { ContentPreferences } from '../components/settings/ContentPreferences';
import { PlatformVersionFooter } from '../components/settings/PlatformVersionFooter';
import type { PlatformLocale } from '../lib/platformVersion';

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
    <UiPage>
      <UiShell wide className="pb-16">
        <PageHeader
          showOnMobile
          backTo="/"
          icon={<Settings className="text-accent shrink-0" size={28} />}
          title={t('accountSettings')}
        />
        <p className="text-sm font-semibold text-muted-foreground mb-6">{t('manageAccountSettings')}</p>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Sidebar Navigation */}
          <aside className="lg:col-span-3">
            <nav className="ui-card ui-card--padded space-y-1">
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
                      "w-full flex items-center gap-3 px-4 h-[42px] rounded-full text-[13px] font-semibold transition-all",
                      activeSection === item.id
                        ? "bg-[#1d9bf0] text-white"
                        : "text-muted-foreground hover:bg-surface-2 hover:text-foreground"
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
            {activeSection === 'account' && (
              <>
                <UiSectionLabel>{t('accountSecurity')}</UiSectionLabel>
                <UiCard>
                  <UiRow
                    title={t('yourDigitalWallet') || 'Sua Carteira Digital'}
                    desc={<><CoinAmount value={coinWallet?.balance} /> {COIN_NAME}</>}
                  >
                    <button type="button" onClick={() => navigate('/carteira')} className="ui-pill">
                      {t('hubOpenWallet') || 'Abrir carteira'}
                    </button>
                  </UiRow>
                  <UiRow title={t('emailAddress')} desc={user?.email}>
                    <span className="ui-chip ui-chip--on">{t('verified')}</span>
                  </UiRow>
                  {hasGoogleIdentity && (
                    <UiRow title="Google" desc={t('loginViaGoogle')}>
                      <span className="ui-row-desc">{t('active') || 'Ativo'}</span>
                    </UiRow>
                  )}
                </UiCard>

                {/* Two-factor authentication (TOTP) — enroll/manage. The login-time challenge
                    that enforces it lives in App.tsx / MfaChallengeGate. */}
                <UiSectionLabel>{t('mfaSectionTitle') || 'Autenticação de dois fatores'}</UiSectionLabel>
                <TwoFactorSettings />

                {/* Blocked/muted profiles — moved here from Settings > Preferences: this
                    is a privacy and safety control, not a content-personalization one. */}
                <UiSectionLabel>{t('recBlockedLabel')}</UiSectionLabel>
                <BlockedAccounts />

                <UiSectionLabel>{t('dangerZone')}</UiSectionLabel>
                <UiCard padded>
                  <p className="ui-row-desc mb-3">{t('permanentAccountAction')}</p>
                  <button
                    type="button"
                    className="ui-pill ui-pill--danger"
                    onClick={() => {
                      if (confirm(t('confirmAccountDeactivation'))) {
                        addToast(t('contactSupportToDeactivate'), 'info');
                      }
                    }}
                  >
                    <Trash2 size={16} />
                    {t('deactivateAccount')}
                  </button>
                </UiCard>
              </>
            )}

            {activeSection === 'preferences' && (
              <>
                <UiSectionLabel>{t('language')}</UiSectionLabel>
                <UiCard padded>
                  <UiChips
                    options={['en', 'pt', 'fr', 'es']}
                    selected={[currentLanguage]}
                    onToggle={async (id) => {
                      setLanguage(id as any);
                      if (!user) return;
                      const { error } = await supabase.from('profiles').update({ language: id }).eq('id', user.id);
                      if (error) { console.error('Error saving language:', error); return; }
                      await refreshProfile();
                    }}
                    renderLabel={(id) => ({ en: '🇬🇧 English', pt: '🇵🇹 Português', fr: '🇫🇷 Français', es: '🇪🇸 Español' }[id] || id)}
                  />
                </UiCard>

                <UiSectionLabel>{t('appearance')}</UiSectionLabel>
                <UiCard padded>
                  <UiChips
                    options={['dark', 'light']}
                    selected={[theme]}
                    onToggle={(id) => setTheme(id as any)}
                    renderLabel={(id) => (id === 'dark' ? t('darkMode') : t('lightMode'))}
                  />
                </UiCard>

                <UiSectionLabel>{t('relationshipMode')}</UiSectionLabel>
                <UiCard>
                  <UiRow
                    title={datingParticipating ? t('relationshipModeVisible') : t('relationshipModeHidden')}
                    desc={t('relationshipModeDesc')}
                  >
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
                  </UiRow>
                </UiCard>

                <ContentPreferences />

                {/* Permanent manual entry point for the install sheet (InstallPromptSheet.tsx) —
                    it also shows itself automatically on mobile, but this stays available
                    regardless of that flow's session-scoped dismissal state. Hidden once
                    actually installed: there is nothing left for this row to do then. */}
                {!pwaInstalled && (
                  <UiCard>
                    <UiRow title={t('settingsInstallApp')} desc={t('settingsInstallAppSubtitle')}>
                      <button type="button" onClick={openInstallPrompt} className="ui-pill ui-pill--primary">
                        {t('installSheetInstallButton')}
                      </button>
                    </UiRow>
                  </UiCard>
                )}

                <UiSectionLabel>{t('notifications')}</UiSectionLabel>
                <UiCard>
                  <UiRow title={t('emailNotifications')}>
                    <div className="w-12 h-6 bg-accent rounded-full relative cursor-pointer shrink-0">
                      <div className="absolute right-1 top-1 w-4 h-4 bg-white rounded-full" />
                    </div>
                  </UiRow>
                  <UiRow title={t('pushNotifications')}>
                    <div className="w-12 h-6 bg-accent rounded-full relative cursor-pointer shrink-0">
                      <div className="absolute right-1 top-1 w-4 h-4 bg-white rounded-full" />
                    </div>
                  </UiRow>
                </UiCard>
              </>
            )}

            <PlatformVersionFooter
              language={(currentLanguage as PlatformLocale) || 'en'}
              aboutTo="/about"
              aboutLabel={t('about') || 'About'}
            />
          </main>
        </div>
      </UiShell>
    </UiPage>
  );
}
