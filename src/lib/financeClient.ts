import { supabase } from './supabase';
import { platformUrl } from './platform';
import { postgrestSearchTerm } from './textSecurity';

// Client for the HIMMIH financial subsystem: pricing, the immutable ledger,
// bank accounts, payment claims, employee shifts and the reporting/dashboard
// RPCs. Every write goes through a SECURITY DEFINER RPC that re-checks
// authorization and (for sensitive actions) a security code server-side —
// this file only shapes requests/responses, it never decides who is allowed
// to do what. See supabase/migrations/20260813*.sql for the server side.

export interface FinancialCategory {
  id: string;
  code: string;
  name_pt: string;
  name_en: string;
  description: string | null;
  entity_type: string | null;
  is_recurring: boolean;
  is_active: boolean;
  sort_order: number;
}

export interface PricingPlan {
  id: string;
  category_id: string;
  name: string;
  amount: number;
  currency: string;
  billing_interval: 'one_time' | 'monthly' | 'quarterly' | 'semiannual' | 'annual';
  grace_days: number;
  effective_from: string;
  is_active: boolean;
  version: number;
}

export interface Currency {
  code: string;
  name: string;
  symbol: string | null;
  minor_units: number;
  is_active: boolean;
  sort_order: number;
}

export interface CryptoAsset {
  id: string;
  symbol: string;
  name: string;
  is_active: boolean;
  sort_order: number;
}

export interface CryptoNetwork {
  id: string;
  asset_id: string;
  name: string;
  chain_kind: 'evm' | 'solana' | 'sui' | 'tron';
  address: string;
  /** Key of a picture shipped in the app. Never a URL. */
  qr_asset: string | null;
  is_active: boolean;
  sort_order: number;
}

export interface BankAccount {
  id: string;
  bank_name: string;
  account_number: string;
  account_holder: string;
  instructions: string | null;
  currency: string;
  country: string | null;
  is_active: boolean;
  sort_order: number;
}

export interface PaymentClaim {
  id: string;
  user_id: string;
  bank_account_id: string | null;
  category_id: string | null;
  amount_claimed: number;
  currency: string;
  note: string | null;
  status: 'claimed' | 'verified' | 'rejected' | 'refunded';
  charge_transaction_id: string | null;
  payment_transaction_id: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
  /** The reference the member paid with (one of their open HP-/HK-/HT- ones), when they gave one. */
  reference?: string | null;
}

export interface EmployeeShift {
  id: string;
  employee_id: string;
  opened_at: string;
  closed_at: string | null;
  status: 'open' | 'closed';
  summary: { opened_at: string; closed_at: string; total_approvals: number; revenue_generated_usd: number; by_category: Record<string, number> } | null;
}

export interface RevenueSummary {
  charge_count: number;
  gross_usd: number;
  confirmed_usd: number;
  pending_usd: number;
  reversed_usd: number;
}

export interface CategoryBreakdownRow {
  category_code: string;
  category_name_pt: string;
  category_name_en: string;
  charge_count: number;
  gross_usd: number;
  confirmed_usd: number;
  pending_usd: number;
}

export interface RevenueTimeseriesPoint {
  bucket: string;
  gross_usd: number;
  confirmed_usd: number;
  charge_count: number;
}

export type FinanceRangeKey = 'today' | 'week' | 'month' | 'all';

/** Maps the financial dashboard period tabs to RPC date bounds (week starts Monday). */
export function financeRangeToDates(range: FinanceRangeKey): { from?: Date; to?: Date } {
  const now = new Date();
  if (range === 'today') return { from: new Date(now.getFullYear(), now.getMonth(), now.getDate()) };
  if (range === 'week') {
    const d = new Date(now);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    d.setHours(0, 0, 0, 0);
    return { from: d };
  }
  if (range === 'month') return { from: new Date(now.getFullYear(), now.getMonth(), 1) };
  return {};
}

export interface AdsRevenueSummary {
  spend_count: number;
  spend_usd: number;
  daily_usd: number;
  weekly_usd: number;
  monthly_usd: number;
  total_usd: number;
  account_count: number;
  campaign_count: number;
}

export interface AdsRevenueTimeseriesPoint {
  bucket: string;
  spend_usd: number;
  spend_count: number;
}

