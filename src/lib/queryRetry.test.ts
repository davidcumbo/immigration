import { describe, expect, it } from 'vitest';
import {
  MAX_QUERY_RETRIES,
  NO_MUTATION_RETRY,
  classifyQueryError,
  extractStatus,
  isRetryableKind,
  queryRetryDelay,
  readRetryAfterMs,
  smartQueryRetry,
} from './queryRetry';

const httpError = (status: number, extra: Record<string, unknown> = {}) => ({ status, ...extra });
const postgrestError = (code: string) => ({ code, message: 'postgrest error' });

describe('classifyQueryError', () => {
  it('classifies each HTTP status class correctly', () => {
    expect(classifyQueryError(httpError(400))).toBe('client');
    expect(classifyQueryError(httpError(401))).toBe('auth');
    expect(classifyQueryError(httpError(403))).toBe('auth');
    expect(classifyQueryError(httpError(404))).toBe('notFound');
    expect(classifyQueryError(httpError(409))).toBe('conflict');
    expect(classifyQueryError(httpError(429))).toBe('rateLimit');
    expect(classifyQueryError(httpError(500))).toBe('server');
    expect(classifyQueryError(httpError(503))).toBe('server');
  });

  it('classifies a rejected fetch (no response reached) as network', () => {
    expect(classifyQueryError(new TypeError('Failed to fetch'))).toBe('network');
  });

  it('classifies Node/undici connection error codes as network', () => {
    expect(classifyQueryError({ code: 'ECONNRESET' })).toBe('network');
    expect(classifyQueryError({ code: 'ETIMEDOUT' })).toBe('network');
    expect(classifyQueryError({ code: 'ENOTFOUND' })).toBe('network');
  });

  it('classifies PostgREST/Postgres error codes', () => {
    expect(classifyQueryError(postgrestError('42501'))).toBe('auth');       // RLS denial
    expect(classifyQueryError(postgrestError('23505'))).toBe('conflict');   // unique_violation
    expect(classifyQueryError(postgrestError('PGRST301'))).toBe('auth');    // expired JWT
    expect(classifyQueryError(postgrestError('PGRST116'))).toBe('notFound');
    // The reply_to_id bug's exact failure shape (see messagePayload.ts / the
    // 7021c7f fix): a column PostgREST rejects at insert time.
    expect(classifyQueryError(postgrestError('PGRST204'))).toBe('client');
    expect(classifyQueryError(postgrestError('42703'))).toBe('client');
  });

  it('falls back to unknown rather than guessing wrong', () => {
    expect(classifyQueryError(postgrestError('99999'))).toBe('unknown');
    expect(classifyQueryError({})).toBe('unknown');
    expect(classifyQueryError(null)).toBe('unknown');
    expect(classifyQueryError(undefined)).toBe('unknown');
  });

  it('recognises a network-shaped message with no status or code', () => {
    expect(classifyQueryError({ message: 'NetworkError when attempting to fetch resource' })).toBe('network');
    expect(classifyQueryError({ message: 'Load failed' })).toBe('network');
  });
});

describe('extractStatus', () => {
  it('reads status from several common shapes', () => {
    expect(extractStatus({ status: 404 })).toBe(404);
    expect(extractStatus({ statusCode: 500 })).toBe(500);
    expect(extractStatus({ response: { status: 429 } })).toBe(429);
  });

  it('returns null for a shape with no discoverable status', () => {
    expect(extractStatus({ message: 'oops' })).toBeNull();
    expect(extractStatus(null)).toBeNull();
    expect(extractStatus('a string')).toBeNull();
  });
});

