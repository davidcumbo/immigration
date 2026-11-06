import { TURNAROUND_UNITS, type TurnaroundUnit } from './serviceTerms';
import {
  isWireBooleanOrNull, isWireInstant, isWireInstantOrNull, isWireInteger, isWireIntegerOrNull, isWireNumberOrNull, isWireRecord,
  isWireStringListOrNull, isWireStringOrNull, wireOneOf, wireShapeError,
} from './schedulingWire';

/**
 * Modo PANFILO.ai — a member's requests for quotes, as the database answers them to the member
 * (panfilo_requests_mine, supabase/migrations/20261030100000_panfilo_negotiation.sql), and the two
 * readings every screen and the Worker make of them: which quote is the most accessible, and how
 * far a request has got.
 *
 * Pure on purpose: no React, no Supabase, no DOM — the Worker bundles this file for the
 * get_quote_requests tool, and the Propostas tab and the chat tracker read the same payload
 * through src/lib/panfiloRequests.ts. The parser is strict (a key the contract promises is
 * missing → it throws, never half-data on screen), and the comparison is code, not a model:
 * "mais acessível" is the lowest stated price among active quotes on the SAME basis — one
 * currency, one duration, one tax rule — and nothing is ever converted.
 */

export const PANFILO_CASE_TYPES = ['no_listed_service', 'document_review', 'legal_review'] as const;
export type PanfiloCaseType = (typeof PANFILO_CASE_TYPES)[number];

/** The kinds of help a request may ask for — the keys of HELP_KINDS (worker/specialists/matching.ts) and the database's CHECK. */
export const PANFILO_HELP_KINDS = ['lawyer', 'translator', 'consultant', 'agency', 'language', 'visa', 'banking'] as const;
export type PanfiloHelpKind = (typeof PANFILO_HELP_KINDS)[number];

export const PANFILO_MODES_WANTED = ['standard', 'video', 'any'] as const;
export type PanfiloModeWanted = (typeof PANFILO_MODES_WANTED)[number];

export const PANFILO_TIME_WINDOWS = ['this_week', 'two_weeks', 'month', 'flexible'] as const;
export type PanfiloTimeWindow = (typeof PANFILO_TIME_WINDOWS)[number];

export const PANFILO_REQUEST_STATUSES = ['open', 'booked', 'closed', 'withdrawn', 'expired'] as const;
export type PanfiloRequestStatus = (typeof PANFILO_REQUEST_STATUSES)[number];

export const PANFILO_RECIPIENT_STATUSES = ['sent', 'seen', 'quoted', 'adjustment_requested', 'declined', 'expired', 'withdrawn', 'accepted', 'not_chosen'] as const;
export type PanfiloRecipientStatus = (typeof PANFILO_RECIPIENT_STATUSES)[number];

/** A specialist who may still answer (or has answered and may yet be chosen). */
export const PANFILO_LIVE_RECIPIENT_STATUSES: readonly PanfiloRecipientStatus[] = ['sent', 'seen', 'quoted', 'adjustment_requested'];

export const PANFILO_QUOTE_STATUSES = ['active', 'superseded', 'accepted', 'expired', 'withdrawn', 'not_chosen'] as const;
export type PanfiloQuoteStatus = (typeof PANFILO_QUOTE_STATUSES)[number];

const PANFILO_ADJUSTMENT_ANSWERS = ['revised', 'kept', 'expired'] as const;
export type PanfiloAdjustmentAnswer = (typeof PANFILO_ADJUSTMENT_ANSWERS)[number];

const PANFILO_STRATEGIES = ['single', 'compare'] as const;
const QUOTE_MODES = ['standard', 'video'] as const;

export const PANFILO_REQUEST_REF = /^P-[A-Z0-9]{6}$/;

export interface PanfiloQuote {
  id: string;
  /** 1, or 2 for the one replacement a specialist may send before the member decides. */
  version: number;
  status: PanfiloQuoteStatus;
  /** 0 for a free consultation (then no currency). */
  price: number;
  currency: string | null;
  priceIncludesTaxes: boolean;
  durationMinutes: number;
  mode: 'standard' | 'video';
  /** True: accepting books at once; false: the specialist still approves the booking. */
  panfiloMayBook: boolean;
  /** One to three instants the specialist offered, ISO. */
  proposedTimes: string[];
  /** The specialist's zone when the quote was sent. */
  timeZone: string;
  turnaroundValue: number | null;
  turnaroundUnit: TurnaroundUnit | null;
  /** The specialist's own words, shown to the member only — never to a model. */
  note: string | null;
  validUntil: string;
  bookingId: string | null;
  createdAt: string;
}

