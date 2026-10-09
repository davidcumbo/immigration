/**
 * Minimal client for the Cloudflare REST API (v4).
 *
 * Two guarantees the rest of the project relies on:
 *   - the token is only ever placed in the Authorization header — it is never logged, and error
 *     messages carry Cloudflare's error list, not the request;
 *   - a client created for a plan run refuses every non-GET call, so a bug in a step can never
 *     write to the zone without `--apply`.
 */
const BASE = 'https://api.cloudflare.com/client/v4';
const TIMEOUT_MS = 30_000;
const MAX_ATTEMPTS = 4;

export interface CfMessage {
  code: number;
  message: string;
}

export interface CfResponse<T> {
  ok: boolean;
  status: number;
  result: T;
  errors: CfMessage[];
}

/** Which token permission a path needs — named the way the dashboard's token editor names it. */
export function permissionFor(pathname: string): string {
  if (pathname.includes('/bot_management')) return 'Zone → Bot Management → Edit';
  if (pathname.includes('/rulesets') || pathname.includes('/leaked-credential-checks')) return 'Zone → Zone WAF → Edit';
  if (pathname.includes('/settings')) return 'Zone → Zone Settings → Edit';
  return 'Zone → Zone → Read';
}

export class CloudflareError extends Error {
  readonly status: number;
  readonly errors: CfMessage[];
  readonly pathname: string;

  constructor(what: string, status: number, errors: CfMessage[], pathname: string) {
    const detail = errors.map((e) => (e.code ? `[${e.code}] ${e.message}` : e.message)).join('; ') || 'no error body';
    super(`${what} failed: HTTP ${status} — ${detail}`);
    this.name = 'CloudflareError';
    this.status = status;
    this.errors = errors;
    this.pathname = pathname;
  }

  /** 403, or Cloudflare's code 10000, means the token lacks a permission — not a bad request. */
  get isPermission(): boolean {
    return this.status === 403 || this.errors.some((e) => e.code === 10000);
  }

  get neededPermission(): string {
    return permissionFor(this.pathname);
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function retryDelay(response: Response | null, attempt: number): number {
  const retryAfter = Number(response?.headers.get('retry-after'));
  if (Number.isFinite(retryAfter) && retryAfter > 0) return Math.min(retryAfter, 30) * 1000;
  return 500 * 2 ** attempt;
}

export class Cloudflare {
  readonly #token: string;
  readonly readOnly: boolean;

  constructor(token: string, readOnly: boolean) {
    this.#token = token;
    this.readOnly = readOnly;
  }

  /**
   * One API call. Rate-limit (429), server errors and network failures are retried with backoff;
   * every request this project sends is idempotent (GET/PUT/PATCH, or a POST that Cloudflare
   * rejects when repeated), so a retry can never apply a change twice.
   */
  async request<T>(method: string, pathname: string, body?: unknown): Promise<CfResponse<T>> {
    if (this.readOnly && method !== 'GET') {
      throw new Error(`Refusing ${method} ${pathname}: a plan run never writes (re-run with --apply).`);
    }
    for (let attempt = 1; ; attempt++) {
      let response: Response | null = null;
      try {
        response = await fetch(BASE + pathname, {
          method,
          headers: { Authorization: `Bearer ${this.#token}`, 'Content-Type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (networkError) {
        if (attempt >= MAX_ATTEMPTS) throw networkError;
        await sleep(retryDelay(null, attempt));
        continue;
      }
      if ((response.status === 429 || response.status >= 500) && attempt < MAX_ATTEMPTS) {
        await sleep(retryDelay(response, attempt));
        continue;
      }
      const json = (await response.json().catch(() => null)) as
        | { success?: boolean; result?: T; errors?: CfMessage[] }
        | null;
      return {
        ok: response.ok && json?.success === true,
        status: response.status,
        result: json?.result as T,
        errors: json?.errors ?? [],
      };
    }
  }

  /** Like request(), but returns the result or throws a CloudflareError. */
  async must<T>(method: string, pathname: string, what: string, body?: unknown): Promise<T> {
    const response = await this.request<T>(method, pathname, body);
    if (!response.ok) throw new CloudflareError(what, response.status, response.errors, pathname);
    return response.result;
  }
}
