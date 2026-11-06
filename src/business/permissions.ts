import type { OrgRole } from './types';

/**
 * What the interface OFFERS to each role — a mirror of public.business_role_allows, whose
 * latest definition is in supabase/migrations/20261106160000_himmih_business_plans.sql. It only
 * hides controls; every action is re-authorized by the database regardless, so a stale or edited
 * copy here can never grant anything. src/business/permissions.test.ts keeps the two in step.
 */
export type BusinessPermission =
  | 'org.read' | 'members.read' | 'org.manage' | 'org.close' | 'members.manage' | 'taxid.reveal' | 'taxid.manage'
  | 'verification.manage' | 'audit.read' | 'talent.read' | 'talent.manage' | 'talent.review'
  | 'partners.read' | 'partners.manage' | 'billing.read' | 'billing.manage' | 'analytics.read' | 'ads.link'
  | 'market.read' | 'market.manage' | 'relocation.read' | 'relocation.manage' | 'panfilo.use';

export const ROLE_PERMISSIONS: Readonly<Record<BusinessPermission, readonly OrgRole[]>> = {
  'org.read': ['OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER', 'PARTNER_MANAGER', 'SALES_MANAGER', 'BILLING_MANAGER', 'ANALYST', 'MEMBER'],
  'members.read': ['OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER', 'PARTNER_MANAGER', 'SALES_MANAGER', 'BILLING_MANAGER', 'ANALYST', 'MEMBER'],
  'org.manage': ['OWNER', 'ADMIN'],
  'org.close': ['OWNER'],
  'members.manage': ['OWNER', 'ADMIN'],
  'taxid.reveal': ['OWNER', 'ADMIN'],
  'taxid.manage': ['OWNER'],
  'verification.manage': ['OWNER', 'ADMIN'],
  'audit.read': ['OWNER', 'ADMIN'],
  'talent.read': ['OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER'],
  'talent.manage': ['OWNER', 'ADMIN', 'RECRUITER'],
  'talent.review': ['OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER'],
  'partners.read': ['OWNER', 'ADMIN', 'PARTNER_MANAGER', 'ANALYST'],
  'partners.manage': ['OWNER', 'ADMIN', 'PARTNER_MANAGER'],
  'billing.read': ['OWNER', 'ADMIN', 'BILLING_MANAGER'],
  // Plans: choosing and paying for one. The people who read the bills pay them.
  'billing.manage': ['OWNER', 'ADMIN', 'BILLING_MANAGER'],
  'analytics.read': ['OWNER', 'ADMIN', 'ANALYST'],
  'ads.link': ['OWNER', 'ADMIN'],
  // HIMMIH BUY: the shop is run by its sales managers; money and numbers are read by those who read them elsewhere.
  'market.read': ['OWNER', 'ADMIN', 'SALES_MANAGER', 'BILLING_MANAGER', 'ANALYST'],
  'market.manage': ['OWNER', 'ADMIN', 'SALES_MANAGER'],
  // Relocation (HIMMIH Business product): the people who hire and move people run relocation cases; money and numbers read them.
  'relocation.read': ['OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER', 'BILLING_MANAGER', 'ANALYST'],
  'relocation.manage': ['OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER'],
  // Panfilo.ai for business: every role that runs a part of the organization; what it reads follows each role.
  'panfilo.use': ['OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER', 'PARTNER_MANAGER', 'SALES_MANAGER', 'BILLING_MANAGER', 'ANALYST'],
};

export function roleAllows(role: OrgRole | null | undefined, permission: BusinessPermission): boolean {
  return Boolean(role) && ROLE_PERMISSIONS[permission].includes(role as OrgRole);
}
