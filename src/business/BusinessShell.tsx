import { useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Accessibility, ArrowUpRight, Check, ChevronDown, Contrast, Heart, LayoutDashboard, LogOut, Menu, Moon, Plus, Sun } from 'lucide-react';
import { useBusiness } from './BusinessContext';
import { logout } from './api';
import { BusinessLogo } from './Brand';
import { BUSINESS_NAV, type NavItem } from './nav';
import { useBusinessTheme, type BusinessTheme } from './theme';
import { ThemeIcon } from './ThemeIcon';
import { Avatar, Dialog, VerificationBadge, usePopover } from './ui';
import { navigateToTrustedBusinessOrigin, socialOrigin } from '../lib/businessHandoff';
import { roleLabel } from './format';
import { useBusinessT } from './i18n';
import { LanguageMenuItems } from './LanguageSwitcher';
import { useRouteTransition } from './motion';
import { DashTabs } from '../dashboard/DashKit';
import { AdvocaciaTabsNav } from './advocacia/AdvocaciaTabsNav';

/** The pages this member may open, by section (the database re-checks every action regardless). */
function useNavGroups() {
  const { bootstrap, organization, can } = useBusiness();
  const switchedOn = (item: NavItem) => !item.flag || bootstrap?.flags[item.flag] === true || Boolean(bootstrap?.access.is_staff);
  const group = (section: NavItem['section']) => BUSINESS_NAV.filter((item) => item.section === section && (!item.permission || can(item.permission)) && switchedOn(item));
  return {
    primary: organization ? group('primary') : [],
    products: organization ? group('products') : [],
    staff: bootstrap?.access.is_staff ? group('staff') : [],
  };
}

function useSignOut() {
  const { markSignedOut } = useBusiness();
  return async () => {
    try {
      await logout();
    } finally {
      markSignedOut();
    }
  };
}

const backToHimmih = () => navigateToTrustedBusinessOrigin(`${socialOrigin()}/`);

function SidebarLink({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  const { t } = useBusinessT();
  const Icon = item.icon;
  return (
    <NavLink to={item.to} end={item.to === '/'} className="biz-nav-link" onClick={onNavigate}>
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="truncate">{t(item.label)}</span>
    </NavLink>
  );
}

/** Every section as a list: the menu drawer on narrow screens. */
function NavSections({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useBusinessT();
  const { primary, products, staff } = useNavGroups();
  const heading = (label: string) => <p className="px-3 pb-1 pt-4 fs-11 font-bold uppercase tracking-wider text-biz-muted">{label}</p>;
  const links = (items: NavItem[]) => <div className="flex flex-col gap-0.5">{items.map((item) => <SidebarLink key={item.to} item={item} onNavigate={onNavigate} />)}</div>;
  return (
    <nav aria-label={t('nav.label')} className="flex min-h-0 flex-1 flex-col">
      {primary.length > 0 && links(primary)}
      {products.length > 0 && <>{heading(t('nav.section.products'))}{links(products)}</>}
      {staff.length > 0 && <>{heading(t('nav.section.staff'))}{links(staff)}</>}
    </nav>
  );
}

/** The main pages as pills, the open one under a sliding pill (the reference video's top bar). */
function TopNav() {
  const { t } = useBusinessT();
  const { primary } = useNavGroups();
  if (primary.length === 0) return null;
  return (
    <div className="biz-topbar-nav dash">
      <DashTabs label={t('nav.label')}>
        {primary.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.to === '/'} className="dash-tab">{t(item.label)}</NavLink>
        ))}
      </DashTabs>
    </div>
  );
}

/** While in Advocacia, primary pills give way to the practice tabs; leave via Visão geral. */
function AdvocaciaTopNav() {
  const { t } = useBusinessT();
  return (
    <div className="biz-topbar-nav dash flex min-w-0 items-center gap-2" data-testid="advocacia-top-nav">
      <NavLink
        to="/"
        end
        className="biz-btn shrink-0 !px-2.5 !py-1.5 text-xs"
        title={t('advocacia.backToBusiness')}
        aria-label={t('advocacia.backToBusiness')}
        data-testid="advocacia-back-overview"
      >
        <LayoutDashboard className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">{t('advocacia.backToBusiness')}</span>
      </NavLink>
      <div className="min-w-0 flex-1 overflow-x-auto">
        <AdvocaciaTabsNav />
      </div>
    </div>
  );
}

