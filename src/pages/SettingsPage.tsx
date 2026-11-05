import React, { useState } from 'react';
import {
  Bell, ChevronRight, Download, FileText, Globe, Heart, KeyRound, Moon, Shield, SlidersHorizontal, Trash2, UserX, Wallet,
} from 'lucide-react';
import { Avatar } from '../components/Avatar';
import '../components/ui/listRows.css';
import { useLanguage } from '../lib/LanguageContext';
import { useInstallPrompt } from '../lib/InstallPromptContext';
import { useTheme } from '../lib/ThemeContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { setDatingParticipating, useDatingParticipating } from '../hooks/useDatingParticipating';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { COIN_NAME } from '../lib/panfiloCoins';
import { CoinAmount } from '../components/CoinAmount';
import { SettingsSkeleton } from '../components/ui/Skeleton';
import { UiPage, UiShell, UiCard, UiRow, UiChips } from '../components/ui/Surface';
import { PageHeader } from '../components/ui/PageHeader';
import { Switch } from '../components/ui/Switch';
import { TwoFactorSettings } from '../components/settings/TwoFactorSettings';
import { DeleteAccountRow } from '../components/settings/DeleteAccount';
import { BlockedAccounts } from '../components/settings/BlockedAccounts';
import { ContentPreferences } from '../components/settings/ContentPreferences';

/** The institutional pages, reachable from Settings so a member never has to hunt for them. */
const LEGAL_LINKS: ReadonlyArray<{ path: string; labelKey: string }> = [
  { path: "/about", labelKey: "aboutUs" },
  { path: "/platform", labelKey: "landingPlatform" },
  { path: "/investors", labelKey: "landingInvestors" },
  { path: "/terms", labelKey: "terms" },
  { path: "/privacy", labelKey: "privacy" },
  { path: "/cookies", labelKey: "cookiePolicy" },
  { path: "/accessibility", labelKey: "accessibilityTitle" },
];

/**
 * Settings as one list (the owner, 2026-10-24: "assim como do Instagram"): your profile, then groups
 * of rows — each with its current value — and every row opens its own screen, addressed by
 * ?section= so Back returns to the list and other pages can link straight to a setting.
 */
const SETTINGS_SCREENS = {
  account: { labelKey: 'account' },
  security: { labelKey: 'mfaSectionTitle' },
  blocked: { labelKey: 'recBlockedLabel' },
  language: { labelKey: 'language' },
  appearance: { labelKey: 'appearance' },
  relationship: { labelKey: 'relationshipMode' },
  content: { labelKey: 'preferences' },
  notifications: { labelKey: 'notifications' },
  deactivate: { labelKey: 'deactivateAccount' },
} as const;
type SettingsScreen = keyof typeof SETTINGS_SCREENS;

