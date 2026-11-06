import { supabase } from './supabase';
import { safeHttpsHref } from './safeUrl';
import { platformUrl } from './platform';

// --- AI credits client -------------------------------------------------------------------
// Reads go straight to Supabase (the ai_credit_* tables are already RLS-scoped to the caller,
// so no backend route is needed — same pattern MarketPage uses for market_wallets). Only the
// Stripe checkout needs the Worker, since that requires the secret Stripe key.

export interface CreditWallet {
  id: string;
  balance: number;
  lifetime_purchased: number;
  lifetime_used: number;
  created_at: string;
  updated_at: string;
}

export interface CreditTransaction {
  id: string;
  user_id: string;
  type: 'purchase' | 'usage' | 'admin_grant' | 'admin_adjustment' | 'refund';
  amount: number;
  balance_after: number;
  feature: string | null;
  reason: string | null;
  created_at: string;
}

export interface CreditPackage {
  id: string;
  name: string;
  credits_amount: number;
  price_cents: number;
  currency: string;
  is_active: boolean;
  sort_order: number;
}

export interface CreditPurchase {
  id: string;
  credits_amount: number;
  amount_cents: number;
  currency: string;
  status: 'pending' | 'completed' | 'failed' | 'expired' | 'refunded';
  created_at: string;
}

export interface CreditCost {
  feature_key: string;
  credit_cost: number;
}

export interface CreditPurchaseRequest {
  id: string;
  user_id: string;
  package_id: string;
  credits_amount: number;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  note: string | null;
  created_at: string;
  /** HK- bank-transfer reference (20261106150300); absent on a database from before it. */
  reference?: string | null;
  package?: { name: string; price_cents: number; currency: string };
  user?: { full_name: string | null; email: string | null; avatar_url: string | null };
}

/** The caller's own wallet. Returns null if the user has no wallet row yet. */
export async function getWallet(): Promise<CreditWallet | null> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user?.id;
  if (!userId) return null;

  const { data, error } = await supabase
    .from('ai_credit_wallets')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return (data as CreditWallet) ?? null;
}

/** The caller's own ledger, newest first. */
export async function getTransactions(limit = 50): Promise<CreditTransaction[]> {
  const { data, error } = await supabase
    .from('ai_credit_transactions')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) throw new Error(error.message);
  return (data as CreditTransaction[]) ?? [];
}

/** The caller's own purchase history, newest first. */
export async function getPurchases(limit = 50): Promise<CreditPurchase[]> {
  const { data, error } = await supabase
    .from('ai_credit_purchases')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) throw new Error(error.message);
  return (data as CreditPurchase[]) ?? [];
}

/** Credit packs available for purchase. RLS already hides inactive ones from non-admins. */
export async function getPackages(): Promise<CreditPackage[]> {
  const { data, error } = await supabase
    .from('ai_credit_packages')
    .select('id, name, credits_amount, price_cents, currency, is_active, sort_order')
    .eq('is_active', true)
    .order('sort_order', { ascending: true });

  if (error) throw new Error(error.message);
  return (data as CreditPackage[]) ?? [];
}

/** The pack that costs least — what the chat offers first when the wallet is running out; none when there are no packs. */
export function cheapestCreditPackage(packages: readonly CreditPackage[]): CreditPackage | null {
  return packages.reduce<CreditPackage | null>((cheapest, pkg) => (cheapest === null || pkg.price_cents < cheapest.price_cents ? pkg : cheapest), null);
}

/** How many credits each AI feature costs (admin-tunable). */
export async function getCosts(): Promise<CreditCost[]> {
  const { data, error } = await supabase
    .from('ai_credit_costs')
    .select('feature_key, credit_cost');

  if (error) throw new Error(error.message);
  return (data as CreditCost[]) ?? [];
}

/**
 * Starts a Stripe Checkout session for a credit pack and redirects the browser to it.
 * Only the package id is sent — the server looks up the real price itself.
 */
export async function startCheckout(packageId: string): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Precisas de iniciar sessão para comprar créditos.');

  const response = await fetch(platformUrl('/api/credits/checkout'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ package_id: packageId }),
  });

  if (response.status === 429) {
    throw new Error('Demasiadas tentativas de compra. Tenta novamente daqui a pouco.');
  }
  if (response.status === 401) {
    throw new Error('Sessão inválida ou expirada. Inicia sessão novamente.');
  }
  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.error || 'Não foi possível iniciar o pagamento.');
  }

  const { url } = (await response.json()) as { url?: string };
  const checkoutUrl = safeHttpsHref(url);
  if (!checkoutUrl) throw new Error('Invalid payment provider URL.');
  window.location.assign(checkoutUrl);
}

