export type OrgRole = 'OWNER' | 'ADMIN' | 'RECRUITER' | 'HIRING_MANAGER' | 'PARTNER_MANAGER' | 'SALES_MANAGER' | 'BILLING_MANAGER' | 'ANALYST' | 'MEMBER';
export type OrgStatus = 'active' | 'suspended' | 'closed';
export type VerificationStatus = 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED';

export const ORG_ROLES: readonly OrgRole[] = ['OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER', 'PARTNER_MANAGER', 'SALES_MANAGER', 'BILLING_MANAGER', 'ANALYST', 'MEMBER'];
export const INVITABLE_ROLES: readonly OrgRole[] = ['ADMIN', 'RECRUITER', 'HIRING_MANAGER', 'PARTNER_MANAGER', 'SALES_MANAGER', 'BILLING_MANAGER', 'ANALYST', 'MEMBER'];

export const ORG_TYPES = [
  'COMPANY', 'STARTUP', 'RECRUITMENT_AGENCY', 'IMMIGRATION_AGENCY', 'TRAVEL_AGENCY', 'UNIVERSITY',
  'SCHOOL', 'TRAINING_CENTER', 'NGO', 'PUBLIC_INSTITUTION', 'OTHER',
] as const;
export type OrgType = typeof ORG_TYPES[number];

export const SIZE_BANDS = ['1-10', '11-50', '51-200', '201-1000', '1001+'] as const;

export interface OrganizationSummary {
  id: string;
  name: string;
  org_type: OrgType;
  country_code: string;
  status: OrgStatus;
  verification_status: VerificationStatus;
  role: OrgRole;
}

export interface BusinessBootstrap {
  access: {
    user_id: string;
    display_name: string | null;
    avatar_url: string | null;
    is_staff: boolean;
    is_business_admin: boolean;
    business_enabled: boolean;
    is_open: boolean;
    blocked: boolean;
    can_create_organization: boolean;
  };
  /** The HIMMIH account's own appearance and language (profiles.theme / preferred_language). */
  preferences?: {
    theme: 'dark' | 'light' | 'pink' | 'mono' | null;
    language: 'en' | 'pt' | 'es' | 'fr' | 'sw' | null;
    /** Settings › Acessibilidade on the account (20261107200000); read with parseAccountAccessibility. */
    accessibility?: unknown;
  } | null;
  flags: Record<string, unknown>;
  organizations: OrganizationSummary[];
  invitations: Array<{ id: string; organization_name: string; role: OrgRole; expires_at: string; invited_by: string | null }>;
}

export interface OrganizationDetail {
  id: string;
  name: string;
  legal_name: string;
  org_type: OrgType;
  industry: string | null;
  size_band: string | null;
  country_code: string;
  city: string | null;
  website_url: string | null;
  description: string | null;
  /** The pictures of its page on HIMMIH: /media/org-branding/<org>/… or null. */
  logo_url: string | null;
  cover_url: string | null;
  status: OrgStatus;
  verification_status: VerificationStatus;
  created_at: string;
  role: OrgRole;
  tax_id: { country_code: string; masked: string | null };
  member_count: number;
  page: { id: string; name: string | null } | null;
  latest_verification: { id: string; status: string; created_at: string; reviewed_at: string | null; review_note: string | null } | null;
}

export interface MemberRow {
  user_id: string;
  role: OrgRole;
  created_at: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
  is_self: boolean;
}

export interface InvitationRow {
  id: string;
  role: OrgRole;
  created_at: string;
  expires_at: string;
  full_name: string | null;
  username: string | null;
}

export interface AuditEntry {
  id: number;
  action: string;
  actor_kind: 'member' | 'staff' | 'system';
  target_type: string;
  target_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  actor_name: string | null;
}
