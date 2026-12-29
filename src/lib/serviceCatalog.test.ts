import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('./supabase', () => ({ supabase: { rpc } }));

import { WorkerApiError } from './socialApi';
import {
  fetchMyServices, formatServicePrice, formatSession, formatTurnaround, parsePriceInput, parseServiceOwner,
  parseServicePublic, removeService, saveService, serviceErrorMessageKey, serviceStatusKey, sharedSchedulingErrorKey,
  validateServiceInput, type ServiceCurrency,
} from './serviceCatalog';

// Intl separates the amount from the symbol with a no-break space in some locales.
const plain = (text: string) => text.replace(/\s/g, ' ');

const EURO: ServiceCurrency = { code: 'EUR', name: 'Euro', symbol: '€', minor_units: 2 };
const KWANZA: ServiceCurrency = { code: 'AOA', name: 'Kwanza', symbol: 'Kz', minor_units: 2 };
const CFA: ServiceCurrency = { code: 'XOF', name: 'Franco CFA', symbol: 'F CFA', minor_units: 0 };
const CURRENCIES = [EURO, KWANZA, CFA];

/** A row as service_list_mine and service_save return it (snake_case, every key present). */
function serviceRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Consulta de vistos',
    description: 'Análise do processo',
    session_minutes: 60,
    turnaround_value: null,
    turnaround_unit: null,
    price: 49.9,
    currency: 'EUR',
    confirmation: 'manual',
    video_mode: 'off',
    status: 'active',
    paused: false,
    admin_message: null,
    created_at: '2026-10-01T10:00:00+00:00',
    updated_at: '2026-10-02T10:00:00+00:00',
    upcoming_count: 2,
    bookable: true,
    ...overrides,
  };
}

beforeEach(() => {
  rpc.mockReset();
});

describe('parseServicePublic', () => {
  it('maps the snake_case row to the camelCase service', () => {
    const service = parseServicePublic(serviceRow({ turnaround_value: 3, turnaround_unit: 'weeks' }));
    expect(service).toMatchObject({
      id: '11111111-1111-4111-8111-111111111111',
      title: 'Consulta de vistos',
      sessionMinutes: 60,
      turnaroundValue: 3,
      turnaroundUnit: 'weeks',
      price: 49.9,
      currency: 'EUR',
      confirmation: 'manual',
      videoMode: 'off',
      status: 'active',
      paused: false,
      bookable: true,
    });
  });

  it('reads a directory row, which carries no bookable: the state is unknown, not false', () => {
    const directoryRow = serviceRow();
    delete directoryRow.bookable;
    expect(parseServicePublic(directoryRow).bookable).toBeNull();
  });

  it('refuses a shape the contract does not promise, naming the key', () => {
    expect(() => parseServicePublic(serviceRow({ status: 'archived' }))).toThrow(/status/);
    expect(() => parseServicePublic(serviceRow({ session_minutes: 50 }))).toThrow(/session_minutes/);
    expect(() => parseServicePublic(serviceRow({ description: null }))).toThrow(/description/);
    expect(() => parseServicePublic(serviceRow({ price: '49.9' }))).toThrow(/price/);
    expect(() => parseServicePublic(serviceRow({ currency: 7 }))).toThrow(/currency/);
    expect(() => parseServicePublic(null)).toThrow(/row/);
  });

  it('refuses a turnaround whose value and unit do not travel together', () => {
    expect(() => parseServicePublic(serviceRow({ turnaround_value: 3, turnaround_unit: null }))).toThrow(/turnaround/);
    expect(() => parseServicePublic(serviceRow({ turnaround_value: null, turnaround_unit: 'days' }))).toThrow(/turnaround/);
  });
});

describe('parseServiceOwner', () => {
  it('adds the owner keys to the public shape', () => {
    expect(parseServiceOwner(serviceRow())).toMatchObject({
      adminMessage: null,
      createdAt: '2026-10-01T10:00:00+00:00',
      updatedAt: '2026-10-02T10:00:00+00:00',
      upcomingCount: 2,
      bookable: true,
    });
  });

  it('needs a known bookable state and a count that is a non-negative whole number', () => {
    expect(() => parseServiceOwner(serviceRow({ bookable: null }))).toThrow(/bookable/);
    expect(() => parseServiceOwner(serviceRow({ upcoming_count: -1 }))).toThrow(/upcoming_count/);
    expect(() => parseServiceOwner(serviceRow({ upcoming_count: 1.5 }))).toThrow(/upcoming_count/);
  });
});

