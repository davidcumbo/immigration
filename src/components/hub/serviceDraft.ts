import {
  SERVICE_FIELD_ERROR_KEYS, SERVICE_FIELDS, parsePriceInput, validateServiceInput,
  type ServiceConfirmation, type ServiceCurrency, type ServiceFieldErrors, type ServiceFields,
  type ServiceInput, type ServiceOwner, type ServiceVideoMode, type SessionMinutes, type TurnaroundUnit,
} from '../../lib/serviceCatalog';

// The service editor's form state and the one place that turns it into what the server is sent.
// The form keeps what the specialist typed (a price as text, a turnaround as digits) until it is
// read here, so a value that cannot be read is named next to its field instead of being guessed.
// The terms a service shares with a Panfilo.ai quote (how long, how fast, how much) are their own
// slice, read by the same parser: the quote composer (QuoteComposer.tsx) edits that slice alone.

export interface ServiceDraft {
  title: string;
  description: string;
  includesText: string;
  requirementsText: string;
  excludesText: string;
  sessionMinutes: SessionMinutes;
  /** Digits as typed; '' means no turnaround. */
  turnaroundValue: string;
  turnaroundUnit: TurnaroundUnit;
  free: boolean;
  /** The amount as typed, in the currency's own decimals. Unused while the service is free. */
  price: string;
  currency: string | null;
  confirmation: ServiceConfirmation;
  videoMode: ServiceVideoMode;
  paused: boolean;
}

/** The terms a quote shares with a service: the session length, the turnaround and the price. */
export type ServiceTermsDraft = Pick<ServiceDraft, 'sessionMinutes' | 'turnaroundValue' | 'turnaroundUnit' | 'free' | 'price' | 'currency'>;

/** The terms as the server reads them. A price that is not one in the chosen currency is null and reported by `priceUnreadable`. */
export interface ServiceTerms {
  sessionMinutes: SessionMinutes;
  turnaroundValue: number | null;
  turnaroundUnit: TurnaroundUnit | null;
  price: number | null;
  currency: string | null;
  priceUnreadable: boolean;
}

/** The currency a service starts in when it stops being free: the US dollar when the platform takes it. */
function defaultCurrency(currencies: readonly ServiceCurrency[]): string | null {
  return currencies.find((currency) => currency.code === 'USD')?.code ?? currencies[0]?.code ?? null;
}

/** Free, an hour, no turnaround — the server's own defaults for the terms. */
export function blankTermsDraft(): ServiceTermsDraft {
  return {
    sessionMinutes: 60,
    turnaroundValue: '',
    turnaroundUnit: 'days',
    free: true,
    price: '',
    currency: null,
  };
}

/** A new service: free, manual approval, no video, not paused — the server's own defaults. */
export function blankDraft(): ServiceDraft {
  return {
    title: '',
    description: '',
    includesText: '',
    requirementsText: '',
    excludesText: '',
    ...blankTermsDraft(),
    confirmation: 'manual',
    videoMode: 'off',
    paused: false,
  };
}

/** A saved service's terms as text to edit: the base of its own editor, or of a quote built on it. */
export function termsDraftFromService(service: Pick<ServiceOwner, 'sessionMinutes' | 'turnaroundValue' | 'turnaroundUnit' | 'price' | 'currency'>): ServiceTermsDraft {
  const free = service.price === 0;
  return {
    sessionMinutes: service.sessionMinutes,
    turnaroundValue: service.turnaroundValue === null ? '' : String(service.turnaroundValue),
    turnaroundUnit: service.turnaroundUnit ?? 'days',
    free,
    price: free ? '' : String(service.price),
    currency: service.currency,
  };
}

export function draftFromService(service: ServiceOwner): ServiceDraft {
  return {
    title: service.title,
    description: service.description,
    includesText: service.includes.join('\n'),
    requirementsText: service.requirements.join('\n'),
    excludesText: service.excludes.join('\n'),
    ...termsDraftFromService(service),
    confirmation: service.confirmation,
    videoMode: service.videoMode,
    paused: service.paused,
  };
}

