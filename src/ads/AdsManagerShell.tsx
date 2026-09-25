import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowUpRight, Bell, Check, ChevronDown, ChevronsLeft, ChevronsRight, CircleHelp, Image as ImageIcon, LogOut, Menu, Moon, Plus, Sun, Target,
  MoreHorizontal, LayoutDashboard, BarChart3, Wallet, Search,
} from 'lucide-react';
import { useAds, type AdsAccountSummary } from './AdsContext';
import { logout } from './api';
import { AdsLogo } from './Brand';
import { CommandSearch } from './CommandSearch';
import { ADS_NAV, sectionFor, type NavItem } from './nav';
import { useAdsTheme } from './theme';
import { Dialog, usePopover } from './ui';
import { navigateToTrustedOrigin, socialOrigin } from '../lib/adsHandoff';
import { VERIFICATION_LABELS } from './format';

// ── Breadcrumb: pages name the object they show (e.g. a campaign) ─────────────────────────
const CrumbContext = createContext<(crumb: string | null) => void>(() => undefined);
export function useCrumb(crumb: string | null | undefined): void {
  const set = useContext(CrumbContext);
  useEffect(() => {
    set(crumb ?? null);
    return () => set(null);
  }, [crumb, set]);
}

const TIER_LABEL: Record<string, string> = { basic: 'Professional account', business: 'Business account', enterprise: 'Enterprise account' };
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

function SidebarLink({ item, collapsed, onNavigate }: { item: NavItem; collapsed: boolean; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <NavLink to={item.to} end={item.to === '/'} className="ads-nav-link" title={collapsed ? item.label : undefined}
      aria-label={collapsed ? item.label : undefined} onClick={onNavigate}>
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      {!collapsed && <span className="truncate">{item.label}</span>}
    </NavLink>
  );
}

function NavSections({ collapsed, isStaff, onNavigate }: { collapsed: boolean; isStaff: boolean; onNavigate?: () => void }) {
  const group = (section: NavItem['section']) => ADS_NAV.filter((item) => item.section === section);
  const heading = (label: string) => (collapsed
    ? <div className="mx-3 my-2 border-t border-ads-border" aria-hidden="true" />
    : <p className="px-3 pb-1 pt-4 text-[11px] font-bold uppercase tracking-wider text-ads-muted">{label}</p>);
  return (
    <>
      <div className="flex flex-col gap-0.5">{group('primary').map((item) => <SidebarLink key={item.to} item={item} collapsed={collapsed} onNavigate={onNavigate} />)}</div>
      {heading('Business')}
      <div className="flex flex-col gap-0.5">{group('business').map((item) => <SidebarLink key={item.to} item={item} collapsed={collapsed} onNavigate={onNavigate} />)}</div>
      {isStaff && (
        <>
          {heading('HIMMIH staff')}
          <div className="flex flex-col gap-0.5">{group('staff').map((item) => <SidebarLink key={item.to} item={item} collapsed={collapsed} onNavigate={onNavigate} />)}</div>
        </>
      )}
      <div className="mt-auto flex flex-col gap-0.5 pt-4">{group('footer').map((item) => <SidebarLink key={item.to} item={item} collapsed={collapsed} onNavigate={onNavigate} />)}</div>
    </>
  );
}