describe('API', () => {
  it('fetchMyServices reads service_list_mine and parses the currencies too', async () => {
    rpc.mockResolvedValue({
      data: {
        business_id: 'b1',
        ready: true,
        video_available: false,
        services: [serviceRow()],
        currencies: [{ code: 'EUR', name: 'Euro', symbol: '€', minor_units: 2 }],
      },
      error: null,
    });
    const mine = await fetchMyServices();
    expect(rpc).toHaveBeenCalledWith('service_list_mine');
    expect(mine.businessId).toBe('b1');
    expect(mine.ready).toBe(true);
    expect(mine.videoAvailable).toBe(false);
    expect(mine.services).toHaveLength(1);
    expect(mine.currencies).toEqual([{ code: 'EUR', name: 'Euro', symbol: '€', minor_units: 2 }]);
  });

  it('fetchMyServices throws the RPC error unchanged', async () => {
    const failure = { code: '404', hint: 'business_required', message: 'x' };
    rpc.mockResolvedValue({ data: null, error: failure });
    await expect(fetchMyServices()).rejects.toBe(failure);
  });

  it('a create sends the payload without p_service_id', async () => {
    rpc.mockResolvedValue({ data: serviceRow(), error: null });
    await saveService(null, { title: 'Consulta', sessionMinutes: 45, price: 0, currency: null });
    expect(rpc).toHaveBeenCalledWith('service_save', {
      p_payload: { title: 'Consulta', session_minutes: 45, price: 0, currency: null },
    });
  });

  it('an update is a PATCH: only the keys present, and p_service_id last', async () => {
    rpc.mockResolvedValue({ data: serviceRow(), error: null });
    await saveService('svc-1', { paused: true, turnaroundValue: null, turnaroundUnit: null });
    expect(rpc).toHaveBeenCalledWith('service_save', {
      p_payload: { paused: true, turnaround_value: null, turnaround_unit: null },
      p_service_id: 'svc-1',
    });
  });

  it('removeService answers deleted or archived, and refuses any other answer', async () => {
    rpc.mockResolvedValueOnce({ data: { result: 'archived' }, error: null });
    await expect(removeService('svc-1')).resolves.toBe('archived');
    expect(rpc).toHaveBeenLastCalledWith('service_remove', { p_service_id: 'svc-1' });
    rpc.mockResolvedValueOnce({ data: { result: 'gone' }, error: null });
    await expect(removeService('svc-1')).rejects.toThrow(/result/);
  });
});

describe('formatServicePrice', () => {
  it('shows free for zero or no price, whatever the currency', () => {
    expect(formatServicePrice(0, null, 'pt-PT', 'Gratuito')).toBe('Gratuito');
    expect(formatServicePrice(null, null, 'pt-PT', 'Gratuito')).toBe('Gratuito');
  });

  it('formats in the currency and its decimals', () => {
    expect(plain(formatServicePrice(49.9, 'EUR', 'pt-PT', 'Gratuito'))).toBe('49,90 €');
    expect(plain(formatServicePrice(1500, 'XOF', 'fr-FR', 'Gratuito', 0))).not.toMatch(/,00/);
  });

  it('never throws on a legacy label such as "Dólar"', () => {
    expect(formatServicePrice(2000, 'Dólar', 'pt-PT', 'Gratuito')).toBe('2000.00 Dólar');
  });
});

describe('formatSession', () => {
  it('says a session length the way people say it', () => {
    expect(formatSession(45, 'pt-PT')).toBe('45 min');
    expect(formatSession(90, 'pt-PT')).toBe('1 h 30 min');
    expect(formatSession(120, 'pt-PT')).toBe('2 h');
  });
});

describe('formatTurnaround', () => {
  const COPY: Record<string, string> = {
    serviceTurnaroundDay: '{count} dia',
    serviceTurnaroundDays: '{count} dias',
    serviceTurnaroundWeeks: '{count} semanas',
  };
  const t = (key: string) => COPY[key] ?? key;

  it('is null without a turnaround and reads the unit for the count', () => {
    expect(formatTurnaround(null, null, t)).toBeNull();
    expect(formatTurnaround(1, 'days', t)).toBe('1 dia');
    expect(formatTurnaround(3, 'days', t)).toBe('3 dias');
    expect(formatTurnaround(2, 'weeks', t)).toBe('2 semanas');
  });
});

describe('parsePriceInput', () => {
  it('accepts one comma or one period as the decimal separator', () => {
    expect(parsePriceInput('49,9', 2)).toBe(49.9);
    expect(parsePriceInput('49.90', 2)).toBe(49.9);
    expect(parsePriceInput(' 1500 ', 2)).toBe(1500);
  });

  it('refuses thousands separators, signs, letters and exponents rather than guessing', () => {
    expect(parsePriceInput('1.500,50', 2)).toBeNull();
    expect(parsePriceInput('1 500', 2)).toBeNull();
    expect(parsePriceInput('-5', 2)).toBeNull();
    expect(parsePriceInput('+5', 2)).toBeNull();
    expect(parsePriceInput('5e3', 2)).toBeNull();
    expect(parsePriceInput('dez', 2)).toBeNull();
    expect(parsePriceInput('', 2)).toBeNull();
  });

  it('refuses more decimals than the currency has: XOF has none, EUR has two', () => {
    expect(parsePriceInput('1500.5', 0)).toBeNull();
    expect(parsePriceInput('1500', 0)).toBe(1500);
    expect(parsePriceInput('49.9', 2)).toBe(49.9);
    expect(parsePriceInput('49.999', 2)).toBeNull();
  });
});

