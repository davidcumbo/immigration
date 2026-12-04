import React, { useState } from 'react';
import {
  Accessibility, Bell, Bookmark, Briefcase, Building2, ChevronRight, CreditCard, Download, Eye, FileText, Gauge, Globe, Heart, Info, KeyRound, Volume2,
  Contrast, LayoutDashboard, LifeBuoy, LogOut, Megaphone, Moon, ShieldCheck, Sun, SlidersHorizontal, Smartphone, Sparkles, Tags, Trash2, UserPlus, UserRound, UserX, Wallet,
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
import { useScreenBack } from '../hooks/useGoBack';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { siteUrl } from '../lib/platform';
import { shareSheet } from '../lib/shareSheet';
import { CoinAmount } from '../components/CoinAmount';
import { SettingsSkeleton } from '../components/ui/Skeleton';
import { UiPage, UiShell, UiCard, UiRow, UiChips, UiSectionLabel } from '../components/ui/Surface';
import { PageHeader } from '../components/ui/PageHeader';
import { Switch } from '../components/ui/Switch';
import { TwoFactorSettings } from '../components/settings/TwoFactorSettings';
import { PlatformVersionFooter } from '../lib/PlatformVersionFooter';
import type { PlatformLocale } from '../lib/platformVersion';
import { PasswordSettings } from '../components/settings/PasswordSettings';
import { DeleteAccountRow, DeleteAccountSheet } from '../components/settings/DeleteAccount';
import { BlockedAccounts } from '../components/settings/BlockedAccounts';
import { ContentPreferences } from '../components/settings/ContentPreferences';
import { NotificationSettings } from '../components/settings/NotificationSettings';
import { AccessibilitySettings } from '../components/settings/AccessibilitySettings';
import { AppearanceSettings, THEME_LABEL_KEY } from '../components/settings/AppearanceSettings';
import { HimmihProduct } from '../components/settings/HimmihProducts';
import { SettingsHero } from '../components/settings/SettingsHero';
import { HelpSupport } from '../components/settings/HelpSupport';
import { AccountStatus } from '../components/settings/AccountStatus';
import { ReportProblem } from '../components/settings/ReportProblem';
import { AboutSettings } from '../components/settings/AboutSettings';
import { DevicePermissions } from '../components/settings/DevicePermissions';
import { DataUsageSettings } from '../components/settings/DataUsageSettings';
import { PlaybackSettings } from '../components/settings/PlaybackSettings';
import { dataSaverOn, subscribeDataUsage } from '../lib/dataUsage';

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
 * Settings as one list (the owner, 2026-10-24; the groups re-drawn from the owner's reference,
 * 2026-11-06): your profile, then groups of rows — each with its current value — and
 * every row either opens its own screen, addressed by ?section= so Back returns to the list and other
 * pages can link straight to a setting, or goes to the page that already does the job (Saved, the
 * wallet, the dashboard, Talent, Panfilo.ai…). Nothing here is a second copy of a feature.
 */
/**
 * `hero`: the head every screen opens with (SettingsHero — its row's icon, its name, one line on what it
 * is for). The screens without one draw their own: Report (its sent state differs), Account status (the
 * member's photo) and the product pages (their Continue).
 */
type ScreenMeta = { labelKey: string; hero?: { icon: typeof UserRound; leadKey: string } };
const SETTINGS_SCREENS = {
  account: { labelKey: 'account', hero: { icon: UserRound, leadKey: 'settingsLeadAccount' } },
  security: { labelKey: 'security', hero: { icon: KeyRound, leadKey: 'settingsLeadSecurity' } },
  blocked: { labelKey: 'recBlockedLabel', hero: { icon: UserX, leadKey: 'settingsLeadBlocked' } },
  language: { labelKey: 'language', hero: { icon: Globe, leadKey: 'settingsLeadLanguage' } },
  appearance: { labelKey: 'appearance', hero: { icon: Moon, leadKey: 'settingsLeadAppearance' } },
  accessibility: { labelKey: 'accessibilityTitle', hero: { icon: Accessibility, leadKey: 'settingsLeadAccessibility' } },
  relationship: { labelKey: 'relationshipMode', hero: { icon: Heart, leadKey: 'settingsLeadRelationship' } },
  content: { labelKey: 'preferences', hero: { icon: SlidersHorizontal, leadKey: 'settingsLeadContent' } },
  notifications: { labelKey: 'notifications', hero: { icon: Bell, leadKey: 'settingsLeadNotifications' } },
  help: { labelKey: 'settingsHelpTitle', hero: { icon: LifeBuoy, leadKey: 'settingsLeadHelp' } },
  report: { labelKey: 'helpReportProblem' },
  status: { labelKey: 'settingsAccountStatus' },
  about: { labelKey: 'settingsAbout', hero: { icon: Info, leadKey: 'settingsLeadAbout' } },
  permissions: { labelKey: 'permissionsTitle', hero: { icon: Smartphone, leadKey: 'settingsLeadPermissions' } },
  data: { labelKey: 'dataUsageTitle', hero: { icon: Gauge, leadKey: 'settingsLeadDataUsage' } },
  playback: { labelKey: 'playbackTitle', hero: { icon: Volume2, leadKey: 'settingsLeadPlayback' } },
  // Também da HIMMIH: a page that explains each product, with Continue to it.
  business: { labelKey: 'productBusinessName' },
  ads: { labelKey: 'productAdsName' },
  talent: { labelKey: 'productTalentName' },
  panfilo: { labelKey: 'productPanfiloName' },
} satisfies Record<string, ScreenMeta>;
type SettingsScreen = keyof typeof SETTINGS_SCREENS;

/** The Aparência row shows the current look's own glyph. */
const LOOK_ICON = { dark: Moon, light: Sun, pink: Heart, mono: Contrast } as const;

/** The screen ?section= names; "preferences" is the older link to the relationship switch. */
function settingsScreen(section: string | null): SettingsScreen | null {
  if (section === 'preferences') return 'relationship';
  return section && section in SETTINGS_SCREENS ? (section as SettingsScreen) : null;
}

export function SettingsPage() {
  const { t, setLanguage, language: currentLanguage } = useLanguage();
  const [dataSaver, setDataSaverOn] = useState(dataSaverOn);
  React.useEffect(() => subscribeDataUsage(() => setDataSaverOn(dataSaverOn())), []);
  const { theme } = useTheme();
  const { addToast } = useToast();
  const { user, profile, refreshProfile, signOut } = useAuth();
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
  const screenBack = useScreenBack();
  /** A screen of the relationship profile (RelationshipsPage), whose Back comes back here. */
  const openRelationshipScreen = (section: 'details' | 'preferences' | 'interests' | 'preview') =>
    navigate(`/relationships?section=${section}`, { state: { from: 'settings' } });
  const { installed: pwaInstalled, openManually: openInstallPrompt } = useInstallPrompt();
  const [savingDating, setSavingDating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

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

  /** The phone's share sheet (or the browser's); without one, the link is copied. */
  const inviteFriends = async () => {
    const url = siteUrl('/');
    const outcome = await shareSheet({ title: 'HIMMIH TRIP', text: t('inviteFriendsText'), url });
    if (outcome !== 'unavailable') return;
    try {
      await navigator.clipboard.writeText(url);
      addToast(t('inviteLinkCopied'), 'success');
    } catch {
      addToast(url, 'info');
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
      navigate('/', { replace: true });
    }
  };

  if (!profile) {
    return <SettingsSkeleton />;
  }

  const languageNames: Record<string, string> = { en: '🇬🇧 English', pt: '🇵🇹 Português', fr: '🇫🇷 Français', es: '🇪🇸 Español', sw: '🇹🇿 Kiswahili' };
  const meta: ScreenMeta | null = view ? SETTINGS_SCREENS[view] : null;

  return (
    <UiPage>
      <UiShell className="settings-shell pb-16">
        {meta ? (
          <PageHeader showOnMobile onBack={() => screenBack(() => openView(null))} title={t(meta.labelKey)} />
        ) : (
          <PageHeader showOnMobile backTo="/" title={t('accountSettings')} />
        )}
        {meta?.hero && <SettingsHero icon={meta.hero.icon} title={t(meta.labelKey)} lead={t(meta.hero.leadKey)} />}

        {view === null && (
          <div className="ui-list-page">
            <section className="ui-card">
              <button type="button" className="ui-list-row" onClick={() => navigate('/profile/edit')}>
                <span className="settings-avatar"><Avatar src={profile.avatar_url ?? ''} userId={profile.id} className="w-full h-full" /></span>
                <span className="ui-list-main">
                  <span className="ui-list-title settings-name">{profile.full_name || t('user')}</span>
                  <span className="ui-list-desc">{t('editProfile')}</span>
                </span>
                <ChevronRight className="ui-list-chevron" aria-hidden="true" />
              </button>
            </section>

            <SettingsGroup title={t('settingsGroupAccount')}>
              <SettingsLink icon={UserRound} label={t('account')} onClick={() => openView('account')} />
              <SettingsLink icon={KeyRound} label={t('security')} onClick={() => openView('security')} />
              <SettingsLink
                icon={Wallet}
                label={t('yourDigitalWallet')}
                value={<CoinAmount value={coinWallet?.balance} />}
                onClick={() => navigate('/carteira')}
              />
              <SettingsLink icon={CreditCard} label={t('settingsCreditsPlan')} onClick={() => navigate('/credits')} />
            </SettingsGroup>

            <SettingsGroup title={t('settingsGroupUse')}>
              <SettingsLink icon={Bookmark} label={t('saved')} onClick={() => navigate('/saved')} />
              <SettingsLink icon={Bell} label={t('notifications')} onClick={() => openView('notifications')} />
            </SettingsGroup>

            <SettingsGroup title={t('settingsGroupApp')}>
              <SettingsLink icon={Smartphone} label={t('permissionsTitle')} onClick={() => openView('permissions')} />
              <SettingsLink icon={Gauge} label={t('dataUsageTitle')} value={dataSaver ? t('dataUsageOn') : t('dataUsageOff')} onClick={() => openView('data')} />
              <SettingsLink icon={Volume2} label={t('playbackTitle')} onClick={() => openView('playback')} />
              <SettingsLink icon={Accessibility} label={t('accessibilityTitle')} onClick={() => openView('accessibility')} guide="settings-accessibility" />
              <SettingsLink icon={Globe} label={t('language')} value={languageNames[currentLanguage] ?? currentLanguage} onClick={() => openView('language')} />
              <SettingsLink icon={LOOK_ICON[theme]} label={t('appearance')} value={t(THEME_LABEL_KEY[theme])} onClick={() => openView('appearance')} />
              {!pwaInstalled && <SettingsLink icon={Download} label={t('settingsInstallApp')} onClick={openInstallPrompt} />}
            </SettingsGroup>

            <SettingsGroup title={t('settingsGroupVisibility')}>
              <SettingsLink
                icon={Heart}
                label={t('relationshipMode')}
                value={datingParticipating === undefined ? '' : datingParticipating ? t('relationshipModeVisible') : t('relationshipModeHidden')}
                onClick={() => openView('relationship')}
              />
              <SettingsLink icon={UserX} label={t('recBlockedLabel')} onClick={() => openView('blocked')} />
            </SettingsGroup>

            <SettingsGroup title={t('settingsGroupSee')}>
              <SettingsLink icon={SlidersHorizontal} label={t('preferences')} onClick={() => openView('content')} />
            </SettingsGroup>

            <SettingsGroup title={t('settingsGroupTools')}>
              <SettingsLink icon={LayoutDashboard} label={t('dashboard')} onClick={() => navigate('/dashboard')} />
            </SettingsGroup>

            <SettingsGroup title={t('settingsGroupSupport')}>
              <SettingsLink icon={LifeBuoy} label={t('settingsHelpTitle')} onClick={() => openView('help')} />
              <SettingsLink icon={UserPlus} label={t('settingsInviteFriends')} onClick={() => void inviteFriends()} />
              <SettingsLink icon={ShieldCheck} label={t('settingsAccountStatus')} onClick={() => openView('status')} />
              <SettingsLink icon={Info} label={t('settingsAbout')} onClick={() => openView('about')} />
            </SettingsGroup>

            <section>
              <h2 className="ui-list-heading">{t('settingsLegalTitle')}</h2>
              <nav className="ui-card" aria-label={t('settingsLegalTitle')}>
                {LEGAL_LINKS.map(({ path, labelKey }) => (
                  <SettingsLink key={path} icon={FileText} label={t(labelKey)} onClick={() => navigate(path)} />
                ))}
              </nav>
            </section>

            <SettingsGroup title={t('settingsGroupAlso')}>
              <SettingsLink icon={Building2} label="HIMMIH Business" desc={t('settingsHimmihBusinessDesc')} onClick={() => openView('business')} />
              <SettingsLink icon={Megaphone} label="HIMMIH Ads" desc={t('settingsHimmihAdsDesc')} onClick={() => openView('ads')} />
              <SettingsLink icon={Briefcase} label="HIMMIH Talent" desc={t('settingsHimmihTalentDesc')} onClick={() => openView('talent')} />
              <SettingsLink icon={Sparkles} label="PANFILO.ai" desc={t('settingsPanfiloDesc')} onClick={() => navigate('/panfilo')} />
            </SettingsGroup>

            <SettingsGroup title={t('settingsGroupSession')}>
              <SettingsLink icon={LogOut} label={t('signOut')} onClick={() => void handleSignOut()} />
            </SettingsGroup>

            <section>
              <h2 className="ui-list-heading">{t('dangerZone')}</h2>
              <div className="ui-card">
                <SettingsLink icon={Trash2} label={t('settingsDeleteAccount')} desc={t('deleteAccountDesc')} onClick={() => setDeleting(true)} />
              </div>
            </section>
            {deleting && <DeleteAccountSheet onClose={() => setDeleting(false)} />}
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

        {/* Security: the second factor (TOTP; the login-time challenge that enforces it lives in
            App.tsx / MfaChallengeGate), then the password and the other devices. */}
        {view === 'security' && (
          <>
            <UiSectionLabel>{t('mfaSectionTitle')}</UiSectionLabel>
            <TwoFactorSettings />
            <UiSectionLabel>{t('settingsPasswordAndDevices')}</UiSectionLabel>
            <PasswordSettings />
          </>
        )}

        {/* Blocked/muted profiles: a privacy and safety control, not a content-personalization one. */}
        {view === 'blocked' && <BlockedAccounts />}

        {view === 'language' && (
          <UiCard padded>
            <UiChips
              options={['en', 'pt', 'fr', 'es', 'sw']}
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

        {view === 'appearance' && <AppearanceSettings />}

        {(view === 'business' || view === 'ads' || view === 'talent' || view === 'panfilo') && <HimmihProduct id={view} />}

        {view === 'accessibility' && <AccessibilitySettings />}

        {view === 'data' && <DataUsageSettings />}

        {view === 'playback' && <PlaybackSettings />}

        {view === 'relationship' && (
          <div className="ui-list-page">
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
            {/* The relationship profile lives here (the owner, 2026-11-06): its screens are the
                Relationships page's own, and their Back returns to this screen. */}
            <SettingsGroup title={t('relMyProfile')}>
              <SettingsLink icon={UserRound} label={t('relProfileData')} onClick={() => openRelationshipScreen('details')} />
              <SettingsLink icon={SlidersHorizontal} label={t('preferences')} onClick={() => openRelationshipScreen('preferences')} />
              <SettingsLink icon={Tags} label={t('relInterests')} onClick={() => openRelationshipScreen('interests')} />
              <SettingsLink icon={Eye} label={t('relPreview')} onClick={() => openRelationshipScreen('preview')} />
            </SettingsGroup>
          </div>
        )}

        {view === 'content' && <ContentPreferences />}

        {view === 'notifications' && <NotificationSettings />}

        {view === 'help' && <HelpSupport />}

        {view === 'report' && <ReportProblem />}

        {view === 'status' && <AccountStatus />}

        {view === 'about' && <AboutSettings />}

        {view === 'permissions' && <DevicePermissions />}

        <PlatformVersionFooter
          language={(currentLanguage as PlatformLocale) || 'en'}
          aboutTo="/about"
          aboutLabel={t('about') || t('settingsAbout') || 'About'}
        />
      </UiShell>
    </UiPage>
  );
}

function SettingsGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="ui-list-heading">{title}</h2>
      <nav className="ui-card" aria-label={title}>
        {children}
      </nav>
    </section>
  );
}

function SettingsLink({ icon: Icon, label, desc, value, onClick, guide }: {
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  label: string;
  desc?: string;
  value?: React.ReactNode;
  onClick: () => void;
  /** A first-visit guide marker (src/guide/chapters.ts). */
  guide?: string;
}) {
  return (
    <button type="button" className="ui-list-row" onClick={onClick} data-guide={guide}>
      <Icon className="ui-list-icon" aria-hidden />
      <span className="ui-list-main">
        <span className="ui-list-title">{label}</span>
        {desc && <span className="ui-list-desc">{desc}</span>}
      </span>
      {value !== undefined && value !== '' && <span className="ui-list-value ui-list-value--quiet">{value}</span>}
      <ChevronRight className="ui-list-chevron" aria-hidden="true" />
    </button>
  );
}
