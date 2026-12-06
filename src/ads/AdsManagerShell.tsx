import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowUpRight, Bell, Check, ChevronDown, ChevronsLeft, ChevronsRight, CircleHelp, Image as ImageIcon, LogOut, Menu, Plus, Target,
  MoreHorizontal, LayoutDashboard, BarChart3, Wallet, Search,
  Accessibility,
} from 'lucide-react';
import { useAds, type AdsAccountSummary } from './AdsContext';
import { logout } from './api';
import { AdsLogo } from './Brand';
import { CommandSearch } from './CommandSearch';
import { ADS_NAV, navVisible, sectionFor, type NavItem } from './nav';
import { useAdsTheme } from './theme';
import { ThemeIcon } from './ThemeIcon';
import { Dialog, usePopover } from './ui';
import { navigateToTrustedOrigin, socialOrigin } from '../lib/adsHandoff';
import { VERIFICATION_LABELS } from './format';
import { useAdsT } from './i18n';
import { LanguageMenuItems } from './LanguageSwitcher';
import { RouteTransition } from './motion';
import { hidesAdsShellSidebar, hidesAdsShellTopbar } from './nestedPage';

// ── Breadcrumb: pages name the object they show (e.g. a campaign) ─────────────────────────
const CrumbContext = createContext<(crumb: string | null) => void>(() => undefined);
export function useCrumb(crumb: string | null | undefined): void {
  const set = useContext(CrumbContext);
  useEffect(() => {
    set(crumb ?? null);
    return () => set(null);
  }, [crumb, set]);
}

const SIDEBAR_KEY = 'himmih-ads-sidebar-collapsed';

function readCollapsed(): boolean {
  try { return window.localStorage.getItem(SIDEBAR_KEY) === '1'; } catch { return false; }
}

/** True once a delivery placement is switched on. Until then nothing is shown to HIMMIH members. */
export function useDeliveryLive(): boolean {
  const { bootstrap } = useAds();
  const settings = bootstrap?.config.settings ?? {};
  return ['ads.feed', 'ads.shorts', 'ads.stories', 'ads.explore', 'ads.search', 'ads.panfilo'].some((key) => settings[key] === true);
}

function SidebarLink({ item, collapsed, onNavigate, sheet = false }: {
  item: NavItem; collapsed: boolean; onNavigate?: () => void; sheet?: boolean;
}) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      className={sheet ? 'ads-nav-link ads-nav-link--sheet' : 'ads-nav-link'}
      title={collapsed ? item.label : undefined}
      aria-label={collapsed ? item.label : undefined}
      onClick={onNavigate}
    >
      {sheet
        ? <span className="ads-nav-icon" aria-hidden="true"><Icon className="h-5 w-5" /></span>
        : <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />}
      {!collapsed && <span className="truncate">{item.label}</span>}
    </NavLink>
  );
}

function ShortcutTile({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <NavLink to={item.to} end={item.to === '/'} className="ads-menu-shortcut" onClick={onNavigate} data-testid="ads-menu-shortcut">
      <span className="ads-menu-shortcut-face" aria-hidden="true"><Icon className="h-7 w-7" /></span>
      <span className="ads-menu-shortcut-label">{item.label}</span>
    </NavLink>
  );
}

function MenuChevronRow({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button type="button" className="ads-nav-link ads-nav-link--sheet ads-nav-link--chevron" onClick={onClick}>
      <span className="ads-nav-icon" aria-hidden="true">{icon}</span>
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
      <ChevronDown className="h-4 w-4 shrink-0 opacity-70" aria-hidden="true" />
    </button>
  );
}

const MENU_ROW_PREVIEW = 5;