/** The screen ?section= names; "preferences" is the older link to the relationship switch. */
function settingsScreen(section: string | null): SettingsScreen | null {
  if (section === 'preferences') return 'relationship';
  return section && section in SETTINGS_SCREENS ? (section as SettingsScreen) : null;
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
  const [searchParams, setSearchParams] = useSearchParams();
  const view = settingsScreen(searchParams.get('section'));
  const openView = (next: SettingsScreen | null) => setSearchParams(next ? { section: next } : {});
  const { installed: pwaInstalled, openManually: openInstallPrompt } = useInstallPrompt();
  const [savingDating, setSavingDating] = useState(false);

  // Relationship mode = dating_profiles.participating, the switch that decides
  // whether this account appears in other people's Discover tab. It lives here
  // rather than inside the Relationships page because it is an account-level
  // privacy preference, not something you set while browsing. The same entry the
  // platform menu reads (hooks/useDatingParticipating.ts), so a save shows there too.
  const queryClient = useQueryClient();
  const datingParticipating = useDatingParticipating(!!user);

  const toggleRelationshipMode = async () => {
    if (!user || datingParticipating === undefined || savingDating) return;
    const next = !datingParticipating;
    setSavingDating(true);
    // Optimistic, then reverted if the write fails — this is a visibility
    // switch, so the UI must never claim a state the database does not hold.
    setDatingParticipating(queryClient, user.id, next);
    const { error } = await supabase
      .from('dating_profiles')
      .upsert({ user_id: user.id, participating: next }, { onConflict: 'user_id' });
    setSavingDating(false);
    if (error) {
      setDatingParticipating(queryClient, user.id, !next);
      addToast(t('errorSavingProfile'), 'error');
      return;
    }
    addToast(next ? t('relationshipModeOnToast') : t('relationshipModeOffToast'), 'info');
  };

  if (!profile) {
    return <SettingsSkeleton />;
  }

  const languageNames: Record<string, string> = { en: '🇬🇧 English', pt: '🇵🇹 Português', fr: '🇫🇷 Français', es: '🇪🇸 Español' };
  const meta = view ? SETTINGS_SCREENS[view] : null;

  return (
    <UiPage>
      <UiShell className="settings-shell pb-16">
        {meta ? (
          <PageHeader showOnMobile onBack={() => openView(null)} title={t(meta.labelKey)} />
        ) : (
          <PageHeader showOnMobile backTo="/" title={t('accountSettings')} />
        )}

        {view === null && (
          <div className="ui-list-page">
            <section className="ui-card">
              <button type="button" className="ui-list-row" onClick={() => navigate('/profile/edit')}>
                <span className="settings-avatar"><Avatar src={profile.avatar_url ?? ''} className="w-full h-full" /></span>
                <span className="ui-list-main">
                  <span className="ui-list-title settings-name">{profile.full_name || t('user')}</span>
                  <span className="ui-list-desc">{t('editProfile')}</span>
                </span>
                <ChevronRight className="ui-list-chevron" aria-hidden="true" />
              </button>
            </section>

            <section>
              <h2 className="ui-list-heading">{t('settingsGroupAccount') || 'A tua conta'}</h2>
              <nav className="ui-card" aria-label={t('settingsGroupAccount')}>
                <SettingsLink icon={Shield} label={t('account')} onClick={() => openView('account')} />
                <SettingsLink icon={KeyRound} label={t('mfaSectionTitle')} onClick={() => openView('security')} />
                <SettingsLink icon={UserX} label={t('recBlockedLabel')} onClick={() => openView('blocked')} />
                <SettingsLink
                  icon={Wallet}
                  label={t('yourDigitalWallet')}
                  value={<><CoinAmount value={coinWallet?.balance} /> {COIN_NAME}</>}
                  onClick={() => navigate('/carteira')}
                />
              </nav>
            </section>

            <section>
              <h2 className="ui-list-heading">{t('settingsGroupUse') || 'Como usas a HIMMIH'}</h2>
              <nav className="ui-card" aria-label={t('settingsGroupUse')}>
                <SettingsLink icon={Globe} label={t('language')} value={languageNames[currentLanguage] ?? currentLanguage} onClick={() => openView('language')} />
                <SettingsLink icon={Moon} label={t('appearance')} value={theme === 'dark' ? t('darkMode') : t('lightMode')} onClick={() => openView('appearance')} />
                <SettingsLink
                  icon={Heart}
                  label={t('relationshipMode')}
                  value={datingParticipating === undefined ? '' : datingParticipating ? t('relationshipModeVisible') : t('relationshipModeHidden')}
                  onClick={() => openView('relationship')}
                />
                <SettingsLink icon={SlidersHorizontal} label={t('preferences')} onClick={() => openView('content')} />
                <SettingsLink icon={Bell} label={t('notifications')} onClick={() => openView('notifications')} />
                {!pwaInstalled && <SettingsLink icon={Download} label={t('settingsInstallApp')} onClick={openInstallPrompt} />}
              </nav>
            </section>

            <section>
              <h2 className="ui-list-heading">{t('settingsLegalTitle')}</h2>
              <nav className="ui-card" aria-label={t('settingsLegalTitle')}>
                {LEGAL_LINKS.map(({ path, labelKey }) => (
                  <SettingsLink key={path} icon={FileText} label={t(labelKey)} onClick={() => navigate(path)} />
                ))}
              </nav>
            </section>

            <section>
              <h2 className="ui-list-heading">{t('dangerZone')}</h2>
              <div className="ui-card">
                <SettingsLink icon={Trash2} label={t('deactivateAccount')} onClick={() => openView('deactivate')} />
              </div>
            </section>
          </div>
        )}

        {view === 'account' && (
          <UiCard>
            <UiRow title={t('emailAddress')} desc={user?.email}>
              <span className="ui-chip ui-chip--on">{t('verified')}</span>
            </UiRow>
            {hasGoogleIdentity && (
              <UiRow title="Google" desc={t('loginViaGoogle')}>
                <span className="ui-row-desc">{t('active') || 'Ativo'}</span>
              </UiRow>
            )}
            {/* Deleting the account: the Privacy page's "Erasure" right, and what the stores require of the app. */}
            <DeleteAccountRow />
          </UiCard>
        )}

        {/* Two-factor authentication (TOTP) — enroll/manage. The login-time challenge
            that enforces it lives in App.tsx / MfaChallengeGate. */}
        {view === 'security' && <TwoFactorSettings />}

        {/* Blocked/muted profiles: a privacy and safety control, not a content-personalization one. */}
        {view === 'blocked' && <BlockedAccounts />}

        {view === 'language' && (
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
              renderLabel={(id) => languageNames[id] || id}
            />
          </UiCard>
        )}

        {view === 'appearance' && (
          <UiCard padded>
            <UiChips
              options={['dark', 'light']}
              selected={[theme]}
              onToggle={(id) => setTheme(id as any)}
              renderLabel={(id) => (id === 'dark' ? t('darkMode') : t('lightMode'))}
            />
          </UiCard>
        )}

        {view === 'relationship' && (
          <UiCard>
            <UiRow
              title={datingParticipating ? t('relationshipModeVisible') : t('relationshipModeHidden')}
              desc={t('relationshipModeDesc')}
            >
              <Switch
                checked={datingParticipating === true}
                label={t('relationshipMode')}
                disabled={!user || datingParticipating === undefined || savingDating}
                onChange={() => void toggleRelationshipMode()}
              />
            </UiRow>
          </UiCard>
        )}

        {view === 'content' && <ContentPreferences />}

        {view === 'notifications' && (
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
        )}

        {view === 'deactivate' && (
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
        )}
      </UiShell>
    </UiPage>
  );
}

function SettingsLink({ icon: Icon, label, value, onClick }: {
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  label: string;
  value?: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" className="ui-list-row" onClick={onClick}>
      <Icon className="ui-list-icon" aria-hidden />
      <span className="ui-list-main ui-list-title">{label}</span>
      {value !== undefined && value !== '' && <span className="ui-list-value ui-list-value--quiet">{value}</span>}
      <ChevronRight className="ui-list-chevron" aria-hidden="true" />
    </button>
  );
}
