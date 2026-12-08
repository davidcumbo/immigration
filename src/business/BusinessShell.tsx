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
import { hidesBusinessShellRail, hidesBusinessShellTopbar } from './nestedPage';

/** The pages this member may open, by section (the database re-checks every action regardless). */
function useNavGroups() {
  const { bootstrap, organization, can } = useBusiness();
  const switchedOn = (item: NavItem) => !item.flag || bootstrap?.flags[item.flag] === true || Boolean(bootstrap?.access.is_staff);
  const permitted = (item: NavItem) => {
    if (item.permission) return can(item.permission);
    if (item.anyOf && item.anyOf.length > 0) return item.anyOf.some((permission) => can(permission));
    return true;
  };
  const group = (section: NavItem['section']) => BUSINESS_NAV.filter((item) => item.section === section && permitted(item) && switchedOn(item));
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

function SidebarLink({ item, onNavigate, sheet = false }: { item: NavItem; onNavigate?: () => void; sheet?: boolean }) {
  const { t } = useBusinessT();
  const Icon = item.icon;
  return (
    <NavLink to={item.to} end={item.to === '/'} className={sheet ? 'biz-nav-link biz-nav-link--sheet' : 'biz-nav-link'} onClick={onNavigate}>
      <span className={sheet ? 'biz-nav-icon' : undefined} aria-hidden="true">
        <Icon className={sheet ? 'h-5 w-5' : 'h-4 w-4 shrink-0'} />
      </span>
      <span className="truncate">{t(item.label)}</span>
    </NavLink>
  );
}

/** Square tile in the horizontal shortcuts rail (phone menu). */
function ShortcutTile({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  const { t } = useBusinessT();
  const Icon = item.icon;
  return (
    <NavLink to={item.to} end={item.to === '/'} className="biz-menu-shortcut" onClick={onNavigate} data-testid="biz-menu-shortcut">
      <span className="biz-menu-shortcut-face" aria-hidden="true">
        <Icon className="h-7 w-7" />
      </span>
      <span className="biz-menu-shortcut-label">{t(item.label)}</span>
    </NavLink>
  );
}

/** Footer-style row with a trailing chevron. */
function MenuChevronRow({
  icon,
  label,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="biz-nav-link biz-nav-link--sheet biz-nav-link--chevron" onClick={onClick}>
      <span className="biz-nav-icon" aria-hidden="true">{icon}</span>
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
      <ChevronDown className="h-4 w-4 shrink-0 opacity-70" aria-hidden="true" />
    </button>
  );
}

const MENU_ROW_PREVIEW = 5;

/** Phone menu: shortcuts rail + standalone tool rows + chevron footer (one scroll column). */
function PhoneMenuBody({ onNavigate, inAdvocacia }: { onNavigate: () => void; inAdvocacia: boolean }) {
  const { t } = useBusinessT();
  const { primary, products, staff } = useNavGroups();
  const [theme] = useBusinessTheme();
  const navigate = useNavigate();
  const signOut = useSignOut();
  const [showMore, setShowMore] = useState(false);
  const tools = [...primary, ...staff];
  const visible = showMore ? tools : tools.slice(0, MENU_ROW_PREVIEW);
  const canToggle = tools.length > MENU_ROW_PREVIEW;

  return (
    <div className="biz-menu-sheet flex flex-col gap-4 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]" data-testid="biz-phone-menu">
      <div className="biz-menu-profile shrink-0">
        <OrganizationSwitcher onNavigate={onNavigate} />
      </div>

      {products.length > 0 && (
        <section className="biz-menu-shortcuts-block shrink-0" aria-label={t('nav.yourShortcuts')}>
          <p className="biz-menu-heading">{t('nav.yourShortcuts')}</p>
          <div className="biz-menu-shortcuts" data-testid="biz-menu-shortcuts">
            {products.map((item) => (
              <ShortcutTile key={item.to} item={item} onNavigate={onNavigate} />
            ))}
          </div>
        </section>
      )}

      <nav aria-label={t('nav.label')} className="biz-menu-rows flex flex-col gap-2.5">
        {inAdvocacia && (
          <NavLink to="/" end className="biz-nav-link biz-nav-link--sheet" onClick={onNavigate}>
            <span className="biz-nav-icon" aria-hidden="true"><LayoutDashboard className="h-5 w-5" /></span>
            <span className="truncate">{t('advocacia.exitAdvocacia')}</span>
          </NavLink>
        )}
        {inAdvocacia && ADVOCACIA_DRAWER_LINKS.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className="biz-nav-link biz-nav-link--sheet" onClick={onNavigate}>
            <span className="truncate pl-1">{t(item.label)}</span>
          </NavLink>
        ))}
        {visible.map((item) => (
          <SidebarLink key={item.to} item={item} onNavigate={onNavigate} sheet />
        ))}
        {canToggle && (
          <button
            type="button"
            className="biz-nav-link biz-nav-link--sheet biz-nav-link--more"
            data-testid="biz-menu-see-more"
            onClick={() => setShowMore((v) => !v)}
          >
            <span className="truncate font-bold">{showMore ? t('nav.seeLess') : t('nav.seeMore')}</span>
          </button>
        )}
      </nav>

      <div className="biz-menu-divider" aria-hidden="true" />

      <div className="biz-menu-rows flex flex-col gap-2.5" data-testid="biz-menu-footer">
        <MenuChevronRow icon={<ThemeIcon theme={theme} className="h-5 w-5" />} label={t('looks.title')} onClick={() => { onNavigate(); navigate('/appearance'); }} />
        <MenuChevronRow icon={<Accessibility className="h-5 w-5" />} label={t('looks.accessibilityTitle')} onClick={() => { onNavigate(); navigate('/accessibility'); }} />
        <MenuChevronRow icon={<ArrowUpRight className="h-5 w-5" />} label={t('account.backToHimmih')} onClick={() => { onNavigate(); backToHimmih(); }} />
        <MenuChevronRow icon={<LogOut className="h-5 w-5" />} label={t('account.signOut')} onClick={() => { onNavigate(); void signOut(); }} />
      </div>
    </div>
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

/** While in Advocacia, primary pills give way to the practice tabs; icon exits to Business home. */
function AdvocaciaTopNav() {
  const { t } = useBusinessT();
  return (
    <div className="biz-topbar-nav dash flex min-w-0 items-center gap-2" data-testid="advocacia-top-nav">
      <NavLink
        to="/"
        end
        className="dash-icon-btn shrink-0"
        title={t('advocacia.exitAdvocacia')}
        aria-label={t('advocacia.exitAdvocacia')}
        data-testid="advocacia-back-overview"
      >
        <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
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
  const hideShellTopbar = hidesBusinessShellTopbar(location.pathname);
  const hideShellRail = hidesBusinessShellRail(location.pathname);
  const main = useRef<HTMLElement>(null);
  useRouteTransition(main, location.pathname);
  const [drawer, setDrawer] = useState(false);
  const closeDrawer = () => setDrawer(false);

  return (
    <div className={`biz-root min-h-screen${hideShellTopbar ? ' biz-root--page-chrome' : ''}`} data-testid="business-shell">
      <a href="#biz-main" className="biz-skip-link">{t('shell.skip')}</a>
      {!hideShellTopbar && (
        <header className="biz-topbar" data-testid="business-shell-topbar">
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
      )}
      {/* Product pages keep the rail for nav; immersive object pages are page-chrome only. */}
      <div className="flex">
        {!hideShellRail && <Rail />}
        <main ref={main} id="biz-main" className="biz-main mx-auto w-full min-w-0 max-w-7xl flex-1 px-3 py-5 sm:px-6 sm:py-7" tabIndex={-1}>
          {children}
        </main>
      </div>
      {/* Phone menu when the visão-geral topbar is gone but the page is not immersive. */}
      {hideShellTopbar && !hideShellRail && (
        <button
          type="button"
          className="biz-icon-btn fixed bottom-4 left-4 z-40 shadow-lg lg:hidden"
          style={{ background: 'var(--biz-surface)', border: '1px solid var(--biz-border)' }}
          onClick={() => setDrawer(true)}
          aria-label={t('shell.openMenu')}
          data-testid="business-page-menu"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>
      )}
      <Dialog open={drawer} title={t('shell.menu')} onClose={closeDrawer} side>
        <PhoneMenuBody onNavigate={closeDrawer} inAdvocacia={inAdvocacia} />
      </Dialog>
    </div>
  );
}

const ADVOCACIA_DRAWER_LINKS = [
  { to: '/advocacia/panfilo', label: 'advocacia.tab.panfilo', end: true },
  { to: '/advocacia/sala', label: 'advocacia.tab.sala', end: true },
  { to: '/advocacia/passaporte', label: 'advocacia.tab.passaporte', end: true },
  { to: '/advocacia/formularios', label: 'advocacia.tab.formularios', end: true },
  { to: '/advocacia/clientes', label: 'advocacia.tab.clientes', end: true },
] as const;