export interface PanfiloRecipient {
  id: string;
  businessId: string;
  businessName: string | null;
  ownerId: string | null;
  verified: boolean;
  /** The position Panfilo gave this specialist when the member approved the request: 1 is the most qualified. */
  rank: number;
  /** The reason codes the member saw on the card (worker/specialists/qualification.ts). */
  reasons: string[];
  status: PanfiloRecipientStatus;
  seenAt: string | null;
  answerDueAt: string;
  adjTargetPrice: number | null;
  adjTargetMinutes: number | null;
  adjOtherTimes: boolean | null;
  adjRequestedAt: string | null;
  adjAnswer: PanfiloAdjustmentAnswer | null;
  quotes: PanfiloQuote[];
}

export interface PanfiloRequest {
  id: string;
  /** The pseudonym the specialists see ("P-7KQ2AB"). */
  ref: string;
  status: PanfiloRequestStatus;
  /** Null once redacted (retention, erasure). */
  title: string | null;
  brief: string | null;
  caseType: PanfiloCaseType;
  helpKind: PanfiloHelpKind;
  countryCode: string;
  language: string;
  modeWanted: PanfiloModeWanted;
  timeWindow: PanfiloTimeWindow;
  strategy: 'single' | 'compare';
  sensitive: boolean;
  createdAt: string;
  expiresAt: string;
  closedAt: string | null;
  recipients: PanfiloRecipient[];
}

export interface PanfiloRequestsPayload {
  requests: PanfiloRequest[];
  openCount: number;
}

const PARSER = 'parsePanfiloRequestsPayload';

function parseQuote(raw: unknown): PanfiloQuote {
  if (!isWireRecord(raw)) throw wireShapeError(PARSER, 'quote');
  if (typeof raw.id !== 'string') throw wireShapeError(PARSER, 'quote.id');
  if (!isWireInteger(raw.version)) throw wireShapeError(PARSER, 'quote.version');
  const status = wireOneOf(PANFILO_QUOTE_STATUSES, raw.status);
  if (!status) throw wireShapeError(PARSER, 'quote.status');
  if (typeof raw.price !== 'number' || !Number.isFinite(raw.price)) throw wireShapeError(PARSER, 'quote.price');
  if (!isWireStringOrNull(raw.currency)) throw wireShapeError(PARSER, 'quote.currency');
  if (typeof raw.price_includes_taxes !== 'boolean') throw wireShapeError(PARSER, 'quote.price_includes_taxes');
  if (!isWireInteger(raw.duration_minutes)) throw wireShapeError(PARSER, 'quote.duration_minutes');
  const mode = wireOneOf(QUOTE_MODES, raw.mode);
  if (!mode) throw wireShapeError(PARSER, 'quote.mode');
  if (typeof raw.panfilo_may_book !== 'boolean') throw wireShapeError(PARSER, 'quote.panfilo_may_book');
  if (!Array.isArray(raw.proposed_times) || !raw.proposed_times.every(isWireInstant)) throw wireShapeError(PARSER, 'quote.proposed_times');
  if (typeof raw.time_zone !== 'string') throw wireShapeError(PARSER, 'quote.time_zone');
  if (!isWireIntegerOrNull(raw.turnaround_value)) throw wireShapeError(PARSER, 'quote.turnaround_value');
  const turnaroundUnit = raw.turnaround_unit === null ? null : wireOneOf(TURNAROUND_UNITS, raw.turnaround_unit);
  if (turnaroundUnit === undefined) throw wireShapeError(PARSER, 'quote.turnaround_unit');
  if (!isWireStringOrNull(raw.note)) throw wireShapeError(PARSER, 'quote.note');
  if (!isWireInstant(raw.valid_until)) throw wireShapeError(PARSER, 'quote.valid_until');
  if (!isWireStringOrNull(raw.booking_id)) throw wireShapeError(PARSER, 'quote.booking_id');
  if (!isWireInstant(raw.created_at)) throw wireShapeError(PARSER, 'quote.created_at');
  return {
    id: raw.id,
    version: raw.version,
    status,
    price: raw.price,
    currency: raw.currency,
    priceIncludesTaxes: raw.price_includes_taxes,
    durationMinutes: raw.duration_minutes,
    mode,
    panfiloMayBook: raw.panfilo_may_book,
    proposedTimes: raw.proposed_times,
    timeZone: raw.time_zone,
    turnaroundValue: raw.turnaround_value,
    turnaroundUnit,
    note: raw.note,
    validUntil: raw.valid_until,
    bookingId: raw.booking_id,
    createdAt: raw.created_at,
  };
}

