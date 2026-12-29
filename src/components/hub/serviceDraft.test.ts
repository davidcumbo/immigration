import { describe, expect, it, vi } from 'vitest';
import type { ServiceCurrency, ServiceOwner } from '../../lib/serviceCatalog';

vi.mock('../../lib/supabase', () => ({ supabase: {} }));

import {
  blankDraft, blankTermsDraft, draftFromService, readTermsDraft, reviewDraft, setFree, termsDraftFromService, type ServiceDraft,
} from './serviceDraft';

const EURO: ServiceCurrency = { code: 'EUR', name: 'Euro', symbol: '€', minor_units: 2 };
const KWANZA: ServiceCurrency = { code: 'AOA', name: 'Kwanza', symbol: 'Kz', minor_units: 2 };
const CFA: ServiceCurrency = { code: 'XOF', name: 'Franco CFA', symbol: 'F CFA', minor_units: 0 };
const CURRENCIES = [EURO, KWANZA, CFA];

function service(overrides: Partial<ServiceOwner> = {}): ServiceOwner {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Consulta de vistos',
    description: 'Análise do processo',
    includes: [],
    requirements: [],
    excludes: [],
    sessionMinutes: 60,
    turnaroundValue: null,
    turnaroundUnit: null,
    price: 49.9,
    currency: 'EUR',
    confirmation: 'manual',
    videoMode: 'off',
    status: 'active',
    paused: false,
    bookable: true,
    adminMessage: null,
    createdAt: '2026-10-01T10:00:00+00:00',
    updatedAt: '2026-10-02T10:00:00+00:00',
    upcomingCount: 0,
    ...overrides,
  };
}

/** The draft a specialist sees when they open the saved service without touching anything. */
const opened = (overrides: Partial<ServiceDraft> = {}): ServiceDraft => ({ ...draftFromService(service()), ...overrides });

describe('defaults', () => {
  it('a new service is free, manual, without video and not paused — the server defaults', () => {
    expect(blankDraft()).toMatchObject({
      sessionMinutes: 60, free: true, currency: null, confirmation: 'manual', videoMode: 'off', paused: false, turnaroundUnit: 'days',
    });
  });

  it('a paid service starts in the euro when the platform takes it, else in the first currency', () => {
    expect(setFree(blankDraft(), false, CURRENCIES).currency).toBe('EUR');
    expect(setFree(blankDraft(), false, [KWANZA, CFA]).currency).toBe('AOA');
    expect(setFree(blankDraft(), false, []).currency).toBeNull();
  });

  it('switching the price off clears the currency; switching it on picks one', () => {
    expect(setFree(opened(), true, CURRENCIES)).toMatchObject({ free: true, currency: null });
    const freeDraft = opened({ free: true, currency: null });
    expect(setFree(freeDraft, false, CURRENCIES)).toMatchObject({ free: false, currency: 'EUR' });
    expect(setFree({ ...freeDraft, currency: 'AOA' }, false, CURRENCIES)).toMatchObject({ currency: 'AOA' });
  });
});

describe('draftFromService', () => {
  it('reads a paid service as text in its own decimals, and a free one with no price text', () => {
    expect(draftFromService(service())).toMatchObject({ free: false, price: '49.9', currency: 'EUR' });
    expect(draftFromService(service({ price: 0, currency: null }))).toMatchObject({ free: true, price: '', currency: null });
  });

  it('reads a turnaround as digits and keeps its unit, or none', () => {
    expect(draftFromService(service({ turnaroundValue: 3, turnaroundUnit: 'weeks' }))).toMatchObject({ turnaroundValue: '3', turnaroundUnit: 'weeks' });
    expect(draftFromService(service())).toMatchObject({ turnaroundValue: '', turnaroundUnit: 'days' });
  });
});

describe('the terms a quote shares with a service', () => {
  it('start free, an hour long, with no turnaround — and a service draft is built on the same defaults', () => {
    expect(blankTermsDraft()).toEqual({ sessionMinutes: 60, turnaroundValue: '', turnaroundUnit: 'days', free: true, price: '', currency: null });
    expect(blankDraft()).toMatchObject(blankTermsDraft());
  });

  it('are read from a saved service as text, the way its own editor reads them', () => {
    expect(termsDraftFromService(service({ turnaroundValue: 2, turnaroundUnit: 'weeks' })))
      .toEqual({ sessionMinutes: 60, turnaroundValue: '2', turnaroundUnit: 'weeks', free: false, price: '49.9', currency: 'EUR' });
    expect(termsDraftFromService(service({ price: 0, currency: null }))).toMatchObject({ free: true, price: '', currency: null });
  });

  it('read a typed price in the currency’s decimals, with its currency', () => {
    expect(readTermsDraft({ ...blankTermsDraft(), free: false, price: '49,9', currency: 'EUR' }, CURRENCIES))
      .toEqual({ sessionMinutes: 60, turnaroundValue: null, turnaroundUnit: null, price: 49.9, currency: 'EUR', priceUnreadable: false });
  });

  it('name a price the currency cannot hold instead of guessing it', () => {
    const terms = readTermsDraft({ ...blankTermsDraft(), free: false, price: '1500,5', currency: 'XOF' }, CURRENCIES);
    expect(terms.price).toBeNull();
    expect(terms.priceUnreadable).toBe(true);
    expect(readTermsDraft({ ...blankTermsDraft(), free: false, price: '', currency: 'EUR' }, CURRENCIES).priceUnreadable).toBe(true);
  });

  it('read a free price as zero with no currency, whatever currency was chosen before', () => {
    expect(readTermsDraft({ ...blankTermsDraft(), free: true, price: '20', currency: 'EUR' }, CURRENCIES))
      .toMatchObject({ price: 0, currency: null, priceUnreadable: false });
  });

  it('read the turnaround as a pair: digits with their unit, or neither', () => {
    expect(readTermsDraft({ ...blankTermsDraft(), turnaroundValue: '3', turnaroundUnit: 'weeks' }, CURRENCIES))
      .toMatchObject({ turnaroundValue: 3, turnaroundUnit: 'weeks' });
    expect(readTermsDraft({ ...blankTermsDraft(), turnaroundValue: '  ', turnaroundUnit: 'weeks' }, CURRENCIES))
      .toMatchObject({ turnaroundValue: null, turnaroundUnit: null });
  });
});