describe('isRetryableKind / smartQueryRetry', () => {
  it('never retries a class of error that cannot succeed later', () => {
    for (const kind of ['client', 'auth', 'notFound', 'conflict'] as const) {
      expect(isRetryableKind(kind)).toBe(false);
    }
  });

  it('retries transient classes', () => {
    for (const kind of ['rateLimit', 'server', 'network', 'unknown'] as const) {
      expect(isRetryableKind(kind)).toBe(true);
    }
  });

  it('does not retry 401/403/404/409 even on the first failure', () => {
    expect(smartQueryRetry(1, httpError(401))).toBe(false);
    expect(smartQueryRetry(1, httpError(403))).toBe(false);
    expect(smartQueryRetry(1, httpError(404))).toBe(false);
    expect(smartQueryRetry(1, httpError(409))).toBe(false);
  });

  it('retries a 5xx up to the configured ceiling, then stops', () => {
    expect(smartQueryRetry(1, httpError(503))).toBe(true);
    expect(smartQueryRetry(MAX_QUERY_RETRIES, httpError(503))).toBe(false);
    expect(smartQueryRetry(MAX_QUERY_RETRIES + 1, httpError(503))).toBe(false);
  });

  it('respects the retry ceiling even for a retryable class', () => {
    expect(smartQueryRetry(MAX_QUERY_RETRIES, new TypeError('network down'))).toBe(false);
  });

  it('retries an unrecognised error conservatively rather than never', () => {
    expect(smartQueryRetry(1, { weird: 'shape' })).toBe(true);
  });
});

describe('queryRetryDelay', () => {
  const lowest = () => 0;
  const highest = () => 0.999_999;

  it('grows exponentially and caps for ordinary server errors', () => {
    // Each window's floor is the previous window's ceiling, so growth holds for any draw.
    expect(queryRetryDelay(1, httpError(500), lowest)).toBeGreaterThanOrEqual(queryRetryDelay(0, httpError(500), highest));
    expect(queryRetryDelay(0, httpError(500), highest)).toBeLessThanOrEqual(1_000);
    expect(queryRetryDelay(10, httpError(500), highest)).toBeLessThanOrEqual(15_000);
  });

  it('never waits longer than the old fixed schedule (1 s, 2 s, 4 s … 15 s)', () => {
    for (let attemptIndex = 0; attemptIndex < 8; attemptIndex += 1) {
      const oldDelay = Math.min(1_000 * 2 ** attemptIndex, 15_000);
      expect(queryRetryDelay(attemptIndex, httpError(503), highest)).toBeLessThanOrEqual(oldDelay);
      expect(queryRetryDelay(attemptIndex, httpError(503), lowest)).toBeGreaterThanOrEqual(oldDelay / 2);
    }
  });

  it('spreads a crowd that failed together instead of retrying it in step', () => {
    let seed = 7;
    const lcg = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    const delays = new Set(Array.from({ length: 200 }, () => queryRetryDelay(2, httpError(503), lcg)));
    // 200 clients, one outage: the old schedule sent all of them at exactly 4 000 ms.
    expect(delays.size).toBeGreaterThan(150);
  });

  it('honours Retry-After for a 429 as a minimum, lengthened by at most a fifth, capped', () => {
    const withHeader = {
      status: 429,
      response: { headers: new Headers({ 'Retry-After': '3' }) },
    };
    expect(queryRetryDelay(0, withHeader, lowest)).toBe(3000);
    expect(queryRetryDelay(0, withHeader, highest)).toBeLessThanOrEqual(3600);

    const hostileHeader = {
      status: 429,
      response: { headers: new Headers({ 'Retry-After': '9999' }) },
    };
    expect(queryRetryDelay(0, hostileHeader, highest)).toBeLessThanOrEqual(30_000);
  });

  it('backs off further for a 429 without Retry-After than for a plain 5xx', () => {
    const rateLimitDelay = queryRetryDelay(0, httpError(429), lowest);
    const serverDelay = queryRetryDelay(0, httpError(500), highest);
    expect(rateLimitDelay).toBeGreaterThan(serverDelay);
  });
});

describe('readRetryAfterMs', () => {
  it('reads a numeric retryAfter field directly', () => {
    expect(readRetryAfterMs({ retryAfter: 5 })).toBe(5000);
  });

  it('reads a Retry-After response header', () => {
    expect(readRetryAfterMs({ response: { headers: new Headers({ 'Retry-After': '10' }) } })).toBe(10_000);
  });

  it('returns null when there is nothing to read', () => {
    expect(readRetryAfterMs({})).toBeNull();
    expect(readRetryAfterMs(null)).toBeNull();
  });
});

describe('mutation retry policy', () => {
  it('defaults to zero retries', () => {
    expect(NO_MUTATION_RETRY).toBe(0);
  });
});
