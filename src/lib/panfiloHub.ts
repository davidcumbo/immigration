import { supabase } from './supabase';
import { formatLocalDay, formatSlotTime, localDayOf } from './bookingTime';
import { noteServerClock } from './mentoring';
import { panfiloErrorKey } from './panfiloHints';
import {
  PANFILO_CASE_TYPES, PANFILO_HELP_KINDS, PANFILO_MODES_WANTED, PANFILO_TIME_WINDOWS,
  type PanfiloCaseType, type PanfiloHelpKind, type PanfiloModeWanted, type PanfiloTimeWindow,
} from './panfiloQuotes';
import { REPORT_REASONS } from './reportReasons';
import { rpcRefusal } from './rpcFallback';
import {
  isWireBooleanOrNull, isWireInstant, isWireInstantOrNull, isWireInteger, isWireIntegerOrNull, isWireNumberOrNull,
  isWireRecord, isWireStringOrNull, wireOneOf, wireShapeError,
} from './schedulingWire';
import { SESSION_MINUTE_OPTIONS, TURNAROUND_UNITS, type SessionMinutes, type TurnaroundUnit } from './serviceTerms';

/**
 * Modo PANFILO.ai, the specialist's side (Professional Hub › Panfilo.ai): the requests Panfilo.ai
 * sent them for a member, and their answers. The ONE module that calls the specialist RPCs of
 * supabase/migrations/20261030100000_panfilo_negotiation.sql and 20261030101000_panfilo_accept.sql.
 * Every call resolves the caller's own page from the session — the browser never sends a page id —
 * and every answer is read by a strict parser: a shape the contract does not promise throws.
 *
 * What the specialist is never sent: the member's id, name, photo or contacts (the request carries
 * a pseudonym, `P-XXXXXX`, until a quote is accepted), and the brief before the request is opened.
 */

export const PANFILO_INBOX_VIEWS = ['new', 'answered', 'archive'] as const;
export type PanfiloInboxView = (typeof PANFILO_INBOX_VIEWS)[number];

export const PANFILO_RECIPIENT_STATUSES = [
  'sent', 'seen', 'quoted', 'adjustment_requested', 'declined', 'expired', 'withdrawn', 'accepted', 'not_chosen',
] as const;
export type PanfiloRecipientStatus = (typeof PANFILO_RECIPIENT_STATUSES)[number];

// The request vocabulary is defined once, in panfiloQuotes.ts (shared with the Worker's tools and the
// member's cards); the Hub re-exports it so its components read one source.
export { PANFILO_CASE_TYPES, PANFILO_HELP_KINDS, PANFILO_MODES_WANTED, PANFILO_TIME_WINDOWS };
export type { PanfiloCaseType, PanfiloHelpKind, PanfiloModeWanted, PanfiloTimeWindow };
export const PANFILO_QUOTE_MODES = ['standard', 'video'] as const;
export type PanfiloQuoteMode = (typeof PANFILO_QUOTE_MODES)[number];
/** The label of each session format — the booking screens' own names, for the request card and the quote composer alike. */
export const PANFILO_MODE_LABEL_KEYS: Readonly<Record<PanfiloQuoteMode, string>> = {
  standard: 'bookingModeStandard',
  video: 'bookingModeVideo',
};

/** The reasons a specialist may give; 'mode_off' is written only by the server when the mode is switched off. */
export const PANFILO_DECLINE_REASONS = ['not_my_area', 'no_availability', 'need_more_info', 'inappropriate', 'other'] as const;
export type PanfiloDeclineReason = (typeof PANFILO_DECLINE_REASONS)[number];
/** How long a quote stands: a day, three days (the default) or a week. */
export const PANFILO_VALIDITY_HOURS = [24, 72, 168] as const;
export type PanfiloValidityHours = (typeof PANFILO_VALIDITY_HOURS)[number];
/**
 * The report reasons the server accepts for a request: the platform's closed codes without 'other',
 * which stands for a typed text — no free text from a specialist reaches staff this way.
 */
export const PANFILO_REPORT_REASONS = REPORT_REASONS.filter((reason) => reason.code !== 'other');

