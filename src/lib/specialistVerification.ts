import { supabase } from './supabase';
import { platformUrl } from './platform';

/**
 * Specialist verification — the process HIMMIH Business uses for organizations, for specialists
 * (supabase/migrations/20261006140000_specialist_verification.sql).
 *
 * The owner of an approved page asks for it with their legal name, country and tax ID, and — as
 * the policies require — their professional registration number, website and location. HIMMIH
 * staff (administrators, and workers holding the 'verifications' permission) review the request
 * in the admin's "Verificações" tab, and only an approval gives the page its badge
 * (business_profiles.is_verified). Every read and write goes through the database functions:
 * the tables are closed to clients, and the tax ID reaches the owner only masked.
 */

/** The page's verification — the four states of an organization's in HIMMIH Business. */
export type VerificationStatus = 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
/** One request's own state. A withdrawn verification is a REVOKED request. */
export type VerificationRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVOKED';

export interface VerificationPolicies {
  require_registration: boolean;
  require_website: boolean;
  require_location: boolean;
}

export const VERIFICATION_POLICY_KEYS = {
  require_registration: 'specialist_verification_require_registration',
  require_website: 'specialist_verification_require_website',
  require_location: 'specialist_verification_require_location',
} as const satisfies Record<keyof VerificationPolicies, string>;

export interface OwnerVerificationRequest {
  id: string;
  status: VerificationRequestStatus;
  legal_name: string;
  country_code: string;
  /** "•••• 6789" — the owner never receives the number back. */
  tax_id_masked: string | null;
  registration_number: string | null;
  website_url: string | null;
  created_at: string;
  reviewed_at: string | null;
  review_note: string | null;
  revoked_at: string | null;
  revoke_reason: string | null;
}

export interface OwnerVerificationState {
  business_id: string;
  status: VerificationStatus;
  /** The page's moderation state: only an approved ('active') page may ask. */
  page_status: string;
  policies: VerificationPolicies;
  latest: OwnerVerificationRequest | null;
}

/** A fix from the device, taken when the person pressed the button. */
export interface DeviceLocation {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  /** ISO time of the fix: the database refuses one older than 15 minutes. */
  at: string;
}

export interface VerificationRequestInput {
  businessId: string;
  legalName: string;
  countryCode: string;
  taxId: string;
  registrationNumber?: string;
  websiteUrl?: string;
  location?: DeviceLocation | null;
  idDocumentKey: string;
  selfieKey: string;
  professionKey: string;
}

export async function fetchVerificationState(businessId: string): Promise<OwnerVerificationState> {
  const { data, error } = await supabase.rpc('specialist_verification_state', { p_business_id: businessId });
  if (error) throw error;
  return data as unknown as OwnerVerificationState;
}

export async function requestVerification(input: VerificationRequestInput): Promise<string> {
  const registration = input.registrationNumber?.trim();
  const website = input.websiteUrl?.trim();
  const { data, error } = await supabase.rpc('specialist_request_verification', {
    p_business_id: input.businessId,
    p_legal_name: input.legalName.trim(),
    p_country_code: input.countryCode,
    p_tax_id: input.taxId,
    ...(registration ? { p_registration_number: registration } : {}),
    ...(website ? { p_website_url: website } : {}),
    ...(input.location ? {
      p_latitude: input.location.latitude,
      p_longitude: input.location.longitude,
      ...(input.location.accuracy !== null ? { p_accuracy_m: input.location.accuracy } : {}),
      p_located_at: input.location.at,
    } : {}),
    p_id_document_key: input.idDocumentKey,
    p_selfie_key: input.selfieKey,
    p_profession_key: input.professionKey,
  });
  if (error) throw error;
  return (data as { id: string }).id;
}

// ── Staff ────────────────────────────────────────────────────────────────────────────────────

export interface StaffQueueItem {
  id: string;
  business_id: string;
  business_name: string | null;
  logo_url: string | null;
  legal_name: string;
  country_code: string;
  created_at: string;
  submitted_by: string | null;
}

export interface StaffDecidedItem {
  id: string;
  business_id: string;
  business_name: string | null;
  logo_url: string | null;
  status: VerificationRequestStatus;
  country_code: string;
  decided_at: string | null;
}

export interface StaffQueue {
  pending: StaffQueueItem[];
  decided: StaffDecidedItem[];
  policies: VerificationPolicies;
  /** Administrators change the policies; 'verifications' workers see them. */
  can_change_policies: boolean;
}

interface Person { id: string; full_name: string | null; username: string | null; avatar_url: string | null }