export interface RevenueByCurrencyRow {
  currency: string;
  gross_original: number;
  gross_usd: number;
  charge_count: number;
}

export interface RevenueByEmployeeRow {
  employee_id: string;
  full_name: string;
  avatar_url: string | null;
  approvals_count: number;
  revenue_usd: number;
}

export interface EmployeeRosterRow {
  employee_id: string;
  full_name: string;
  avatar_url: string | null;
  financial_role: 'employee' | 'finance_admin' | 'ceo';
  shift_status: 'open' | 'closed';
  shift_opened_at: string | null;
  shift_closed_at: string | null;
  today_approvals: number;
  today_revenue_usd: number;
  week_approvals: number;
  week_revenue_usd: number;
  month_approvals: number;
  month_revenue_usd: number;
}

export interface PendingModuleRow {
  module: 'accommodations' | 'businesses' | 'services' | 'menus' | 'posts';
  pending_count: number;
}

export interface SecureActionResult {
  ok: boolean;
  reason?: 'locked' | 'no_code' | 'invalid_code' | 'invalid_current_code' | 'not_found' | 'not_found_or_inactive' | 'no_open_period' | 'no_billing_cycle' | string;
  failures?: number;
  [key: string]: unknown;
}

function unwrap<T>(data: T | null, error: { message: string } | null): T {
  if (error) throw new Error(error.message);
  return data as T;
}

export interface UserSearchResult {
  id: string;
  full_name: string | null;
  email: string | null;
  avatar_url: string | null;
}

/** Name/email search for user-picker UIs (e.g. assigning a financial role). RLS
 * already allows any authenticated user to SELECT profiles (profiles_select_public). */
export async function searchUsers(query: string, limit = 8): Promise<UserSearchResult[]> {
  const q = postgrestSearchTerm(query);
  if (!q) return [];
  const { data, error } = await supabase
    .from('profiles_private')
    .select('id, full_name, email, avatar_url')
    .or(`full_name.ilike.%${q}%,email.ilike.%${q}%`)
    .limit(limit);
  return unwrap(data as UserSearchResult[] | null, error) ?? [];
}

// --- My role -----------------------------------------------------------------------------

export async function getMyFinancialAccess(): Promise<{ canView: boolean; canManage: boolean; isCeo: boolean; canModerate: boolean }> {
  const [view, manage, ceo, moderate] = await Promise.all([
    supabase.rpc('fin_can_view'),
    supabase.rpc('fin_can_manage'),
    supabase.rpc('fin_is_ceo'),
    supabase.rpc('fin_can_moderate'),
  ]);
  return {
    canView: Boolean(view.data),
    canManage: Boolean(manage.data),
    isCeo: Boolean(ceo.data),
    canModerate: Boolean(moderate.data),
  };
}

// --- Reference data ------------------------------------------------------------------------

export async function getCurrencies(): Promise<Currency[]> {
  const { data, error } = await supabase.from('financial_currencies').select('*').order('sort_order');
  return unwrap(data as Currency[] | null, error) ?? [];
}

export async function getCategories(): Promise<FinancialCategory[]> {
  const { data, error } = await supabase.from('financial_categories').select('*').order('sort_order');
  return unwrap(data as FinancialCategory[] | null, error) ?? [];
}

export async function getActivePricingPlans(): Promise<PricingPlan[]> {
  const { data, error } = await supabase.from('financial_pricing_plans').select('*').eq('is_active', true);
  return unwrap(data as PricingPlan[] | null, error) ?? [];
}

/** The current price for a category/interval, for pre-submission "this costs X" notices. Null if unpriced. */
export async function getPriceFor(categoryCode: string, billingInterval: PricingPlan['billing_interval'] = 'one_time'): Promise<PricingPlan | null> {
  const categories = await getCategories();
  const category = categories.find((c) => c.code === categoryCode);
  if (!category) return null;
  const { data, error } = await supabase
    .from('financial_pricing_plans')
    .select('*')
    .eq('category_id', category.id)
    .eq('billing_interval', billingInterval)
    .eq('is_active', true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as PricingPlan) ?? null;
}

// --- Pricing management (finance_admin+, security code) ------------------------------------

