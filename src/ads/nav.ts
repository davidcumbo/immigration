import {
  BarChart3, Boxes, CircleHelp, Image as ImageIcon, LayoutDashboard, Megaphone, Settings, ShieldCheck, Target, Users, Wallet, BadgeCheck, UsersRound,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem { to: string; label: string; icon: LucideIcon; section: 'primary' | 'business' | 'footer' | 'staff' }

/** The Ads Manager information architecture. Nothing from HIMMIH's social navigation lives here. */
export const ADS_NAV: NavItem[] = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, section: 'primary' },
  { to: '/campaigns', label: 'Campaigns', icon: Target, section: 'primary' },
  { to: '/ad-sets', label: 'Ad sets', icon: Boxes, section: 'primary' },
  { to: '/ads', label: 'Ads', icon: Megaphone, section: 'primary' },
  { to: '/creatives', label: 'Creatives', icon: ImageIcon, section: 'primary' },
  { to: '/audiences', label: 'Audiences', icon: UsersRound, section: 'primary' },
  { to: '/reports', label: 'Reports', icon: BarChart3, section: 'primary' },
  { to: '/billing', label: 'Billing', icon: Wallet, section: 'business' },
  { to: '/team', label: 'Team', icon: Users, section: 'business' },
  { to: '/verification', label: 'Verification', icon: BadgeCheck, section: 'business' },
  { to: '/settings', label: 'Settings', icon: Settings, section: 'footer' },
  { to: '/help', label: 'Help', icon: CircleHelp, section: 'footer' },
  { to: '/admin', label: 'Ads Administration', icon: ShieldCheck, section: 'staff' },
];

/** Section title for the top-bar breadcrumb, from the first path segment. */
export function sectionFor(pathname: string): NavItem | undefined {
  if (pathname === '/' || pathname === '/overview') return ADS_NAV[0];
  const first = `/${pathname.split('/')[1] ?? ''}`;
  return ADS_NAV.find((item) => item.to === first);
}
