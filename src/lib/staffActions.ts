import { supabase } from './supabase';

/**
 * The staff console's decisions (migration 20261025110000): resolving a report, deciding an
 * activation request, deactivating or reactivating a business page. Each is one server function
 * that checks who may make it (and the second factor), refuses a decision already taken and logs it;
 * the browser never writes those tables. A refusal comes back as a reason the page can say.
 */

export type StaffActionRefusal = 'not_allowed' | 'already_decided' | 'not_found' | 'invalid' | 'failed';
export type StaffActionResult = { ok: true } | { ok: false; refusal: StaffActionRefusal };

/** The i18n key of each refusal. Every key exists in all four locales. */
export const STAFF_REFUSAL_KEYS: Record<StaffActionRefusal, string> = {
  not_allowed: 'staffErrNotAllowed',
  already_decided: 'staffErrAlreadyDecided',
  not_found: 'staffErrNotFound',
  invalid: 'staffErrInvalid',
  failed: 'staffErrFailed',
};

const REFUSALS: Record<string, StaffActionRefusal> = { '42501': 'not_allowed', '55000': 'already_decided', P0002: 'not_found', '22023': 'invalid' };

function settle(error: { code?: string } | null): StaffActionResult {
  if (!error) return { ok: true };
  return { ok: false, refusal: REFUSALS[error.code ?? ''] ?? 'failed' };
}

export async function resolveReport(reportId: string, action: 'resolve' | 'dismiss' | 'ban'): Promise<StaffActionResult> {
  const { error } = await supabase.rpc('staff_resolve_report', { p_report_id: reportId, p_action: action });
  return settle(error);
}

export async function reviewActivation(requestId: string, action: 'approve' | 'reject'): Promise<StaffActionResult> {
  const { error } = await supabase.rpc('staff_review_activation', { p_request_id: requestId, p_action: action });
  return settle(error);
}

export async function setBusinessStatus(businessId: string, action: 'activate' | 'deactivate' | 'delete', reason?: string, months?: number): Promise<StaffActionResult> {
  const { error } = await supabase.rpc('staff_set_business_status', { p_business_id: businessId, p_action: action, p_reason: reason, p_months: months });
  return settle(error);
}
