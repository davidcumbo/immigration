/**
 * What the card-payment modules (worker/billing/payments/) need from the Worker, as structural types.
 *
 * No Cloudflare global type (`KVNamespace`, `ExecutionContext`, `DurableObjectNamespace`) appears in an
 * exported signature: the environment is an interface, every effect (the clock, the rate limiter, the
 * request body readers, `waitUntil`, the KV namespace, `fetch`) is injected, so a test needs no runtime
 * and a `src/` test can import these modules without dragging Worker types into the app program.
 * worker/index.ts builds one `PaymentsDeps` from its own helpers; the tests build one from testkit.ts.
 */

import type { HandyPayFetch } from '../handypay/client';
import type { HandyPayEnv } from '../handypay/config';

/** The part of a KV namespace the payments use (only spill.ts). The existing CACHE_KV binding fits it. */
export interface KvLike {
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  get(key: string): Promise<string | null>;
  delete(key: string): Promise<void>;
  list(options?: { prefix?: string; limit?: number }): Promise<{ keys: { name: string }[] }>;
}

/** The HandyPay secrets (config.ts) plus the database; the service key is optional because the Worker may run without it. */
export interface PaymentsEnv extends HandyPayEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  CACHE_KV?: KvLike;
}

/**
 * The three members of `PaymentsDeps` that everything talking to HandyPay uses (process.ts, the sweep). The sweep has no
 * request, no user and no response, so it builds only these, and the full `PaymentsDeps` of a request satisfies it as it is.
 */
export type ProviderDeps = Pick<PaymentsDeps, 'allowRateLimit' | 'fetch' | 'now'>;

export interface PaymentsDeps {
  getUserIdFresh(token: string | null): Promise<string | null>;
  getBearerToken(request: Request): string | null;
  /** Fail-closed. `key` is the subject, `kind` the bucket. */
  allowRateLimit(key: string, kind: string, windowSeconds: number, max: number, cost?: number): Promise<boolean>;
  /** Validated by guards at the call site, never cast. */
  readBoundedJson(request: Request, maxBytes: number): Promise<unknown>;
  /** Throws RangeError over the cap. */
  readBoundedBody(request: Request, maxBytes: number): Promise<Uint8Array>;
  json(data: unknown, status?: number, headers?: Record<string, string>): Response;
  /** CF-Connecting-IP, 'unknown' when absent. */
  clientIp(request: Request): string;
  waitUntil(promise: Promise<unknown>): void;
  now(): number;
  fetch?: HandyPayFetch;
}
