import { supabase } from './supabase';
import type { Json } from './database.types';
import type { Currency } from './financeClient';
import { formatMoney } from './money';
import { rpcRefusal } from './rpcFallback';
import {
  isWireInteger, isWireIntegerOrNull, isWireRecord, isWireStringOrNull, wireOneOf, wireShapeError,
} from './schedulingWire';
import { SESSION_MINUTE_OPTIONS, type SessionMinutes, type TurnaroundUnit } from './serviceTerms';
import { WorkerApiError } from './socialApi';
import { codePointLength } from './textSecurity';

// A specialist's services: the types the scheduling RPCs speak (camelCase after the parsers),
// the owner's catalogue API and the pure rules the editor shares with the database.
//
// Writes go through service_save / service_remove only: the browser has no INSERT, UPDATE or
// DELETE on public.services. The server is the judge of every rule mirrored here; the mirror is
// what lets the editor say what is wrong next to the field before anything is sent.

export type ServiceVideoMode = 'off' | 'optional' | 'only';
export type ServiceConfirmation = 'manual' | 'auto';
export type ServiceStatus = 'pending' | 'active' | 'rejected';
// The session lengths and turnaround units live in serviceTerms.ts (pure, shared with the Worker).
export { SESSION_MINUTE_OPTIONS, type SessionMinutes, type TurnaroundUnit };

export interface ServiceFields {
  title: string;
  description: string;
  includes: string[];
  requirements: string[];
  excludes: string[];
  sessionMinutes: SessionMinutes;
  turnaroundValue: number | null;
  turnaroundUnit: TurnaroundUnit | null;
  price: number;
  currency: string | null;
  confirmation: ServiceConfirmation;
  videoMode: ServiceVideoMode;
  paused: boolean;
}

/** `bookable` is null only for directory rows, which are read without the business's state. */
export interface ServicePublic extends ServiceFields {
  id: string;
  status: ServiceStatus;
  bookable: boolean | null;
}

export interface ServiceOwner extends ServicePublic {
  bookable: boolean;
  adminMessage: string | null;
  createdAt: string;
  updatedAt: string;
  upcomingCount: number;
}

/** An update is a PATCH: only the keys present change. */
export type ServiceInput = Partial<ServiceFields>;
export type NewServiceInput = Pick<ServiceFields, 'title'> & Partial<ServiceFields>;
/** Field → i18n key of what is wrong with it. */
export type ServiceFieldErrors = Partial<Record<keyof ServiceFields, string>>;

export type ServiceCurrency = Pick<Currency, 'code' | 'name' | 'symbol' | 'minor_units'>;

export interface MyServices {
  businessId: string;
  ready: boolean;
  videoAvailable: boolean;
  services: ServiceOwner[];
  currencies: ServiceCurrency[];
}

const TURNAROUND_UNITS: readonly TurnaroundUnit[] = ['days', 'weeks', 'months'];
const VIDEO_MODES: readonly ServiceVideoMode[] = ['off', 'optional', 'only'];
const CONFIRMATIONS: readonly ServiceConfirmation[] = ['manual', 'auto'];
const STATUSES: readonly ServiceStatus[] = ['pending', 'active', 'rejected'];

const TITLE_MIN = 3;
const TITLE_MAX = 120;
const DESCRIPTION_MAX = 2000;
const TURNAROUND_MAX = 365;
const PRICE_CEILING = 1e10;

/** The payload key the database reads for each field (snake_case). */
const PAYLOAD_KEYS: Record<keyof ServiceFields, string> = {
  title: 'title',
  description: 'description',
  includes: 'includes',
  requirements: 'requirements',
  excludes: 'excludes',
  sessionMinutes: 'session_minutes',
  turnaroundValue: 'turnaround_value',
  turnaroundUnit: 'turnaround_unit',
  price: 'price',
  currency: 'currency',
  confirmation: 'confirmation',
  videoMode: 'video_mode',
  paused: 'paused',
};
export const SERVICE_FIELDS: readonly (keyof ServiceFields)[] = [
  'title', 'description', 'includes', 'requirements', 'excludes', 'sessionMinutes', 'turnaroundValue', 'turnaroundUnit',
  'price', 'currency', 'confirmation', 'videoMode', 'paused',
];