/**
 * Records "I want this pack" and hands the browser off to the support conversation — the
 * wallet is only credited once staff confirm the bank transfer in chat and an admin/worker
 * fulfills the request (see PaymentModal.tsx / payment_assistance_sessions), same manual
 * flow as requestSubscription() in aiUsageClient.ts. No Stripe involved.
 */
export async function requestCreditPurchase(packageId: string, note?: string): Promise<{
  success: boolean;
  request_id: string;
  /** The HK- reference to write on the transfer (absent on a database from before references). */
  reference?: string;
  package_name: string;
  credits_amount: number;
  price_cents: number;
  currency: string;
}> {
  const { data, error } = await supabase.rpc('ai_request_credit_purchase', {
    p_package_id: packageId,
    p_note: note ?? null,
  });
  if (error) throw new Error(error.message);
  return data as unknown as {
    success: boolean;
    request_id: string;
    reference?: string;
    package_name: string;
    credits_amount: number;
    price_cents: number;
    currency: string;
  };
}

/**
 * The caller's own pending pack-purchase request, if any. Scoped by user_id explicitly (not
 * just RLS) because admins/ai_credits-workers/finance-viewers can also read every OTHER user's
 * pending row under this table's policy — without this filter, .maybeSingle() would throw as
 * soon as 2+ requests are pending platform-wide, or silently attribute a stranger's request.
 */
export async function getMyPendingPurchaseRequest(): Promise<CreditPurchaseRequest | null> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user?.id;
  if (!userId) return null;

  const { data, error } = await supabase
    .from('ai_credit_purchase_requests')
    .select('*, package:ai_credit_packages(name, price_cents, currency)')
    .eq('user_id', userId)
    .eq('status', 'pending')
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as unknown as CreditPurchaseRequest) ?? null;
}

export async function cancelMyPurchaseRequest(): Promise<void> {
  const { error } = await supabase.rpc('ai_cancel_my_credit_request');
  if (error) throw new Error(error.message);
}

// --- Admin / worker management (requires the 'ai_credits' permission or is_admin) -----------

export async function getPendingPurchaseRequests(): Promise<CreditPurchaseRequest[]> {
  const { data, error } = await supabase
    .from('ai_credit_purchase_requests')
    .select('*, package:ai_credit_packages(name, price_cents, currency), user:profiles_private!ai_credit_purchase_requests_user_id_fkey(full_name, email, avatar_url)')
    .eq('status', 'pending')
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return (data as unknown as CreditPurchaseRequest[]) ?? [];
}

export async function fulfillPurchaseRequest(params: {
  userId: string;
  packageId: string;
  requestId?: string | null;
  note?: string | null;
}): Promise<{ success: boolean; transaction_id: string; new_balance: number }> {
  const { data, error } = await supabase.rpc('ai_admin_fulfill_credit_purchase', {
    p_user_id: params.userId,
    p_package_id: params.packageId,
    p_request_id: params.requestId ?? null,
    p_note: params.note ?? null,
  });
  if (error) throw new Error(error.message);
  return data as unknown as { success: boolean; transaction_id: string; new_balance: number };
}

export async function rejectPurchaseRequest(requestId: string, note?: string): Promise<void> {
  const { error } = await supabase.rpc('ai_admin_reject_credit_request', { p_request_id: requestId, p_note: note ?? null });
  if (error) throw new Error(error.message);
}

/** Formats a price stored in minor units (cents) for display. */
export function formatPrice(cents: number, currency: string): string {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: currency.toUpperCase(),
  }).format(cents / 100);
}

/** Human-readable label for a ledger row's feature/type. */
export function describeTransaction(tx: CreditTransaction, t: (key: string) => string): string {
  if (tx.type === 'purchase') return t('creditsTxPurchase');
  if (tx.type === 'refund') return t('creditsTxRefund');
  if (tx.type === 'admin_grant') return t('creditsTxAdminGrant');
  if (tx.type === 'admin_adjustment') return t('creditsTxAdminAdjustment');
  switch (tx.feature) {
    case 'glm_chat':
      return t('creditsTxChat');
    case 'gemini_generate':
      return t('creditsTxGenerate');
    case 'gemini_vision':
      return t('creditsTxVision');
    default:
      return t('creditsTxUsage');
  }
}