/** Phone drawer: shortcuts rail + standalone rows + chevron footer (same pattern as Business). */
function PhoneMenuBody({ isStaff, onNavigate }: { isStaff: boolean; onNavigate: () => void }) {
  const { t } = useAdsT();
  const { account, markSignedOut } = useAds();
  const [theme] = useAdsTheme();
  const navigate = useNavigate();
  const [showMore, setShowMore] = useState(false);
  const group = (section: NavItem['section']) => ADS_NAV.filter((item) => item.section === section && navVisible(item, account?.role, isStaff));
  // Horizontal tiles = account/business shortcuts; main campaign tools stay as full rows (reference layout).
  const shortcuts = group('business');
  const tools = [...group('primary'), ...(isStaff ? group('staff') : [])];
  const footer = group('footer');
  const visible = showMore ? tools : tools.slice(0, MENU_ROW_PREVIEW);
  const canToggle = tools.length > MENU_ROW_PREVIEW;

  return (
    <div className="ads-menu-sheet flex flex-col gap-4 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]" data-testid="ads-phone-menu">
      <div className="ads-menu-profile shrink-0">
        <AccountSwitcher />
      </div>

      {shortcuts.length > 0 && (
        <section className="ads-menu-shortcuts-block shrink-0" aria-label={t('nav.yourShortcuts')}>
          <p className="ads-menu-heading">{t('nav.yourShortcuts')}</p>
          <div className="ads-menu-shortcuts" data-testid="ads-menu-shortcuts">
            {shortcuts.map((item) => (
              <ShortcutTile key={item.to} item={item} onNavigate={onNavigate} />
            ))}
          </div>
        </section>
      )}

      <nav aria-label={t('shell.navLabel')} className="ads-menu-rows flex flex-col gap-2.5">
        {visible.map((item) => (
          <SidebarLink key={item.to} item={item} collapsed={false} onNavigate={onNavigate} sheet />
        ))}
        {canToggle && (
          <button
            type="button"
            className="ads-nav-link ads-nav-link--sheet ads-nav-link--more"
            data-testid="ads-menu-see-more"
            onClick={() => setShowMore((v) => !v)}
          >
            <span className="truncate font-bold">{showMore ? t('nav.seeLess') : t('nav.seeMore')}</span>
          </button>
        )}
      </nav>

      <div className="ads-menu-divider" aria-hidden="true" />

      <div className="ads-menu-rows flex flex-col gap-2.5" data-testid="ads-menu-footer">
        {footer.map((item) => {
          const Icon = item.icon;
          return (
            <MenuChevronRow
              key={item.to}
              icon={<Icon className="h-5 w-5" />}
              label={item.label}
              onClick={() => { onNavigate(); navigate(item.to); }}
            />
          );
        })}
        <MenuChevronRow icon={<ThemeIcon theme={theme} className="h-5 w-5" />} label={t('looks.title')} onClick={() => { onNavigate(); navigate('/appearance'); }} />
        <MenuChevronRow icon={<Accessibility className="h-5 w-5" />} label={t('looks.accessibilityTitle')} onClick={() => { onNavigate(); navigate('/accessibility'); }} />
        <MenuChevronRow
          icon={<ArrowUpRight className="h-5 w-5" />}
          label={t('user.openHimmih')}
          onClick={() => { onNavigate(); navigateToTrustedOrigin(`${socialOrigin()}/`); }}
        />
        <MenuChevronRow
          icon={<LogOut className="h-5 w-5" />}
          label={t('user.signOut')}
          onClick={() => {
            onNavigate();
            void logout().finally(() => {
              markSignedOut();
              navigate('/', { replace: true });
            });
          }}
        />
      </div>
    </div>
  );
}

function NavSections({ collapsed, isStaff }: {
  collapsed: boolean; isStaff: boolean;
}) {
  const { t } = useAdsT();
  const { account } = useAds();
  // Only what this member's role allows (nav.ts navVisible). Desktop sidebar only.
  const group = (section: NavItem['section']) => ADS_NAV.filter((item) => item.section === section && navVisible(item, account?.role, isStaff));
  const primary = group('primary');
  const business = group('business');
  const staff = isStaff ? group('staff') : [];
  const footer = group('footer');
  const link = (item: NavItem) => (
    <SidebarLink key={item.to} item={item} collapsed={collapsed} />
  );

  const heading = (label: string) => (collapsed
    ? <div className="mx-3 my-2 border-t border-ads-border" aria-hidden="true" />
    : <p className="px-3 pb-1 pt-4 fs-11 font-bold uppercase tracking-wider text-ads-muted">{label}</p>);
  return (
    <>
      <div className="flex flex-col gap-0.5">{primary.map(link)}</div>
      {business.length > 0 && heading(t('nav.section.business'))}
      <div className="flex flex-col gap-0.5">{business.map(link)}</div>
      {staff.length > 0 && (
        <>
          {heading(t('nav.section.staff'))}
          <div className="flex flex-col gap-0.5">{staff.map(link)}</div>
        </>
      )}
      <div className="mt-auto flex flex-col gap-0.5 pt-4">{footer.map(link)}</div>
    </>
  );
}