export async function setPricingPlan(params: {
  categoryCode: string; name: string; amount: number; currency: string;
  billingInterval: PricingPlan['billing_interval']; graceDays: number; securityCode: string;
}): Promise<SecureActionResult> {
  const { data, error } = await supabase.rpc('fin_set_pricing_plan', {
    p_category_code: params.categoryCode, p_name: params.name, p_amount: params.amount,
    p_currency: params.currency, p_billing_interval: params.billingInterval,
    p_grace_days: params.graceDays, p_security_code: params.securityCode,
  });
  return unwrap(data as SecureActionResult | null, error);
}

export async function deactivatePricingPlan(planId: string, securityCode: string): Promise<SecureActionResult> {
  const { data, error } = await supabase.rpc('fin_deactivate_pricing_plan', { p_plan_id: planId, p_security_code: securityCode });
  return unwrap(data as SecureActionResult | null, error);
}

export async function setExchangeRate(currency: string, rate: number): Promise<SecureActionResult> {
  const { data, error } = await supabase.rpc('fin_set_exchange_rate', { p_currency: currency, p_rate: rate, p_source: 'manual' });
  return unwrap(data as SecureActionResult | null, error);
}

export async function upsertCategory(params: {
  code: string; namePt: string; nameEn: string; entityType?: string | null; isRecurring?: boolean; description?: string | null;
}): Promise<SecureActionResult> {
  const { data, error } = await supabase.rpc('fin_upsert_category', {
    p_code: params.code, p_name_pt: params.namePt, p_name_en: params.nameEn,
    p_entity_type: params.entityType ?? null, p_is_recurring: params.isRecurring ?? false, p_description: params.description ?? null,
  });
  return unwrap(data as SecureActionResult | null, error);
}

export async function setCategoryActive(categoryId: string, active: boolean): Promise<SecureActionResult> {
  const { data, error } = await supabase.rpc('fin_set_category_active', { p_category_id: categoryId, p_active: active });
  return unwrap(data as SecureActionResult | null, error);
}

// --- Security codes (reused platform_security_codes system) --------------------------------

export async function hasSecurityCode(key: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('admin_has_security_code', { p_key: key });
  return unwrap(data as boolean | null, error) ?? false;
}

export async function setSecurityCode(key: string, newCode: string, currentCode?: string): Promise<SecureActionResult> {
  const { data, error } = await supabase.rpc('admin_set_security_code', { p_key: key, p_new_code: newCode, p_current_code: currentCode ?? null });
  return unwrap(data as SecureActionResult | null, error);
}

// --- Bank accounts (finance_admin+, security code) ------------------------------------------

export async function getBankAccounts(): Promise<BankAccount[]> {
  const { data, error } = await supabase.from('bank_accounts').select('*').order('sort_order');
  return unwrap(data as BankAccount[] | null, error) ?? [];
}

export async function upsertBankAccount(params: {
  id?: string | null; bankName: string; accountNumber: string; accountHolder: string;
  currency: string; country?: string | null; instructions?: string | null; securityCode: string;
}): Promise<SecureActionResult> {
  const { data, error } = await supabase.rpc('fin_upsert_bank_account', {
    p_id: params.id ?? null, p_bank_name: params.bankName, p_account_number: params.accountNumber,
    p_account_holder: params.accountHolder, p_currency: params.currency, p_country: params.country ?? null,
    p_instructions: params.instructions ?? null, p_security_code: params.securityCode,
  });
  return unwrap(data as SecureActionResult | null, error);
}

export async function setBankAccountActive(id: string, active: boolean, securityCode: string): Promise<SecureActionResult> {
  const { data, error } = await supabase.rpc('fin_set_bank_account_active', { p_id: id, p_active: active, p_security_code: securityCode });
  return unwrap(data as SecureActionResult | null, error);
}

/**
 * Listed through RPCs named without "crypto" in the path. Android Chrome / ad-blockers
 * often block `/rest/v1/crypto_*`; `/rest/v1/rpc/fin_list_pay_*` still loads.
 */
export async function listCryptoAssets(): Promise<CryptoAsset[]> {
  const { data, error } = await supabase.rpc('fin_list_pay_assets');
  return unwrap(data as CryptoAsset[] | null, error) ?? [];
}

export async function listCryptoNetworks(): Promise<CryptoNetwork[]> {
  const { data, error } = await supabase.rpc('fin_list_pay_networks');
  return unwrap(data as CryptoNetwork[] | null, error) ?? [];
}