const PANFILO_LANGUAGES = ['pt', 'en', 'fr', 'es', 'sw'] as const;
const QUOTE_STATUSES = ['active', 'superseded', 'accepted', 'expired', 'withdrawn', 'not_chosen'] as const;
const ADJUSTMENT_ANSWERS = ['revised', 'kept', 'expired'] as const;
const COUNTRY_CODE = /^[A-Z]{2}$/;
const INBOX_PAGE = 30;

export interface PanfiloInboxQuote {
  id: string;
  version: number;
  status: (typeof QUOTE_STATUSES)[number];
  price: number;
  currency: string | null;
  priceIncludesTaxes: boolean;
  durationMinutes: SessionMinutes;
  mode: PanfiloQuoteMode;
  proposedTimes: string[];
  /** The page's zone when the quote was sent: the times were chosen on that clock. */
  timeZone: string;
  panfiloMayBook: boolean;
  /** The validity the specialist chose: what a revision starts from, and part of "the same terms". */
  validityHours: PanfiloValidityHours;
  /** The instant that validity gave when sent, capped by the first time minus the page's notice. */
  validUntil: string;
  turnaroundValue: number | null;
  turnaroundUnit: TurnaroundUnit | null;
  note: string | null;
}

/** What the member asked to change, once; `answer` is how the specialist replied, null while they have not. */
export interface PanfiloAdjustment {
  targetPrice: number | null;
  targetMinutes: number | null;
  otherTimes: boolean | null;
  requestedAt: string;
  answer: (typeof ADJUSTMENT_ANSWERS)[number] | null;
}

export interface PanfiloInboxItem {
  recipientId: string;
  /** The member's pseudonym on this request. */
  requestRef: string;
  status: PanfiloRecipientStatus;
  caseType: PanfiloCaseType;
  helpKind: PanfiloHelpKind;
  countryCode: string;
  language: (typeof PANFILO_LANGUAGES)[number];
  modeWanted: PanfiloModeWanted;
  timeWindow: PanfiloTimeWindow;
  /** Other specialists were asked too; who they are is never said. */
  comparison: boolean;
  sensitive: boolean;
  /** Null once the text was redacted. In the reader's account language when Panfilo.ai translated it. */
  title: string | null;
  /** The language the member wrote in when `title` (and the brief) are Panfilo.ai's translation; else null. */
  translatedFrom: (typeof PANFILO_LANGUAGES)[number] | null;
  /** The member's own title, beside a translation; null when nothing was translated. */
  titleOriginal: string | null;
  createdAt: string;
  answerDueAt: string;
  seenAt: string | null;
  answeredAt: string | null;
  closedAt: string | null;
  adj: PanfiloAdjustment | null;
  /** The newest quote, when one was sent. */
  quote: PanfiloInboxQuote | null;
  /** The case text: carried only by an opened request (panfilo_request_open), never by the list; null once redacted. */
  brief?: string | null;
  /** The member's own brief beside a translated one, on an opened request. */
  briefOriginal?: string | null;
}

/** An inbox item once opened: the brief is part of the contract. */
export interface PanfiloOpenedRequest extends PanfiloInboxItem {
  brief: string | null;
  briefOriginal: string | null;
}

export interface PanfiloInboxPage {
  items: PanfiloInboxItem[];
  nextCursor: string | null;
  counts: { new: number; answered: number };
  /** Requests received in the last seven days, against the weekly capacity. */
  capacity: { used: number; max: number };
}

/** The page's free times for a session length, as the server offers them, with its clock. */
export interface PanfiloSlotsWindow {
  timeZone: string;
  sessionMinutes: number;
  slots: string[];
  now: string;
}

/** A quote as the composer sends it (panfilo_quote_send's p_terms, in camelCase). */
export interface PanfiloQuoteTerms {
  price: number;
  currency: string | null;
  priceIncludesTaxes: boolean;
  durationMinutes: SessionMinutes;
  mode: PanfiloQuoteMode;
  proposedTimes: string[];
  panfiloMayBook: boolean;
  validityHours: PanfiloValidityHours;
  turnaroundValue: number | null;
  turnaroundUnit: TurnaroundUnit | null;
  note: string | null;
}

