import type { OrgRole } from './types';

/**
 * What the interface OFFERS to each role — a mirror of public.business_role_allows in
 * supabase/migrations/20261004200000_himmih_business_core.sql. It only hides controls; every
 * action is re-authorized by the database regardless, so a stale or edited copy here can never
 * grant anything. src/business/permissions.test.ts keeps the two in step.
 */
export type BusinessPermission =
  | 'org.read' | 'members.read' | 'org.manage' | 'org.close' | 'members.manage' | 'taxid.reveal' | 'taxid.manage'
  | 'verification.manage' | 'audit.read' | 'talent.read' | 'talent.manage' | 'talent.review'
  | 'partners.read' | 'partners.manage' | 'billing.read' | 'analytics.read' | 'ads.link';

export const ROLE_PERMISSIONS: Readonly<Record<BusinessPermission, readonly OrgRole[]>> = {
  'org.read': ['OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER', 'PARTNER_MANAGER', 'BILLING_MANAGER', 'ANALYST', 'MEMBER'],
  'members.read': ['OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER', 'PARTNER_MANAGER', 'BILLING_MANAGER', 'ANALYST', 'MEMBER'],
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
  'analytics.read': ['OWNER', 'ADMIN', 'ANALYST'],
  'ads.link': ['OWNER', 'ADMIN'],
};

export function roleAllows(role: OrgRole | null | undefined, permission: BusinessPermission): boolean {
  return Boolean(role) && ROLE_PERMISSIONS[permission].includes(role as OrgRole);
}