export async function upsertCryptoAsset(params: {
  id?: string | null; symbol: string; name: string; securityCode: string;
}): Promise<SecureActionResult> {
  const { data, error } = await supabase.rpc('fin_upsert_crypto_asset', {
    p_id: params.id ?? null, p_symbol: params.symbol, p_name: params.name, p_security_code: params.securityCode,
  });
  return unwrap(data as SecureActionResult | null, error);
}

export async function setCryptoAssetActive(id: string, active: boolean, securityCode: string): Promise<SecureActionResult> {
  const { data, error } = await supabase.rpc('fin_set_crypto_asset_active', {
    p_id: id, p_active: active, p_security_code: securityCode,
  });
  return unwrap(data as SecureActionResult | null, error);
}

export async function upsertCryptoNetwork(params: {
  id?: string | null; assetId: string; name: string; chainKind: string; address: string;
  qrAsset: string | null; securityCode: string;
}): Promise<SecureActionResult> {
  const { data, error } = await supabase.rpc('fin_upsert_crypto_network', {
    p_id: params.id ?? null, p_asset_id: params.assetId, p_name: params.name, p_chain_kind: params.chainKind,
    p_address: params.address, p_qr_asset: params.qrAsset, p_security_code: params.securityCode,
  });
  return unwrap(data as SecureActionResult | null, error);
}

export async function setCryptoNetworkActive(id: string, active: boolean, securityCode: string): Promise<SecureActionResult> {
  const { data, error } = await supabase.rpc('fin_set_crypto_network_active', {
    p_id: id, p_active: active, p_security_code: securityCode,
  });
  return unwrap(data as SecureActionResult | null, error);
}

export async function reorderBankAccounts(orderedIds: string[]): Promise<SecureActionResult> {
  const { data, error } = await supabase.rpc('fin_reorder_bank_accounts', { p_ordered_ids: orderedIds });
  return unwrap(data as SecureActionResult | null, error);
}

// --- Payment assistance / chat "Pay" flow ---------------------------------------------------