// ── Parsers ────────────────────────────────────────────────────────────────────────────────

function isSessionMinutes(raw: unknown): raw is SessionMinutes {
  return SESSION_MINUTE_OPTIONS.some((minutes) => minutes === raw);
}

function isValidityHours(raw: unknown): raw is PanfiloValidityHours {
  return PANFILO_VALIDITY_HOURS.some((hours) => hours === raw);
}

function parseQuote(raw: unknown, parser: string): PanfiloInboxQuote | null {
  if (raw === null) return null;
  if (!isWireRecord(raw)) throw wireShapeError(parser, 'quote');
  const status = wireOneOf(QUOTE_STATUSES, raw.status);
  const mode = wireOneOf(PANFILO_QUOTE_MODES, raw.mode);
  const turnaroundUnit = raw.turnaround_unit === null ? null : wireOneOf(TURNAROUND_UNITS, raw.turnaround_unit);
  if (typeof raw.id !== 'string') throw wireShapeError(parser, 'quote.id');
  if (!isWireInteger(raw.version)) throw wireShapeError(parser, 'quote.version');
  if (!status) throw wireShapeError(parser, 'quote.status');
  if (typeof raw.price !== 'number' || !(raw.price >= 0)) throw wireShapeError(parser, 'quote.price');
  if (!isWireStringOrNull(raw.currency)) throw wireShapeError(parser, 'quote.currency');
  if (typeof raw.price_includes_taxes !== 'boolean') throw wireShapeError(parser, 'quote.price_includes_taxes');
  if (!isSessionMinutes(raw.duration_minutes)) throw wireShapeError(parser, 'quote.duration_minutes');
  if (!mode) throw wireShapeError(parser, 'quote.mode');
  if (!Array.isArray(raw.proposed_times) || !raw.proposed_times.every(isWireInstant)) throw wireShapeError(parser, 'quote.proposed_times');
  if (typeof raw.time_zone !== 'string') throw wireShapeError(parser, 'quote.time_zone');
  if (typeof raw.panfilo_may_book !== 'boolean') throw wireShapeError(parser, 'quote.panfilo_may_book');
  if (!isValidityHours(raw.validity_hours)) throw wireShapeError(parser, 'quote.validity_hours');
  if (!isWireInstant(raw.valid_until)) throw wireShapeError(parser, 'quote.valid_until');
  if (!isWireIntegerOrNull(raw.turnaround_value)) throw wireShapeError(parser, 'quote.turnaround_value');
  if (turnaroundUnit === undefined || (raw.turnaround_value === null) !== (turnaroundUnit === null)) throw wireShapeError(parser, 'quote.turnaround');
  if (!isWireStringOrNull(raw.note)) throw wireShapeError(parser, 'quote.note');
  return {
    id: raw.id,
    version: raw.version,
    status,
    price: raw.price,
    currency: raw.currency,
    priceIncludesTaxes: raw.price_includes_taxes,
    durationMinutes: raw.duration_minutes,
    mode,
    proposedTimes: raw.proposed_times,
    timeZone: raw.time_zone,
    panfiloMayBook: raw.panfilo_may_book,
    validityHours: raw.validity_hours,
    validUntil: raw.valid_until,
    turnaroundValue: raw.turnaround_value,
    turnaroundUnit,
    note: raw.note,
  };
}

function parseAdjustment(raw: unknown, parser: string): PanfiloAdjustment | null {
  if (raw === null) return null;
  if (!isWireRecord(raw)) throw wireShapeError(parser, 'adj');
  const answer = raw.answer === null ? null : wireOneOf(ADJUSTMENT_ANSWERS, raw.answer);
  if (!isWireNumberOrNull(raw.target_price)) throw wireShapeError(parser, 'adj.target_price');
  if (!isWireIntegerOrNull(raw.target_minutes)) throw wireShapeError(parser, 'adj.target_minutes');
  if (!isWireBooleanOrNull(raw.other_times)) throw wireShapeError(parser, 'adj.other_times');
  if (!isWireInstant(raw.requested_at)) throw wireShapeError(parser, 'adj.requested_at');
  if (answer === undefined) throw wireShapeError(parser, 'adj.answer');
  return {
    targetPrice: raw.target_price,
    targetMinutes: raw.target_minutes,
    otherTimes: raw.other_times,
    requestedAt: raw.requested_at,
    answer,
  };
}

