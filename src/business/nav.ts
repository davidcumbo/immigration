import { Activity, BadgeCheck, Briefcase, Building2, Compass, Gem, Handshake, LayoutDashboard, Megaphone, ShieldCheck, Sparkles, Store, UserSearch, Users } from 'lucide-react';
import type { BusinessPermission } from './permissions';

export interface NavItem {
  to: string;
  /** Dictionary key of the label. */
  label: string;
  icon: typeof LayoutDashboard;
  section: 'primary' | 'products' | 'staff';
  /** Shown only to roles that hold this permission (the database re-checks regardless). */
  permission?: BusinessPermission;
  /** Shown only once this switch is on (HIMMIH staff see it before, to prepare the launch). */
  flag?: string;
}

export const BUSINESS_NAV: readonly NavItem[] = [
  { to: '/', label: 'nav.overview', icon: LayoutDashboard, section: 'primary' },
  { to: '/members', label: 'nav.members', icon: Users, section: 'primary' },
  { to: '/organization', label: 'nav.organization', icon: Building2, section: 'primary' },
  { to: '/verification', label: 'nav.verification', icon: BadgeCheck, section: 'primary', permission: 'verification.manage' },
  { to: '/activity', label: 'nav.activity', icon: Activity, section: 'primary', permission: 'audit.read' },
  // The organization's plan: every member sees where it stands; paying is for the billing roles.
  { to: '/plan', label: 'nav.plan', icon: Gem, section: 'primary', flag: 'business.plans.enabled' },
  // Panfilo.ai for business: the organization's assistant across its products (sales, marketing, hiring, documents).
  { to: '/panfilo', label: 'nav.panfilo', icon: Sparkles, section: 'products', permission: 'panfilo.use', flag: 'business.panfilo.enabled' },
  // HIMMIH Talent, in two places: Jobs (your openings and their applicants) and Talents (find people).
  { to: '/jobs', label: 'nav.jobs', icon: Briefcase, section: 'products', permission: 'talent.read' },
  { to: '/talents', label: 'nav.talents', icon: UserSearch, section: 'products', permission: 'talent.read' },
  // HIMMIH BUY: the organization's shop — products, stock, orders; what it sells shows on immitrip.com.
  { to: '/market', label: 'nav.market', icon: Store, section: 'products', permission: 'market.read' },
  // Relocation (HIMMIH Business product): the people the organization is relocating — cases, checklists, consented progress.
  { to: '/relocation', label: 'nav.relocation', icon: Compass, section: 'products', permission: 'relocation.read' },
  { to: '/partners', label: 'nav.partners', icon: Handshake, section: 'products', permission: 'partners.read' },
  { to: '/ads', label: 'nav.ads', icon: Megaphone, section: 'products', permission: 'ads.link' },
  { to: '/admin', label: 'nav.admin', icon: ShieldCheck, section: 'staff' },
];