function parseRecipient(raw: unknown): PanfiloRecipient {
  if (!isWireRecord(raw)) throw wireShapeError(PARSER, 'recipient');
  if (typeof raw.id !== 'string') throw wireShapeError(PARSER, 'recipient.id');
  if (typeof raw.business_id !== 'string') throw wireShapeError(PARSER, 'recipient.business_id');
  if (!isWireStringOrNull(raw.business_name)) throw wireShapeError(PARSER, 'recipient.business_name');
  if (!isWireStringOrNull(raw.owner_id)) throw wireShapeError(PARSER, 'recipient.owner_id');
  if (typeof raw.verified !== 'boolean') throw wireShapeError(PARSER, 'recipient.verified');
  if (!isWireInteger(raw.rank)) throw wireShapeError(PARSER, 'recipient.rank');
  if (!isWireStringListOrNull(raw.reasons)) throw wireShapeError(PARSER, 'recipient.reasons');
  const status = wireOneOf(PANFILO_RECIPIENT_STATUSES, raw.status);
  if (!status) throw wireShapeError(PARSER, 'recipient.status');
  if (!isWireInstantOrNull(raw.seen_at)) throw wireShapeError(PARSER, 'recipient.seen_at');
  if (!isWireInstant(raw.answer_due_at)) throw wireShapeError(PARSER, 'recipient.answer_due_at');
  if (!isWireNumberOrNull(raw.adj_target_price)) throw wireShapeError(PARSER, 'recipient.adj_target_price');
  if (!isWireIntegerOrNull(raw.adj_target_minutes)) throw wireShapeError(PARSER, 'recipient.adj_target_minutes');
  if (!isWireBooleanOrNull(raw.adj_other_times)) throw wireShapeError(PARSER, 'recipient.adj_other_times');
  if (!isWireInstantOrNull(raw.adj_requested_at)) throw wireShapeError(PARSER, 'recipient.adj_requested_at');
  const adjAnswer = raw.adj_answer === null ? null : wireOneOf(PANFILO_ADJUSTMENT_ANSWERS, raw.adj_answer);
  if (adjAnswer === undefined) throw wireShapeError(PARSER, 'recipient.adj_answer');
  if (!Array.isArray(raw.quotes)) throw wireShapeError(PARSER, 'recipient.quotes');
  return {
    id: raw.id,
    businessId: raw.business_id,
    businessName: raw.business_name,
    ownerId: raw.owner_id,
    verified: raw.verified,
    rank: raw.rank,
    reasons: raw.reasons ?? [],
    status,
    seenAt: raw.seen_at,
    answerDueAt: raw.answer_due_at,
    adjTargetPrice: raw.adj_target_price,
    adjTargetMinutes: raw.adj_target_minutes,
    adjOtherTimes: raw.adj_other_times,
    adjRequestedAt: raw.adj_requested_at,
    adjAnswer,
    quotes: raw.quotes.map(parseQuote),
  };
}

function parseRequest(raw: unknown): PanfiloRequest {
  if (!isWireRecord(raw)) throw wireShapeError(PARSER, 'request');
  if (typeof raw.id !== 'string') throw wireShapeError(PARSER, 'request.id');
  if (typeof raw.ref !== 'string' || !PANFILO_REQUEST_REF.test(raw.ref)) throw wireShapeError(PARSER, 'request.ref');
  const status = wireOneOf(PANFILO_REQUEST_STATUSES, raw.status);
  if (!status) throw wireShapeError(PARSER, 'request.status');
  if (!isWireStringOrNull(raw.title)) throw wireShapeError(PARSER, 'request.title');
  if (!isWireStringOrNull(raw.brief)) throw wireShapeError(PARSER, 'request.brief');
  const caseType = wireOneOf(PANFILO_CASE_TYPES, raw.case_type);
  if (!caseType) throw wireShapeError(PARSER, 'request.case_type');
  const helpKind = wireOneOf(PANFILO_HELP_KINDS, raw.help_kind);
  if (!helpKind) throw wireShapeError(PARSER, 'request.help_kind');
  if (typeof raw.country_code !== 'string') throw wireShapeError(PARSER, 'request.country_code');
  if (typeof raw.language !== 'string') throw wireShapeError(PARSER, 'request.language');
  const modeWanted = wireOneOf(PANFILO_MODES_WANTED, raw.mode_wanted);
  if (!modeWanted) throw wireShapeError(PARSER, 'request.mode_wanted');
  const timeWindow = wireOneOf(PANFILO_TIME_WINDOWS, raw.time_window);
  if (!timeWindow) throw wireShapeError(PARSER, 'request.time_window');
  const strategy = wireOneOf(PANFILO_STRATEGIES, raw.strategy);
  if (!strategy) throw wireShapeError(PARSER, 'request.strategy');
  if (typeof raw.sensitive !== 'boolean') throw wireShapeError(PARSER, 'request.sensitive');
  if (!isWireInstant(raw.created_at)) throw wireShapeError(PARSER, 'request.created_at');
  if (!isWireInstant(raw.expires_at)) throw wireShapeError(PARSER, 'request.expires_at');
  if (!isWireInstantOrNull(raw.closed_at)) throw wireShapeError(PARSER, 'request.closed_at');
  if (!Array.isArray(raw.recipients)) throw wireShapeError(PARSER, 'request.recipients');
  return {
    id: raw.id,
    ref: raw.ref,
    status,
    title: raw.title,
    brief: raw.brief,
    caseType,
    helpKind,
    countryCode: raw.country_code,
    language: raw.language,
    modeWanted,
    timeWindow,
    strategy,
    sensitive: raw.sensitive,
    createdAt: raw.created_at,
    expiresAt: raw.expires_at,
    closedAt: raw.closed_at,
    recipients: raw.recipients.map(parseRecipient),
  };
}