export function parsePanfiloInboxItem(raw: unknown): PanfiloInboxItem {
  const parser = 'parsePanfiloInboxItem';
  if (!isWireRecord(raw)) throw wireShapeError(parser, 'item');
  const status = wireOneOf(PANFILO_RECIPIENT_STATUSES, raw.status);
  const caseType = wireOneOf(PANFILO_CASE_TYPES, raw.case_type);
  const helpKind = wireOneOf(PANFILO_HELP_KINDS, raw.help_kind);
  const language = wireOneOf(PANFILO_LANGUAGES, raw.language);
  const modeWanted = wireOneOf(PANFILO_MODES_WANTED, raw.mode_wanted);
  const timeWindow = wireOneOf(PANFILO_TIME_WINDOWS, raw.time_window);
  if (typeof raw.recipient_id !== 'string') throw wireShapeError(parser, 'recipient_id');
  if (typeof raw.request_ref !== 'string') throw wireShapeError(parser, 'request_ref');
  if (!status) throw wireShapeError(parser, 'status');
  if (!caseType) throw wireShapeError(parser, 'case_type');
  if (!helpKind) throw wireShapeError(parser, 'help_kind');
  if (typeof raw.country_code !== 'string' || !COUNTRY_CODE.test(raw.country_code)) throw wireShapeError(parser, 'country_code');
  if (!language) throw wireShapeError(parser, 'language');
  if (!modeWanted) throw wireShapeError(parser, 'mode_wanted');
  if (!timeWindow) throw wireShapeError(parser, 'time_window');
  if (typeof raw.comparison !== 'boolean') throw wireShapeError(parser, 'comparison');
  if (typeof raw.sensitive !== 'boolean') throw wireShapeError(parser, 'sensitive');
  if (!isWireStringOrNull(raw.title)) throw wireShapeError(parser, 'title');
  // A translation's fields (20261031100000): absent from an older answer, which translated nothing.
  const translatedFrom = raw.translated_from === undefined || raw.translated_from === null ? null : wireOneOf(PANFILO_LANGUAGES, raw.translated_from);
  if (translatedFrom === undefined) throw wireShapeError(parser, 'translated_from');
  const titleOriginal = raw.title_original === undefined ? null : raw.title_original;
  if (!isWireStringOrNull(titleOriginal)) throw wireShapeError(parser, 'title_original');
  if (!isWireInstant(raw.created_at)) throw wireShapeError(parser, 'created_at');
  if (!isWireInstant(raw.answer_due_at)) throw wireShapeError(parser, 'answer_due_at');
  if (!isWireInstantOrNull(raw.seen_at)) throw wireShapeError(parser, 'seen_at');
  if (!isWireInstantOrNull(raw.answered_at)) throw wireShapeError(parser, 'answered_at');
  if (!isWireInstantOrNull(raw.closed_at)) throw wireShapeError(parser, 'closed_at');
  if (!('adj' in raw)) throw wireShapeError(parser, 'adj');
  if (!('quote' in raw)) throw wireShapeError(parser, 'quote');
  return {
    recipientId: raw.recipient_id,
    requestRef: raw.request_ref,
    status,
    caseType,
    helpKind,
    countryCode: raw.country_code,
    language,
    modeWanted,
    timeWindow,
    comparison: raw.comparison,
    sensitive: raw.sensitive,
    title: raw.title,
    translatedFrom,
    titleOriginal,
    createdAt: raw.created_at,
    answerDueAt: raw.answer_due_at,
    seenAt: raw.seen_at,
    answeredAt: raw.answered_at,
    closedAt: raw.closed_at,
    adj: parseAdjustment(raw.adj, parser),
    quote: parseQuote(raw.quote, parser),
  };
}

