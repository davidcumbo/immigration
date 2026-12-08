/**
 * Bookings: what the browser asks the database and the Worker for, and how it reads the answers.
 *
 * The rules live in the database (the booking_* functions of
 * supabase/migrations/20261017130000_services_scheduling_v2.sql). The browser holds no write on
 * bookings and computes no availability of its own; the one slot read goes through the Worker's
 * shared cache. This module keeps the screens in step with what the server accepts and says why it
 * refused, and it is the one place these calls and their parsers live.
 */
import type { QueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { authedWorkerGet } from './socialApi';
import { mentoringUpcomingKey, noteServerClock } from './mentoring';
import { sharedSchedulingErrorKey, parseServicePublic, type ServicePublic } from './serviceCatalog';
import { rpcRefusal } from './rpcFallback';
import { hubQueryKeys } from './professionalHub';
import { queryKeys } from './queryKeys';
import { refreshSessionPulse } from './sessionPulse';
import { viewerTimeZone } from './bookingTime';
import {
  isWireInstant,
  isWireInstantOrNull,
  isWireInteger,
  isWireIntegerOrNull,
  isWireRecord,
  isWireStringOrNull,
  wireOneOf,
  wireShapeError,
} from './schedulingWire';

/** The Worker route that answers a service's slots, through the shared cache (worker/bookings/api.ts). */
const BOOKING_SLOTS_PATH = '/api/bookings/slots';

export type BookingMode = 'standard' | 'video';
export type BookingStatus =
  | 'pending'
  | 'pending_payment'
  | 'pending_approval'
  | 'approved'
  | 'rejected'
  | 'cancelled'
  | 'completed'
  | 'not_completed';
export type BookingViewerRole = 'customer' | 'specialist';
export type BookingCancelledBy = 'customer' | 'specialist' | 'system';

export type BookingNotCompletedReason =
  | 'expired'
  | 'admin_refused'
  | 'specialist_no_show'
  | 'customer_cancelled'
  | 'other';

/** What the server allows the viewer to do with a booking. The UI never works the rules out itself. */
export interface BookingCan {
  cancel: boolean;
  approve: boolean;
  reject: boolean;
  calendar: boolean;
  message: boolean;
  bookAgain: boolean;
}

export interface BookingItem {
  id: string;
  status: BookingStatus;
  mode: BookingMode;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  customerTimeZone: string | null;
  zoneAssumed: boolean;
  durationMinutes: number;
  price: number | null;
  currency: string | null;
  customerNote: string | null;
  decisionReason: string | null;
  cancelReason: string | null;
  cancelledBy: BookingCancelledBy | null;
  createdAt: string;
  decidedAt: string | null;
  completionDueAt: string | null;
  completionConfirmedAt: string | null;
  notCompletedReason: BookingNotCompletedReason | null;
  viewerRole: BookingViewerRole;
  service: { id: string; title: string } | null;
  /** The quote this booking came from when Panfilo.ai negotiated it (Modo PANFILO.ai): the request's title stands in for a service's. */
  panfilo: { quoteId: string; requestRef: string; title: string | null } | null;
  business: { id: string; name: string | null; logoUrl: string | null; ownerId: string | null };
  customer: { id: string; name: string | null; avatarUrl: string | null } | null;
  can: BookingCan;
}

export type BookingScope = 'upcoming' | 'past' | 'requests' | 'history';

export type BookingListQuery =
  | { as: 'customer'; scope: 'upcoming' | 'past' }
  | { as: 'specialist'; scope: 'requests' | 'upcoming' | 'history' }
  | { counterpart: string };

export interface BookingPage {
  items: BookingItem[];
  nextCursor: string | null;
}

export type BookingMenuReason = 'own_service' | 'unavailable' | 'no_schedule';

export interface BookingMenu {
  business: { id: string; name: string | null; logoUrl: string | null; ownerId: string | null; timeZone: string | null };
  bookable: boolean;
  reason: BookingMenuReason | null;
  videoAvailable: boolean;
  services: ServicePublic[];
}

/** One answer of the slots route: the instants of the window, in the business's zone and the service's session length. */
export interface SlotsWindow {
  bookable: boolean;
  reason: 'unavailable' | 'no_schedule' | null;
  timeZone: string | null;
  sessionMinutes: number | null;
  horizonEndsAt: string | null;
  slots: string[];
  now: string;
}

export interface CreateBookingInput {
  serviceId: string;
  startsAt: string;
  mode: BookingMode;
  note?: string | null;
}

// ── Parsers ─────────────────────────────────────────────────────────────────────────────────
// One per payload. Every key the contract names is present (an absent value is null), so a
// missing key is a contract bug and throws, naming the parser.

const MODES = ['standard', 'video'] as const;
const STATUSES = [
  'pending', 'pending_payment', 'pending_approval',
  'approved', 'rejected', 'cancelled', 'completed', 'not_completed',
] as const;
const CANCELLED_BY = ['customer', 'specialist', 'system'] as const;
const NOT_COMPLETED_REASONS = [
  'expired', 'admin_refused', 'specialist_no_show', 'customer_cancelled', 'other',
] as const;
const VIEWER_ROLES = ['customer', 'specialist'] as const;
const MENU_REASONS = ['own_service', 'unavailable', 'no_schedule'] as const;
const SLOT_REASONS = ['unavailable', 'no_schedule'] as const;

function isWirePriceOrNull(raw: unknown): raw is number | null {
  return raw === null || (typeof raw === 'number' && raw >= 0);
}

function parseServiceRef(raw: unknown): BookingItem['service'] {
  if (raw === null) return null;
  if (!isWireRecord(raw) || typeof raw.id !== 'string' || typeof raw.title !== 'string') {
    throw wireShapeError('parseBookingItem', 'service');
  }
  return { id: raw.id, title: raw.title };
}

function parsePanfiloRef(raw: unknown): BookingItem['panfilo'] {
  if (raw === null) return null;
  if (!isWireRecord(raw) || typeof raw.quote_id !== 'string' || typeof raw.request_ref !== 'string' || !isWireStringOrNull(raw.title)) {
    throw wireShapeError('parseBookingItem', 'panfilo');
  }
  return { quoteId: raw.quote_id, requestRef: raw.request_ref, title: raw.title };
}

function parseBusinessRef(raw: unknown, parser: string): BookingItem['business'] {
  if (!isWireRecord(raw) || typeof raw.id !== 'string' || !isWireStringOrNull(raw.name)
      || !isWireStringOrNull(raw.logo_url) || !isWireStringOrNull(raw.owner_id)) {
    throw wireShapeError(parser, 'business');
  }
  return { id: raw.id, name: raw.name, logoUrl: raw.logo_url, ownerId: raw.owner_id };
}

function parseCustomerRef(raw: unknown): BookingItem['customer'] {
  if (raw === null) return null;
  if (!isWireRecord(raw) || typeof raw.id !== 'string' || !isWireStringOrNull(raw.name) || !isWireStringOrNull(raw.avatar_url)) {
    throw wireShapeError('parseBookingItem', 'customer');
  }
  return { id: raw.id, name: raw.name, avatarUrl: raw.avatar_url };
}

function parseCan(raw: unknown): BookingCan {
  if (!isWireRecord(raw)) throw wireShapeError('parseBookingItem', 'can');
  const { cancel, approve, reject, calendar, message, book_again: bookAgain } = raw;
  if (typeof cancel !== 'boolean' || typeof approve !== 'boolean' || typeof reject !== 'boolean'
      || typeof calendar !== 'boolean' || typeof message !== 'boolean' || typeof bookAgain !== 'boolean') {
    throw wireShapeError('parseBookingItem', 'can');
  }
  return { cancel, approve, reject, calendar, message, bookAgain };
}

export function parseBookingItem(raw: unknown): BookingItem {
  const name = 'parseBookingItem';
  if (!isWireRecord(raw)) throw wireShapeError(name, 'row');
  const status = wireOneOf(STATUSES, raw.status);
  const mode = wireOneOf(MODES, raw.mode);
  const viewerRole = wireOneOf(VIEWER_ROLES, raw.viewer_role);
  const cancelledBy = raw.cancelled_by === null ? null : wireOneOf(CANCELLED_BY, raw.cancelled_by);
  if (typeof raw.id !== 'string') throw wireShapeError(name, 'id');
  if (!status) throw wireShapeError(name, 'status');
  if (!mode) throw wireShapeError(name, 'mode');
  if (!isWireInstant(raw.starts_at)) throw wireShapeError(name, 'starts_at');
  if (!isWireInstant(raw.ends_at)) throw wireShapeError(name, 'ends_at');
  if (typeof raw.time_zone !== 'string') throw wireShapeError(name, 'time_zone');
  if (!isWireStringOrNull(raw.customer_time_zone)) throw wireShapeError(name, 'customer_time_zone');
  if (typeof raw.zone_assumed !== 'boolean') throw wireShapeError(name, 'zone_assumed');
  if (!isWireInteger(raw.duration_minutes)) throw wireShapeError(name, 'duration_minutes');
  if (!isWirePriceOrNull(raw.price)) throw wireShapeError(name, 'price');
  if (!isWireStringOrNull(raw.currency)) throw wireShapeError(name, 'currency');
  if (!isWireStringOrNull(raw.customer_note)) throw wireShapeError(name, 'customer_note');
  if (!isWireStringOrNull(raw.decision_reason)) throw wireShapeError(name, 'decision_reason');
  if (!isWireStringOrNull(raw.cancel_reason)) throw wireShapeError(name, 'cancel_reason');
  if (cancelledBy === undefined) throw wireShapeError(name, 'cancelled_by');
  if (!isWireInstant(raw.created_at)) throw wireShapeError(name, 'created_at');
  if (!isWireInstantOrNull(raw.decided_at)) throw wireShapeError(name, 'decided_at');
  const completionDueAt = raw.completion_due_at === undefined
    ? null
  : isWireInstantOrNull(raw.completion_due_at)
      ? raw.completion_due_at
      : (() => { throw wireShapeError(name, 'completion_due_at'); })();
  const completionConfirmedAt = raw.completion_confirmed_at === undefined
    ? null
    : isWireInstantOrNull(raw.completion_confirmed_at)
      ? raw.completion_confirmed_at
      : (() => { throw wireShapeError(name, 'completion_confirmed_at'); })();
  const notCompletedReason = raw.not_completed_reason === undefined
    ? null
    : raw.not_completed_reason === null
      ? null
      : wireOneOf(NOT_COMPLETED_REASONS, raw.not_completed_reason) ?? (() => {
          throw wireShapeError(name, 'not_completed_reason');
        })();
  if (!viewerRole) throw wireShapeError(name, 'viewer_role');
  return {
    id: raw.id,
    status,
    mode,
    startsAt: raw.starts_at,
    endsAt: raw.ends_at,
    timeZone: raw.time_zone,
    customerTimeZone: raw.customer_time_zone,
    zoneAssumed: raw.zone_assumed,
    durationMinutes: raw.duration_minutes,
    price: raw.price,
    currency: raw.currency,
    customerNote: raw.customer_note,
    decisionReason: raw.decision_reason,
    cancelReason: raw.cancel_reason,
    cancelledBy,
    createdAt: raw.created_at,
    decidedAt: raw.decided_at,
    completionDueAt,
    completionConfirmedAt,
    notCompletedReason,
    viewerRole,
    service: parseServiceRef(raw.service),
    panfilo: parsePanfiloRef(raw.panfilo),
    business: parseBusinessRef(raw.business, name),
    customer: parseCustomerRef(raw.customer),
    can: parseCan(raw.can),
  };
}

/**
 * What a booking is for, as every screen names it: the service's title, or the request's title when
 * Panfilo.ai negotiated the booking from a quote; null when neither is known (an old booking whose
 * service is gone). The screen chooses its own words for null — this module holds none.
 */
export function bookingTitle(item: BookingItem): string | null {
  return item.service?.title ?? item.panfilo?.title ?? null;
}

export function parseBookingMenu(raw: unknown): BookingMenu {
  const name = 'parseBookingMenu';
  if (!isWireRecord(raw)) throw wireShapeError(name, 'row');
  const businessRow = raw.business;
  if (!isWireRecord(businessRow) || !isWireStringOrNull(businessRow.time_zone)) throw wireShapeError(name, 'business');
  const business = parseBusinessRef(businessRow, name);
  const reason = raw.reason === null ? null : wireOneOf(MENU_REASONS, raw.reason);
  if (reason === undefined) throw wireShapeError(name, 'reason');
  if (typeof raw.bookable !== 'boolean' || raw.bookable !== (reason === null)) throw wireShapeError(name, 'bookable');
  if (typeof raw.video_available !== 'boolean') throw wireShapeError(name, 'video_available');
  if (!Array.isArray(raw.services)) throw wireShapeError(name, 'services');
  return {
    business: { ...business, timeZone: businessRow.time_zone },
    bookable: raw.bookable,
    reason,
    videoAvailable: raw.video_available,
    services: raw.services.map(parseServicePublic),
  };
}

export function parseSlots(raw: unknown): SlotsWindow {
  const name = 'parseSlots';
  if (!isWireRecord(raw)) throw wireShapeError(name, 'row');
  const reason = raw.reason === null ? null : wireOneOf(SLOT_REASONS, raw.reason);
  if (reason === undefined) throw wireShapeError(name, 'reason');
  if (typeof raw.bookable !== 'boolean' || raw.bookable !== (reason === null)) throw wireShapeError(name, 'bookable');
  if (!isWireStringOrNull(raw.time_zone)) throw wireShapeError(name, 'time_zone');
  if (!isWireIntegerOrNull(raw.session_minutes)) throw wireShapeError(name, 'session_minutes');
  if (!isWireInstantOrNull(raw.horizon_ends_at)) throw wireShapeError(name, 'horizon_ends_at');
  if (!Array.isArray(raw.slots) || !raw.slots.every(isWireInstant)) throw wireShapeError(name, 'slots');
  if (!isWireInstant(raw.now)) throw wireShapeError(name, 'now');
  // A bookable window carries its zone, length and horizon; an unbookable one carries no slots.
  if (reason === null && (raw.time_zone === null || raw.session_minutes === null || raw.horizon_ends_at === null)) {
    throw wireShapeError(name, 'bookable window');
  }
  return {
    bookable: raw.bookable,
    reason,
    timeZone: raw.time_zone,
    sessionMinutes: raw.session_minutes,
    horizonEndsAt: raw.horizon_ends_at,
    slots: raw.slots,
    now: raw.now,
  };
}

function parseBookingPage(raw: unknown): BookingPage {
  const name = 'parseBookingPage';
  if (!isWireRecord(raw) || !Array.isArray(raw.items)) throw wireShapeError(name, 'items');
  if (!isWireStringOrNull(raw.next_cursor)) throw wireShapeError(name, 'next_cursor');
  return { items: raw.items.map(parseBookingItem), nextCursor: raw.next_cursor };
}

// ── Calls ───────────────────────────────────────────────────────────────────────────────────

/** A business's booking menu for the viewer: its services, whether it can be booked at all, and why not. */
export async function fetchBookingMenu(businessId: string): Promise<BookingMenu> {
  const { data, error } = await supabase.rpc('booking_menu', { p_business_id: businessId });
  if (error) throw error;
  return parseBookingMenu(data);
}

/**
 * The offered instants in a window. The only caller of the slots route: the answer is shared by
 * every viewer and cached at the edge, so the browser never asks the database for availability.
 */
export async function fetchSlots(serviceId: string, fromIso: string, toIso: string): Promise<SlotsWindow> {
  const query = new URLSearchParams({ service: serviceId, from: fromIso, to: toIso });
  const slots = parseSlots(await authedWorkerGet<unknown>(`${BOOKING_SLOTS_PATH}?${query.toString()}`));
  noteServerClock(slots.now);
  return slots;
}

/**
 * Asks for a booking. The viewer's zone goes with it, so the server can say how the customer reads
 * the time; the review step tells the customer so before the request is sent (ReviewStep). A
 * request that got no answer at all (status 0) may still have been stored: asking again
 * is safe, because the server answers a repeat of the same request with the booking it already holds.
 */
export async function createBooking(input: CreateBookingInput): Promise<BookingItem> {
  const args = {
    p_service_id: input.serviceId,
    p_starts_at: input.startsAt,
    p_mode: input.mode,
    p_note: input.note ?? null,
    p_customer_time_zone: viewerTimeZone(),
  };
  let result = await supabase.rpc('booking_create', args);
  if (result.error && result.status === 0) result = await supabase.rpc('booking_create', args);
  if (result.error) throw result.error;
  return parseBookingItem(result.data);
}

/**
 * One booking as the server sees it for the signed-in viewer. Used after card confirm so the UI
 * never invents "approved" — only HandyPay → payment_apply_session → payment_fulfill_service_booking does.
 */
export async function fetchBookingById(id: string): Promise<BookingItem | null> {
  const { data: sessionData } = await supabase.auth.getSession();
  const viewer = sessionData.session?.user?.id;
  if (!viewer) return null;
  const { data, error } = await supabase.rpc('booking_items', {
    p_booking_ids: [id],
    p_viewer: viewer,
    p_viewer_role: 'customer',
  });
  if (error || !Array.isArray(data) || data.length === 0) return null;
  try {
    const row = data[0];
    const item = row && typeof row === 'object' && 'item' in row ? (row as { item: unknown }).item : row;
    return parseBookingItem(item);
  } catch {
    return null;
  }
}

/** The specialist's answer to a request: approve it, or reject it with an optional reason. */
export async function decideBooking(id: string, decision: 'approve' | 'reject', reason?: string | null): Promise<BookingItem> {
  const { data, error } = await supabase.rpc('booking_decide', { p_booking_id: id, p_decision: decision, p_reason: reason ?? null });
  if (error) throw error;
  return parseBookingItem(data);
}

/** Cancels a booking from either side. The server decides whether this party may, and whether a reason is needed. */
export async function cancelBooking(id: string, reason?: string | null): Promise<BookingItem> {
  const { data, error } = await supabase.rpc('booking_cancel', { p_booking_id: id, p_reason: reason ?? null });
  if (error) throw error;
  return parseBookingItem(data);
}

/**
 * One page of a list, in the order the scope defines. The cursor is opaque: pass back what the last
 * page returned, and nothing else. A page is at most 100 rows, so a long list is loaded page by page.
 */
export async function listBookings(
  query: BookingListQuery,
  page: { limit?: number; cursor?: string | null } = {},
): Promise<BookingPage> {
  const selector = 'counterpart' in query
    ? { p_counterpart: query.counterpart }
    : { p_as: query.as, p_scope: query.scope };
  const { data, error } = await supabase.rpc('booking_list', {
    ...selector,
    p_limit: page.limit,
    p_cursor: page.cursor ?? undefined,
  });
  if (error) throw error;
  return parseBookingPage(data);
}

// ── Errors ──────────────────────────────────────────────────────────────────────────────────

/** Each booking hint the server raises, as the message the customer or specialist reads. */
const BOOKING_HINT_KEYS: Record<string, string> = {
  booking_own_service: 'bookingErrorOwnService',
  booking_unavailable: 'bookingErrorUnavailable',
  booking_slot_taken: 'bookingErrorSlotTaken',
  booking_slot_invalid: 'bookingErrorSlotInvalid',
  booking_state_invalid: 'bookingErrorStateInvalid',
  booking_expired: 'bookingErrorExpired',
  booking_mode_invalid: 'bookingErrorMode',
  booking_note_invalid: 'bookingErrorNote',
  booking_reason_required: 'bookingErrorReasonRequired',
  booking_reason_invalid: 'bookingErrorReasonInvalid',
  booking_decision_invalid: 'bookingErrorDecision',
  booking_list_invalid: 'bookingErrorList',
};

const BOOKING_GENERIC_KEY = 'bookingErrorGeneric';

/**
 * The message for a failed booking call. The shared rules (signed out, blocked, pending compliance,
 * the three rate limits, text refused) come first, from the scheduling mapper they share with the
 * service and availability screens. Anything the mapping does not name gets the generic message.
 */
export function bookingErrorMessageKey(error: unknown): string {
  const shared = sharedSchedulingErrorKey(error);
  if (shared) return shared;
  const refusal = rpcRefusal(error);
  if (!refusal) return BOOKING_GENERIC_KEY;
  // The limit's details say which of its two caps was reached (A5): each has its own sentence.
  if (refusal.hint === 'booking_limit_reached') {
    if (refusal.details === 'pending') return 'bookingErrorLimitPending';
    if (refusal.details === 'open') return 'bookingErrorLimitOpen';
    return BOOKING_GENERIC_KEY;
  }
  return BOOKING_HINT_KEYS[refusal.hint] ?? BOOKING_GENERIC_KEY;
}

// ── Cache ───────────────────────────────────────────────────────────────────────────────────

/**
 * Brings every mounted view of the schedule up to date after a write. Only the queries on screen
 * refetch (TanStack's default), so a write costs the reads it actually needs. There are no
 * optimistic writes: the server's status and `can` are the only truth.
 *
 * The writer's next session (the countdown, lib/nextSession.ts) is read again too, past the edge
 * cache: the other side's cached pulse is dropped when its notification is written, but nothing
 * notifies the writer — a session approved or booked minutes before its start would otherwise
 * reach the writer's screen only when that cache ran out.
 */
export async function invalidateScheduling(queryClient: QueryClient, viewerId: string): Promise<void> {
  void refreshSessionPulse({ force: true, fresh: true });
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.bookings.all }),
    queryClient.invalidateQueries({ queryKey: hubQueryKeys.root }),
    queryClient.invalidateQueries({ queryKey: mentoringUpcomingKey(viewerId) }),
  ]);
}