/** Switching the price on or off: a paid service needs a currency, a free one has none. */
export function setFree<T extends ServiceTermsDraft>(draft: T, free: boolean, currencies: readonly ServiceCurrency[]): T {
  if (free) return { ...draft, free, currency: null };
  return { ...draft, free, currency: draft.currency ?? defaultCurrency(currencies) };
}

/** The one price parser: the terms as the server reads them, for a service and for a quote alike. */
export function readTermsDraft(draft: ServiceTermsDraft, currencies: readonly ServiceCurrency[]): ServiceTerms {
  const currency = draft.free ? null : draft.currency;
  const minorUnits = currencies.find((option) => option.code === currency)?.minor_units ?? 2;
  const price = draft.free ? 0 : parsePriceInput(draft.price, minorUnits);
  const turnaroundValue = draft.turnaroundValue.trim() === '' ? null : Number(draft.turnaroundValue);
  return {
    sessionMinutes: draft.sessionMinutes,
    turnaroundValue,
    turnaroundUnit: turnaroundValue === null ? null : draft.turnaroundUnit,
    price,
    currency: price === 0 ? null : currency,
    priceUnreadable: price === null,
  };
}

function serviceLines(text: string): string[] {
  return text.split('\n').map((line) => line.trim()).filter((line) => line.length > 0);
}

function sameField(left: unknown, right: unknown): boolean {
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => item === right[index]);
  }
  return left === right;
}

/**
 * The draft's fields as the server reads them. A price that is not one in the chosen currency is
 * left out (and reported by `priceUnreadable`) rather than sent as a guess.
 */
function readDraft(draft: ServiceDraft, currencies: readonly ServiceCurrency[]): { fields: ServiceInput; priceUnreadable: boolean } {
  const terms = readTermsDraft(draft, currencies);
  return {
    fields: {
      title: draft.title.trim(),
      description: draft.description.trim(),
      includes: serviceLines(draft.includesText),
      requirements: serviceLines(draft.requirementsText),
      excludes: serviceLines(draft.excludesText),
      sessionMinutes: terms.sessionMinutes,
      turnaroundValue: terms.turnaroundValue,
      turnaroundUnit: terms.turnaroundUnit,
      ...(terms.price === null ? {} : { price: terms.price, currency: terms.currency }),
      confirmation: draft.confirmation,
      videoMode: draft.videoMode,
      paused: draft.paused,
    },
    priceUnreadable: terms.priceUnreadable,
  };
}

/** Fields that travel as one pair: the server reads the turnaround and the price each as a whole. */
const PAIRS: ReadonlyArray<readonly (keyof ServiceFields)[]> = [
  ['turnaroundValue', 'turnaroundUnit'],
  ['price', 'currency'],
];

interface DraftReview {
  /** What to send: every field for a create, only what changed for an update (a PATCH). */
  input: ServiceInput;
  errors: ServiceFieldErrors;
  /** Something other than the pause changed: a rejected service waits for this before it resubmits. */
  contentChanged: boolean;
  /** An update with nothing changed. The server refuses an empty update, so the editor never sends one. */
  unchanged: boolean;
}

/** Reads the draft against the saved service (or against nothing, for a create) and says what to send. */
export function reviewDraft(draft: ServiceDraft, saved: ServiceOwner | null, currencies: readonly ServiceCurrency[]): DraftReview {
  const { fields, priceUnreadable } = readDraft(draft, currencies);
  const changed = new Set<keyof ServiceFields>(
    SERVICE_FIELDS.filter((key) => fields[key] !== undefined && (saved === null || !sameField(fields[key], saved[key]))),
  );
  for (const pair of PAIRS) {
    if (pair.some((key) => changed.has(key))) pair.forEach((key) => changed.add(key));
  }

  const input: ServiceInput = {};
  for (const key of SERVICE_FIELDS) {
    if (changed.has(key) && fields[key] !== undefined) Object.assign(input, { [key]: fields[key] });
  }

  const errors = validateServiceInput(input, currencies, saved === null ? 'create' : 'update');
  if (priceUnreadable) errors.price = SERVICE_FIELD_ERROR_KEYS.price;
  const keys = Object.keys(input);
  return {
    input,
    errors,
    contentChanged: saved === null || keys.some((key) => key !== 'paused'),
    unchanged: saved !== null && keys.length === 0,
  };
}
