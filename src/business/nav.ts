import { Activity, BadgeCheck, BookOpen, Briefcase, Building2, Gem, Handshake, LayoutDashboard, Link2, Megaphone, Scale, ShieldCheck, Sparkles, Store, UserSearch, Users } from 'lucide-react';
import type { BusinessPermission } from './permissions';

export interface NavItem {
  to: string;
  /** Dictionary key of the label. */
  label: string;
  icon: typeof LayoutDashboard;
  section: 'primary' | 'products' | 'staff';
  /** Shown only to roles that hold this permission (the database re-checks regardless). */
  permission?: BusinessPermission;
  /** Shown when the member holds any of these (OR). Ignored when `permission` is set. */
  anyOf?: readonly BusinessPermission[];
  /** When set, shown only while this bootstrap flag is on (staff still see it for testing). */
  flag?: string;
}

export const BUSINESS_NAV: readonly NavItem[] = [
  { to: '/', label: 'nav.overview', icon: LayoutDashboard, section: 'primary' },
  { to: '/members', label: 'nav.members', icon: Users, section: 'primary' },
  { to: '/organization', label: 'nav.organization', icon: Building2, section: 'primary' },
  // Plans: every member can open /plan; billing roles pay. Hidden while business.plans.enabled is off.
  { to: '/plan', label: 'nav.plan', icon: Gem, section: 'primary', flag: 'business.plans.enabled' },
  { to: '/verification', label: 'nav.verification', icon: BadgeCheck, section: 'primary', permission: 'verification.manage' },
  { to: '/activity', label: 'nav.activity', icon: Activity, section: 'primary', permission: 'audit.read' },
  // Durable organization training (plans, jobs, Talents, Advocacia, Panfilo.ai).
  { to: '/formacao', label: 'nav.education', icon: BookOpen, section: 'primary' },
  // HIMMIH Talent, in two places: Jobs (your openings and their applicants) and Talents (find people).
  { to: '/jobs', label: 'nav.jobs', icon: Briefcase, section: 'products', permission: 'talent.read' },
  { to: '/talents', label: 'nav.talents', icon: UserSearch, section: 'products', permission: 'talent.read' },
  // Conexões: invites / Painel de Viagem links + hired talent follow-up (employers & agencies — not Advocacia).
  { to: '/conexoes', label: 'nav.conexoes', icon: Link2, section: 'products', anyOf: ['relocation.read', 'talent.read'] },
  // HIMMIH BUY: the organization's shop — products, stock, orders; what it sells shows on immitrip.com.
  { to: '/market', label: 'nav.market', icon: Store, section: 'products', permission: 'market.read' },
  { to: '/partners', label: 'nav.partners', icon: Handshake, section: 'products', permission: 'partners.read' },
  // Advocacia hub + Panfilo.ai chat shortcut (same Agent gate). Both live under /advocacia/*.
  { to: '/advocacia', label: 'nav.advocacia', icon: Scale, section: 'products', permission: 'panfilo.use', flag: 'business.panfilo.enabled' },
  { to: '/advocacia/panfilo', label: 'nav.panfilo', icon: Sparkles, section: 'products', permission: 'panfilo.use', flag: 'business.panfilo.enabled' },
  { to: '/ads', label: 'nav.ads', icon: Megaphone, section: 'products', permission: 'ads.link' },
  { to: '/admin', label: 'nav.admin', icon: ShieldCheck, section: 'staff' },
];