describe('reviewDraft for a create', () => {
  it('sends every field with the server defaults, and asks for a title', () => {
    const review = reviewDraft({ ...blankDraft(), title: '  Consulta  ' }, null, CURRENCIES);
    expect(review.input).toEqual({
      title: 'Consulta', description: '', includes: [], requirements: [], excludes: [], sessionMinutes: 60, turnaroundValue: null, turnaroundUnit: null,
      price: 0, currency: null, confirmation: 'manual', videoMode: 'off', paused: false,
    });
    expect(review.errors).toEqual({});
    expect(review.unchanged).toBe(false);
    expect(reviewDraft(blankDraft(), null, CURRENCIES).errors).toEqual({ title: 'serviceErrorTitle' });
  });

  it('reads a typed price with a comma in the currency’s decimals', () => {
    const review = reviewDraft({ ...blankDraft(), title: 'Consulta', free: false, price: '49,9', currency: 'EUR' }, null, CURRENCIES);
    expect(review.input).toMatchObject({ price: 49.9, currency: 'EUR' });
    expect(review.errors).toEqual({});
  });

  it('names a price the currency cannot hold, and sends neither the price nor the currency', () => {
    const review = reviewDraft({ ...blankDraft(), title: 'Consulta', free: false, price: '1500,5', currency: 'XOF' }, null, CURRENCIES);
    expect(review.errors).toEqual({ price: 'serviceErrorPrice' });
    expect(review.input).not.toHaveProperty('price');
    expect(review.input).not.toHaveProperty('currency');
  });
});

describe('reviewDraft for an update', () => {
  it('sends nothing when nothing changed, because the server refuses an empty update', () => {
    const review = reviewDraft(opened(), service(), CURRENCIES);
    expect(review.input).toEqual({});
    expect(review.unchanged).toBe(true);
    expect(review.contentChanged).toBe(false);
  });

  it('sends only the changed title, and says the content changed', () => {
    const review = reviewDraft(opened({ title: 'Consulta de vistos Schengen' }), service(), CURRENCIES);
    expect(review.input).toEqual({ title: 'Consulta de vistos Schengen' });
    expect(review.contentChanged).toBe(true);
    expect(review.errors).toEqual({});
  });

  it('a pause alone is not content: a rejected service stays waiting for an edit to resubmit', () => {
    const review = reviewDraft(opened({ paused: true }), service({ status: 'rejected' }), CURRENCIES);
    expect(review.input).toEqual({ paused: true });
    expect(review.contentChanged).toBe(false);
    expect(review.unchanged).toBe(false);
  });

  it('a turnaround travels as a pair, so clearing it sends both keys as null', () => {
    const saved = service({ turnaroundValue: 3, turnaroundUnit: 'weeks' });
    expect(reviewDraft(opened({ turnaroundValue: '' }), saved, CURRENCIES).input).toEqual({ turnaroundValue: null, turnaroundUnit: null });
    expect(reviewDraft(opened({ turnaroundValue: '2', turnaroundUnit: 'weeks' }), saved, CURRENCIES).input)
      .toEqual({ turnaroundValue: 2, turnaroundUnit: 'weeks' });
  });

  it('a price change sends the price with its currency, whichever of them changed', () => {
    expect(reviewDraft(opened({ price: '60' }), service(), CURRENCIES).input).toEqual({ price: 60, currency: 'EUR' });
    expect(reviewDraft(opened({ currency: 'AOA' }), service(), CURRENCIES).input).toEqual({ price: 49.9, currency: 'AOA' });
  });

  it('switching a paid service to free sends a zero price and no currency', () => {
    const review = reviewDraft(opened({ free: true, price: '', currency: null }), service(), CURRENCIES);
    expect(review.input).toEqual({ price: 0, currency: null });
  });

  it('a price left empty on a service that was paid is named, not sent', () => {
    const review = reviewDraft(opened({ price: '' }), service(), CURRENCIES);
    expect(review.errors).toEqual({ price: 'serviceErrorPrice' });
    expect(review.input).not.toHaveProperty('price');
  });

  it('a video mode change is one key of its own', () => {
    expect(reviewDraft(opened({ videoMode: 'optional' }), service(), CURRENCIES).input).toEqual({ videoMode: 'optional' });
  });
});
