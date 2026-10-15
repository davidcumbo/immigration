import { useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { ArrowUpRight, Check, ChevronDown, LogOut, Menu, Moon, Plus, Sun } from 'lucide-react';
import { useBusiness } from './BusinessContext';
import { logout } from './api';
import { BusinessLogo } from './Brand';
import { BUSINESS_NAV, type NavItem } from './nav';
import { useBusinessTheme } from './theme';
import { Avatar, Dialog, VerificationBadge, usePopover } from './ui';
import { navigateToTrustedBusinessOrigin, socialOrigin } from '../lib/businessHandoff';
import { roleLabel } from './format';
import { useBusinessT } from './i18n';
import { LanguageMenuItems } from './LanguageSwitcher';
import { useRouteTransition } from './motion';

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

function NavSections({ onNavigate }: { onNavigate?: () => void }) {
  const { bootstrap, organization, can } = useBusiness();
  const { t } = useBusinessT();
  const visible = (item: NavItem) => !item.permission || can(item.permission);
  const group = (section: NavItem['section']) => BUSINESS_NAV.filter((item) => item.section === section && visible(item));
  const heading = (label: string) => <p className="px-3 pb-1 pt-4 text-[11px] font-bold uppercase tracking-wider text-biz-muted">{label}</p>;
  const products = organization ? group('products') : [];
  return (
    <nav aria-label={t('nav.label')} className="flex min-h-0 flex-1 flex-col">
      {organization && <div className="flex flex-col gap-0.5">{group('primary').map((item) => <SidebarLink key={item.to} item={item} onNavigate={onNavigate} />)}</div>}
      {products.length > 0 && (
        <>
          {heading(t('nav.section.products'))}
          <div className="flex flex-col gap-0.5">{products.map((item) => <SidebarLink key={item.to} item={item} onNavigate={onNavigate} />)}</div>
        </>
      )}
      {bootstrap?.access.is_staff && (
        <>
          {heading(t('nav.section.staff'))}
          <div className="flex flex-col gap-0.5">{group('staff').map((item) => <SidebarLink key={item.to} item={item} onNavigate={onNavigate} />)}</div>
        </>
      )}
    </nav>
  );
}

/** The organization switcher. Lists only the caller's own memberships (from the bootstrap). */
function OrganizationSwitcher({ onNavigate }: { onNavigate?: () => void }) {
  const { bootstrap, organization, selectOrganization } = useBusiness();
  const { t } = useBusinessT();
  const navigate = useNavigate();
  const menu = usePopover();
  const organizations = bootstrap?.organizations ?? [];
  if (!organization) return null;
  return (
    <div className="relative" ref={menu.ref}>
      <button type="button" className="biz-switcher" aria-haspopup="menu" aria-expanded={menu.open} onClick={menu.toggle}
        aria-label={t('switcher.label', { name: organization.name })}>
        <span className="min-w-0 flex-1 text-left">
          <span className="block truncate text-sm font-bold text-biz-text">{organization.name}</span>
          <span className="block truncate text-xs text-biz-muted">{roleLabel(organization.role)}</span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-biz-muted" aria-hidden="true" />
      </button>
      {menu.open && (
        <div role="menu" className="biz-popover absolute left-0 right-0 top-14 z-40 max-h-80 overflow-y-auto p-1">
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
  const { bootstrap, markSignedOut } = useBusiness();
  const { t } = useBusinessT();
  const [theme, setTheme] = useBusinessTheme();
  const menu = usePopover();
  const name = bootstrap?.access.display_name ?? t('account.you');

  async function signOut() {
    menu.setOpen(false);
    try {
      await logout();
    } finally {
      markSignedOut();
    }
  }

  return (
    <div className="relative" ref={menu.ref}>
      <button type="button" className="biz-icon-btn h-9 w-9 rounded-full p-0" aria-haspopup="menu" aria-expanded={menu.open}
        onClick={menu.toggle} aria-label={t('account.menu')}>
        <Avatar name={name} url={bootstrap?.access.avatar_url} size={32} />
      </button>
      {menu.open && (
        <div role="menu" className="biz-popover absolute right-0 top-11 z-40 w-64 p-1">
          <div className="border-b border-biz-border px-3 py-2.5">
            <p className="truncate text-sm font-bold text-biz-text">{name}</p>
            <p className="text-xs text-biz-muted">{t('account.oneIdentity')}</p>
          </div>
          <LanguageMenuItems onChoose={() => menu.setOpen(false)} />
          <div className="my-1 border-t border-biz-border" />
          <button type="button" role="menuitem" className="biz-menu-item" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
            {theme === 'dark' ? t('account.useLight') : t('account.useDark')}
          </button>
          <button type="button" role="menuitem" className="biz-menu-item" onClick={() => navigateToTrustedBusinessOrigin(`${socialOrigin()}/`)}>
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />{t('account.backToHimmih')}
          </button>
          <button type="button" role="menuitem" className="biz-menu-item" onClick={signOut}>
            <LogOut className="h-4 w-4" aria-hidden="true" />{t('account.signOut')}
          </button>
        </div>
      )}
    </div>
  );
}

export function BusinessShell({ children }: { children: ReactNode }) {
  const { organization } = useBusiness();
  const { t } = useBusinessT();
  const location = useLocation();
  const main = useRef<HTMLElement>(null);
  useRouteTransition(main, location.pathname);
  const [drawer, setDrawer] = useState(false);

  const sidebar = (onNavigate?: () => void) => (
    <div className="flex h-full min-h-0 flex-col gap-3 p-3">
      <div className="hidden px-2 pt-1 lg:block"><BusinessLogo /></div>
      <OrganizationSwitcher onNavigate={onNavigate} />
      <NavSections onNavigate={onNavigate} />
    </div>
  );

  return (
    <div className="biz-root flex min-h-screen" data-testid="business-shell">
      <a href="#biz-main" className="biz-skip-link">{t('shell.skip')}</a>
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-r border-biz-border bg-biz-sidebar lg:block" aria-label={t('shell.sidebar')}>
        {sidebar()}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-biz-border bg-biz-bg/95 px-3 backdrop-blur sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <button type="button" className="biz-icon-btn lg:hidden" onClick={() => setDrawer(true)} aria-label={t('shell.openMenu')}>
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <span className="lg:hidden"><BusinessLogo collapsed={Boolean(organization)} /></span>
            {organization && (
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate text-sm font-bold text-biz-text">{organization.name}</span>
                <VerificationBadge status={organization.verification_status} />
              </span>
            )}
          </div>
          <AccountMenu />
        </header>
        <main ref={main} id="biz-main" className="mx-auto w-full max-w-6xl flex-1 px-3 py-5 sm:px-6 sm:py-7" tabIndex={-1}>
          {children}
        </main>
      </div>
      <Dialog open={drawer} title={t('shell.menu')} onClose={() => setDrawer(false)} side>
        {sidebar(() => setDrawer(false))}
      </Dialog>
    </div>
  );
}
