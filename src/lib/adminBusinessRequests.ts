import { supabase } from './supabase';

/**
 * The staff console's "HIMMIH Business" section, beyond the bank-transfer queue (AdminProductTransfers, through the
 * Worker): the organization verifications, partners and offers of HIMMIH Business, and the campaigns, advertiser
 * verifications, reported ads and deposit confirmations of HIMMIH Ads — read and decided through the products' own staff
 * functions. Who may call each one is decided by the database alone: the administrator through the products' staff
 * checks, a worker through the 'himmih_business' permission (20261107210000_console_business_requests.sql, which lets
 * exactly these functions accept it, keeps campaigns needing a senior reviewer and ENTERPRISE verifications with an Ads
 * administrator, and refuses a worker's decision on an organization or ad account they belong to, or on their own request).
 *
 * Every refusal comes back as a reason the screen can say (HB_REFUSAL_KEYS); none is swallowed.
 */

interface DbError { code?: string; message?: string }

/**
 * Most of these functions are not in the generated database types (src/lib/database.types.ts is generated, never edited
 * by hand), so the client is seen here through the one method this module uses. Every call still names its function as a
 * literal, so scripts/direct-db-audit.mjs counts each one.
 */
type SectionRpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError | null }>;
const db = supabase as unknown as { rpc: SectionRpc };

// ── Shapes, as the functions return them ───────────────────────────────────────────────────────────────────────────

export interface BizVerification {
  id: string; organization_id: string; organization_name: string; org_type: string; legal_name: string;
  registration_number: string | null; website_url: string | null; country_code: string; tax_id: string | null;
  created_at: string; submitted_by: string | null;
}
export interface BizVerificationDetail {
  creator: { email: string | null; account_created_at: string | null; full_name: string | null; country: string | null;
             city: string | null; blocked: boolean; organizations_created: number } | null;
  location: { network_country: string | null; network_city: string | null; recorded_at: string | null } | null;
  organization: { members_count: number; city: string | null; industry: string | null; description: string | null };
  history: Array<{ id: string; status: string; created_at: string; review_note: string | null }>;
}
export interface BizPartner {
  organization_id: string; organization: string; verification_status: string; partner_type: string;
  offering_name: string | null; category: string | null; country_codes: string[] | null; website_url: string | null;
  commercial_model: string | null; submitted_at: string | null;
}
export interface BizOffer {
  id: string; organization_id: string; organization: string; name: string; category: string | null;
  description: string | null; price_cents: number | null; currency: string | null; discount_text: string | null;
  country_codes: string[] | null; destination_url: string | null; expires_at: string | null; submitted_at: string | null;
}
export interface BusinessReviews {
  verifications: BizVerification[];
  partners: BizPartner[];
  offers: BizOffer[];
}

export interface AdsAccountRef { id: string; name: string; advertiser_type?: string; verification_level: string; tier?: string; high_risk?: boolean }
export interface AdsCreativeRef {
  id: string; headline: string | null; primary_text: string | null; cta: string | null;
  destination_url: string | null; destination_host: string | null; format: string | null;
}
export interface AdsCampaignCase {
  case_id: string; requires_senior: boolean; opened_at: string;
  campaign: { id: string; name: string; objective: string | null; budget_type: string | null; budget_cents: number | null; start_at: string | null; end_at: string | null };
  account: AdsAccountRef;
  creatives: AdsCreativeRef[];
}
export interface AdsVerification {
  id: string; requested_level: string; legal_name: string | null; registration_number: string | null;
  website_url: string | null; country_code: string | null; created_at: string; account: AdsAccountRef;
}
export interface AdsReport {
  unit_id: string; reports: number; reasons: string[] | null; details: string[] | null; first_at: string;
  campaign: { id: string; name: string; status: string }; account: AdsAccountRef; creative: AdsCreativeRef;
}
export interface AdsReviews {
  campaigns: AdsCampaignCase[];
  verifications: AdsVerification[];
  reports: AdsReport[];
}

// ── Refusals ───────────────────────────────────────────────────────────────────────────────────────────────────────

export type HbRefusal =
  | 'not_allowed' | 'own_request' | 'senior_only' | 'not_found' | 'already_decided' | 'reason_required' | 'too_long'
  | 'amount_mismatch' | 'claim_required' | 'claim_used' | 'advertiser_restricted' | 'needs_verified_advertiser'
  | 'invalid' | 'failed';