/** The item panfilo_request_open answers: the inbox item plus the brief, which only this call carries. */
export function parsePanfiloOpenedRequest(raw: unknown): PanfiloOpenedRequest {
  const item = parsePanfiloInboxItem(raw);
  if (!isWireRecord(raw) || !isWireStringOrNull(raw.brief)) throw wireShapeError('parsePanfiloOpenedRequest', 'brief');
  const briefOriginal = raw.brief_original === undefined ? null : raw.brief_original;
  if (!isWireStringOrNull(briefOriginal)) throw wireShapeError('parsePanfiloOpenedRequest', 'brief_original');
  return { ...item, brief: raw.brief, briefOriginal };
}

export function parsePanfiloInboxPage(raw: unknown): PanfiloInboxPage {
  const parser = 'parsePanfiloInboxPage';
  if (!isWireRecord(raw)) throw wireShapeError(parser, 'page');
  if (!Array.isArray(raw.items)) throw wireShapeError(parser, 'items');
  if (!isWireStringOrNull(raw.next_cursor)) throw wireShapeError(parser, 'next_cursor');
  const counts = raw.counts;
  if (!isWireRecord(counts) || !isWireInteger(counts.new) || !isWireInteger(counts.answered)) throw wireShapeError(parser, 'counts');
  const capacity = raw.capacity;
  if (!isWireRecord(capacity) || !isWireInteger(capacity.used) || !isWireInteger(capacity.max)) throw wireShapeError(parser, 'capacity');
  return {
    items: raw.items.map(parsePanfiloInboxItem),
    nextCursor: raw.next_cursor,
    counts: { new: counts.new, answered: counts.answered },
    capacity: { used: capacity.used, max: capacity.max },
  };
}

export function parsePanfiloSlots(raw: unknown): PanfiloSlotsWindow {
  const parser = 'parsePanfiloSlots';
  if (!isWireRecord(raw)) throw wireShapeError(parser, 'row');
  if (typeof raw.time_zone !== 'string') throw wireShapeError(parser, 'time_zone');
  if (!isWireInteger(raw.session_minutes)) throw wireShapeError(parser, 'session_minutes');
  if (!Array.isArray(raw.slots) || !raw.slots.every(isWireInstant)) throw wireShapeError(parser, 'slots');
  if (!isWireInstant(raw.now)) throw wireShapeError(parser, 'now');
  return { timeZone: raw.time_zone, sessionMinutes: raw.session_minutes, slots: raw.slots, now: raw.now };
}

/** A proposed time in words, on the clock of the zone given: "ter., 3 nov. 10:00". */
export function formatProposedTime(iso: string, timeZone: string, locale: string): string {
  return `${formatLocalDay(localDayOf(iso, timeZone), locale, { weekday: 'short', day: 'numeric', month: 'short' })} ${formatSlotTime(iso, timeZone, locale)}`;
}

// ── The quote payload ──────────────────────────────────────────────────────────────────────

/** The p_terms key the database reads for each term: the one mapping, used to send and to name a refused field. */
const QUOTE_TERM_KEYS: Readonly<Record<keyof PanfiloQuoteTerms, string>> = {
  price: 'price',
  currency: 'currency',
  priceIncludesTaxes: 'price_includes_taxes',
  durationMinutes: 'duration_minutes',
  mode: 'mode',
  proposedTimes: 'proposed_times',
  panfiloMayBook: 'panfilo_may_book',
  validityHours: 'validity_hours',
  turnaroundValue: 'turnaround_value',
  turnaroundUnit: 'turnaround_unit',
  note: 'note',
};
const QUOTE_TERMS = Object.keys(QUOTE_TERM_KEYS) as ReadonlyArray<keyof PanfiloQuoteTerms>;

/** Every term under the server's own name: p_terms is a closed list, and a quote always states all of them. */
export function panfiloQuotePayload(terms: PanfiloQuoteTerms): Record<string, string | number | boolean | string[] | null> {
  const payload: Record<string, string | number | boolean | string[] | null> = {};
  for (const term of QUOTE_TERMS) payload[QUOTE_TERM_KEYS[term]] = terms[term];
  return payload;
}

/** Refusals the server ties to one term without naming it in `details`. */
const QUOTE_HINT_FIELDS: Readonly<Record<string, keyof PanfiloQuoteTerms>> = {
  panfilo_times_invalid: 'proposedTimes',
  panfilo_validity_invalid: 'validityHours',
  panfilo_note_invalid: 'note',
  booking_mode_invalid: 'mode',
};

