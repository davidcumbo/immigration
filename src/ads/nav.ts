import {
  BarChart3, Boxes, CircleHelp, Image as ImageIcon, LayoutDashboard, Megaphone, Settings, ShieldCheck, Target, Users, Wallet, BadgeCheck, UsersRound,
  type LucideIcon,
} from 'lucide-react';
import { t } from './i18n/runtime';

export interface NavItem { to: string; label: string; icon: LucideIcon; section: 'primary' | 'business' | 'footer' | 'staff' }

/**
 * `label` is a getter, so every `item.label` reads the active language at render time and the
 * many call sites (sidebar, drawer, breadcrumb, document title, command search) need no change.
 */
function navItem(to: string, key: string, icon: LucideIcon, section: NavItem['section']): NavItem {
  return { to, icon, section, get label() { return t(`nav.${key}`); } };
}

/** The Ads Manager information architecture. Nothing from HIMMIH's social navigation lives here. */
export const ADS_NAV: NavItem[] = [
  navItem('/', 'overview', LayoutDashboard, 'primary'),
  navItem('/campaigns', 'campaigns', Target, 'primary'),
  navItem('/ad-sets', 'adSets', Boxes, 'primary'),
  navItem('/ads', 'ads', Megaphone, 'primary'),
  navItem('/creatives', 'creatives', ImageIcon, 'primary'),
  navItem('/audiences', 'audiences', UsersRound, 'primary'),
  navItem('/reports', 'reports', BarChart3, 'primary'),
  navItem('/billing', 'billing', Wallet, 'business'),
  navItem('/team', 'team', Users, 'business'),
  navItem('/verification', 'verification', BadgeCheck, 'business'),
  navItem('/settings', 'settings', Settings, 'footer'),
  navItem('/help', 'help', CircleHelp, 'footer'),
  navItem('/admin', 'admin', ShieldCheck, 'staff'),
];

/** Section title for the top-bar breadcrumb, from the first path segment. */
export function sectionFor(pathname: string): NavItem | undefined {
  if (pathname === '/' || pathname === '/overview') return ADS_NAV[0];
  const first = `/${pathname.split('/')[1] ?? ''}`;
  return ADS_NAV.find((item) => item.to === first);
}
