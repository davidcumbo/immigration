import { useState, type ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  BarChart3, ChevronDown, Image as ImageIcon, LayoutDashboard, LogOut, Megaphone, Settings, ShieldCheck, Target, Wallet, ArrowUpRight,
} from 'lucide-react';
import { useAds } from './AdsContext';
import { logout } from './api';
import { navigateToTrustedOrigin, socialOrigin } from '../lib/adsHandoff';
import { VERIFICATION_LABELS } from './format';

const NAV = [
  { to: '/overview', label: 'Overview', icon: LayoutDashboard },
  { to: '/campaigns', label: 'Campaigns', icon: Target },
  { to: '/creatives', label: 'Ads & creatives', icon: ImageIcon },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
  { to: '/billing', label: 'Billing', icon: Wallet },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function AdsLogo() {
  return (
    <span className="flex items-center gap-2">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1d9bf0] text-black">
        <Megaphone className="h-4 w-4" aria-hidden="true" />
      </span>
      <span className="text-base font-extrabold tracking-tight text-white">HIMMIH Ads</span>
    </span>
  );
}

function AccountSwitcher() {
  const { bootstrap, account, selectAccount } = useAds();
  const accounts = bootstrap?.accounts ?? [];
  if (!account) return null;
  return (
    <label className="relative flex min-w-0 items-center">
      <span className="sr-only">Advertiser account</span>
      <select
        className="ads-select max-w-[14rem] appearance-none truncate py-1.5 pr-8 text-sm font-bold sm:max-w-xs"
        value={account.id}
        onChange={(event) => selectAccount(event.target.value)}
      >
        {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2 h-4 w-4 text-[#818384]" aria-hidden="true" />
    </label>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { bootstrap, account, markSignedOut } = useAds();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);
  const isStaff = Boolean(bootstrap?.access.is_staff);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await logout();
    } finally {
      markSignedOut();
      navigate('/', { replace: true });
    }
  }

  return (
    <div className="ads-root">
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[#343536] bg-[#1a1a1b] px-4 lg:px-6">
        <div className="flex min-w-0 items-center gap-4">
          <NavLink to="/overview" aria-label="HIMMIH Ads home"><AdsLogo /></NavLink>
          <div className="hidden sm:block"><AccountSwitcher /></div>
          {account && (
            <span className="hidden text-xs font-bold text-[#818384] md:inline">
              {VERIFICATION_LABELS[account.verification_level] ?? account.verification_level}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="ads-btn hidden md:inline-flex" onClick={() => navigateToTrustedOrigin(`${socialOrigin()}/`)}>
            Open HIMMIH <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </button>
          <button type="button" className="ads-btn" onClick={handleSignOut} disabled={signingOut} aria-label="Sign out">
            <LogOut className="h-4 w-4" aria-hidden="true" /><span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      <div className="border-b border-[#343536] px-4 py-2 sm:hidden"><AccountSwitcher /></div>

      <div className="mx-auto flex max-w-[1400px]">
        <nav aria-label="Ads Manager" className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-60 shrink-0 flex-col gap-1 border-r border-[#343536] p-3 lg:flex">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} className="ads-nav-link">
              <Icon className="h-4 w-4" aria-hidden="true" />{label}
            </NavLink>
          ))}
          {isStaff && (
            <NavLink to="/admin" className="ads-nav-link mt-4">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />Ads administration
            </NavLink>
          )}
        </nav>
        <main className="min-w-0 flex-1 px-4 pb-24 pt-6 lg:px-8 lg:pb-10">{children}</main>
      </div>

      {/* Mobile: monitoring-first tab bar. The full builder is reachable but designed for larger screens. */}
      <nav aria-label="Ads Manager" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[#343536] bg-[#1a1a1b] lg:hidden">
        {[NAV[0], NAV[1], NAV[3], NAV[4], NAV[5]].map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} className={({ isActive }) => `flex flex-col items-center gap-1 py-2 text-[11px] font-bold ${isActive ? 'text-[#1d9bf0]' : 'text-[#818384]'}`}>
            <Icon className="h-5 w-5" aria-hidden="true" />{label.split(' ')[0]}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
