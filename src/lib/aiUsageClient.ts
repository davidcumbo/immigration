import { supabase } from './supabase';

// --- AI usage/plans client ----------------------------------------------------------------
// Claude-Code-style layer on top of the pay-as-you-go AI credits system (creditsClient.ts):
// a monthly PLAN gives a per-session (rolling 5h window) and per-week allowance, plus a smaller
// weekly allowance for the "advanced" (Gemini document/photo) features; once exhausted, usage
// falls through to the purchased credit wallet before finally being refused. See
// supabase/migrations/20260814120000_ai_plans_session_and_weekly_limits.sql and
// 20260814130000_ai_plans_named_tiers_and_billing_cycle_fix.sql for the server side.
//
// Reads and the two user-facing writes (request/cancel a subscription) go straight to Supabase —
// every RPC here is self-scoped via auth.uid() in Postgres, same pattern as creditsClient.ts.
// Only the AI calls themselves (consume_ai_usage) go through the Worker, since that's what also
// calls the paid Gemini/GLM backends.

export type AiLimitType = 'session' | 'week' | 'advanced' | 'credits';
export type AiBillingInterval = 'monthly' | 'quarterly' | 'semiannual' | 'annual';

export interface AiPlan {
  id: string;
  code: string;
  name: string;
  description_pt: string | null;
  description_en: string | null;
  price_amount: number;
  currency: string;
  billing_interval: AiBillingInterval;
  session_window_hours: number;
  session_limit: number;
  weekly_limit: number;
  weekly_advanced_limit: number;
  included_credits: number;
  is_default: boolean;
  is_active: boolean;
  sort_order: number;
  perks_pt: string | null;
  perks_en: string | null;
}

export interface AiUsageWindow {
  used: number;
  limit: number;
  remaining: number;
  percent: number;
  resets_at: string | null;
}

export interface AiUsageSessionWindow extends AiUsageWindow {
  window_hours: number;
  started_at: string | null;
}

export interface AiUsageWeekWindow extends AiUsageWindow {
  starts_at: string;
}

export interface AiPendingRequest {
  id: string;
  plan_id: string;
  cycles: number;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  created_at: string;
  plan_code: string;
  plan_name: string;
}

export interface AiUsageStatus {
  plan: {
    id: string;
    code: string;
    name: string;
    is_default: boolean;
    price_amount: number;
    currency: string;
    billing_interval: AiBillingInterval;
    session_window_hours: number;
    session_limit: number;
    weekly_limit: number;
    weekly_advanced_limit: number;
    perks_pt: string | null;
    perks_en: string | null;
  } | null;
  subscription: {
    id: string;
    status: 'active' | 'expired' | 'cancelled';
    current_period_start: string;
    current_period_end: string;
  } | null;
  session: AiUsageSessionWindow;
  week: AiUsageWeekWindow;
  advanced: AiUsageWeekWindow;
  credits: { balance: number };
  pending_request: AiPendingRequest | null;
}

/** The caller's own usage snapshot: plan, session/week/advanced allowances, credit balance. */
export async function getMyUsageStatus(): Promise<AiUsageStatus | null> {
  const { data, error } = await supabase.rpc('ai_my_usage_status');
  if (error) throw new Error(error.message);
  // The RPC's return type is the generic Postgres `Json` union — the real shape is guaranteed
  // by ai_usage_state()'s jsonb_build_object() on the server, so cast through unknown.
  return (data as unknown as AiUsageStatus) ?? null;
}

/**
 * The usage the screen holds after a newer snapshot arrives (a read, a turn's header, its final event). A snapshot
 * that lacks a part — no plan, no session — never wipes what was already known: the session line under the input
 * keeps drawing the last good figures until a whole one replaces them.
 */
export function mergeUsageStatus(previous: AiUsageStatus | null, next: AiUsageStatus | null | undefined): AiUsageStatus | null {
  if (!next || typeof next !== 'object') return previous;
  return previous ? { ...previous, ...next, plan: next.plan ?? previous.plan, session: next.session ?? previous.session } : next;
}

/** Active plans available to subscribe to, cheapest/free first. */
export async function getPlans(): Promise<AiPlan[]> {
  const { data, error } = await supabase
    .from('ai_plans')
    .select('*')
    .eq('is_active', true)
    .order('sort_order', { ascending: true });
  if (error) throw new Error(error.message);
  return (data as AiPlan[]) ?? [];
}

/**
 * Records "I want this plan" and hands the browser off to the support conversation — activation
 * itself only happens after staff confirm the bank transfer in chat (see PaymentModal.tsx /
 * payment_assistance_sessions), never automatically from this call.
 */
