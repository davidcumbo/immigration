import { describe, expect, it } from 'vitest';
import { HandyPayError, kindForStatus, parseRetryAfter, sanitizeErrorCode, sanitizeRequestId, type HandyPayErrorKind } from './errors';

const NOW = Date.parse('2026-10-31T12:00:00Z');

describe('HandyPayError', () => {
  it('is an Error that names its kind, endpoint and status, and says nothing else', () => {
    const error = new HandyPayError('rate_limited', 'createPaymentSession', { status: 429, code: 'rate_limit_exceeded', requestId: '7ae7eb21-6327-4588-9bf5-f23c97d30c8a', retryAfterSeconds: 37 });
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(HandyPayError);
    expect(error.name).toBe('HandyPayError');
    expect(error.kind).toBe('rate_limited');
    expect(error.endpoint).toBe('createPaymentSession');
    expect(error.status).toBe(429);
    expect(error.code).toBe('rate_limit_exceeded');
    expect(error.requestId).toBe('7ae7eb21-6327-4588-9bf5-f23c97d30c8a');
    expect(error.retryAfterSeconds).toBe(37);
    expect(error.message).toBe('HandyPay createPaymentSession: rate limited (HTTP 429)');
  });

  it('has null for everything it was not given', () => {
    const error = new HandyPayError('timeout', 'getSubscription');
    expect([error.status, error.code, error.requestId, error.retryAfterSeconds, error.host]).toEqual([null, null, null, null, null]);
    expect(error.message).toBe('HandyPay getSubscription: timed out');
  });

  describe('host (amendment A1)', () => {
    const untrusted = (host: unknown) => new HandyPayError('invalid_response', 'createPaymentSession', { status: 200, code: 'untrusted_checkout_host', host });

    it('is kept for the code untrusted_checkout_host, and only then', () => {
      expect(untrusted('checkout.evil.example').host).toBe('checkout.evil.example');
      expect(new HandyPayError('invalid_response', 'createPaymentSession', { status: 200, code: 'other', host: 'checkout.evil.example' }).host).toBeNull();
      expect(new HandyPayError('invalid_response', 'createPaymentSession', { status: 200, host: 'checkout.evil.example' }).host).toBeNull();
    });

    it.each([
      ['an upper-case name', 'Checkout.Evil.example'],
      ['an address in brackets', '[::1]'],
      ['a path', 'evil.example/c/pay/x'],
      ['userinfo', 'a@evil.example'],
      ['an empty name', ''],
      ['a name over 100 characters', `${'a'.repeat(99)}.b`],
      ['a number', 7],
      ['undefined', undefined],
    ])('drops %s', (_label, host) => {
      expect(untrusted(host).host).toBeNull();
    });

    it('keeps a name of exactly 100 characters', () => {
      const host = `${'a'.repeat(98)}.b`;
      expect(untrusted(host).host).toBe(host);
    });
  });

  it('sanitises the vendor-controlled parts on the way in, whoever constructs it', () => {
    const error = new HandyPayError('rejected', 'createRefund', { status: 400, code: 'Bad Code!\n<script>', requestId: 'not-a-uuid' });
    expect(error.code).toBe('bad_code_script_');
    expect(error.requestId).toBeNull();
    expect(error.message).not.toContain('script');
  });

  it('has a message for every kind', () => {
    const kinds: HandyPayErrorKind[] = ['unavailable', 'timeout', 'rate_limited', 'unauthorized', 'rejected', 'not_found', 'conflict', 'invalid_response', 'budget_exhausted'];
    const messages = kinds.map((kind) => new HandyPayError(kind, 'x').message);
    expect(new Set(messages).size).toBe(kinds.length);
  });
});

describe('sanitizeErrorCode', () => {
  it.each([
    ['rate_limit_exceeded', 'rate_limit_exceeded'],
    ['Validation_Error', 'validation_error'],
    ['stripe error', 'stripe_error'],
    ['payment.failed', 'payment_failed'],
    ['code-with-hyphens', 'code_with_hyphens'],
    ['a1_b2', 'a1_b2'],
    ['a  b', 'a_b'],
    ['line\nbreak', 'line_break'],
    ['<img src=x onerror=alert(1)>', '_img_src_x_onerror_alert_1_'],
    ['é', null],
    ['!!!', null],
    ['___', null],
    ['', null],
  ])('%j becomes %j', (raw, expected) => {
    expect(sanitizeErrorCode(raw)).toBe(expected);
  });

  it('keeps at most 64 characters', () => {
    expect(sanitizeErrorCode('a'.repeat(500))).toBe('a'.repeat(64));
    expect(sanitizeErrorCode('a'.repeat(1_000_000))).toHaveLength(64);
  });

  it('answers null for anything that is not a string', () => {
    for (const value of [undefined, null, 429, {}, ['x'], true]) expect(sanitizeErrorCode(value)).toBeNull();
  });
});