export interface StaffVerificationDetail {
  verification: {
    id: string;
    status: VerificationRequestStatus;
    legal_name: string;
    country_code: string;
    tax_id: string;
    registration_number: string | null;
    website_url: string | null;
    created_at: string;
    reviewed_at: string | null;
    review_note: string | null;
    revoked_at: string | null;
    revoke_reason: string | null;
    submitted_by: Person | null;
    reviewed_by: string | null;
    revoked_by: string | null;
    id_document_key: string | null;
    selfie_key: string | null;
    profession_key: string | null;
  };
  page: {
    id: string;
    name: string | null;
    logo_url: string | null;
    public_id: string | null;
    categories: string[];
    address: string | null;
    bio: string | null;
    email: string | null;
    phone: string | null;
    status: string;
    is_verified: boolean;
    verification_status: VerificationStatus;
    created_at: string | null;
    updated_at: string | null;
  };
  owner: (Person & {
    email: string | null;
    account_created_at: string | null;
    country: string | null;
    city: string | null;
    blocked: boolean;
    pages_created: number;
  }) | null;
  location: {
    latitude: number;
    longitude: number;
    accuracy_m: number | null;
    located_at: string;
    recorded_at: string;
  } | null;
  history: Array<{
    id: string;
    status: VerificationRequestStatus;
    created_at: string;
    reviewed_at: string | null;
    review_note: string | null;
    revoked_at: string | null;
    revoke_reason: string | null;
  }>;
}

export async function fetchStaffQueue(): Promise<StaffQueue> {
  const { data, error } = await supabase.rpc('specialist_admin_verification_queue');
  if (error) throw error;
  return data as unknown as StaffQueue;
}

export async function signSpecialistDoc(key: string): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('auth_required');
  const res = await fetch(platformUrl('/api/specialist-docs/sign'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ key }),
  });
  const payload = await res.json().catch(() => ({})) as { url?: string };
  if (!res.ok || typeof payload.url !== 'string') throw new Error('sign_failed');
  return payload.url;
}

export async function fetchStaffDetail(verificationId: string): Promise<StaffVerificationDetail> {
  const { data, error } = await supabase.rpc('specialist_admin_verification_detail', { p_verification_id: verificationId });
  if (error) throw error;
  return data as unknown as StaffVerificationDetail;
}

export async function reviewVerification(verificationId: string, approve: boolean, note: string): Promise<void> {
  const trimmed = note.trim();
  const { error } = await supabase.rpc('specialist_admin_review_verification', {
    p_verification_id: verificationId,
    p_approve: approve,
    ...(trimmed ? { p_note: trimmed } : {}),
  });
  if (error) throw error;
}

export async function revokeVerification(verificationId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('specialist_admin_revoke_verification', {
    p_verification_id: verificationId,
    p_reason: reason.trim(),
  });
  if (error) throw error;
}

export async function setVerificationPolicy(key: keyof VerificationPolicies, value: boolean): Promise<VerificationPolicies> {
  const { data, error } = await supabase.rpc('specialist_admin_set_verification_policy', {
    p_key: VERIFICATION_POLICY_KEYS[key],
    p_value: value,
  });
  if (error) throw error;
  return data as unknown as VerificationPolicies;
}

// ── Refusals ─────────────────────────────────────────────────────────────────────────────────

/** Translation key for each refusal the database can give (its `hint`). */
export const VERIFICATION_REFUSAL_KEYS: Readonly<Record<string, string>> = {
  not_found: 'verifyErrNotFound',
  auth_required: 'verifyErrNotFound',
  account_blocked: 'verifyErrAccountBlocked',
  page_not_active: 'verifyErrPageNotActive',
  already_verified: 'verifyErrAlreadyVerified',
  already_pending: 'verifyErrAlreadyPending',
  legal_name_invalid: 'verifyErrLegalName',
  country_invalid: 'verifyErrCountry',
  tax_id_invalid: 'verifyErrTaxId',
  tax_id_taken: 'verifyErrTaxIdTaken',
  registration_too_long: 'verifyErrRegistrationTooLong',
  registration_required: 'verifyErrRegistrationRequired',
  website_invalid: 'verifyErrWebsite',
  website_required: 'verifyErrWebsiteRequired',
  location_invalid: 'verifyErrLocation',
  location_stale: 'verifyErrLocationStale',
  location_required: 'verifyErrLocationRequired',
  docs_required: 'verifyErrDocsRequired',
  decision_required: 'verifyErrGeneric',
  note_required: 'verifyErrNoteRequired',
  note_too_long: 'verifyErrNoteTooLong',
  reason_required: 'verifyErrReasonRequired',
  policy_invalid: 'verifyErrGeneric',
};

/**
 * The message for a failed verification call: the database's own refusal (its stable `hint`),
 * or the general one. Two requests at the same moment are settled by unique indexes, which the
 * request function already answers with the same hints.
 */
export function verificationErrorKey(error: unknown): string {
  if (error && typeof error === 'object') {
    const { hint } = error as { hint?: unknown };
    if (typeof hint === 'string' && VERIFICATION_REFUSAL_KEYS[hint]) return VERIFICATION_REFUSAL_KEYS[hint];
  }
  return 'verifyErrGeneric';
}

/** The https:// check the database applies (business_website_valid), so the form can say it first. */
export const VERIFICATION_WEBSITE_RE =
  /^https:\/\/[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+(:[0-9]{1,5})?([/?#]\S*)?$/;