/** The dictionary key of each refusal; every key exists in every locale (adminBusinessRequests.test.ts). */
export const HB_REFUSAL_KEYS: Record<HbRefusal, string> = {
  not_allowed: 'hbErrNotAllowed',
  own_request: 'hbErrOwnRequest',
  senior_only: 'hbErrSeniorOnly',
  not_found: 'hbErrNotFound',
  already_decided: 'hbErrAlreadyDecided',
  reason_required: 'hbErrReasonRequired',
  too_long: 'hbErrTooLong',
  amount_mismatch: 'hbErrAmountMismatch',
  claim_required: 'hbErrClaimRequired',
  claim_used: 'hbErrClaimUsed',
  advertiser_restricted: 'hbErrAdvertiserRestricted',
  needs_verified_advertiser: 'hbErrNeedsVerifiedAdvertiser',
  invalid: 'hbErrInvalid',
  failed: 'hbErrFailed',
};

export type HbResult = { ok: true } | { ok: false; refusal: HbRefusal };

/**
 * A database refusal, read from its SQLSTATE and, where one code covers several rules, from the function's own message.
 * HIMMIH Business answers "not found" (P0002) to someone who may not see a request, so not_found also covers a missing
 * permission there; the screen says both.
 */
export function refusalOf(error: DbError | null | undefined): HbRefusal {
  const code = error?.code ?? '';
  const message = (error?.message ?? '').toLowerCase();
  if (code === '42501') {
    if (/belong to/.test(message)) return 'own_request';
    if (/senior reviewer|enterprise verification needs/.test(message)) return 'senior_only';
    return 'not_allowed';
  }
  if (code === 'P0002') return 'not_found';
  if (code === '22023') {
    if (/already handled|not waiting for review/.test(message)) return 'already_decided';
    if (/say why|explain|give a reason/.test(message)) return 'reason_required';
    if (/too long|characters or fewer/.test(message)) return 'too_long';
    if (/received amount does not match/.test(message)) return 'amount_mismatch';
    if (/already paid for something else/.test(message)) return 'claim_used';
    if (/verified bank claim is required/.test(message)) return 'claim_required';
    if (/restricted or suspended/.test(message)) return 'advertiser_restricted';
    if (/high-risk|business-verified/.test(message)) return 'needs_verified_advertiser';
    return 'invalid';
  }
  return 'failed';
}

/** A read that failed, carrying the refusal so the section can say it. */
export class HbReadError extends Error {
  readonly refusal: HbRefusal;
  constructor(refusal: HbRefusal) {
    super(`himmih business section: ${refusal}`);
    this.name = 'HbReadError';
    this.refusal = refusal;
  }
}

/** The refusal a failed read carries, or 'failed' for anything else (a network error). */
export function readRefusal(error: unknown): HbRefusal {
  return error instanceof HbReadError ? error.refusal : 'failed';
}

function settle(error: DbError | null): HbResult {
  return error ? { ok: false, refusal: refusalOf(error) } : { ok: true };
}

function list<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function field(value: unknown, key: string): unknown {
  return value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined;
}

function failed(error: DbError | null): never {
  throw new HbReadError(refusalOf(error));
}

/** A note as the functions take it: trimmed, and null when empty. */
function note(text: string | null | undefined): string | null {
  const trimmed = (text ?? '').trim();
  return trimmed ? trimmed : null;
}

// ── Reads ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** HIMMIH Business: the organization verifications, partners and offers waiting for a decision. */
export async function fetchBusinessReviews(): Promise<BusinessReviews> {
  const [queue, partners] = await Promise.all([
    db.rpc('business_admin_queue'),
    db.rpc('business_admin_partner_queue'),
  ]);
  if (queue.error) failed(queue.error);
  if (partners.error) failed(partners.error);
  return {
    verifications: list<BizVerification>(field(queue.data, 'verifications')),
    partners: list<BizPartner>(field(partners.data, 'partners')),
    offers: list<BizOffer>(field(partners.data, 'offers')),
  };
}

/** One organization verification in full: who created the organization, from where, its members and history (the read is recorded). */
export async function fetchVerificationDetail(verificationId: string): Promise<BizVerificationDetail> {
  const { data, error } = await db.rpc('business_admin_verification_detail', { p_verification_id: verificationId });
  if (error) failed(error);
  const organization = (field(data, 'organization') ?? {}) as Record<string, unknown>;
  return {
    creator: (field(data, 'creator') ?? null) as BizVerificationDetail['creator'],
    location: (field(data, 'location') ?? null) as BizVerificationDetail['location'],
    organization: {
      members_count: Number(organization.members_count ?? 0),
      city: (organization.city as string | null) ?? null,
      industry: (organization.industry as string | null) ?? null,
      description: (organization.description as string | null) ?? null,
    },
    history: list<BizVerificationDetail['history'][number]>(field(data, 'history')),
  };
}