export async function requestSubscription(planId: string, cycles = 1, note?: string): Promise<{
  success: boolean;
  request_id: string;
  plan_code: string;
  plan_name: string;
  price_amount: number;
  currency: string;
  billing_interval: AiBillingInterval;
  cycles: number;
}> {
  const { data, error } = await supabase.rpc('ai_request_subscription', {
    p_plan_id: planId,
    p_cycles: cycles,
    p_note: note ?? null,
  });
  if (error) throw new Error(error.message);
  return data as unknown as {
    success: boolean;
    request_id: string;
    plan_code: string;
    plan_name: string;
    price_amount: number;
    currency: string;
    billing_interval: AiBillingInterval;
    cycles: number;
  };
}

export async function cancelMyRequest(): Promise<void> {
  const { error } = await supabase.rpc('ai_cancel_my_request');
  if (error) throw new Error(error.message);
}

// --- Admin / worker management (requires the 'ai_credits' permission or is_admin) -----------

export interface AiSubscriptionRequestRow {
  id: string;
  user_id: string;
  plan_id: string;
  cycles: number;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  note: string | null;
  created_at: string;
  plan?: { code: string; name: string; price_amount: number; currency: string; billing_interval: AiBillingInterval };
  user?: { full_name: string | null; email: string | null; avatar_url: string | null };
}

export interface AiSubscriptionRow {
  id: string;
  user_id: string;
  plan_id: string;
  status: 'active' | 'expired' | 'cancelled';
  /** How the plan was paid: staff activated it after a bank transfer ('manual') or the card payment did ('card'). */
  source: 'manual' | 'card';
  current_period_start: string;
  current_period_end: string;
  plan?: { code: string; name: string };
  user?: { full_name: string | null; email: string | null; avatar_url: string | null };
}

/** Every plan including inactive ones — only ai_can_manage() sees the inactive rows (RLS). */
export async function getAllPlansForAdmin(): Promise<AiPlan[]> {
  const { data, error } = await supabase.from('ai_plans').select('*').order('sort_order', { ascending: true });
  if (error) throw new Error(error.message);
  return (data as AiPlan[]) ?? [];
}

export async function getPendingSubscriptionRequests(): Promise<AiSubscriptionRequestRow[]> {
  const { data, error } = await supabase
    .from('ai_subscription_requests')
    .select('*, plan:ai_plans(code, name, price_amount, currency, billing_interval), user:profiles_private!ai_subscription_requests_user_id_fkey(full_name, email, avatar_url)')
    .eq('status', 'pending')
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return (data as unknown as AiSubscriptionRequestRow[]) ?? [];
}

export async function getActiveSubscriptions(): Promise<AiSubscriptionRow[]> {
  const { data, error } = await supabase
    .from('ai_subscriptions')
    .select('*, plan:ai_plans(code, name), user:profiles_private!ai_subscriptions_user_id_fkey(full_name, email, avatar_url)')
    .eq('status', 'active')
    .order('current_period_end', { ascending: true });
  if (error) throw new Error(error.message);
  return (data as unknown as AiSubscriptionRow[]) ?? [];
}

export async function getUsageStatusForUser(userId: string): Promise<AiUsageStatus | null> {
  const { data, error } = await supabase.rpc('ai_admin_usage_status', { p_user_id: userId });
  if (error) throw new Error(error.message);
  return (data as unknown as AiUsageStatus) ?? null;
}

export interface UpsertPlanParams {
  id?: string | null;
  code: string;
  name: string;
  priceAmount: number;
  currency: string;
  sessionLimit: number;
  weeklyLimit: number;
  weeklyAdvancedLimit: number;
  sessionWindowHours?: number;
  billingInterval?: AiBillingInterval;
  includedCredits?: number;
  descriptionPt?: string | null;
  descriptionEn?: string | null;
  isActive?: boolean;
  isDefault?: boolean;
  sortOrder?: number;
  perksPt?: string | null;
  perksEn?: string | null;
}

export async function upsertPlan(params: UpsertPlanParams): Promise<{ success: boolean; plan_id: string }> {
  const { data, error } = await supabase.rpc('ai_admin_upsert_plan', {
    p_id: params.id ?? null,
    p_code: params.code,
    p_name: params.name,
    p_price_amount: params.priceAmount,
    p_currency: params.currency,
    p_session_limit: params.sessionLimit,
    p_weekly_limit: params.weeklyLimit,
    p_weekly_advanced_limit: params.weeklyAdvancedLimit,
    p_session_window_hours: params.sessionWindowHours ?? 5,
    p_billing_interval: params.billingInterval ?? 'monthly',
    p_included_credits: params.includedCredits ?? 0,
    p_description_pt: params.descriptionPt ?? null,
    p_description_en: params.descriptionEn ?? null,
    p_is_active: params.isActive ?? true,
    p_is_default: params.isDefault ?? false,
    p_sort_order: params.sortOrder ?? 100,
    p_perks_pt: params.perksPt ?? null,
    p_perks_en: params.perksEn ?? null,
  });
  if (error) throw new Error(error.message);
  return data as unknown as { success: boolean; plan_id: string };
}

