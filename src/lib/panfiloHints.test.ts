import { describe, expect, it } from 'vitest';
import { PANFILO_HINT_KEYS, panfiloErrorKey, panfiloStateMoved } from './panfiloHints';

const refusal = (hint: string, code = '422') => ({ code, hint, details: null, message: 'x' });

describe('Modo PANFILO.ai: what a refusal says, on either side', () => {
  it('reads the gates every scheduling RPC shares the same way', () => {
    expect(panfiloErrorKey({ code: '53400', message: 'Too many requests.' })).toBe('schedulingRateLimited');
    expect(panfiloErrorKey(refusal('compliance_pending', '423'))).toBe('schedulingErrorCompliance');
    expect(panfiloErrorKey(refusal('account_blocked', '403'))).toBe('schedulingErrorAccountBlocked');
    expect(panfiloErrorKey(refusal('auth_required', '401'))).toBe('schedulingErrorAuth');
  });

  it('says what the settings switch refused, and never the server\'s own text', () => {
    expect(panfiloErrorKey(refusal('panfilo_format_required'))).toBe('panfiloFormatRequired');
    expect(panfiloErrorKey(refusal('panfilo_pause_invalid'))).toBe('panfiloPauseInvalid');
    expect(panfiloErrorKey(refusal('panfilo_settings_invalid'))).toBe('panfiloErrorInvalid');
    expect(panfiloErrorKey(refusal('business_required', '404'))).toBe('serviceErrorBusinessRequired');
    expect(panfiloErrorKey(new Error('network down'))).toBe('panfiloErrorGeneric');
    expect(panfiloErrorKey(refusal('something_new'))).toBe('panfiloErrorGeneric');
  });

  it('names the specialist\'s refusals: a closed request, a second answer, a term the server would not take', () => {
    expect(panfiloErrorKey(refusal('panfilo_request_closed', '409'))).toBe('panfiloErrorRequestClosed');
    expect(panfiloErrorKey(refusal('panfilo_request_unavailable', '404'))).toBe('panfiloErrorRequestUnavailable');
    expect(panfiloErrorKey(refusal('panfilo_already_answered', '409'))).toBe('panfiloErrorAlreadyAnswered');
    // A round the clock closed is not an answer the specialist gave.
    expect(panfiloErrorKey(refusal('panfilo_adjust_expired', '409'))).toBe('panfiloAdjustLapsed');
    expect(panfiloErrorKey({ ...refusal('panfilo_quote_invalid'), details: 'price' })).toBe('panfiloErrorQuoteInvalid');
    expect(panfiloErrorKey(refusal('panfilo_times_invalid'))).toBe('panfiloErrorTimesInvalid');
    expect(panfiloErrorKey(refusal('panfilo_validity_invalid'))).toBe('panfiloErrorValidityInvalid');
    expect(panfiloErrorKey(refusal('panfilo_note_invalid'))).toBe('panfiloErrorNoteInvalid');
    expect(panfiloErrorKey(refusal('booking_mode_invalid'))).toBe('panfiloErrorVideoClosed');
    expect(panfiloErrorKey(refusal('panfilo_decline_invalid'))).toBe('panfiloErrorInvalid');
    expect(panfiloErrorKey(refusal('panfilo_report_invalid'))).toBe('panfiloErrorInvalid');
  });

  it('names the member\'s refusals, and stays generic about a specialist who is absent', () => {
    expect(panfiloErrorKey(refusal('panfilo_closed', '409'))).toBe('panfiloErrorClosed');
    expect(panfiloErrorKey(refusal('panfilo_text_contact'))).toBe('panfiloErrorTextContact');
    expect(panfiloErrorKey(refusal('panfilo_limit_open', '409'))).toBe('panfiloErrorLimitOpen');
    expect(panfiloErrorKey(refusal('panfilo_limit_daily', '409'))).toBe('panfiloErrorLimitDaily');
    expect(panfiloErrorKey(refusal('panfilo_recipient_unavailable', '409'))).toBe('panfiloErrorRecipientUnavailable');
    expect(panfiloErrorKey(refusal('panfilo_quote_unavailable', '404'))).toBe('panfiloErrorQuoteUnavailable');
    expect(panfiloErrorKey(refusal('panfilo_quote_expired', '409'))).toBe('panfiloErrorQuoteExpired');
    expect(panfiloErrorKey(refusal('panfilo_quote_replaced', '409'))).toBe('panfiloErrorQuoteReplaced');
    expect(panfiloErrorKey(refusal('panfilo_adjust_done', '409'))).toBe('panfiloErrorAdjustDone');
    expect(panfiloErrorKey(refusal('panfilo_adjust_revised', '409'))).toBe('panfiloErrorAdjustRevised');
    expect(panfiloErrorKey(refusal('panfilo_slot_invalid'))).toBe('panfiloErrorSlotInvalid');
    expect(panfiloErrorKey(refusal('panfilo_state_invalid', '409'))).toBe('panfiloErrorStateInvalid');
    expect(panfiloErrorKey(refusal('booking_slot_taken', '409'))).toBe('bookingErrorSlotTaken');
    expect(panfiloErrorKey(refusal('booking_unavailable', '404'))).toBe('bookingErrorUnavailable');
  });

  it('covers every hint the migrations raise, each mapped to one key a person reads', () => {
    const raised = [
      'panfilo_settings_invalid', 'panfilo_pause_invalid', 'panfilo_format_required',
      'panfilo_closed', 'panfilo_request_invalid', 'panfilo_text_contact', 'panfilo_limit_open', 'panfilo_limit_daily',
      'panfilo_recipient_unavailable', 'panfilo_request_unavailable', 'panfilo_request_closed', 'panfilo_already_answered',
      'panfilo_quote_invalid', 'panfilo_times_invalid', 'panfilo_validity_invalid', 'panfilo_note_invalid',
      'panfilo_slots_range_invalid', 'panfilo_decline_invalid', 'panfilo_report_invalid', 'panfilo_quote_unavailable',
      'panfilo_quote_expired', 'panfilo_quote_replaced', 'panfilo_adjust_done', 'panfilo_slot_invalid',
      'panfilo_adjust_invalid', 'panfilo_state_invalid', 'panfilo_adjust_expired', 'panfilo_adjust_revised',
    ];
    for (const hint of raised) {
      expect(PANFILO_HINT_KEYS[hint], hint).toMatch(/^(panfilo|booking|service)[A-Z]\w+$/);
    }
    // No hint ever maps to the server's own words.
    expect(Object.values(PANFILO_HINT_KEYS).some((key) => key.includes('_'))).toBe(false);
  });

  it('knows a refusal about the request\'s state (409) from one about what was typed', () => {
    expect(panfiloStateMoved(refusal('panfilo_adjust_expired', '409'))).toBe(true);
    expect(panfiloStateMoved(refusal('panfilo_request_closed', '409'))).toBe(true);
    expect(panfiloStateMoved(refusal('panfilo_times_invalid', '422'))).toBe(false);
    expect(panfiloStateMoved(new Error('network down'))).toBe(false);
  });
});
