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
  it('grows exponentially and caps for ordinary server errors', () => {
    const d0 = queryRetryDelay(0, httpError(500));
    const d1 = queryRetryDelay(1, httpError(500));
    expect(d1).toBeGreaterThan(d0);
    expect(queryRetryDelay(10, httpError(500))).toBeLessThanOrEqual(15_000);
  });

  it('honours Retry-After for a 429, capped', () => {
    const withHeader = {
      status: 429,
      response: { headers: new Headers({ 'Retry-After': '3' }) },
    };
    expect(queryRetryDelay(0, withHeader)).toBe(3000);

    const hostileHeader = {
      status: 429,
      response: { headers: new Headers({ 'Retry-After': '9999' }) },
    };
    expect(queryRetryDelay(0, hostileHeader)).toBeLessThanOrEqual(30_000);
  });

  it('backs off further for a 429 without Retry-After than for a plain 5xx', () => {
    const rateLimitDelay = queryRetryDelay(0, httpError(429));
    const serverDelay = queryRetryDelay(0, httpError(500));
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