/**
 * The i18n key of what is wrong with each field. Exported so the editor names a field's own
 * refusal (an unreadable price typed in the form) with the same key the rules here use.
 */
export const SERVICE_FIELD_ERROR_KEYS: Record<keyof ServiceFields, string> = {
  title: 'serviceErrorTitle',
  description: 'serviceErrorDescription',
  includes: 'serviceErrorIncludes',
  requirements: 'serviceErrorRequirements',
  excludes: 'serviceErrorExcludes',
  sessionMinutes: 'serviceErrorSession',
  turnaroundValue: 'serviceErrorTurnaround',
  turnaroundUnit: 'serviceErrorTurnaround',
  price: 'serviceErrorPrice',
  currency: 'serviceErrorCurrency',
  confirmation: 'serviceErrorConfirmation',
  videoMode: 'serviceErrorVideoMode',
  paused: 'serviceErrorPaused',
};

// ── Parsers ────────────────────────────────────────────────────────────────────────────────
// One per payload. A shape the contract does not promise is a bug to surface, never half-data
// to render, so each throws an Error naming itself and the key.

function isSessionMinutes(raw: unknown): raw is SessionMinutes {
  return SESSION_MINUTE_OPTIONS.some((minutes) => minutes === raw);
}

export function parseServicePublic(raw: unknown): ServicePublic {
  const name = 'parseServicePublic';
  if (!isWireRecord(raw)) throw wireShapeError(name, 'row');
  const { id, title, description, session_minutes: sessionMinutes, turnaround_value: turnaroundValue, price, currency, paused, bookable } = raw;
  const includes = raw.includes === undefined ? [] : raw.includes;
  const requirements = raw.requirements === undefined ? [] : raw.requirements;
  const excludes = raw.excludes === undefined ? [] : raw.excludes;
  const turnaroundUnit = raw.turnaround_unit === null ? null : wireOneOf(TURNAROUND_UNITS, raw.turnaround_unit);
  const confirmation = wireOneOf(CONFIRMATIONS, raw.confirmation);
  const videoMode = wireOneOf(VIDEO_MODES, raw.video_mode);
  const status = wireOneOf(STATUSES, raw.status);
  if (typeof id !== 'string') throw wireShapeError(name, 'id');
  if (typeof title !== 'string') throw wireShapeError(name, 'title');
  if (typeof description !== 'string') throw wireShapeError(name, 'description');
  if (!Array.isArray(includes) || includes.some((item) => typeof item !== 'string')) throw wireShapeError(name, 'includes');
  if (!Array.isArray(requirements) || requirements.some((item) => typeof item !== 'string')) throw wireShapeError(name, 'requirements');
  if (!Array.isArray(excludes) || excludes.some((item) => typeof item !== 'string')) throw wireShapeError(name, 'excludes');
  if (!isSessionMinutes(sessionMinutes)) throw wireShapeError(name, 'session_minutes');
  if (!isWireIntegerOrNull(turnaroundValue)) throw wireShapeError(name, 'turnaround_value');
  if (turnaroundUnit === undefined) throw wireShapeError(name, 'turnaround_unit');
  if ((turnaroundValue === null) !== (turnaroundUnit === null)) throw wireShapeError(name, 'turnaround');
  if (typeof price !== 'number' || !(price >= 0)) throw wireShapeError(name, 'price');
  if (!isWireStringOrNull(currency)) throw wireShapeError(name, 'currency');
  if (!confirmation) throw wireShapeError(name, 'confirmation');
  if (!videoMode) throw wireShapeError(name, 'video_mode');
  if (!status) throw wireShapeError(name, 'status');
  if (typeof paused !== 'boolean') throw wireShapeError(name, 'paused');
  // Directory rows are read straight from the table and carry no `bookable`: absent means unknown.
  if (bookable !== undefined && bookable !== null && typeof bookable !== 'boolean') throw wireShapeError(name, 'bookable');
  return {
    id, title, description, includes: includes as string[], requirements: requirements as string[], excludes: excludes as string[], sessionMinutes,
    turnaroundValue, turnaroundUnit, price, currency, confirmation, videoMode, status, paused,
    bookable: typeof bookable === 'boolean' ? bookable : null,
  };
}