/** What to tell the specialist about a refused quote, and under which field it belongs. */
export function panfiloQuoteRefusal(error: unknown): { key: string; field?: keyof PanfiloQuoteTerms } {
  const key = panfiloErrorKey(error);
  const refusal = rpcRefusal(error);
  if (!refusal) return { key };
  const field = refusal.hint === 'panfilo_quote_invalid'
    ? QUOTE_TERMS.find((term) => QUOTE_TERM_KEYS[term] === refusal.details)
    : QUOTE_HINT_FIELDS[refusal.hint];
  return field ? { key, field } : { key };
}

// ── Calls ──────────────────────────────────────────────────────────────────────────────────

/** One page of the specialist's requests in a view; the cursor is opaque, pass back what the last page gave. */
export async function fetchPanfiloInbox(view: PanfiloInboxView, cursor: string | null): Promise<PanfiloInboxPage> {
  const { data, error } = await supabase.rpc('panfilo_inbox', { p_view: view, p_limit: INBOX_PAGE, p_cursor: cursor });
  if (error) throw error;
  return parsePanfiloInboxPage(data);
}

/** Opens a request: the server marks it seen and, only now, sends the brief. */
export async function openPanfiloRequest(recipientId: string): Promise<PanfiloOpenedRequest> {
  const { data, error } = await supabase.rpc('panfilo_request_open', { p_recipient_id: recipientId });
  if (error) throw error;
  return parsePanfiloOpenedRequest(data);
}

/** The page's free times for a session length in a window (at most 14 days), from its own schedule. */
export async function fetchPanfiloSlots(minutes: SessionMinutes, fromIso: string, toIso: string): Promise<PanfiloSlotsWindow> {
  const { data, error } = await supabase.rpc('panfilo_slots', { p_minutes: minutes, p_from: fromIso, p_to: toIso });
  if (error) throw error;
  const slots = parsePanfiloSlots(data);
  noteServerClock(slots.now);
  return slots;
}

/**
 * Sends the quote (or its one revision). The same terms sent twice are one quote: asking again is safe.
 * `answersAdjustment` says the composer was opened on the member's adjustment: only then do unchanged
 * terms answer "I keep my proposal" — a retry that lands after the member asked never does.
 */
export async function sendPanfiloQuote(recipientId: string, terms: PanfiloQuoteTerms, answersAdjustment: boolean): Promise<PanfiloInboxItem> {
  const { data, error } = await supabase.rpc('panfilo_quote_send', {
    p_recipient_id: recipientId,
    p_terms: { ...panfiloQuotePayload(terms), answers_adjustment: answersAdjustment },
  });
  if (error) throw error;
  return parsePanfiloInboxItem(data);
}

/** Declines with a reason the member never reads; `block` asks the server to send this member's requests elsewhere from now on. */
export async function declinePanfiloRequest(recipientId: string, reason: PanfiloDeclineReason, block: boolean): Promise<PanfiloInboxItem> {
  const { data, error } = await supabase.rpc('panfilo_recipient_decline', { p_recipient_id: recipientId, p_reason: reason, p_block: block });
  if (error) throw error;
  return parsePanfiloInboxItem(data);
}

/** Declines every request still open, offered after the mode is switched off; answers how many. */
export async function declineOpenPanfiloRequests(): Promise<number> {
  const { data, error } = await supabase.rpc('panfilo_recipients_decline_open');
  if (error) throw error;
  if (!isWireInteger(data)) throw wireShapeError('declineOpenPanfiloRequests', 'count');
  return data;
}

/** Answers a member's adjustment by keeping the quote as it stands. */
export async function keepPanfiloQuote(recipientId: string): Promise<PanfiloInboxItem> {
  const { data, error } = await supabase.rpc('panfilo_adjustment_keep', { p_recipient_id: recipientId });
  if (error) throw error;
  return parsePanfiloInboxItem(data);
}

/** Reports the request to staff, by code only. */
export async function reportPanfiloRequest(recipientId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('panfilo_request_report', { p_recipient_id: recipientId, p_reason: reason });
  if (error) throw error;
}