describe('sanitizeRequestId', () => {
  it('keeps a UUID, lower-cased', () => {
    expect(sanitizeRequestId('550E8400-E29B-41D4-A716-446655440000')).toBe('550e8400-e29b-41d4-a716-446655440000');
  });

  it.each(['', 'abc', '550e8400e29b41d4a716446655440000', '550e8400-e29b-41d4-a716-44665544000', '550e8400-e29b-41d4-a716-4466554400000', '550e8400-e29b-41d4-a716-44665544000g', ' 550e8400-e29b-41d4-a716-446655440000', '550e8400-e29b-41d4-a716-446655440000\n'])('drops %j', (value) => {
    expect(sanitizeRequestId(value)).toBeNull();
  });

  it('drops what is not a string', () => {
    for (const value of [undefined, null, 123, {}, ['550e8400-e29b-41d4-a716-446655440000']]) expect(sanitizeRequestId(value)).toBeNull();
  });
});

describe('parseRetryAfter', () => {
  it('reads a number of seconds', () => {
    expect(parseRetryAfter('37', NOW)).toBe(37);
    expect(parseRetryAfter(' 37 ', NOW)).toBe(37);
    expect(parseRetryAfter('0', NOW)).toBe(0);
    expect(parseRetryAfter('1.5', NOW)).toBe(2);
  });

  it('reads an HTTP date as the seconds until it', () => {
    expect(parseRetryAfter('Sat, 31 Oct 2026 12:30:00 GMT', NOW)).toBe(1800);
    expect(parseRetryAfter('Sat, 31 Oct 2026 12:00:00 GMT', NOW)).toBe(0);
    // Rounded up: asking to wait less than the server said would earn another 429.
    expect(parseRetryAfter('Sat, 31 Oct 2026 12:00:00 GMT', NOW - 500)).toBe(1);
  });

  it('turns a date in the past into zero', () => {
    expect(parseRetryAfter('Fri, 30 Oct 2026 12:00:00 GMT', NOW)).toBe(0);
  });

  it('clamps to a day', () => {
    expect(parseRetryAfter('86400', NOW)).toBe(86_400);
    expect(parseRetryAfter('86401', NOW)).toBe(86_400);
    expect(parseRetryAfter('9'.repeat(400), NOW)).toBe(86_400);
    expect(parseRetryAfter('Mon, 02 Nov 2026 12:00:00 GMT', NOW)).toBe(86_400);
  });

  it('ignores what it cannot read: no header is better than a guess', () => {
    for (const value of [
      '',
      '   ',
      'soon',
      '-5',
      '1e3',
      '0x10',
      '12abc',
      '37 seconds',
      'Saturday, 31-Oct-26 12:30:00 GMT',
      '2026-10-31T12:30:00Z',
      'Sat, 31 Oct 2026 12:30:00 +0100',
      // Shaped like a date, but not one: no day 99, and 31 October 2026 was a Saturday.
      'Sat, 99 Oct 2026 12:30:00 GMT',
      'Sun, 31 Oct 2026 12:30:00 GMT',
      'Sat, 31 Oct 2026 12:30:00 GMT, Sat, 31 Oct 2026 12:31:00 GMT',
    ]) {
      expect(parseRetryAfter(value, NOW), JSON.stringify(value)).toBeNull();
    }
    expect(parseRetryAfter(null, NOW)).toBeNull();
  });
});

describe('kindForStatus', () => {
  it.each([
    [400, 'rejected'],
    [413, 'rejected'],
    [401, 'unauthorized'],
    [403, 'rejected'],
    [404, 'not_found'],
    [409, 'conflict'],
    [429, 'rate_limited'],
    [500, 'unavailable'],
    [502, 'unavailable'],
    [503, 'unavailable'],
    [504, 'unavailable'],
    [599, 'unavailable'],
    // Client errors the vendor never documents are still "our request was refused".
    [402, 'rejected'],
    [405, 'rejected'],
    [408, 'rejected'],
    [422, 'rejected'],
    // Nothing the API documents, and nothing to act on.
    [301, 'invalid_response'],
    [302, 'invalid_response'],
    [304, 'invalid_response'],
    [100, 'invalid_response'],
    [0, 'invalid_response'],
    [600, 'invalid_response'],
  ] as const)('HTTP %i is %s', (status, kind) => {
    expect(kindForStatus(status)).toBe(kind);
  });
});