export function parseServiceOwner(raw: unknown): ServiceOwner {
  const name = 'parseServiceOwner';
  const service = parseServicePublic(raw);
  if (!isWireRecord(raw)) throw wireShapeError(name, 'row');
  const { admin_message: adminMessage, created_at: createdAt, updated_at: updatedAt, upcoming_count: upcomingCount } = raw;
  if (service.bookable === null) throw wireShapeError(name, 'bookable');
  if (!isWireStringOrNull(adminMessage)) throw wireShapeError(name, 'admin_message');
  if (typeof createdAt !== 'string') throw wireShapeError(name, 'created_at');
  if (typeof updatedAt !== 'string') throw wireShapeError(name, 'updated_at');
  if (!isWireInteger(upcomingCount) || upcomingCount < 0) throw wireShapeError(name, 'upcoming_count');
  return { ...service, bookable: service.bookable, adminMessage, createdAt, updatedAt, upcomingCount };
}

function parseCurrency(raw: unknown): ServiceCurrency {
  const name = 'parseCurrency';
  if (!isWireRecord(raw)) throw wireShapeError(name, 'row');
  const { code, name: label, symbol, minor_units: minorUnits } = raw;
  if (typeof code !== 'string' || typeof label !== 'string' || !isWireStringOrNull(symbol)
      || !isWireInteger(minorUnits)) throw wireShapeError(name, 'row');
  return { code, name: label, symbol, minor_units: minorUnits };
}

function parseMyServices(raw: unknown): MyServices {
  const name = 'parseMyServices';
  if (!isWireRecord(raw)) throw wireShapeError(name, 'row');
  const { business_id: businessId, ready, video_available: videoAvailable, services, currencies } = raw;
  if (typeof businessId !== 'string') throw wireShapeError(name, 'business_id');
  if (typeof ready !== 'boolean') throw wireShapeError(name, 'ready');
  if (typeof videoAvailable !== 'boolean') throw wireShapeError(name, 'video_available');
  if (!Array.isArray(services)) throw wireShapeError(name, 'services');
  if (!Array.isArray(currencies)) throw wireShapeError(name, 'currencies');
  return {
    businessId, ready, videoAvailable,
    services: services.map(parseServiceOwner),
    currencies: currencies.map(parseCurrency),
  };
}

// ── API ────────────────────────────────────────────────────────────────────────────────────

/** The caller's own business: every non-archived service, whether it is bookable, and the currencies. */
export async function fetchMyServices(): Promise<MyServices> {
  const { data, error } = await supabase.rpc('service_list_mine');
  if (error) throw error;
  return parseMyServices(data);
}

/** The snake_case payload of the keys present; an absent key is left out, so an update is a PATCH. */
function toPayload(input: ServiceInput): { [key: string]: Json } {
  const payload: { [key: string]: Json } = {};
  for (const field of SERVICE_FIELDS) {
    const value = input[field];
    if (value !== undefined) payload[PAYLOAD_KEYS[field]] = value;
  }
  return payload;
}