export async function getPaymentAssistance(userId: string): Promise<boolean> {
  const { data, error } = await supabase.from('payment_assistance_sessions').select('active').eq('user_id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean((data as { active: boolean } | null)?.active);
}

export async function setPaymentAssistance(userId: string, active: boolean): Promise<SecureActionResult> {
  const { data, error } = await supabase.rpc('fin_set_payment_assistance', { p_user_id: userId, p_active: active });
  return unwrap(data as SecureActionResult | null, error);
}

export async function logPaymentInstructionsShown(bankAccountId: string): Promise<void> {
  const { error } = await supabase.rpc('fin_log_payment_instructions_shown', { p_bank_account_id: bankAccountId });
  if (error) throw new Error(error.message);
}

/**
 * A reference the member writes on a bank transfer (fin_my_payment_references, 20261106170000): their
 * waiting plan (HP-), their waiting credit pack (HK-) or, while "Pagar" is on, the payment HIMMIH asked
 * for in the conversation (HT-). `amount` is in the currency's major unit.
 */
export interface PaymentReference {
  reference: string;
  kind: 'plan' | 'credits' | 'payment';
  name?: string;
  cycles?: number;
  billing_interval?: string;
  credits?: number;
  amount?: number;
  currency?: string;
  created_at: string | null;
}

/**
 * The member's open references, in the order the sheet offers them (plan, pack, other payment). Empty
 * when there are none — and when this database does not hand them out yet: the sheet then works exactly
 * as it did before references existed. `claimPayment` ("Pagar" opened, after HIMMIH TRIP recorded the bank-transfer
 * evidence): the payment "Pagar" asks for takes its HT- reference now if it has none yet (20261106170400).
 */
export async function getMyPaymentReferences(options: { claimPayment?: boolean } = {}): Promise<PaymentReference[]> {
  // An extra on screens that work without it: no failure here may ever take the credits page or "Pagar" down.
  try {
    const { data, error } = await supabase.rpc('transfer_open_payment_references', { p_claim_payment: Boolean(options.claimPayment) });
    if (error || !Array.isArray(data)) return [];
    return data as unknown as PaymentReference[];
  } catch {
    return [];
  }
}

/** The open reference of one kind (the plan or the pack just asked for), or null when there is none or it cannot be read. */
export async function getMyPaymentReference(kind: PaymentReference['kind']): Promise<string | null> {
  return (await getMyPaymentReferences()).find((item) => item.kind === kind)?.reference ?? null;
}

export async function createPaymentClaim(params: {
  bankAccountId: string; amount: number; currency: string; categoryCode?: string; note?: string; reference?: string | null;
}): Promise<{ ok: boolean; claim_id?: string; reference?: string | null }> {
  const args: { p_bank_account_id: string; p_amount: number; p_currency: string; p_category_code?: string; p_note?: string; p_reference?: string } = {
    p_bank_account_id: params.bankAccountId, p_amount: params.amount, p_currency: params.currency,
    p_category_code: params.categoryCode ?? undefined, p_note: params.note ?? undefined,
  };
  // Sent only when there is one: a database from before references knows the five-argument claim alone.
  if (params.reference) args.p_reference = params.reference;
  const { data, error } = await supabase.rpc('fin_create_payment_claim', args);
  return unwrap(data as { ok: boolean; claim_id?: string; reference?: string | null } | null, error);
}

export async function getMyPaymentClaims(): Promise<PaymentClaim[]> {
  const { data, error } = await supabase.from('payment_claims').select('*').order('created_at', { ascending: false });
  return unwrap(data as PaymentClaim[] | null, error) ?? [];
}

export async function getPendingPaymentClaims(): Promise<(PaymentClaim & { user?: { full_name: string; email: string } })[]> {
  const { data, error } = await supabase
    .from('payment_claims')
    .select('*, user:profiles_private!payment_claims_user_id_fkey(full_name, email)')
    .eq('status', 'claimed')
    .order('created_at', { ascending: true });
  return unwrap(data as any, error) ?? [];
}

export async function verifyPaymentClaim(params: {
  claimId: string; categoryCode: string; confirmedAmount?: number; confirmedCurrency?: string; note?: string;
}): Promise<{ ok: boolean; charge_id?: string; payment_id?: string; reason?: string }> {
  const { data, error } = await supabase.rpc('fin_verify_payment_claim', {
    p_claim_id: params.claimId, p_category_code: params.categoryCode,
    p_confirmed_amount: params.confirmedAmount ?? null, p_confirmed_currency: params.confirmedCurrency ?? null,
    p_note: params.note ?? null,
  });
  return unwrap(data as any, error);
}

export async function rejectPaymentClaim(claimId: string, note?: string): Promise<SecureActionResult> {
  const { data, error } = await supabase.rpc('fin_reject_payment_claim', { p_claim_id: claimId, p_note: note ?? null });
  return unwrap(data as SecureActionResult | null, error);
}

export async function refundPaymentClaim(claimId: string, reason?: string): Promise<SecureActionResult> {
  const { data, error } = await supabase.rpc('fin_refund_payment_claim', { p_claim_id: claimId, p_reason: reason ?? null });
  return unwrap(data as SecureActionResult | null, error);
}

// --- Employee shifts -------------------------------------------------------------------------

export async function getMyOpenShift(): Promise<EmployeeShift | null> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user?.id;
  if (!userId) return null;
  const { data, error } = await supabase
    .from('employee_shifts').select('*').eq('employee_id', userId).eq('status', 'open').maybeSingle();
  if (error) throw new Error(error.message);
  // `summary` is generated as the broad `Json` union (jsonb column) — it does
  // shape up as EmployeeShift['summary'] at runtime (written only by
  // employee_close_shift's jsonb_build_object), but `Json` and our narrow
  // object type don't overlap enough for a direct `as`, so cast through
  // `unknown` per the compiler's own suggestion.
  return (data as unknown as EmployeeShift) ?? null;
}

export async function getMyRecentShifts(limit = 10): Promise<EmployeeShift[]> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user?.id;
  if (!userId) return [];
  const { data, error } = await supabase
    .from('employee_shifts').select('*').eq('employee_id', userId).order('opened_at', { ascending: false }).limit(limit);
  return unwrap(data as unknown as EmployeeShift[] | null, error) ?? [];
}

