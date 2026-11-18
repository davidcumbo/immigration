/**
 * Service / mentoring booking payments — extends the AI-credits payment architecture
 * without changing credit_pack / ai_plan flows.
 */
import { supabase } from './supabase';
import type { BookingItem } from './bookings';
import { parseBookingItem } from './bookings';

export type ServicePaymentMethod = 'card' | 'bank' | 'crypto';

export interface ServiceBookingPaymentRequest {
  id: string;
  booking_id: string;
  user_id: string;
  business_id: string;
  amount_cents: number;
  currency: string;
  method: 'bank' | 'crypto';
  status: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'superseded';
  reference: string | null;
  proof_note: string | null;
  crypto_hash: string | null;
  handled_note: string | null;
  created_at: string;
}

/** Holds the slot as pending_payment (2h) then the member pays via PaymentMethodSheet. */
export async function holdBookingForPayment(input: {
  serviceId: string;
  startsAt: string;
  mode: 'standard' | 'video';
  note?: string;
  customerTimeZone?: string;
}): Promise<BookingItem> {
  const { data, error } = await supabase.rpc('booking_hold_for_payment', {
    p_service_id: input.serviceId,
    p_starts_at: input.startsAt,
    p_mode: input.mode,
    p_note: input.note ?? null,
    p_customer_time_zone: input.customerTimeZone ?? null,
  });
  if (error) throw new Error(error.message);
  return parseBookingItem(data);
}

export async function requestManualBookingPayment(input: {
  bookingId: string;
  method: 'bank' | 'crypto';
  proofNote?: string;
  cryptoHash?: string;
}): Promise<{ ok: boolean; request_id: string; reference: string; booking_id: string }> {
  const { data, error } = await supabase.rpc('booking_request_manual_payment', {
    p_booking_id: input.bookingId,
    p_method: input.method,
    p_proof_note: input.proofNote ?? null,
    p_crypto_hash: input.cryptoHash ?? null,
  });
  if (error) throw new Error(error.message);
  return data as { ok: boolean; request_id: string; reference: string; booking_id: string };
}

export async function adminApproveServiceBookingPayment(requestId: string, note?: string) {
  const { data, error } = await supabase.rpc('service_booking_admin_approve', {
    p_request_id: requestId,
    p_note: note ?? null,
  });
  if (error) throw new Error(error.message);
  return data as { ok: boolean; booking_id: string; session_already_started: boolean };
}

export async function adminRefuseServiceBookingPayment(requestId: string, reason: string) {
  const { data, error } = await supabase.rpc('service_booking_admin_refuse', {
    p_request_id: requestId,
    p_reason: reason,
  });
  if (error) throw new Error(error.message);
  return data as { ok: boolean; booking_id: string };
}

export async function adminMarkRefund95(bookingId: string, processed = true) {
  const { data, error } = await supabase.rpc('service_booking_admin_mark_refund95', {
    p_booking_id: bookingId,
    p_processed: processed,
  });
  if (error) throw new Error(error.message);
  return data as { ok: boolean; booking_id: string };
}

export async function pingMentoringPresence(bookingId: string) {
  const { data, error } = await supabase.rpc('mentoring_presence_ping', { p_booking_id: bookingId });
  if (error) throw new Error(error.message);
  return data as { ok: boolean; reason?: string; pinged_at?: string };
}

export async function confirmBookingCompletion(bookingId: string) {
  const { data, error } = await supabase.rpc('booking_client_confirm_completion', { p_booking_id: bookingId });
  if (error) throw new Error(error.message);
  return data as { ok: boolean; booking_id: string };
}

export async function closeBookingAfterSession(bookingId: string) {
  const { data, error } = await supabase.rpc('booking_close_after_session', { p_booking_id: bookingId });
  if (error) throw new Error(error.message);
  return data as { ok: boolean; path?: string; presence_ok?: boolean; reason?: string };
}

export async function fetchBookingPresenceOutcome(bookingId: string): Promise<{ presenceOk: boolean } | null> {
  const { data, error } = await supabase.rpc('mentoring_specialist_presence_ok', { p_booking_id: bookingId });
  if (error) return null;
  return { presenceOk: data === true };
}

export async function listPendingServiceBookingPayments(): Promise<ServiceBookingPaymentRequest[]> {
  const { data, error } = await supabase
    .from('service_booking_payment_requests')
    .select('*')
    .eq('status', 'pending')
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as ServiceBookingPaymentRequest[];
}