function CreateMenu() {
  const { can } = useAds();
  const navigate = useNavigate();
  const menu = usePopover();
  const items = [
    can('campaigns.write') && { label: 'Campaign', detail: 'Objective, audience, budget and schedule', icon: Target, to: '/campaigns/new' },
    can('creatives.write') && { label: 'Creative', detail: 'Image, headline and destination', icon: ImageIcon, to: '/creatives?new=1' },
  ].filter(Boolean) as Array<{ label: string; detail: string; icon: typeof Target; to: string }>;
  if (!items.length) return null;
  return (
    <div className="relative" ref={menu.ref}>
      <button type="button" className="ads-btn-primary" aria-haspopup="menu" aria-expanded={menu.open} onClick={menu.toggle}>
        <Plus className="h-4 w-4" aria-hidden="true" /><span className="hidden sm:inline">Create</span>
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
  const navigate = useNavigate();
  const menu = usePopover();
  const items = useMemo(() => {
    const list: Array<{ key: string; text: string; to: string }> = [];
    const counts = summary?.campaign_counts ?? {};
    const invitations = bootstrap?.invitations.length ?? 0;
    if (invitations) list.push({ key: 'inv', text: `${invitations} team invitation${invitations > 1 ? 's' : ''} waiting for you`, to: '/get-started' });
    if (counts.PENDING_PAYMENT) list.push({ key: 'pay', text: `${counts.PENDING_PAYMENT} campaign${counts.PENDING_PAYMENT > 1 ? 's' : ''} waiting for funds`, to: '/billing' });
    if (counts.PENDING_REVIEW) list.push({ key: 'rev', text: `${counts.PENDING_REVIEW} campaign${counts.PENDING_REVIEW > 1 ? 's' : ''} in review`, to: '/campaigns?status=PENDING_REVIEW' });
    if (counts.REJECTED) list.push({ key: 'rej', text: `${counts.REJECTED} campaign${counts.REJECTED > 1 ? 's' : ''} not approved — see the reviewer notes`, to: '/campaigns?status=REJECTED' });
    const level = summary?.account.verification_level;
    if (level === 'SUSPENDED' || level === 'RESTRICTED') list.push({ key: 'lvl', text: `This advertiser account is ${VERIFICATION_LABELS[level].toLowerCase()}`, to: '/verification' });
    else if (summary?.account.high_risk && !['BUSINESS_VERIFIED', 'ENTERPRISE_VERIFIED'].includes(level ?? '') && !summary.pending_verification) {
      list.push({ key: 'ver', text: 'Business verification is required before your ads can go live', to: '/verification' });
    }
    return list;
  }, [summary, bootstrap]);
  return (
    <div className="relative" ref={menu.ref}>
      <button type="button" className="ads-icon-btn relative" aria-haspopup="true" aria-expanded={menu.open} onClick={menu.toggle}
        aria-label={items.length ? `Notifications, ${items.length} new` : 'Notifications'}>
        <Bell className="h-4 w-4" aria-hidden="true" />
        {items.length > 0 && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-ads-accent" aria-hidden="true" />}
      </button>
      {menu.open && (
        <div className="ads-popover absolute right-0 top-11 z-40 w-80 p-1">
          <p className="px-3 py-2 text-xs font-bold uppercase tracking-wider text-ads-muted">Notifications</p>
          {items.length === 0 ? <p className="px-3 pb-3 text-sm text-ads-muted">You're all caught up.</p> : items.map((item) => (
            <button key={item.key} type="button" className="ads-menu-item" onClick={() => { menu.setOpen(false); navigate(item.to); }}>{item.text}</button>
          ))}
        </div>
      )}
    </div>
  );
}