export async function openShift(): Promise<{ ok: boolean; shift_id?: string; opened_at?: string; reason?: string }> {
  const { data, error } = await supabase.rpc('employee_open_shift');
  return unwrap(data as any, error);
}

export async function closeShift(): Promise<{ ok: boolean; shift_id?: string; summary?: EmployeeShift['summary']; reason?: string }> {
  const { data, error } = await supabase.rpc('employee_close_shift');
  return unwrap(data as any, error);
}

// --- Employee performance / roster ------------------------------------------------------------

export async function getMyPerformance(from?: Date, to?: Date): Promise<{ approvals_count: number; revenue_usd: number }> {
  const { data, error } = await supabase.rpc('fin_employee_performance', {
    p_employee_id: null, p_from: from?.toISOString() ?? null, p_to: to?.toISOString() ?? null,
  });
  const row = unwrap(data as any[] | null, error)?.[0];
  return row ? { approvals_count: Number(row.approvals_count), revenue_usd: Number(row.revenue_usd) } : { approvals_count: 0, revenue_usd: 0 };
}

export async function getEmployeeRoster(): Promise<EmployeeRosterRow[]> {
  const { data, error } = await supabase.rpc('fin_employee_roster');
  return unwrap(data as EmployeeRosterRow[] | null, error) ?? [];
}

export async function setEmployeeFinancialRole(userId: string, role: 'employee' | 'finance_admin' | 'ceo' | null): Promise<SecureActionResult> {
  const { data, error } = await supabase.rpc('fin_set_employee_role', { p_user_id: userId, p_role: role });
  return unwrap(data as SecureActionResult | null, error);
}

export async function getPendingApprovalModules(): Promise<PendingModuleRow[]> {
  const { data, error } = await supabase.rpc('fin_pending_approval_modules');
  return unwrap(data as PendingModuleRow[] | null, error) ?? [];
}

// --- Dashboard / reporting --------------------------------------------------------------------

export async function getRevenueSummary(from?: Date, to?: Date): Promise<RevenueSummary> {
  const { data, error } = await supabase.rpc('fin_revenue_summary', { p_from: from?.toISOString() ?? null, p_to: to?.toISOString() ?? null });
  const r = unwrap(data as any, error);
  return {
    charge_count: Number(r?.charge_count ?? 0), gross_usd: Number(r?.gross_usd ?? 0),
    confirmed_usd: Number(r?.confirmed_usd ?? 0), pending_usd: Number(r?.pending_usd ?? 0), reversed_usd: Number(r?.reversed_usd ?? 0),
  };
}

export async function getCategoryBreakdown(from?: Date, to?: Date): Promise<CategoryBreakdownRow[]> {
  const { data, error } = await supabase.rpc('fin_category_breakdown', { p_from: from?.toISOString() ?? null, p_to: to?.toISOString() ?? null });
  return (unwrap(data as any[] | null, error) ?? []).map((r) => ({
    ...r, charge_count: Number(r.charge_count), gross_usd: Number(r.gross_usd), confirmed_usd: Number(r.confirmed_usd), pending_usd: Number(r.pending_usd),
  }));
}

export async function getRevenueTimeseries(from: Date, to: Date, bucket: 'hour' | 'day' | 'week' | 'month' = 'day'): Promise<RevenueTimeseriesPoint[]> {
  const { data, error } = await supabase.rpc('fin_revenue_timeseries', { p_from: from.toISOString(), p_to: to.toISOString(), p_bucket: bucket });
  return (unwrap(data as any[] | null, error) ?? []).map((r) => ({
    ...r, gross_usd: Number(r.gross_usd), confirmed_usd: Number(r.confirmed_usd), charge_count: Number(r.charge_count),
  }));
}

export async function getRevenueByCurrency(from?: Date, to?: Date): Promise<RevenueByCurrencyRow[]> {
  const { data, error } = await supabase.rpc('fin_revenue_by_currency', { p_from: from?.toISOString() ?? null, p_to: to?.toISOString() ?? null });
  return (unwrap(data as any[] | null, error) ?? []).map((r) => ({
    ...r, gross_original: Number(r.gross_original), gross_usd: Number(r.gross_usd), charge_count: Number(r.charge_count),
  }));
}

