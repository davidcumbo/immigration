import {
  BarChart3, BookOpen, Boxes, CircleHelp, ClipboardList, Image as ImageIcon, LayoutDashboard, Megaphone, Settings, ShieldCheck, Target, Users, Wallet, BadgeCheck, UsersRound,
  type LucideIcon,
} from 'lucide-react';
import { t } from './i18n/runtime';
import { roleAllows, type AdsPermission } from './permissions';

export interface NavItem {
  to: string; label: string; icon: LucideIcon; section: 'primary' | 'business' | 'footer' | 'staff';
  /** What the member's role must allow for the section to be offered at all (none: everyone). */
  needs?: AdsPermission;
}

/**
 * `label` is a getter, so every `item.label` reads the active language at render time and the
 * many call sites (sidebar, drawer, breadcrumb, document title, command search) need no change.
 */
function navItem(to: string, key: string, icon: LucideIcon, section: NavItem['section'], needs?: AdsPermission): NavItem {
  return { to, icon, section, needs, get label() { return t(`nav.${key}`); } };
}

/** The Ads Manager information architecture. Nothing from HIMMIH's social navigation lives here. */
export const ADS_NAV: NavItem[] = [
  navItem('/', 'overview', LayoutDashboard, 'primary'),
  // The campaign work: the roles that run, design or analyse campaigns (not a billing manager).
  navItem('/campaigns', 'campaigns', Target, 'primary', 'reports.read'),
  navItem('/ad-sets', 'adSets', Boxes, 'primary', 'reports.read'),
  navItem('/ads', 'ads', Megaphone, 'primary', 'reports.read'),
  navItem('/creatives', 'creatives', ImageIcon, 'primary', 'reports.read'),
  navItem('/audiences', 'audiences', UsersRound, 'primary', 'reports.read'),
  navItem('/leads', 'leads', ClipboardList, 'primary', 'reports.read'),
  navItem('/reports', 'reports', BarChart3, 'primary', 'reports.read'),
  navItem('/billing', 'billing', Wallet, 'business', 'billing.read'),
  navItem('/team', 'team', Users, 'business', 'members.manage'),
  navItem('/verification', 'verification', BadgeCheck, 'business', 'account.manage'),
  navItem('/settings', 'settings', Settings, 'footer'),
  navItem('/formacao', 'education', BookOpen, 'footer'),
  navItem('/help', 'help', CircleHelp, 'footer'),
  navItem('/admin', 'admin', ShieldCheck, 'staff'),
];

/** Section title for the top-bar breadcrumb, from the first path segment. */
export function sectionFor(pathname: string): NavItem | undefined {
  if (pathname === '/' || pathname === '/overview') return ADS_NAV[0];
  const first = `/${pathname.split('/')[1] ?? ''}`;
  return ADS_NAV.find((item) => item.to === first);
}

/**
 * Whether a member sees a section at all (owner's rule: a section the member's role does not allow
 * never appears — sidebar, drawer, mobile tab bar, search — and its address sends them home). The
 * database still checks every read and write (ads_require); this only shapes what is offered.
 */
export function navVisible(item: NavItem, role: string | null | undefined, isStaff: boolean): boolean {
  if (item.section === 'staff') return isStaff;
  return !item.needs || roleAllows(role, item.needs);
}