export async function setPlanActive(planId: string, active: boolean): Promise<void> {
  const { error } = await supabase.rpc('ai_admin_set_plan_active', { p_plan_id: planId, p_active: active });
  if (error) throw new Error(error.message);
}

export async function activateSubscription(params: {
  userId: string;
  planId: string;
  cycles?: number;
  requestId?: string | null;
  paymentClaimId?: string | null;
  note?: string | null;
}): Promise<{ success: boolean; subscription_id: string; current_period_end: string }> {
  const { data, error } = await supabase.rpc('ai_admin_activate_subscription', {
    p_user_id: params.userId,
    p_plan_id: params.planId,
    p_cycles: params.cycles ?? 1,
    p_request_id: params.requestId ?? null,
    p_payment_claim_id: params.paymentClaimId ?? null,
    p_note: params.note ?? null,
  });
  if (error) throw new Error(error.message);
  return data as unknown as { success: boolean; subscription_id: string; current_period_end: string };
}

export async function cancelSubscription(userId: string, reason?: string): Promise<void> {
  const { error } = await supabase.rpc('ai_admin_cancel_subscription', { p_user_id: userId, p_reason: reason ?? null });
  if (error) throw new Error(error.message);
}

export async function rejectSubscriptionRequest(requestId: string, note?: string): Promise<void> {
  const { error } = await supabase.rpc('ai_admin_reject_request', { p_request_id: requestId, p_note: note ?? null });
  if (error) throw new Error(error.message);
}

// --- Token-metered turns (AI assistant v2): model prices and the credit value. Staff only. ---
// Only the v2 assistant is billed this way; every existing feature keeps its flat cost per
// action (ai_credit_costs) until it moves to the server prompt registry.

export interface AiModelPrice {
  model_id: string;
  label: string;
  input_usd_per_mtok: number;
  output_usd_per_mtok: number;
  is_active: boolean;
  updated_at: string;
}

export interface AiMeteringSettings {
  credit_value_usd: number;
  reservation_ttl_minutes: number;
  max_input_tokens: number;
  max_output_tokens: number;
  updated_at: string;
}

/** A typical Panfilo turn, used to show what a price means in credits. */
export const TYPICAL_TURN_TOKENS = { input: 6000, output: 800 } as const;

/**
 * Credits one turn costs — the same formula as public.ai_credits_for_tokens():
 * max(1, ceil(model cost in USD / credit value)). Used for previews only; the database is
 * what actually charges. The epsilon keeps float noise from rounding an exact 1.0 up to 2.
 */
export function creditsForTokens(
  price: Pick<AiModelPrice, 'input_usd_per_mtok' | 'output_usd_per_mtok'>,
  creditValueUsd: number,
  inputTokens: number,
  outputTokens: number,
): number {
  if (!(creditValueUsd > 0)) return 0;
  const cost = (Math.max(0, inputTokens) * Number(price.input_usd_per_mtok)
    + Math.max(0, outputTokens) * Number(price.output_usd_per_mtok)) / 1_000_000;
  return Math.max(1, Math.ceil(cost / creditValueUsd - 1e-9));
}

/** RLS shows these rows only to ai_can_manage() staff. */
export async function getModelPricesForAdmin(): Promise<AiModelPrice[]> {
  const { data, error } = await supabase
    .from('ai_model_prices')
    .select('model_id, label, input_usd_per_mtok, output_usd_per_mtok, is_active, updated_at')
    .order('model_id', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    ...row,
    input_usd_per_mtok: Number(row.input_usd_per_mtok),
    output_usd_per_mtok: Number(row.output_usd_per_mtok),
  }));
}

export async function getMeteringSettingsForAdmin(): Promise<AiMeteringSettings | null> {
  const { data, error } = await supabase
    .from('ai_settings')
    .select('credit_value_usd, reservation_ttl_minutes, max_input_tokens, max_output_tokens, updated_at')
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { ...data, credit_value_usd: Number(data.credit_value_usd) } : null;
}