/** The icon rail of wide screens: appearance, the products, back to HIMMIH, sign out. */
function Rail() {
  const { t } = useBusinessT();
  const [theme, setTheme] = useBusinessTheme();
  const { products, staff } = useNavGroups();
  const signOut = useSignOut();
  const link = (item: NavItem) => {
    const Icon = item.icon;
    return (
      <NavLink key={item.to} to={item.to} className="biz-rail-btn" aria-label={t(item.label)} title={t(item.label)}>
        <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
      </NavLink>
    );
  };
  const appearance = (value: BusinessTheme, label: string, Icon: typeof Sun) => (
    <button type="button" className="biz-rail-btn biz-rail-btn--sm" aria-pressed={theme === value} aria-label={label} title={label}
      onClick={() => { if (theme !== value) setTheme(value); }}>
      <Icon className="h-4 w-4" aria-hidden="true" />
    </button>
  );
  return (
    <aside className="biz-rail" aria-label={t('shell.sidebar')}>
      <div className="biz-rail-group biz-rail-group--pill" role="group" aria-label={t('shell.appearance')}>
        {appearance('dark', t('account.useDark'), Moon)}
        {appearance('light', t('account.useLight'), Sun)}
        {appearance('pink', t('account.usePink'), Heart)}
        {appearance('mono', t('account.useMono'), Contrast)}
      </div>
      {products.length > 0 && <nav className="biz-rail-group" aria-label={t('nav.section.products')}>{products.map(link)}</nav>}
      {staff.length > 0 && <nav className="biz-rail-group" aria-label={t('nav.section.staff')}>{staff.map(link)}</nav>}
      <div className="biz-rail-group mt-auto">
        <button type="button" className="biz-rail-btn" aria-label={t('account.backToHimmih')} title={t('account.backToHimmih')} onClick={backToHimmih}>
          <ArrowUpRight className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
        <button type="button" className="biz-rail-btn" aria-label={t('account.signOut')} title={t('account.signOut')} onClick={() => { void signOut(); }}>
          <LogOut className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}

/** The organization switcher. Lists only the caller's own memberships (from the bootstrap). */
function OrganizationSwitcher({ onNavigate, chip = false }: { onNavigate?: () => void; chip?: boolean }) {
  const { bootstrap, organization, selectOrganization } = useBusiness();
  const { t } = useBusinessT();
  const navigate = useNavigate();
  const menu = usePopover();
  const organizations = bootstrap?.organizations ?? [];
  if (!organization) return null;
  return (
    <div className="relative" ref={menu.ref}>
      <button type="button" className={chip ? 'biz-switcher biz-switcher--chip' : 'biz-switcher'} aria-haspopup="menu" aria-expanded={menu.open} onClick={menu.toggle}
        aria-label={t('switcher.label', { name: organization.name })}>
        <span className="min-w-0 flex-1 text-left">
          <span className="block truncate text-sm font-bold text-biz-text">{organization.name}</span>
          <span className="block truncate text-xs text-biz-muted">{roleLabel(organization.role)}</span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-biz-muted" aria-hidden="true" />
      </button>
      {menu.open && (
        <div role="menu" className={`biz-popover absolute z-40 max-h-80 overflow-y-auto p-1 ${chip ? 'right-0 top-12 w-72' : 'left-0 right-0 top-14'}`}>
          {organizations.map((org) => (
            <button key={org.id} type="button" role="menuitemradio" aria-checked={org.id === organization.id} className="biz-menu-item"
              onClick={() => { selectOrganization(org.id); menu.setOpen(false); onNavigate?.(); navigate('/'); }}>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-biz-text">{org.name}</span>
                <span className="block truncate text-xs text-biz-muted">{roleLabel(org.role)}</span>
              </span>
              {org.id === organization.id && <Check className="h-4 w-4 shrink-0 text-biz-accent-text" aria-hidden="true" />}
            </button>
          ))}
          {bootstrap?.access.can_create_organization && (
            <button type="button" role="menuitem" className="biz-menu-item border-t border-biz-border"
              onClick={() => { menu.setOpen(false); onNavigate?.(); navigate('/new'); }}>
              <Plus className="h-4 w-4 shrink-0 text-biz-accent-text" aria-hidden="true" />{t('switcher.create')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function AccountMenu() {
  const { bootstrap } = useBusiness();
  const { t } = useBusinessT();
  const [theme] = useBusinessTheme();
  const navigate = useNavigate();
  const signOut = useSignOut();
  const menu = usePopover();
  const name = bootstrap?.access.display_name ?? t('account.you');

  return (
    <div className="relative" ref={menu.ref}>
      <button type="button" className="biz-account-chip" aria-haspopup="menu" aria-expanded={menu.open}
        onClick={menu.toggle} aria-label={t('account.menu')}>
        <Avatar name={name} url={bootstrap?.access.avatar_url} size={32} />
        <span className="hidden max-w-[140px] truncate text-sm font-bold lg:block">{name}</span>
        <ChevronDown className="hidden h-4 w-4 shrink-0 text-biz-muted lg:block" aria-hidden="true" />
      </button>
      {menu.open && (
        <div role="menu" className="biz-popover absolute right-0 top-12 z-40 w-64 p-1">
          <div className="border-b border-biz-border px-3 py-2.5">
            <p className="truncate text-sm font-bold text-biz-text">{name}</p>
            <p className="text-xs text-biz-muted">{t('account.oneIdentity')}</p>
          </div>
          <LanguageMenuItems onChoose={() => menu.setOpen(false)} />
          <div className="my-1 border-t border-biz-border" />
          <button type="button" role="menuitem" className="biz-menu-item" onClick={() => { menu.setOpen(false); navigate('/appearance'); }}>
            <ThemeIcon theme={theme} className="h-4 w-4" />{t('looks.title')}
          </button>
          <button type="button" role="menuitem" className="biz-menu-item" onClick={() => { menu.setOpen(false); navigate('/accessibility'); }}>
            <Accessibility className="h-4 w-4" aria-hidden="true" />{t('looks.accessibilityTitle')}
          </button>
          <button type="button" role="menuitem" className="biz-menu-item" onClick={backToHimmih}>
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />{t('account.backToHimmih')}
          </button>
          <button type="button" role="menuitem" className="biz-menu-item" onClick={() => { menu.setOpen(false); void signOut(); }}>
            <LogOut className="h-4 w-4" aria-hidden="true" />{t('account.signOut')}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * The Business frame, after the reference video the owner chose for the dashboards (2026-10-24):
 * a top bar with the main pages as sliding pills, the organization and the account; on wide
 * screens an icon rail with appearance and the products. Narrow screens keep the menu drawer.
 */
export function BusinessShell({ children }: { children: ReactNode }) {
  const { organization } = useBusiness();
  const { t } = useBusinessT();
  const location = useLocation();
  const inAdvocacia = location.pathname.startsWith('/advocacia');
  const main = useRef<HTMLElement>(null);
  useRouteTransition(main, location.pathname);
  const [drawer, setDrawer] = useState(false);
  const closeDrawer = () => setDrawer(false);

  return (
    <div className="biz-root min-h-screen" data-testid="business-shell">
      <a href="#biz-main" className="biz-skip-link">{t('shell.skip')}</a>
      <header className="biz-topbar">
        <div className="biz-topbar-brand">
          <button type="button" className="biz-icon-btn lg:hidden" onClick={() => setDrawer(true)} aria-label={t('shell.openMenu')}>
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <span className="flex min-w-0 lg:hidden"><BusinessLogo collapsed={Boolean(organization)} /></span>
          <span className="hidden lg:block"><BusinessLogo /></span>
          {organization && (
            <span className="flex min-w-0 items-center gap-2 lg:hidden">
              <span className="truncate text-sm font-bold text-biz-text">{organization.name}</span>
              <VerificationBadge status={organization.verification_status} />
            </span>
          )}
        </div>
        {inAdvocacia ? <AdvocaciaTopNav /> : <TopNav />}
        <div className="biz-topbar-account">
          <span className="hidden lg:block"><OrganizationSwitcher chip /></span>
          <AccountMenu />
        </div>
      </header>
      <div className="flex">
        <Rail />
        <main ref={main} id="biz-main" className="mx-auto w-full min-w-0 max-w-7xl flex-1 px-3 py-5 sm:px-6 sm:py-7" tabIndex={-1}>
          {children}
        </main>
      </div>
      <Dialog open={drawer} title={t('shell.menu')} onClose={closeDrawer} side>
        <div className="flex h-full min-h-0 flex-col gap-3 p-3">
          <OrganizationSwitcher onNavigate={closeDrawer} />
          {inAdvocacia && (
            <nav aria-label={t('advocacia.tabsLabel')} className="flex flex-col gap-0.5 border-b border-biz-border pb-3">
              <NavLink to="/" end className="biz-nav-link" onClick={closeDrawer}>
                <LayoutDashboard className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{t('advocacia.backToBusiness')}</span>
              </NavLink>
              {ADVOCACIA_DRAWER_LINKS.map((item) => (
                <NavLink key={item.to} to={item.to} end={item.end} className="biz-nav-link" onClick={closeDrawer}>
                  <span className="truncate">{t(item.label)}</span>
                </NavLink>
              ))}
            </nav>
          )}
          <NavSections onNavigate={closeDrawer} />
        </div>
      </Dialog>
    </div>
  );
}

const ADVOCACIA_DRAWER_LINKS = [
  { to: '/advocacia/panfilo', label: 'advocacia.tab.panfilo', end: true },
  { to: '/advocacia/sala', label: 'advocacia.tab.sala', end: true },
  { to: '/advocacia/casos', label: 'advocacia.tab.casos', end: false },
  { to: '/advocacia/passaporte', label: 'advocacia.tab.passaporte', end: true },
  { to: '/advocacia/formularios', label: 'advocacia.tab.formularios', end: true },
  { to: '/advocacia/clientes', label: 'advocacia.tab.clientes', end: true },
] as const;
