import {
  SERVICE_FIELD_ERROR_KEYS, SERVICE_FIELDS, parsePriceInput, validateServiceInput,
  type ServiceConfirmation, type ServiceCurrency, type ServiceFieldErrors, type ServiceFields,
  type ServiceInput, type ServiceOwner, type ServiceVideoMode, type SessionMinutes, type TurnaroundUnit,
} from '../../lib/serviceCatalog';

// The service editor's form state and the one place that turns it into what the server is sent.
// The form keeps what the specialist typed (a price as text, a turnaround as digits) until it is
// read here, so a value that cannot be read is named next to its field instead of being guessed.

export interface ServiceDraft {
  title: string;
  description: string;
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

/** The currency a service starts in when it stops being free: the euro when the platform takes it. */
function defaultCurrency(currencies: readonly ServiceCurrency[]): string | null {
  return currencies.find((currency) => currency.code === 'EUR')?.code ?? currencies[0]?.code ?? null;
}

/** A new service: free, manual approval, no video, not paused — the server's own defaults. */
export function blankDraft(): ServiceDraft {
  return {
    title: '',
    description: '',
    sessionMinutes: 60,
    turnaroundValue: '',
    turnaroundUnit: 'days',
    free: true,
    price: '',
    currency: null,
    confirmation: 'manual',
    videoMode: 'off',
    paused: false,
  };
}

export function draftFromService(service: ServiceOwner): ServiceDraft {
  const free = service.price === 0;
  return {
    title: service.title,
    description: service.description,
    sessionMinutes: service.sessionMinutes,
    turnaroundValue: service.turnaroundValue === null ? '' : String(service.turnaroundValue),
    turnaroundUnit: service.turnaroundUnit ?? 'days',
    free,
    price: free ? '' : String(service.price),
    currency: service.currency,
    confirmation: service.confirmation,
    videoMode: service.videoMode,
    paused: service.paused,
  };
}

/** Switching the price on or off: a paid service needs a currency, a free one has none. */
export function setFree(draft: ServiceDraft, free: boolean, currencies: readonly ServiceCurrency[]): ServiceDraft {
  if (free) return { ...draft, free, currency: null };
  return { ...draft, free, currency: draft.currency ?? defaultCurrency(currencies) };
}

/**
 * The draft's fields as the server reads them. A price that is not one in the chosen currency is
 * left out (and reported by `priceUnreadable`) rather than sent as a guess.
 */
function readDraft(draft: ServiceDraft, currencies: readonly ServiceCurrency[]): { fields: ServiceInput; priceUnreadable: boolean } {
  const currency = draft.free ? null : draft.currency;
  const minorUnits = currencies.find((option) => option.code === currency)?.minor_units ?? 2;
  const price = draft.free ? 0 : parsePriceInput(draft.price, minorUnits);
  const turnaroundValue = draft.turnaroundValue.trim() === '' ? null : Number(draft.turnaroundValue);
  return {
    fields: {
      title: draft.title.trim(),
      description: draft.description.trim(),
      sessionMinutes: draft.sessionMinutes,
      turnaroundValue,
      turnaroundUnit: turnaroundValue === null ? null : draft.turnaroundUnit,
      ...(price === null ? {} : { price, currency: price === 0 ? null : currency }),
      confirmation: draft.confirmation,
      videoMode: draft.videoMode,
      paused: draft.paused,
    },
    priceUnreadable: price === null,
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
    SERVICE_FIELDS.filter((key) => fields[key] !== undefined && (saved === null || fields[key] !== saved[key])),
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