/** panfilo_requests_mine's answer (also what panfilo_request_create, _withdraw and panfilo_adjustment_ask return). */
export function parsePanfiloRequestsPayload(raw: unknown): PanfiloRequestsPayload {
  if (!isWireRecord(raw)) throw wireShapeError(PARSER, 'payload');
  if (!Array.isArray(raw.requests)) throw wireShapeError(PARSER, 'requests');
  if (!isWireInteger(raw.open_count)) throw wireShapeError(PARSER, 'open_count');
  return { requests: raw.requests.map(parseRequest), openCount: raw.open_count };
}

export interface QuoteComparison {
  /** Every active quote shares one currency, one duration and one tax rule: their prices can be compared. */
  sameBasis: boolean;
  /** The lowest price among the active quotes, only on the same basis and when no two tie; else null. */
  cheapestQuoteId: string | null;
  currenciesDiffer: boolean;
  durationsDiffer: boolean;
  taxesDiffer: boolean;
}

/** The quotes a member may still choose from: the active one of each recipient (a replaced or expired quote is not an offer). */
export function activeQuotes(recipients: readonly PanfiloRecipient[]): PanfiloQuote[] {
  return recipients.flatMap((recipient) => recipient.quotes.filter((quote) => quote.status === 'active'));
}

/**
 * Which active quote is the most accessible — by code, never by a model, and only when the quotes
 * can honestly be compared. With fewer than two quotes there is nothing to compare; a tie names
 * nobody. A free quote (price 0, no currency) shares a basis only with other free quotes.
 */
export function compareQuotes(quotes: readonly PanfiloQuote[]): QuoteComparison {
  const active = quotes.filter((quote) => quote.status === 'active');
  const distinct = <T>(values: readonly T[]) => new Set(values).size > 1;
  const currenciesDiffer = distinct(active.map((quote) => quote.currency ?? ''));
  const durationsDiffer = distinct(active.map((quote) => quote.durationMinutes));
  const taxesDiffer = distinct(active.map((quote) => quote.priceIncludesTaxes));
  const sameBasis = active.length >= 2 && !currenciesDiffer && !durationsDiffer && !taxesDiffer;
  let cheapestQuoteId: string | null = null;
  if (sameBasis) {
    const lowest = Math.min(...active.map((quote) => quote.price));
    const cheapest = active.filter((quote) => quote.price === lowest);
    cheapestQuoteId = cheapest.length === 1 ? cheapest[0].id : null;
  }
  return { sameBasis, cheapestQuoteId, currenciesDiffer, durationsDiffer, taxesDiffer };
}

export interface RequestProgress {
  /** Specialists who answered: a quote, a decline, or a closed state (expired, withdrawn, chosen or not). */
  answered: number;
  /** Specialists who may still answer (sent, seen, or asked for an adjustment). */
  pending: number;
  allAnswered: boolean;
}

/** How far a request has got: who still owes an answer. */
export function requestProgress(recipients: readonly PanfiloRecipient[]): RequestProgress {
  const pending = recipients.filter((recipient) => recipient.status === 'sent' || recipient.status === 'seen' || recipient.status === 'adjustment_requested').length;
  return { answered: recipients.length - pending, pending, allAnswered: recipients.length > 0 && pending === 0 };
}