export function saveService(id: null, input: NewServiceInput): Promise<ServiceOwner>;
export function saveService(id: string, input: ServiceInput): Promise<ServiceOwner>;
export async function saveService(id: string | null, input: ServiceInput): Promise<ServiceOwner> {
  // p_service_id is the RPC's last, defaulted argument: a create leaves it out.
  const { data, error } = await supabase.rpc('service_save', {
    p_payload: toPayload(input),
    ...(id === null ? {} : { p_service_id: id }),
  });
  if (error) throw error;
  return parseServiceOwner(data);
}

/** Deleted when it was never booked; archived (and paused) when past bookings still name it. */
export async function removeService(id: string): Promise<'deleted' | 'archived'> {
  const { data, error } = await supabase.rpc('service_remove', { p_service_id: id });
  if (error) throw error;
  const result = isWireRecord(data) ? wireOneOf(['deleted', 'archived'] as const, data.result) : undefined;
  if (!result) throw wireShapeError('removeService', 'result');
  return result;
}

// ── Pure helpers ───────────────────────────────────────────────────────────────────────────

/**
 * A service's price for display: free (0, or no price at all) is the caller's word for it.
 * Built on the one major-unit formatter, so it never throws, not even on a pre-ISO label.
 */
export function formatServicePrice(
  price: number | null,
  currency: string | null,
  locale: string,
  freeLabel: string,
  minorUnits?: number,
): string {
  if (price === null || price === 0) return freeLabel;
  return formatMoney(price, currency ?? '', locale, minorUnits);
}

function formatUnit(value: number, unit: 'hour' | 'minute', locale: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short' }).format(value);
  } catch {
    return `${value} ${unit === 'hour' ? 'h' : 'min'}`;
  }
}

/** A session length the way people say it: "45 min", "1 h 30 min", "2 h". */
export function formatSession(minutes: number, locale: string): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const parts: string[] = [];
  if (hours > 0) parts.push(formatUnit(hours, 'hour', locale));
  if (rest > 0 || hours === 0) parts.push(formatUnit(rest, 'minute', locale));
  return parts.join(' ');
}

const TURNAROUND_KEYS: Record<TurnaroundUnit, { one: string; other: string }> = {
  days: { one: 'serviceTurnaroundDay', other: 'serviceTurnaroundDays' },
  weeks: { one: 'serviceTurnaroundWeek', other: 'serviceTurnaroundWeeks' },
  months: { one: 'serviceTurnaroundMonth', other: 'serviceTurnaroundMonths' },
};

/** "3 semanas" for a turnaround, or null when the service has none. */
export function formatTurnaround(value: number | null, unit: TurnaroundUnit | null, t: (key: string) => string): string | null {
  if (value === null || unit === null) return null;
  return t(TURNAROUND_KEYS[unit][value === 1 ? 'one' : 'other']).replace('{count}', String(value));
}

/**
 * The amount typed in the price field, or null when it is not one. One comma or one period is
 * the decimal separator (people type both); a thousands separator, a sign, letters, an exponent
 * or more decimals than the currency has are refused rather than guessed.
 */
export function parsePriceInput(text: string, minorUnits: number): number | null {
  const match = /^(\d+)(?:[.,](\d+))?$/.exec(text.trim());
  if (!match) return null;
  const decimals = match[2] ?? '';
  if (decimals.length > minorUnits) return null;
  const value = Number(decimals ? `${match[1]}.${decimals}` : match[1]);
  return Number.isFinite(value) ? value : null;
}

function serviceTextListOk(items: string[]): boolean {
  return items.length <= 20 && items.every((item) => {
    const text = item.trim();
    return text.length > 0 && codePointLength(text) <= 120 && !/[\u0000-\u001f\u007f]/.test(text);
  });
}

function hasAtMostDecimals(value: number, decimals: number): boolean {
  return Number(value.toFixed(decimals)) === value;
}

/**
 * The editor's mirror of service_save's field rules (§1.7.8). A create needs a title; an update
 * checks only the keys it sends. The currency rules use the resulting currency when the input
 * names one — on an update that changes only the price, the stored currency is the server's to
 * judge. Video availability is not checked here: the editor disables the section instead.
 */