export async function getRevenueByEmployee(from?: Date, to?: Date, limit = 20): Promise<RevenueByEmployeeRow[]> {
  const { data, error } = await supabase.rpc('fin_revenue_by_employee', { p_from: from?.toISOString() ?? null, p_to: to?.toISOString() ?? null, p_limit: limit });
  return (unwrap(data as any[] | null, error) ?? []).map((r) => ({ ...r, approvals_count: Number(r.approvals_count), revenue_usd: Number(r.revenue_usd) }));
}

function mapAdsRevenueSummary(raw: Record<string, unknown> | null | undefined): AdsRevenueSummary {
  return {
    spend_count: Number(raw?.spend_count ?? 0),
    spend_usd: Number(raw?.spend_usd ?? 0),
    daily_usd: Number(raw?.daily_usd ?? 0),
    weekly_usd: Number(raw?.weekly_usd ?? 0),
    monthly_usd: Number(raw?.monthly_usd ?? 0),
    total_usd: Number(raw?.total_usd ?? 0),
    account_count: Number(raw?.account_count ?? 0),
    campaign_count: Number(raw?.campaign_count ?? 0),
  };
}

function mapAdsRevenueTimeseries(rows: unknown): AdsRevenueTimeseriesPoint[] {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => {
    const r = row as Record<string, unknown>;
    return {
      bucket: String(r.bucket),
      spend_usd: Number(r.spend_usd),
      spend_count: Number(r.spend_count),
    };
  });
}

/**
 * Ads prepaid delivery figures for Financeiro. Goes through the Worker
 * (`/api/admin/finance/ads-revenue`) so the browser direct-DB ceiling does not rise.
 */