export async function upsertModelPrice(params: {
  modelId: string;
  label: string;
  inputUsdPerMtok: number;
  outputUsdPerMtok: number;
  isActive: boolean;
}): Promise<void> {
  const { error } = await supabase.rpc('ai_admin_upsert_model_price', {
    p_model_id: params.modelId,
    p_label: params.label,
    p_input_usd_per_mtok: params.inputUsdPerMtok,
    p_output_usd_per_mtok: params.outputUsdPerMtok,
    p_is_active: params.isActive,
  });
  if (error) throw new Error(error.message);
}

export async function updateMeteringSettings(params: { creditValueUsd: number }): Promise<void> {
  const { error } = await supabase.rpc('ai_admin_update_settings', { p_credit_value_usd: params.creditValueUsd });
  if (error) throw new Error(error.message);
}

// --- Formatting helpers -----------------------------------------------------------------------

export function formatPlanPrice(plan: Pick<AiPlan, 'price_amount' | 'currency'>): string {
  try {
    return new Intl.NumberFormat('pt-PT', { style: 'currency', currency: plan.currency, maximumFractionDigits: 2 }).format(
      plan.price_amount
    );
  } catch {
    return `${plan.price_amount.toFixed(2)} ${plan.currency}`;
  }
}

const BILLING_INTERVAL_LABEL_KEYS: Record<AiBillingInterval, string> = {
  monthly: 'aiBillingIntervalMonthly',
  quarterly: 'aiBillingIntervalQuarterly',
  semiannual: 'aiBillingIntervalSemiannual',
  annual: 'aiBillingIntervalAnnual',
};

/** The period of a plan as the lists write it after a price: "/mês", "/trimestre". */
export function planIntervalLabel(plan: Pick<AiPlan, 'billing_interval'>, t: (key: string) => string): string {
  return t(BILLING_INTERVAL_LABEL_KEYS[plan.billing_interval] || 'aiBillingIntervalMonthly');
}

/** A plan's price as a member reads it: "Grátis", or "4,99 € / mês". One place for the Credits page and the chat's modal. */
export function describePlanPrice(plan: AiPlan, t: (key: string) => string): string {
  if (plan.is_default || plan.price_amount <= 0) return t('aiPlanFreePrice');
  return `${formatPlanPrice(plan)} ${planIntervalLabel(plan, t)}`;
}

/** A wallet under this many credits is running out; a plan with this share of an allowance left (or less) is too. */
export const LOW_CREDIT_BALANCE = 10;
export const LOW_PLAN_REMAINING_PERCENT = 10;

/**
 * The wallet is about to run dry: under `LOW_CREDIT_BALANCE` credits AND nothing else to spend — no active plan, or a
 * plan whose session or week allowance is nearly used (a healthy plan pays for the calls, so the wallet is not the
 * member's problem yet). The chat then offers the cheapest pack right at the composer.
 */
export function creditsRunningLow(usage: AiUsageStatus | null | undefined): boolean {
  if (!usage || usage.credits.balance >= LOW_CREDIT_BALANCE) return false;
  if (usage.subscription?.status !== 'active') return true;
  const remainingPercent = (window: { limit: number; remaining: number }) => (window.limit > 0 ? (window.remaining / window.limit) * 100 : 100);
  return remainingPercent(usage.session) <= LOW_PLAN_REMAINING_PERCENT || remainingPercent(usage.week) <= LOW_PLAN_REMAINING_PERCENT;
}

/** The plan the member is on now: the one with an active subscription, or the free default; none otherwise. */
export function currentPlanIdOf(usage: AiUsageStatus | null | undefined): string | null {
  if (usage?.subscription?.status === 'active') return usage.plan?.id ?? null;
  return usage?.plan?.is_default ? usage.plan.id : null;
}

/**
 * Minutes/hours-aware "resets in …" countdown in Claude Code's exact compact form
 * ("30min", "1h", "5d" — no space), since it renders inline mid-sentence in the usage
 * banner and modal where a space would read as a separate word.
 */
export function formatResetCountdown(resetsAt: string | null): string {
  if (!resetsAt) return '';
  const diffMs = new Date(resetsAt).getTime() - Date.now();
  if (diffMs <= 0) return '';
  const diffMin = Math.round(diffMs / 60000);
  if (diffMin < 60) return `${diffMin}min`;
  const diffH = Math.round(diffMin / 60);
  if (diffH < 48) return `${diffH}h`;
  const diffD = Math.round(diffH / 24);
  return `${diffD}d`;
}

export function formatResetClock(resetsAt: string | null, locale: string): string {
  if (!resetsAt) return '';
  return new Date(resetsAt).toLocaleString(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}