export function validateServiceInput(
  input: ServiceInput,
  currencies: readonly ServiceCurrency[],
  mode: 'create' | 'update',
): ServiceFieldErrors {
  const errors: ServiceFieldErrors = {};

  if (mode === 'create' || input.title !== undefined) {
    const length = codePointLength((input.title ?? '').trim());
    if (length < TITLE_MIN || length > TITLE_MAX) errors.title = SERVICE_FIELD_ERROR_KEYS.title;
  }
  if (input.description !== undefined && codePointLength(input.description.trim()) > DESCRIPTION_MAX) {
    errors.description = SERVICE_FIELD_ERROR_KEYS.description;
  }
  if (input.includes !== undefined && !serviceTextListOk(input.includes)) {
    errors.includes = SERVICE_FIELD_ERROR_KEYS.includes;
  }
  if (input.requirements !== undefined && !serviceTextListOk(input.requirements)) {
    errors.requirements = SERVICE_FIELD_ERROR_KEYS.requirements;
  }
  if (input.excludes !== undefined && !serviceTextListOk(input.excludes)) {
    errors.excludes = SERVICE_FIELD_ERROR_KEYS.excludes;
  }
  if (input.sessionMinutes !== undefined && !isSessionMinutes(input.sessionMinutes)) {
    errors.sessionMinutes = SERVICE_FIELD_ERROR_KEYS.sessionMinutes;
  }

  const { turnaroundValue, turnaroundUnit } = input;
  if (turnaroundValue !== undefined || turnaroundUnit !== undefined) {
    // The pair travels together: a payload with only one of them names the absent one.
    if (turnaroundUnit === undefined) errors.turnaroundUnit = SERVICE_FIELD_ERROR_KEYS.turnaroundUnit;
    else if (turnaroundValue === undefined) errors.turnaroundValue = SERVICE_FIELD_ERROR_KEYS.turnaroundValue;
    else if ((turnaroundValue === null) !== (turnaroundUnit === null)) errors.turnaroundValue = SERVICE_FIELD_ERROR_KEYS.turnaroundValue;
    else if (turnaroundValue !== null && (!Number.isInteger(turnaroundValue) || turnaroundValue < 1 || turnaroundValue > TURNAROUND_MAX)) {
      errors.turnaroundValue = SERVICE_FIELD_ERROR_KEYS.turnaroundValue;
    } else if (turnaroundUnit !== null && !wireOneOf(TURNAROUND_UNITS, turnaroundUnit)) {
      errors.turnaroundUnit = SERVICE_FIELD_ERROR_KEYS.turnaroundUnit;
    }
  }

  const { price, currency } = input;
  if (price !== undefined && (!Number.isFinite(price) || price < 0 || price >= PRICE_CEILING || !hasAtMostDecimals(price, 2))) {
    errors.price = SERVICE_FIELD_ERROR_KEYS.price;
  }
  // A named currency must be an active one; a price needs one, unless an update leaves the stored
  // currency in place. The decimals are the resulting currency's (XOF and XAF have none).
  const option = currencies.find((c) => c.code === currency);
  const priced = price !== undefined && price > 0;
  if (typeof currency === 'string' && !option) errors.currency = SERVICE_FIELD_ERROR_KEYS.currency;
  else if (priced && !option && (mode === 'create' || currency !== undefined)) errors.currency = SERVICE_FIELD_ERROR_KEYS.currency;
  else if (priced && option && !errors.price && !hasAtMostDecimals(price, option.minor_units)) errors.price = 'serviceErrorPriceDecimals';

  if (input.confirmation !== undefined && !wireOneOf(CONFIRMATIONS, input.confirmation)) {
    errors.confirmation = SERVICE_FIELD_ERROR_KEYS.confirmation;
  }
  if (input.videoMode !== undefined && !wireOneOf(VIDEO_MODES, input.videoMode)) {
    errors.videoMode = SERVICE_FIELD_ERROR_KEYS.videoMode;
  }
  return errors;
}