describe('validateServiceInput', () => {
  it('a create needs a title of three to 120 characters once trimmed', () => {
    expect(validateServiceInput({}, CURRENCIES, 'create')).toEqual({ title: 'serviceErrorTitle' });
    expect(validateServiceInput({ title: '  ab ' }, CURRENCIES, 'create')).toEqual({ title: 'serviceErrorTitle' });
    expect(validateServiceInput({ title: '  abc ' }, CURRENCIES, 'create')).toEqual({});
    expect(validateServiceInput({ title: 'x'.repeat(121) }, CURRENCIES, 'update')).toEqual({ title: 'serviceErrorTitle' });
  });

  it('an update checks only the keys it sends', () => {
    expect(validateServiceInput({ price: 10, currency: 'EUR' }, CURRENCIES, 'update')).toEqual({});
  });

  it('counts characters as Postgres does, and caps the description at 2000', () => {
    expect(validateServiceInput({ title: 'abc', description: '😀'.repeat(2000) }, CURRENCIES, 'create')).toEqual({});
    expect(validateServiceInput({ title: 'abc', description: 'x'.repeat(2001) }, CURRENCIES, 'create')).toEqual({ description: 'serviceErrorDescription' });
  });

  it('accepts only the listed session lengths', () => {
    expect(validateServiceInput({ title: 'abc', sessionMinutes: 50 as never }, CURRENCIES, 'create')).toEqual({ sessionMinutes: 'serviceErrorSession' });
    expect(validateServiceInput({ title: 'abc', sessionMinutes: 240 }, CURRENCIES, 'create')).toEqual({});
  });

  it('a turnaround travels as a pair with a value from 1 to 365 and a known unit', () => {
    expect(validateServiceInput({ title: 'abc', turnaroundValue: 3 }, CURRENCIES, 'update')).toEqual({ turnaroundUnit: 'serviceErrorTurnaround' });
    expect(validateServiceInput({ title: 'abc', turnaroundUnit: 'weeks' }, CURRENCIES, 'update')).toEqual({ turnaroundValue: 'serviceErrorTurnaround' });
    expect(validateServiceInput({ title: 'abc', turnaroundValue: 0, turnaroundUnit: 'days' }, CURRENCIES, 'create')).toEqual({ turnaroundValue: 'serviceErrorTurnaround' });
    expect(validateServiceInput({ title: 'abc', turnaroundValue: 366, turnaroundUnit: 'days' }, CURRENCIES, 'create')).toEqual({ turnaroundValue: 'serviceErrorTurnaround' });
    expect(validateServiceInput({ title: 'abc', turnaroundValue: 365, turnaroundUnit: 'months' }, CURRENCIES, 'create')).toEqual({});
    expect(validateServiceInput({ title: 'abc', turnaroundValue: null, turnaroundUnit: null }, CURRENCIES, 'create')).toEqual({});
  });

  it('a price is a number from zero below 1e10 with at most two decimals', () => {
    expect(validateServiceInput({ title: 'abc', price: -1 }, CURRENCIES, 'create')).toEqual({ price: 'serviceErrorPrice' });
    expect(validateServiceInput({ title: 'abc', price: 1e10, currency: 'EUR' }, CURRENCIES, 'create')).toEqual({ price: 'serviceErrorPrice' });
    expect(validateServiceInput({ title: 'abc', price: 1.234, currency: 'EUR' }, CURRENCIES, 'create')).toEqual({ price: 'serviceErrorPrice' });
    expect(validateServiceInput({ title: 'abc', price: 0 }, CURRENCIES, 'create')).toEqual({});
  });

  it('the decimals follow the resulting currency: XOF takes whole amounts, EUR two decimals', () => {
    expect(validateServiceInput({ title: 'abc', price: 1500.5, currency: 'XOF' }, CURRENCIES, 'create')).toEqual({ price: 'serviceErrorPriceDecimals' });
    expect(validateServiceInput({ title: 'abc', price: 1500, currency: 'XOF' }, CURRENCIES, 'create')).toEqual({});
    expect(validateServiceInput({ title: 'abc', price: 49.9, currency: 'EUR' }, CURRENCIES, 'create')).toEqual({});
  });

  it('a priced service needs an active currency; an unknown code is refused even on a free one', () => {
    expect(validateServiceInput({ title: 'abc', price: 10, currency: null }, CURRENCIES, 'create')).toEqual({ currency: 'serviceErrorCurrency' });
    expect(validateServiceInput({ title: 'abc', price: 10, currency: 'JPY' }, CURRENCIES, 'create')).toEqual({ currency: 'serviceErrorCurrency' });
    expect(validateServiceInput({ title: 'abc', price: 0, currency: 'JPY' }, CURRENCIES, 'create')).toEqual({ currency: 'serviceErrorCurrency' });
    // An update that changes only the price leaves the stored currency to the server's judgement.
    expect(validateServiceInput({ price: 10 }, CURRENCIES, 'update')).toEqual({});
  });

  it('confirmation and video mode take only their listed values', () => {
    expect(validateServiceInput({ title: 'abc', confirmation: 'instant' as never }, CURRENCIES, 'create')).toEqual({ confirmation: 'serviceErrorConfirmation' });
    expect(validateServiceInput({ title: 'abc', videoMode: 'always' as never }, CURRENCIES, 'create')).toEqual({ videoMode: 'serviceErrorVideoMode' });
    expect(validateServiceInput({ title: 'abc', videoMode: 'only', confirmation: 'auto' }, CURRENCIES, 'create')).toEqual({});
  });
});