function AccountSwitcher() {
  const { bootstrap, account, selectAccount } = useAds();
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
          <span className="block truncate text-[13px] font-bold leading-tight text-ads-text">{account.name}</span>
          <span className="hidden truncate text-[11px] leading-tight text-ads-muted sm:block">{TIER_LABEL[account.tier]}</span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-ads-muted" aria-hidden="true" />
      </button>
      {menu.open && (
        <div role="menu" className="ads-popover absolute right-0 top-11 z-40 w-72 p-1">
          <p className="px-3 py-2 text-xs font-bold uppercase tracking-wider text-ads-muted">Advertiser accounts</p>
          {accounts.map((a) => (
            <button key={a.id} type="button" role="menuitemradio" aria-checked={a.id === account.id} className="ads-menu-item" onClick={() => pick(a)}>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold text-ads-text">{a.name}</span>
                <span className="block text-xs text-ads-muted">{TIER_LABEL[a.tier]} · {VERIFICATION_LABELS[a.verification_level]}</span>
              </span>
              {a.id === account.id && <Check className="h-4 w-4 text-ads-accent-text" aria-hidden="true" />}
            </button>
          ))}
          {bootstrap?.access.can_create_account && (
            <button type="button" role="menuitem" className="ads-menu-item mt-1 border-t border-ads-border" onClick={() => { menu.setOpen(false); navigate('/get-started'); }}>
              <Plus className="h-4 w-4" aria-hidden="true" />Add advertiser account
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const { bootstrap, markSignedOut } = useAds();
  const navigate = useNavigate();
  const menu = usePopover();
  const [theme, setTheme] = useAdsTheme();
  const name = bootstrap?.access.display_name || 'HIMMIH member';
  const initials = name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase();
  async function signOut() {
    try { await logout(); } finally { markSignedOut(); navigate('/', { replace: true }); }
  }
  return (
    <div className="relative" ref={menu.ref}>
      <button type="button" aria-haspopup="menu" aria-expanded={menu.open} onClick={menu.toggle} aria-label={`Account menu for ${name}`}
        className="flex h-9 w-9 items-center justify-center rounded-full bg-ads-accent text-xs font-extrabold text-black">
        {initials}
      </button>
      {menu.open && (
        <div role="menu" className="ads-popover absolute right-0 top-11 z-40 w-64 p-1">
          <div className="px-3 py-2">
            <p className="truncate font-bold text-ads-text">{name}</p>
            <p className="text-xs text-ads-muted">{bootstrap?.access.is_staff ? 'HIMMIH staff' : 'Signed in with HIMMIH'}</p>
          </div>
          <button type="button" role="menuitem" className="ads-menu-item" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
            {theme === 'dark' ? 'Light appearance' : 'Dark appearance'}
          </button>
          <button type="button" role="menuitem" className="ads-menu-item" onClick={() => navigateToTrustedOrigin(`${socialOrigin()}/`)}>
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />Open HIMMIH
          </button>
          <button type="button" role="menuitem" className="ads-menu-item" onClick={signOut}>
            <LogOut className="h-4 w-4" aria-hidden="true" />Sign out of HIMMIH Ads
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
  }, [crumb, section]);

  const mobileTabs = [
    { to: '/', label: 'Overview', icon: LayoutDashboard },
    { to: '/campaigns', label: 'Campaigns', icon: Target },
    { to: '/reports', label: 'Reports', icon: BarChart3 },
    { to: '/billing', label: 'Billing', icon: Wallet },
  ];

  return (
    <CrumbContext.Provider value={setCrumb}>
      <div className="ads-root flex" data-testid="ads-manager-shell">
        <a href="#ads-main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-ads-surface focus:px-3 focus:py-2">Skip to content</a>

        <aside aria-label="Ads Manager navigation"
          className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-ads-border bg-ads-sidebar lg:flex ${collapsed ? 'w-16' : 'w-60'}`}>
          <div className={`flex h-14 shrink-0 items-center border-b border-ads-border ${collapsed ? 'justify-center' : 'px-4'}`}>
            <NavLink to="/" aria-label="HIMMIH Ads overview"><AdsLogo collapsed={collapsed} /></NavLink>
          </div>
          <nav aria-label="Ads Manager" className="flex min-h-0 flex-1 flex-col overflow-y-auto p-2">
            <NavSections collapsed={collapsed} isStaff={isStaff} />
          </nav>
          <button type="button" className="flex h-10 shrink-0 items-center justify-center gap-2 border-t border-ads-border text-xs font-semibold text-ads-muted hover:text-ads-text"
            onClick={() => setCollapsed((c) => !c)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-pressed={collapsed}>
            {collapsed ? <ChevronsRight className="h-4 w-4" aria-hidden="true" /> : <><ChevronsLeft className="h-4 w-4" aria-hidden="true" />Collapse</>}
          </button>
        </aside>

        <Dialog open={searchOpen} title="Search" onClose={() => setSearchOpen(false)}>
          <div className="min-h-[16rem]"><CommandSearch autoFocus shortcut={false} onNavigate={() => setSearchOpen(false)} /></div>
        </Dialog>

        <Dialog open={drawer} title="HIMMIH Ads" onClose={() => setDrawer(false)} side>
          <nav aria-label="Ads Manager" className="flex min-h-full flex-col">
            <NavSections collapsed={false} isStaff={isStaff} onNavigate={() => setDrawer(false)} />
          </nav>
        </Dialog>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-ads-border bg-ads-bg px-3 sm:px-5">
            <button type="button" className="ads-icon-btn lg:hidden" onClick={() => setDrawer(true)} aria-label="Open navigation">
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="flex min-w-0 items-center gap-2">
              <span className="lg:hidden"><AdsLogo collapsed /></span>
              <nav aria-label="Breadcrumb" className="min-w-0">
                <ol className="flex min-w-0 items-center gap-1.5 text-sm">
                  {staffArea && <li className="hidden rounded border border-ads-border px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-ads-accent-text sm:block">Staff</li>}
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
              <button type="button" className="ads-icon-btn lg:hidden" onClick={() => setSearchOpen(true)} aria-label="Search HIMMIH Ads">
                <Search className="h-4 w-4" aria-hidden="true" />
              </button>
              {account && <CreateMenu />}
              <button type="button" className="ads-icon-btn hidden sm:inline-flex" onClick={() => navigate('/help')} aria-label="Help">
                <CircleHelp className="h-4 w-4" aria-hidden="true" />
              </button>
              {account && <Notifications />}
              <div className="hidden sm:block"><AccountSwitcher /></div>
              <UserMenu />
            </div>
          </header>

          {account && <div className="border-b border-ads-border px-3 py-2 sm:hidden"><AccountSwitcher /></div>}

          <main id="ads-main" className="min-w-0 flex-1 px-3 pb-24 pt-5 sm:px-6 lg:pb-10">
            <div className="mx-auto w-full max-w-[1400px]">{children}</div>
          </main>
        </div>

        {/* Mobile: monitoring-first tab bar; everything else is in the drawer. */}
        <nav aria-label="Ads Manager shortcuts" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-ads-border bg-ads-sidebar lg:hidden">
          {mobileTabs.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${isActive ? 'text-ads-accent-text' : 'text-ads-muted'}`}>
              <Icon className="h-5 w-5" aria-hidden="true" />{label}
            </NavLink>
          ))}
          <button type="button" onClick={() => setDrawer(true)} className="flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold text-ads-muted">
            <MoreHorizontal className="h-5 w-5" aria-hidden="true" />More
          </button>
        </nav>
      </div>
    </CrumbContext.Provider>
  );
}
