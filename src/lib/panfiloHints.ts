import { rpcRefusal } from './rpcFallback';
import { sharedSchedulingErrorKey } from './serviceCatalog';

/**
 * Modo PANFILO.ai: what to tell a person about a refused call, on either side of a request. Every
 * `panfilo_*` hint the database raises (supabase/migrations/20261029100000_panfilo_mode.sql,
 * 20261030100000_panfilo_negotiation.sql, 20261030101000_panfilo_accept.sql) is named here once, so
 * the specialist's Hub, the member's requests and the settings switch read a refusal the same way.
 * The server's own message is written for logs and is never shown.
 */
export const PANFILO_HINT_KEYS: Readonly<Record<string, string>> = {
  // The specialist's settings (panfilo_mode_set).
  panfilo_settings_invalid: 'panfiloErrorInvalid',
  panfilo_pause_invalid: 'panfiloPauseInvalid',
  panfilo_format_required: 'panfiloFormatRequired',
  // The member's request (panfilo_request_create, panfilo_requests_mine, panfilo_case_candidates).
  panfilo_closed: 'panfiloErrorClosed',
  panfilo_request_invalid: 'panfiloErrorInvalid',
  panfilo_text_contact: 'panfiloErrorTextContact',
  panfilo_limit_open: 'panfiloErrorLimitOpen',
  panfilo_limit_daily: 'panfiloErrorLimitDaily',
  // Generic on purpose: the member is never told why a specialist is absent.
  panfilo_recipient_unavailable: 'panfiloErrorRecipientUnavailable',
  // Not found and not yours read the same (every specialist RPC, the member's withdraw).
  panfilo_request_unavailable: 'panfiloErrorRequestUnavailable',
  panfilo_request_closed: 'panfiloErrorRequestClosed',
  // The specialist's answer (panfilo_quote_send, panfilo_adjustment_keep, panfilo_recipient_decline, panfilo_request_report, panfilo_slots).
  panfilo_already_answered: 'panfiloErrorAlreadyAnswered',
  panfilo_adjust_expired: 'panfiloAdjustLapsed',
  panfilo_quote_invalid: 'panfiloErrorQuoteInvalid',
  panfilo_times_invalid: 'panfiloErrorTimesInvalid',
  panfilo_validity_invalid: 'panfiloErrorValidityInvalid',
  panfilo_note_invalid: 'panfiloErrorNoteInvalid',
  panfilo_slots_range_invalid: 'panfiloErrorInvalid',
  panfilo_decline_invalid: 'panfiloErrorInvalid',
  panfilo_report_invalid: 'panfiloErrorInvalid',
  // The member's choice (panfilo_quote_terms, panfilo_quote_accept, panfilo_adjustment_ask).
  panfilo_quote_unavailable: 'panfiloErrorQuoteUnavailable',
  panfilo_quote_expired: 'panfiloErrorQuoteExpired',
  panfilo_quote_replaced: 'panfiloErrorQuoteReplaced',
  panfilo_adjust_done: 'panfiloErrorAdjustDone',
  panfilo_adjust_revised: 'panfiloErrorAdjustRevised',
  panfilo_slot_invalid: 'panfiloErrorSlotInvalid',
  panfilo_adjust_invalid: 'panfiloErrorInvalid',
  // The transition triggers: the row moved under the caller, whoever they are.
  panfilo_state_invalid: 'panfiloErrorStateInvalid',
  // Hints the scheduling RPCs already raise and these calls reuse.
  business_required: 'serviceErrorBusinessRequired',
  booking_mode_invalid: 'panfiloErrorVideoClosed',
  booking_unavailable: 'bookingErrorUnavailable',
  booking_slot_taken: 'bookingErrorSlotTaken',
};

/**
 * The message key for a failed Panfilo call: the gates every scheduling RPC shares come first
 * (signed out, blocked, pending compliance, the rate limits, text refused), then this feature's own
 * hints, then one generic sentence for anything the contract does not name.
 */
export function panfiloErrorKey(error: unknown): string {
  return sharedSchedulingErrorKey(error) ?? PANFILO_HINT_KEYS[rpcRefusal(error)?.hint ?? ''] ?? 'panfiloErrorGeneric';
}

/** A refusal about the request's state (409): what is on screen is out of date and is read again. */
export function panfiloStateMoved(error: unknown): boolean {
  return rpcRefusal(error)?.status === 409;
}