describe('serviceStatusKey', () => {
  it('ranks a refusal above a review, and a review above a pause', () => {
    expect(serviceStatusKey({ status: 'rejected', paused: true })).toBe('serviceStatusRejected');
    expect(serviceStatusKey({ status: 'pending', paused: true })).toBe('serviceStatusPending');
    expect(serviceStatusKey({ status: 'active', paused: true })).toBe('serviceStatusPaused');
    expect(serviceStatusKey({ status: 'active', paused: false })).toBe('serviceStatusActive');
  });
});

describe('error mapping', () => {
  it('maps the three rate-limit shapes and the text-safety codes to one key each', () => {
    expect(sharedSchedulingErrorKey(new WorkerApiError('slow down', 429, 'RATE_LIMITED', 60))).toBe('schedulingRateLimited');
    expect(sharedSchedulingErrorKey({ code: '53400' })).toBe('schedulingRateLimited');
    expect(sharedSchedulingErrorKey({ code: '22001' })).toBe('schedulingTextInvalid');
    expect(sharedSchedulingErrorKey({ code: '22023' })).toBe('schedulingTextInvalid');
  });

  it('maps the gates every RPC shares, and leaves the rest to the caller', () => {
    expect(sharedSchedulingErrorKey({ code: '401', hint: 'auth_required' })).toBe('schedulingErrorAuth');
    expect(sharedSchedulingErrorKey({ code: '403', hint: 'account_blocked' })).toBe('schedulingErrorAccountBlocked');
    expect(sharedSchedulingErrorKey({ code: '423', hint: 'compliance_pending' })).toBe('schedulingErrorCompliance');
    expect(sharedSchedulingErrorKey({ code: '404', hint: 'service_unavailable' })).toBeNull();
    expect(sharedSchedulingErrorKey(new Error('network down'))).toBeNull();
  });

  it('names the field a service_field_invalid refusal is about, by its payload key', () => {
    expect(serviceErrorMessageKey({ code: '422', hint: 'service_field_invalid', details: 'price' }))
      .toEqual({ key: 'serviceErrorPrice', field: 'price' });
    expect(serviceErrorMessageKey({ code: '422', hint: 'service_field_invalid', details: 'turnaround_unit' }))
      .toEqual({ key: 'serviceErrorTurnaround', field: 'turnaroundUnit' });
    expect(serviceErrorMessageKey({ code: '422', hint: 'service_field_invalid', details: 'unknown_key' }))
      .toEqual({ key: 'serviceErrorGeneric' });
  });

  it('maps the service hints and falls back to the generic message', () => {
    expect(serviceErrorMessageKey({ code: '404', hint: 'service_unavailable' })).toEqual({ key: 'serviceErrorUnavailable' });
    expect(serviceErrorMessageKey({ code: '403', hint: 'service_badge_required' })).toEqual({ key: 'serviceErrorBadgeRequired' });
    expect(serviceErrorMessageKey({ code: '409', hint: 'service_has_upcoming_bookings', details: '3' })).toEqual({ key: 'serviceErrorHasUpcoming' });
    expect(serviceErrorMessageKey({ code: '422', hint: 'service_payload_invalid' })).toEqual({ key: 'serviceErrorGeneric' });
    expect(serviceErrorMessageKey({ code: '500', hint: 'something_new' })).toEqual({ key: 'serviceErrorGeneric' });
  });
});