export async function getAdsRevenueDashboard(
  from: Date | undefined,
  to: Date | undefined,
  seriesFrom: Date,
  seriesTo: Date,
  bucket: 'hour' | 'day' | 'week' | 'month' = 'day',
): Promise<{ summary: AdsRevenueSummary; timeseries: AdsRevenueTimeseriesPoint[] }> {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) throw new Error('session');

  const params = new URLSearchParams({
    series_from: seriesFrom.toISOString(),
    series_to: seriesTo.toISOString(),
    bucket,
  });
  if (from) params.set('from', from.toISOString());
  if (to) params.set('to', to.toISOString());

  const response = await fetch(platformUrl(`/api/admin/finance/ads-revenue?${params}`), {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await response.json().catch(() => null) as {
    data?: { summary?: Record<string, unknown>; timeseries?: unknown };
    error?: string;
  } | null;
  if (!response.ok || !body?.data) throw new Error(body?.error || 'unavailable');
  return {
    summary: mapAdsRevenueSummary(body.data.summary),
    timeseries: mapAdsRevenueTimeseries(body.data.timeseries),
  };
}

// --- Real payment notices toggle (§14) ---------------------------------------------------------

export async function getRealPaymentNoticesEnabled(): Promise<boolean> {
  const { data, error } = await supabase.from('platform_settings').select('bool_value').eq('key', 'real_payment_notices_enabled').maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean((data as { bool_value: boolean } | null)?.bool_value);
}

export async function setRealPaymentNoticesEnabled(enabled: boolean, securityCode: string): Promise<SecureActionResult> {
  const { data, error } = await supabase.rpc('fin_set_real_payment_notices', { p_enabled: enabled, p_code: securityCode });
  return unwrap(data as SecureActionResult | null, error);
}

// --- Reporting periods --------------------------------------------------------------------------

export async function resetReportingPeriod(securityCode: string, newPeriodName?: string, reason?: string): Promise<SecureActionResult> {
  const { data, error } = await supabase.rpc('fin_reset_period', { p_security_code: securityCode, p_new_period_name: newPeriodName ?? null, p_reason: reason ?? null });
  return unwrap(data as SecureActionResult | null, error);
}

export async function getCurrentReportingPeriod(): Promise<{ id: string; name: string; starts_at: string } | null> {
  const { data, error } = await supabase.from('financial_reporting_periods').select('id, name, starts_at').eq('status', 'open').maybeSingle();
  if (error) throw new Error(error.message);
  return (data as any) ?? null;
}

// --- Workers / Funcionários (dashboard-permission RBAC, distinct from the financial_role
// hierarchy above) -----------------------------------------------------------------------
// A worker is any profile opted into a restricted slice of the admin dashboard via
// `workers.permissions` (a flat set of module keys), gated server-side by
// worker_has_permission() — see supabase/migrations/20260813140000_workers_rbac.sql
// onward. 'approvals' is bridged into fin_can_moderate() above, so a worker with that
// permission can also open a shift and moderate exactly like a financial employee.

export type WorkerPermission =
  | 'users' | 'approvals' | 'ai_credits' | 'leadership'
  | 'geral' | 'businesses' | 'activations' | 'deactivated' | 'publicity'
  | 'scholarships' | 'blog' | 'messages' | 'reports' | 'panfiloai' | 'badreviews'
  | 'shorts' | 'verifications' | 'himmih_business';

export interface WorkerRosterRow {
  worker_id: string;
  full_name: string | null;
  email: string | null;
  avatar_url: string | null;
  permissions: WorkerPermission[];
  is_active: boolean;
  created_at: string;
  last_login_at: string | null;
  login_count: number;
}

export interface WorkerStats {
  action_counts: Record<string, Record<string, number>>;
  recent_logins: { logged_in_at: string; user_agent: string | null }[];
}

export async function getWorkerRoster(): Promise<WorkerRosterRow[]> {
  const { data, error } = await supabase.rpc('worker_roster');
  return unwrap(data as WorkerRosterRow[] | null, error) ?? [];
}

export async function getWorkerStats(workerId: string): Promise<WorkerStats> {
  const { data, error } = await supabase.rpc('worker_stats', { p_worker_id: workerId });
  return unwrap(data as any, error) ?? { action_counts: {}, recent_logins: [] };
}

export async function createWorker(userId: string, permissions: WorkerPermission[] = []): Promise<{ ok: boolean; worker_id: string }> {
  const { data, error } = await supabase.rpc('worker_create', { p_user_id: userId, p_permissions: permissions });
  return unwrap(data as any, error);
}

export async function setWorkerPermissions(workerId: string, permissions: WorkerPermission[]): Promise<SecureActionResult> {
  const { data, error } = await supabase.rpc('worker_set_permissions', { p_worker_id: workerId, p_permissions: permissions });
  return unwrap(data as SecureActionResult | null, error);
}

export async function setWorkerActive(workerId: string, active: boolean): Promise<SecureActionResult> {
  const { data, error } = await supabase.rpc('worker_set_active', { p_worker_id: workerId, p_active: active });
  return unwrap(data as SecureActionResult | null, error);
}

export async function isCurrentUserWorker(userId: string): Promise<{ isWorker: boolean; permissions: WorkerPermission[] }> {
  const { data, error } = await supabase.from('workers').select('permissions').eq('id', userId).eq('is_active', true).maybeSingle();
  if (error) throw new Error(error.message);
  const row = data as { permissions: WorkerPermission[] } | null;
  return { isWorker: Boolean(row), permissions: row?.permissions ?? [] };
}

export async function logWorkerSession(): Promise<void> {
  const { error } = await supabase.rpc('worker_log_session');
  if (error) throw new Error(error.message);
}

/**
 * A specialist with confirmed services still to perform cannot be deactivated or deleted (the owner's rule of 2026-11-06):
 * worker_manage_user answers HTTP 409, hint 'confirmed_services'. Its message — in Portuguese, with the day the last service ends —
 * is what the staff member must read, so it travels in this error instead of the generic "failed".
 */
export class HeldAccountError extends Error {}

/** Ban/activate/deactivate/delete a user. Admins get every action; a worker with the
 * 'users' permission is scoped server-side to ban/activate/deactivate only. Deactivate and delete are refused (HeldAccountError)
 * while the person has confirmed services still to perform; ban and activate never are. */
export async function manageUser(userId: string, action: 'ban' | 'activate' | 'deactivate' | 'delete', reason?: string, months?: number): Promise<{ ok: boolean; user_id: string; action: string }> {
  const { data, error } = await supabase.rpc('worker_manage_user', { p_user_id: userId, p_action: action, p_reason: reason ?? null, p_months: months ?? null });
  if (error?.hint === 'confirmed_services') throw new HeldAccountError(error.message);
  return unwrap(data as any, error);
}

// --- Formatting helpers ---------------------------------------------------------------------

export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('pt-PT', { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

export function formatUsd(amount: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);
}