/** HIMMIH Ads: the campaigns to review, the advertiser verifications and the reported ads. */
export async function fetchAdsReviews(): Promise<AdsReviews> {
  const { data, error } = await db.rpc('ads_admin_queue');
  if (error) failed(error);
  return {
    campaigns: list<AdsCampaignCase>(field(data, 'campaigns')),
    verifications: list<AdsVerification>(field(data, 'verifications')),
    reports: list<AdsReport>(field(data, 'ad_reports')),
  };
}

// ── Business decisions ─────────────────────────────────────────────────────────────────────────────────────────────

export async function reviewOrganizationVerification(verificationId: string, approve: boolean, reason?: string): Promise<HbResult> {
  const { error } = await db.rpc('business_admin_review_verification', { p_verification_id: verificationId, p_approve: approve, p_note: note(reason) });
  return settle(error);
}

export async function reviewPartner(organizationId: string, decision: 'APPROVED' | 'REJECTED', reason?: string): Promise<HbResult> {
  const { error } = await db.rpc('business_admin_review_partner', { p_org_id: organizationId, p_decision: decision, p_note: note(reason) });
  return settle(error);
}

export async function reviewOffer(offerId: string, decision: 'APPROVED' | 'REJECTED', reason?: string): Promise<HbResult> {
  const { error } = await db.rpc('business_admin_review_offer', { p_offer_id: offerId, p_decision: decision, p_note: note(reason) });
  return settle(error);
}

// ── Ads decisions ──────────────────────────────────────────────────────────────────────────────────────────────────

export interface ConfirmDepositInput {
  depositId: string;
  /** One per request, kept across retries, so a lost answer replays the confirmation instead of adding funds twice. */
  idempotencyKey: string;
  receivedCents: number;
  receivedCurrency: string;
  payerReference: string;
  paymentClaimId?: string;
  note?: string;
}

/** Adds the amount VERIFIED arriving to the advertiser's balance (a ledger entry); the database checks it against the request. */
export async function confirmAdsDeposit(input: ConfirmDepositInput): Promise<HbResult> {
  const { error } = await db.rpc('ads_admin_confirm_manual_deposit', {
    p_deposit_id: input.depositId,
    p_idempotency_key: input.idempotencyKey,
    p_received_cents: input.receivedCents,
    p_received_currency: input.receivedCurrency.trim().toUpperCase(),
    p_payer_reference: input.payerReference.trim(),
    p_payment_claim_id: note(input.paymentClaimId),
    p_note: note(input.note),
  });
  return settle(error);
}

export async function reviewAdsCampaign(campaignId: string, decision: 'APPROVED' | 'LIMITED' | 'REJECTED', reason?: string): Promise<HbResult> {
  const { error } = await db.rpc('ads_admin_review_campaign', { p_campaign_id: campaignId, p_decision: decision, p_note: note(reason) });
  return settle(error);
}

export async function reviewAdsVerification(verificationId: string, approve: boolean, reason?: string): Promise<HbResult> {
  const { error } = await db.rpc('ads_admin_review_verification', { p_verification_id: verificationId, p_approve: approve, p_note: note(reason) });
  return settle(error);
}

export async function resolveAdsReport(unitId: string, action: 'DISMISS' | 'REMOVE_AD', reason?: string): Promise<HbResult> {
  const { error } = await db.rpc('ads_admin_resolve_report', { p_unit_id: unitId, p_action: action, p_note: note(reason) });
  return settle(error);
}

// ── Helpers the screen shares with the tests ───────────────────────────────────────────────────────────────────────

/** "12.50" / "12,50" → 1250 cents; null when it does not read as a positive amount with at most two decimals. */
export function parseAmountToCents(text: string): number | null {
  const normalized = text.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const [whole, fraction = ''] = normalized.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

/** An amount in cents as the field shows it before the reviewer edits it: 5000 → "50.00". */
export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

/** An amount in cents in its currency, in the reader's language. */
export function formatAmount(cents: number, currency: string, locale?: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: currency.toUpperCase() }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }
}

/** The idempotency key ads_admin_confirm_manual_deposit requires: 16–64 of [A-Za-z0-9_-]. */
export function newIdempotencyKey(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
