/**
 * UI mirror of public.ads_role_allows() (supabase/migrations/20260924120000_himmih_ads_core.sql).
 *
 * Used ONLY to decide which actions to show, so nobody is offered a button the database will
 * refuse. It grants nothing: every action is re-authorized server-side by ads_require().
 * src/ads/permissions.test.ts pins this table to the SQL matrix.
 */
export type AdsPermission =
  | 'account.manage' | 'members.manage' | 'campaigns.write' | 'creatives.write'
  | 'reports.read' | 'billing.read' | 'billing.write' | 'audit.read';

const MATRIX: Record<AdsPermission, readonly string[]> = {
  'account.manage': ['OWNER', 'ADMIN'],
  'members.manage': ['OWNER', 'ADMIN'],
  'campaigns.write': ['OWNER', 'ADMIN', 'CAMPAIGN_MANAGER'],
  'creatives.write': ['OWNER', 'ADMIN', 'CAMPAIGN_MANAGER', 'CREATIVE_MANAGER'],
  'reports.read': ['OWNER', 'ADMIN', 'CAMPAIGN_MANAGER', 'CREATIVE_MANAGER', 'ANALYST'],
  'billing.read': ['OWNER', 'ADMIN', 'BILLING_MANAGER'],
  'billing.write': ['OWNER', 'ADMIN', 'BILLING_MANAGER'],
  'audit.read': ['OWNER', 'ADMIN'],
};

export function roleAllows(role: string | null | undefined, permission: AdsPermission): boolean {
  return Boolean(role && MATRIX[permission].includes(role));
}

/** Suspended accounts may read but not change anything (mirrors ads_require). */
export function accountAllows(account: { role: string; verification_level: string } | null | undefined, permission: AdsPermission): boolean {
  if (!account) return false;
  const writes = !['reports.read', 'billing.read', 'audit.read'].includes(permission);
  if (writes && account.verification_level === 'SUSPENDED') return false;
  return roleAllows(account.role, permission);
}