/** The label of each confirmation choice, for every screen that names one. */
export const CONFIRMATION_LABEL_KEYS: Record<ServiceConfirmation, string> = {
  manual: 'serviceConfirmManual',
  auto: 'serviceConfirmAuto',
};

/** The label of each face-to-face choice; "off" is not a choice a service offers, it is the switch being off. */
export const VIDEO_MODE_LABEL_KEYS: Record<Exclude<ServiceVideoMode, 'off'>, string> = {
  optional: 'serviceVideoOptional',
  only: 'serviceVideoOnly',
};

/** The i18n key of a service's status badge. A refusal outranks a review, a review a pause. */
export function serviceStatusKey(service: Pick<ServicePublic, 'status' | 'paused'>): string {
  if (service.status === 'rejected') return 'serviceStatusRejected';
  if (service.status === 'pending') return 'serviceStatusPending';
  if (service.paused) return 'serviceStatusPaused';
  return 'serviceStatusActive';
}

// ── Errors ─────────────────────────────────────────────────────────────────────────────────

function errorCode(error: unknown): string | null {
  return isWireRecord(error) && typeof error.code === 'string' ? error.code : null;
}

const SHARED_HINT_KEYS: Record<string, string> = {
  auth_required: 'schedulingErrorAuth',
  account_blocked: 'schedulingErrorAccountBlocked',
  compliance_pending: 'schedulingErrorCompliance',
  rate_limited: 'schedulingRateLimited',
};

/**
 * The rules every scheduling error mapper shares (A11): the three rate-limit shapes (the
 * booking trigger's hint, community_rate_limit's 53400, the Worker's RATE_LIMITED) are one
 * message; the text-safety trigger's 22001/22023 are one message; and the gates every RPC
 * applies — signed out, blocked account, pending compliance — read the same everywhere.
 * Null when the error is the caller's own to map.
 */
export function sharedSchedulingErrorKey(error: unknown): string | null {
  if (error instanceof WorkerApiError && error.code === 'RATE_LIMITED') return 'schedulingRateLimited';
  const code = errorCode(error);
  if (code === '53400') return 'schedulingRateLimited';
  if (code === '22001' || code === '22023') return 'schedulingTextInvalid';
  const refusal = rpcRefusal(error);
  return refusal ? SHARED_HINT_KEYS[refusal.hint] ?? null : null;
}

const SERVICE_HINT_KEYS: Record<string, string> = {
  business_required: 'serviceErrorBusinessRequired',
  service_unavailable: 'serviceErrorUnavailable',
  service_has_upcoming_bookings: 'serviceErrorHasUpcoming',
  companions_insufficient_services: 'serviceErrorCompanionsInsufficient',
  service_badge_required: 'serviceErrorBadgeRequired',
};

/** The database names a field by its payload key; the editor by its camelCase name. */
function fieldOfPayloadKey(key: string | null): keyof ServiceFields | undefined {
  return SERVICE_FIELDS.find((field) => PAYLOAD_KEYS[field] === key);
}

/** What to tell the specialist about a failed save or removal, and which field it belongs to. */
export function serviceErrorMessageKey(error: unknown): { key: string; field?: keyof ServiceFields } {
  const shared = sharedSchedulingErrorKey(error);
  if (shared) return { key: shared };
  const refusal = rpcRefusal(error);
  if (refusal?.hint === 'service_field_invalid') {
    const field = fieldOfPayloadKey(refusal.details);
    return field ? { key: SERVICE_FIELD_ERROR_KEYS[field], field } : { key: 'serviceErrorGeneric' };
  }
  return { key: (refusal && SERVICE_HINT_KEYS[refusal.hint]) || 'serviceErrorGeneric' };
}