function CreateMenu() {
  const { can } = useAds();
  const { t } = useAdsT();
  const navigate = useNavigate();
  const menu = usePopover();
  const items = [
    can('campaigns.write') && { label: t('create.campaign'), detail: t('create.campaignDetail'), icon: Target, to: '/campaigns/new' },
    can('creatives.write') && { label: t('create.creative'), detail: t('create.creativeDetail'), icon: ImageIcon, to: '/creatives?new=1' },
  ].filter(Boolean) as Array<{ label: string; detail: string; icon: typeof Target; to: string }>;
  if (!items.length) return null;
  return (
    <div className="relative" ref={menu.ref}>
      <button type="button" className="ads-btn-primary" aria-haspopup="menu" aria-expanded={menu.open} onClick={menu.toggle}>
        <Plus className="h-4 w-4" aria-hidden="true" /><span className="hidden sm:inline">{t('create.button')}</span>
      </button>
      {menu.open && (
        <div role="menu" className="ads-popover absolute right-0 top-11 z-40 w-72 p-1">
          {items.map(({ label, detail, icon: Icon, to }) => (
            <button key={to} type="button" role="menuitem" className="ads-menu-item items-start" onClick={() => { menu.setOpen(false); navigate(to); }}>
              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-ads-accent-text" aria-hidden="true" />
              <span><span className="block font-bold text-ads-text">{label}</span><span className="block text-xs text-ads-muted">{detail}</span></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Notifications() {
  const { summary, bootstrap } = useAds();
  const { t, tn, language } = useAdsT();
  const navigate = useNavigate();
  const menu = usePopover();
  const items = useMemo(() => {
    const list: Array<{ key: string; text: string; to: string }> = [];
    const counts = summary?.campaign_counts ?? {};
    const invitations = bootstrap?.invitations.length ?? 0;
    if (invitations) list.push({ key: 'inv', text: tn('notify.invitations', invitations), to: '/get-started' });
    if (counts.PENDING_PAYMENT) list.push({ key: 'pay', text: tn('notify.pendingPayment', counts.PENDING_PAYMENT), to: '/billing' });
    if (counts.PENDING_REVIEW) list.push({ key: 'rev', text: tn('notify.pendingReview', counts.PENDING_REVIEW), to: '/campaigns?status=PENDING_REVIEW' });
    if (counts.REJECTED) list.push({ key: 'rej', text: tn('notify.rejected', counts.REJECTED), to: '/campaigns?status=REJECTED' });
    const level = summary?.account.verification_level;
    // Whole sentences per state, not "This account is " + a lower-cased label: the label's
    // gender and case do not agree with "account" in Portuguese, Spanish or French.
    if (level === 'SUSPENDED') list.push({ key: 'lvl', text: t('notify.accountSuspended'), to: '/verification' });
    else if (level === 'RESTRICTED') list.push({ key: 'lvl', text: t('notify.accountRestricted'), to: '/verification' });
    else if (summary?.account.high_risk && !['BUSINESS_VERIFIED', 'ENTERPRISE_VERIFIED'].includes(level ?? '') && !summary.pending_verification) {
      list.push({ key: 'ver', text: t('notify.verificationRequired'), to: '/verification' });
    }
    return list;
    // `language` re-derives the texts when the reader switches language while the list is cached.
  }, [summary, bootstrap, t, tn, language]);
  return (
    <div className="relative" ref={menu.ref}>
      <button type="button" className="ads-icon-btn relative" aria-haspopup="true" aria-expanded={menu.open} onClick={menu.toggle}
        aria-label={items.length ? tn('notify.ariaWithCount', items.length) : t('notify.title')}>
        <Bell className="h-4 w-4" aria-hidden="true" />
        {items.length > 0 && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-ads-accent" aria-hidden="true" />}
      </button>
      {menu.open && (
        <div className="ads-popover absolute right-0 top-11 z-40 w-80 p-1">
          <p className="px-3 py-2 text-xs font-bold uppercase tracking-wider text-ads-muted">{t('notify.title')}</p>
          {items.length === 0 ? <p className="px-3 pb-3 text-sm text-ads-muted">{t('notify.empty')}</p> : items.map((item) => (
            <button key={item.key} type="button" className="ads-menu-item" onClick={() => { menu.setOpen(false); navigate(item.to); }}>{item.text}</button>
          ))}
        </div>
      )}
    </div>
  );
}

function AccountSwitcher() {
  const { bootstrap, account, selectAccount } = useAds();
  const { t } = useAdsT();
  const navigate = useNavigate();
  const menu = usePopover();
  const accounts = bootstrap?.accounts ?? [];
  if (!account) return null;
  const pick = (a: AdsAccountSummary) => { selectAccount(a.id); menu.setOpen(false); navigate('/'); };
  return (
    <div className="relative" ref={menu.ref}>
      <button type="button" aria-haspopup="menu" aria-expanded={menu.open} onClick={menu.toggle}
        className="flex h-9 max-w-[15rem] items-center gap-2 rounded-lg border border-ads-border bg-ads-surface px-2.5 text-left hover:bg-ads-hover">
        <span className="min-w-0">
          <span className="block truncate fs-13 font-bold leading-tight text-ads-text">{account.name}</span>
          <span className="hidden truncate fs-11 leading-tight text-ads-muted sm:block">{t(`tier.${account.tier}`)}</span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-ads-muted" aria-hidden="true" />
      </button>
      {menu.open && (
        <div role="menu" className="ads-popover absolute right-0 top-11 z-40 w-72 p-1">
          <p className="px-3 py-2 text-xs font-bold uppercase tracking-wider text-ads-muted">{t('accounts.title')}</p>
          {accounts.map((a) => (
            <button key={a.id} type="button" role="menuitemradio" aria-checked={a.id === account.id} className="ads-menu-item" onClick={() => pick(a)}>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold text-ads-text">{a.name}</span>
                <span className="block text-xs text-ads-muted">{t(`tier.${a.tier}`)} · {VERIFICATION_LABELS[a.verification_level]}</span>
              </span>
              {a.id === account.id && <Check className="h-4 w-4 text-ads-accent-text" aria-hidden="true" />}
            </button>
          ))}
          {bootstrap?.access.can_create_account && (
            <button type="button" role="menuitem" className="ads-menu-item mt-1 border-t border-ads-border" onClick={() => { menu.setOpen(false); navigate('/get-started'); }}>
              <Plus className="h-4 w-4" aria-hidden="true" />{t('accounts.add')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const { bootstrap, markSignedOut } = useAds();
  const { t } = useAdsT();
  const navigate = useNavigate();
  const menu = usePopover();
  const [theme] = useAdsTheme();
  const name = bootstrap?.access.display_name || t('user.fallbackName');
  const initials = name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase();
  async function signOut() {
    try { await logout(); } finally { markSignedOut(); navigate('/', { replace: true }); }
  }
  return (
    <div className="relative" ref={menu.ref}>
      <button type="button" aria-haspopup="menu" aria-expanded={menu.open} onClick={menu.toggle} aria-label={t('user.menuAria', { name })}
        className="flex h-9 w-9 items-center justify-center rounded-full bg-ads-accent text-xs font-extrabold text-black">
        {initials}
      </button>
      {menu.open && (
        <div role="menu" className="ads-popover absolute right-0 top-11 z-40 w-64 p-1">
          <div className="px-3 py-2">
            <p className="truncate font-bold text-ads-text">{name}</p>
            <p className="text-xs text-ads-muted">{bootstrap?.access.is_staff ? t('user.roleStaff') : t('user.roleMember')}</p>
          </div>
          <button type="button" role="menuitem" className="ads-menu-item" onClick={() => { menu.setOpen(false); navigate('/appearance'); }}>
            <ThemeIcon theme={theme} className="h-4 w-4" />{t('looks.title')}
          </button>
          <button type="button" role="menuitem" className="ads-menu-item" onClick={() => { menu.setOpen(false); navigate('/accessibility'); }}>
            <Accessibility className="h-4 w-4" aria-hidden="true" />{t('looks.accessibilityTitle')}
          </button>
          {/* Language sits beside appearance: both are the reader's own preferences for this app. */}
          <div className="border-y border-ads-border py-1">
            <LanguageMenuItems onChoose={() => menu.setOpen(false)} />
          </div>
          <button type="button" role="menuitem" className="ads-menu-item" onClick={() => navigateToTrustedOrigin(`${socialOrigin()}/`)}>
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />{t('user.openHimmih')}
          </button>
          <button type="button" role="menuitem" className="ads-menu-item" onClick={signOut}>
            <LogOut className="h-4 w-4" aria-hidden="true" />{t('user.signOut')}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * The HIMMIH Ads Manager application shell. This is the ONLY shell mounted on ads.immitrip.com:
 * HIMMIH's social Navbar, Sidebar, right rail, Stories, Feed and search are separate modules
 * that are never imported here (src/ads/shellIsolation.test.ts enforces it).
 */
export function AdsManagerShell({ children }: { children: ReactNode }) {
  const { bootstrap, account } = useAds();
  const { t, language } = useAdsT();
  const location = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [drawer, setDrawer] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [crumb, setCrumb] = useState<string | null>(null);
  const isStaff = Boolean(bootstrap?.access.is_staff);
  const section = sectionFor(location.pathname);
  const staffArea = location.pathname.startsWith('/admin');

  useEffect(() => {
    try { window.localStorage.setItem(SIDEBAR_KEY, collapsed ? '1' : '0'); } catch { /* preference only */ }
  }, [collapsed]);
  useEffect(() => { setDrawer(false); }, [location.pathname]);
  useEffect(() => {
    document.title = [crumb, section?.label, 'HIMMIH Ads'].filter(Boolean).join(' · ');
    // `section.label` is a getter over the active language, so the tab title must be recomputed
    // when the language changes even though `section` itself is the same object.
  }, [crumb, section, language]);

  const mobileTabs = [
    { to: '/', label: t('nav.overview'), icon: LayoutDashboard },
    { to: '/campaigns', label: t('nav.campaigns'), icon: Target },
    { to: '/reports', label: t('nav.reports'), icon: BarChart3 },
    { to: '/billing', label: t('nav.billing'), icon: Wallet },
  ].filter(({ to }) => { const item = sectionFor(to); return !item || navVisible(item, account?.role, isStaff); });

  // An address the member's role does not open (typed, bookmarked, an old link) goes home.
  useEffect(() => {
    if (account && section && !navVisible(section, account.role, isStaff)) navigate('/', { replace: true });
  }, [account, section, isStaff, navigate]);

  const hideShellTopbar = hidesAdsShellTopbar(location.pathname);
  const hideShellSidebar = hidesAdsShellSidebar(location.pathname);

  return (
    <CrumbContext.Provider value={setCrumb}>
      <div className={`ads-root flex${hideShellTopbar ? ' ads-root--page-chrome' : ''}`} data-testid="ads-manager-shell">
        <a href="#ads-main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-ads-surface focus:px-3 focus:py-2">{t('shell.skip')}</a>

        {!hideShellSidebar && (
          <aside aria-label={t('shell.navAria')}
            className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-ads-border bg-ads-sidebar lg:flex ${collapsed ? 'w-16' : 'w-60'}`}>
            <div className={`flex h-14 shrink-0 items-center border-b border-ads-border ${collapsed ? 'justify-center' : 'px-4'}`}>
              <NavLink to="/" aria-label={t('shell.homeAria')}><AdsLogo collapsed={collapsed} /></NavLink>
            </div>
            <nav aria-label={t('shell.navLabel')} className="flex min-h-0 flex-1 flex-col overflow-y-auto p-2">
              <NavSections collapsed={collapsed} isStaff={isStaff} />
            </nav>
            <button type="button" className="flex h-10 shrink-0 items-center justify-center gap-2 border-t border-ads-border text-xs font-semibold text-ads-muted hover:text-ads-text"
              onClick={() => setCollapsed((c) => !c)} aria-label={collapsed ? t('shell.expandSidebar') : t('shell.collapseSidebar')} aria-pressed={collapsed}>
              {collapsed ? <ChevronsRight className="h-4 w-4" aria-hidden="true" /> : <><ChevronsLeft className="h-4 w-4" aria-hidden="true" />{t('shell.collapse')}</>}
            </button>
          </aside>
        )}

        <Dialog open={searchOpen} title={t('shell.search')} onClose={() => setSearchOpen(false)}>
          <div className="min-h-[16rem]"><CommandSearch autoFocus shortcut={false} onNavigate={() => setSearchOpen(false)} /></div>
        </Dialog>

        <Dialog open={drawer} title="HIMMIH Ads" onClose={() => setDrawer(false)} side>
          <PhoneMenuBody isStaff={isStaff} onNavigate={() => setDrawer(false)} />
        </Dialog>

        <div className="flex min-w-0 flex-1 flex-col">
          {!hideShellTopbar && (
            <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-ads-border bg-ads-bg px-3 sm:px-5" data-testid="ads-shell-topbar">
              <button type="button" className="ads-icon-btn lg:hidden" onClick={() => setDrawer(true)} aria-label={t('shell.openNav')}>
                <Menu className="h-5 w-5" aria-hidden="true" />
              </button>
              <div className="flex min-w-0 items-center gap-2">
                <span className="lg:hidden"><AdsLogo collapsed /></span>
                <nav aria-label={t('shell.breadcrumb')} className="min-w-0">
                  <ol className="flex min-w-0 items-center gap-1.5 text-sm">
                    {staffArea && <li className="hidden rounded border border-ads-border px-1.5 py-0.5 fs-11 font-bold uppercase tracking-wider text-ads-accent-text sm:block">{t('shell.staffBadge')}</li>}
                    <li className={`truncate ${crumb ? 'text-ads-muted' : 'font-bold text-ads-text'}`}>
                      {crumb && section ? <button type="button" className="hover:text-ads-text" onClick={() => navigate(section.to)}>{section.label}</button> : section?.label ?? 'HIMMIH Ads'}
                    </li>
                    {crumb && <li aria-hidden="true" className="text-ads-muted">/</li>}
                    {crumb && <li aria-current="page" className="truncate font-bold text-ads-text">{crumb}</li>}
                  </ol>
                </nav>
              </div>
              <div className="mx-auto hidden min-w-0 flex-1 justify-center px-4 lg:flex"><CommandSearch /></div>
              <div className="ml-auto flex items-center gap-1.5 lg:ml-0">
                <button type="button" className="ads-icon-btn lg:hidden" onClick={() => setSearchOpen(true)} aria-label={t('shell.searchAria')}>
                  <Search className="h-4 w-4" aria-hidden="true" />
                </button>
                {account && <CreateMenu />}
                <button type="button" className="ads-icon-btn hidden sm:inline-flex" onClick={() => navigate('/help')} aria-label={t('nav.help')}>
                  <CircleHelp className="h-4 w-4" aria-hidden="true" />
                </button>
                {account && <Notifications />}
                <div className="hidden sm:block"><AccountSwitcher /></div>
                <UserMenu />
              </div>
            </header>
          )}

          {!hideShellTopbar && account && <div className="border-b border-ads-border px-3 py-2 sm:hidden"><AccountSwitcher /></div>}

          <main id="ads-main" className={`ads-main min-w-0 flex-1 px-3 pt-5 sm:px-6 ${hideShellTopbar ? 'pb-5 lg:pb-10' : 'pb-24 lg:pb-10'}`}>
            <RouteTransition transitionKey={location.pathname} className="mx-auto w-full max-w-[1400px]">{children}</RouteTransition>
          </main>
        </div>

        {/* Overview only: monitoring-first phone tab bar. Product pages use the drawer / sidebar. */}
        {!hideShellTopbar && (
          <nav aria-label={t('shell.shortcutsAria')} className="fixed inset-x-0 bottom-0 z-30 grid border-t border-ads-border bg-ads-sidebar lg:hidden" style={{ gridTemplateColumns: `repeat(${mobileTabs.length + 1}, minmax(0, 1fr))` }}>
            {mobileTabs.map(({ to, label, icon: Icon }) => (
              <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `flex flex-col items-center gap-0.5 py-2 fs-11 font-semibold ${isActive ? 'text-ads-accent-text' : 'text-ads-muted'}`}>
                <Icon className="h-5 w-5" aria-hidden="true" />{label}
              </NavLink>
            ))}
            <button type="button" onClick={() => setDrawer(true)} className="flex flex-col items-center gap-0.5 py-2 fs-11 font-semibold text-ads-muted">
              <MoreHorizontal className="h-5 w-5" aria-hidden="true" />{t('shell.more')}
            </button>
          </nav>
        )}
        {/* Product pages (not immersive): phone menu without the sticky Overview header. */}
        {hideShellTopbar && !hideShellSidebar && (
          <button
            type="button"
            className="ads-icon-btn fixed bottom-4 left-4 z-40 shadow-lg lg:hidden"
            style={{ background: 'var(--ads-surface)', border: '1px solid var(--ads-border)' }}
            onClick={() => setDrawer(true)}
            aria-label={t('shell.openNav')}
            data-testid="ads-page-menu"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>
    </CrumbContext.Provider>
  );
}
