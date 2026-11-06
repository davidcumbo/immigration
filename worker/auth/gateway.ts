/**
 * HIMMIH password sign-in, registration and password recovery — the only way in by password.
 *
 * TRUST MODEL: nothing the browser says is believed. Every request is checked here, server-side:
 *   1. the caller's Origin is one of ours, and a hidden honeypot field is empty;
 *   2. every field is validated (name rules shared with the database, e-mail, password, the
 *      continent and country against the official reference list);
 *   3. per-IP quotas and per-account locks (worker/auth/guard.ts) — wrong passwords buy a growing
 *      wait, and a recovery e-mail goes out at most once a day per address;
 *   4. the Cloudflare Turnstile token is verified with its secret: success, our hostname, the
 *      action this route expects, single use;
 * and only then is Supabase Auth called, with the service-role key.
 *
 * WHY THE BROWSER CANNOT GO AROUND THIS: Supabase Auth skips its own captcha check for requests
 * carrying admin credentials (GoTrue verifyCaptcha → requireAdminCredentials), and nothing else
 * reaches it — Supabase's captcha secret is set to a value no Turnstile widget can satisfy, so a
 * direct call to /auth/v1/token, /signup or /recover from a browser or a script is refused. The
 * real Turnstile secret lives only in this Worker (TURNSTILE_SECRET_KEY).
 *
 * Responses are never cached (Cache-Control: no-store) and never say whether an e-mail is
 * registered beyond what Supabase itself already tells a signup form.
 *
 * THE STAFF CONSOLE'S SIGN-IN (/api/auth/console-signin) is the same password sign-in with the
 * same quotas and locks, reachable only through the console's Worker (worker/console/index.ts):
 * the request must carry a fresh console link (worker/console/link.ts) signed with
 * CONSOLE_LINK_SECRET, its Origin must be the console's own, and the e-mail typed must be the
 * person Cloudflare Access identified. There is no Turnstile there — Access already proved a known
 * person at the edge — and no sign-up or recovery.
 */
import { validatePersonName } from '../../src/lib/personName';
import { APP_ORIGINS } from '../appCors';
import { sha256Hex } from '../sso/core';
import { CONSOLE_LINK_HEADER, CONSOLE_SIGNIN_PATH, consoleLinkSecrets, verifyConsoleLink, type ConsoleLink } from '../console/link';
import type { AuthGuardOp, AuthGuardResult, LockPolicy } from './guard';

export interface AuthGatewayEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  SIGNING_SECRET: string;
  /** Comma-separated https origins that may call these routes. Defaults to the two HIMMIH hosts. */
  AUTH_ALLOWED_ORIGINS?: string;
  /** Shared with the staff console's Worker only; see worker/console/link.ts. */
  CONSOLE_LINK_SECRET?: string;
  CONSOLE_LINK_SECRET_PREVIOUS?: string;
}

export interface GeoRow {
  id: string;
  name: string;
  continent_id?: string | null;
}

export interface AuthGatewayDeps {
  securityHeaders: Record<string, string>;
  readBoundedJson<T>(request: Request, maxBytes: number): Promise<T>;
  /** One atomic step of worker/auth/guard.ts on the Durable Object named `key`. Throws if unreachable. */
  guard(key: string, op: AuthGuardOp): Promise<AuthGuardResult>;
  /** The Worker's fixed-window limiter (allowRateLimit). Fails closed. */
  quota(key: string, kind: string, windowSeconds: number, max: number): Promise<boolean>;
  loadGeo(): Promise<{ continents: GeoRow[]; countries: GeoRow[] }>;
  fetch: typeof fetch;
  log(event: string, data: Record<string, unknown>): void;
}

export const AUTH_GATEWAY_PATHS = ['/api/auth/signin', '/api/auth/signup', '/api/auth/recover', CONSOLE_SIGNIN_PATH] as const;
type AuthPath = (typeof AUTH_GATEWAY_PATHS)[number];
type AuthAction = 'signin' | 'signup' | 'recover';

const DEFAULT_ALLOWED_ORIGINS = ['https://immitrip.com', 'https://www.immitrip.com'];
const MAX_BODY_BYTES = 4096;
const SUPABASE_TIMEOUT_MS = 10_000;
const TURNSTILE_TIMEOUT_MS = 8_000;
const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Every limit in one place. Waits grow; none is permanent. */
export const AUTH_LIMITS = {
  /** Sign-in requests per IP, whatever their outcome. */
  signinPerIp: { windowSeconds: 300, max: 30 },
  signupPerIp: { windowSeconds: 3600, max: 5 },
  signupPerEmail: { windowSeconds: 86_400, max: 3 },
  recoverPerIp: { windowSeconds: 3600, max: 5 },
  /** The owner's rule: one password-recovery e-mail per address per day. */
  recoverIntervalSeconds: 86_400,
  /** Wrong passwords for one account from one IP: 4 free, then 30 s, 1 min, 2 min, 5 min, 15 min, 30 min. */
  pairLock: { freeFailures: 4, lockSeconds: [30, 60, 120, 300, 900, 1800], decaySeconds: 86_400 },
  /** Wrong passwords for one account from anywhere (a distributed attack): 10 free, then 5 min → 1 h. */
  accountLock: { freeFailures: 10, lockSeconds: [300, 900, 1800, 3600], decaySeconds: 86_400 },
  /** Wrong passwords from one IP across accounts (credential stuffing): 20 free, then 15 min → 1 h. */
  ipLock: { freeFailures: 20, lockSeconds: [900, 1800, 3600], decaySeconds: 3600 },
} as const satisfies Record<string, unknown>;

/**
 * What the browser is told. `code` drives the translated message; nothing here is free text.
 * src/lib/authGateway.ts mirrors this list (its test fails if the two drift apart).
 */
export const AUTH_ERROR_CODES = [
  'invalid_request',
  'origin_not_allowed',
  'captcha_required',
  'captcha_failed',
  'captcha_unavailable',
  'email_required',
  'email_invalid',
  'password_required',
  'password_too_short',
  'password_too_long',
  'password_same_as_email',
  'name_required',
  'name_too_short',
  'name_too_long',
  'name_invalid_characters',
  'continent_required',
  'country_required',
  'location_invalid',
  'invalid_credentials',
  'too_many_attempts',
  'email_not_confirmed',
  'account_suspended',
  'weak_password',
  'email_taken',
  'recovery_already_sent',
  'email_send_limited',
  'auth_unavailable',
] as const;
export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[number];

export type AuthField = 'name' | 'email' | 'password' | 'continent' | 'country' | 'captcha';

interface ErrorBody {
  ok: false;
  code: AuthErrorCode;
  field?: AuthField;
  retryAfterSeconds?: number;
  freeFailuresLeft?: number;
  reasons?: string[];
}

class AuthRefusal extends Error {
  constructor(readonly status: number, readonly body: Omit<ErrorBody, 'ok'>) {
    super(body.code);
  }
}

const refuse = (status: number, code: AuthErrorCode, extra: Omit<ErrorBody, 'ok' | 'code'> = {}) =>
  new AuthRefusal(status, { code, ...extra });

// ── Field validation (the same rules the form shows as hints) ─────────────────────────────

const EMAIL_RE =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,63}$/;
/** bcrypt, which Supabase uses, reads only the first 72 bytes of a password. */
export const PASSWORD_MAX_BYTES = 72;
/** Supabase's own minimum (password_min_length = 8). Leaked passwords are refused there (HIBP). */
export const PASSWORD_MIN_LENGTH = 8;

export function validateEmail(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) throw refuse(400, 'email_required', { field: 'email' });
  const email = raw.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email) || email.includes('..')) throw refuse(400, 'email_invalid', { field: 'email' });
  return email;
}

export function validatePassword(raw: unknown, email: string, forNewAccount: boolean): string {
  if (typeof raw !== 'string' || raw.length === 0) throw refuse(400, 'password_required', { field: 'password' });
  if (new TextEncoder().encode(raw).length > PASSWORD_MAX_BYTES) throw refuse(400, 'password_too_long', { field: 'password' });
  if (forNewAccount) {
    if ([...raw].length < PASSWORD_MIN_LENGTH) throw refuse(400, 'password_too_short', { field: 'password' });
    if (raw.trim().toLowerCase() === email) throw refuse(400, 'password_same_as_email', { field: 'password' });
  }
  return raw;
}

export function validateName(raw: unknown): string {
  const result = validatePersonName(typeof raw === 'string' ? raw : '');
  // Narrowed with `in` so this also typechecks under the app's non-strict tsconfig (tests import it).
  if (!('problem' in result)) return result.value;
  const code = ({
    required: 'name_required',
    too_short: 'name_too_short',
    too_long: 'name_too_long',
    invalid_characters: 'name_invalid_characters',
  } as const)[result.problem];
  throw refuse(400, code, { field: 'name' });
}

async function validateLocation(rawContinent: unknown, rawCountry: unknown, deps: AuthGatewayDeps) {
  if (typeof rawContinent !== 'string' || !rawContinent.trim()) throw refuse(400, 'continent_required', { field: 'continent' });
  if (typeof rawCountry !== 'string' || !rawCountry.trim()) throw refuse(400, 'country_required', { field: 'country' });
  let geo: { continents: GeoRow[]; countries: GeoRow[] };
  try {
    geo = await deps.loadGeo();
  } catch {
    throw refuse(503, 'auth_unavailable');
  }
  const continent = geo.continents.find((row) => row.name === rawContinent);
  const country = continent && geo.countries.find((row) => row.name === rawCountry && row.continent_id === continent.id);
  if (!continent) throw refuse(400, 'location_invalid', { field: 'continent' });
  if (!country) throw refuse(400, 'location_invalid', { field: 'country' });
  return { continent: continent.name, country: country.name };
}

// ── Request plumbing ──────────────────────────────────────────────────────────────────────

function allowedOrigins(env: AuthGatewayEnv): string[] {
  const configured = (env.AUTH_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => /^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(origin));
  return configured.length ? configured : DEFAULT_ALLOWED_ORIGINS;
}

function respond(deps: AuthGatewayDeps, status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...deps.securityHeaders,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...extra,
    },
  });
}

function clientIp(request: Request): string {
  return request.headers.get('CF-Connecting-IP') || 'unknown';
}

/** Keys never carry an address in the clear: a keyed hash, scoped by purpose. */
const keyFor = (env: AuthGatewayEnv, scope: string, value: string) => sha256Hex(`${env.SIGNING_SECRET}\u0000auth\u0000${scope}\u0000${value}`);

async function verifyTurnstile(
  token: unknown,
  action: AuthAction,
  ip: string,
  hostnames: Set<string>,
  env: AuthGatewayEnv,
  deps: AuthGatewayDeps,
): Promise<void> {
  if (typeof token !== 'string' || !token || token.length > 2048) throw refuse(400, 'captcha_required', { field: 'captcha' });
  if (!env.TURNSTILE_SECRET_KEY) throw refuse(503, 'captcha_unavailable');
  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET_KEY);
  form.append('response', token);
  if (ip !== 'unknown') form.append('remoteip', ip);
  form.append('idempotency_key', crypto.randomUUID());
  let outcome: { success?: boolean; hostname?: string; action?: string; 'error-codes'?: string[] };
  try {
    const response = await deps.fetch(SITEVERIFY_URL, { method: 'POST', body: form, signal: AbortSignal.timeout(TURNSTILE_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`siteverify ${response.status}`);
    outcome = await response.json();
  } catch (error) {
    deps.log('auth_captcha_unavailable', { action, error: String(error).slice(0, 120) });
    throw refuse(503, 'captcha_unavailable');
  }
  const host = typeof outcome.hostname === 'string' ? outcome.hostname.toLowerCase() : '';
  if (!outcome.success || !hostnames.has(host) || outcome.action !== action) {
    deps.log('auth_captcha_rejected', {
      action,
      codes: (outcome['error-codes'] ?? []).slice(0, 4),
      hostname_ok: hostnames.has(host),
      action_ok: outcome.action === action,
    });
    throw refuse(400, 'captcha_failed', { field: 'captcha' });
  }
}

interface GoTrueResult {
  status: number;
  body: Record<string, any> | null;
}

async function gotrue(env: AuthGatewayEnv, deps: AuthGatewayDeps, path: string, body: unknown): Promise<GoTrueResult> {
  const service = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!service) throw refuse(503, 'auth_unavailable');
  try {
    const response = await deps.fetch(`${env.SUPABASE_URL}/auth/v1/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: service, Authorization: `Bearer ${service}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(SUPABASE_TIMEOUT_MS),
    });
    return { status: response.status, body: (await response.json().catch(() => null)) as Record<string, any> | null };
  } catch {
    throw refuse(503, 'auth_unavailable');
  }
}

/** GoTrue answers with `error_code` (v2) or `error`/`msg` (older); one place reads either. */
function errorCodeOf(result: GoTrueResult): string {
  const body = result.body ?? {};
  return String(body.error_code ?? body.code_name ?? body.error ?? '').toLowerCase();
}

function upstreamRefusal(result: GoTrueResult): AuthRefusal {
  const code = errorCodeOf(result);
  if (result.status === 429 || code.includes('rate_limit')) {
    return code.includes('email') ? refuse(429, 'email_send_limited', { retryAfterSeconds: 300 }) : refuse(429, 'too_many_attempts', { retryAfterSeconds: 60 });
  }
  if (code === 'weak_password') {
    const reasons = Array.isArray(result.body?.weak_password?.reasons) ? result.body!.weak_password.reasons.filter((r: unknown) => typeof r === 'string').slice(0, 4) : [];
    return refuse(422, 'weak_password', { field: 'password', reasons });
  }
  if (code === 'email_not_confirmed') return refuse(403, 'email_not_confirmed');
  if (code === 'user_banned') return refuse(403, 'account_suspended');
  if (code === 'email_address_invalid' || code === 'email_address_not_authorized') return refuse(400, 'email_invalid', { field: 'email' });
  if (result.status >= 500) return refuse(503, 'auth_unavailable');
  return refuse(400, 'invalid_request');
}

/** Checks every lock before Supabase is asked, so a locked account is not even tried. */
async function assertUnlocked(keys: string[], deps: AuthGatewayDeps): Promise<void> {
  const results = await Promise.all(keys.map((key) => deps.guard(key, { op: 'lock-check' })));
  const wait = Math.max(0, ...results.filter((r) => !r.allowed).map((r) => r.retryAfterSeconds));
  if (wait > 0) throw refuse(429, 'too_many_attempts', { retryAfterSeconds: wait });
}

// ── Routes ────────────────────────────────────────────────────────────────────────────────

interface Context {
  request: Request;
  body: Record<string, unknown>;
  origin: string;
  ip: string;
  hostnames: Set<string>;
  env: AuthGatewayEnv;
  deps: AuthGatewayDeps;
  /** Set only on the staff console's sign-in, from a verified console link. */
  consoleLink?: ConsoleLink;
}

async function signin({ body, ip, hostnames, env, deps, consoleLink }: Context): Promise<Response> {
  const email = validateEmail(body.email);
  const password = validatePassword(body.password, email, false);
  // On the console, only the person Access identified may sign in. The form shows that address
  // read-only, so a different one means a tampered request: no attempt is made or counted.
  if (consoleLink && email !== consoleLink.email) {
    deps.log('auth_signin', { outcome: 'console_identity_mismatch', console: true });
    throw refuse(403, 'invalid_request');
  }

  const ipKey = await keyFor(env, 'ip', ip);
  if (!(await deps.quota(ipKey, 'auth-signin-ip', AUTH_LIMITS.signinPerIp.windowSeconds, AUTH_LIMITS.signinPerIp.max))) {
    throw refuse(429, 'too_many_attempts', { retryAfterSeconds: AUTH_LIMITS.signinPerIp.windowSeconds });
  }
  if (!consoleLink) await verifyTurnstile(body.turnstileToken, 'signin', ip, hostnames, env, deps);

  const accountKey = `auth:account:${await keyFor(env, 'email', email)}`;
  const pairKey = `auth:pair:${await keyFor(env, 'email+ip', `${email}\u0000${ip}`)}`;
  const ipLockKey = `auth:ip:${ipKey}`;
  await assertUnlocked([pairKey, accountKey, ipLockKey], deps);

  const result = await gotrue(env, deps, 'token?grant_type=password', { email, password });
  if (result.status === 200 && result.body?.access_token && result.body?.refresh_token) {
    // A success clears this account's waits; the IP's count is left to decay on its own.
    await Promise.all([deps.guard(pairKey, { op: 'lock-reset' }), deps.guard(accountKey, { op: 'lock-reset' })]).catch(() => undefined);
    deps.log('auth_signin', { outcome: 'ok', console: Boolean(consoleLink) });
    return respond(deps, 200, {
      ok: true,
      session: {
        access_token: result.body.access_token,
        refresh_token: result.body.refresh_token,
        expires_in: result.body.expires_in,
        expires_at: result.body.expires_at,
        token_type: result.body.token_type,
      },
      weakPassword: Array.isArray(result.body.weak_password?.reasons) ? result.body.weak_password.reasons : undefined,
    });
  }

  if (errorCodeOf(result) === 'invalid_credentials' || (result.status === 400 && errorCodeOf(result) === 'invalid_grant')) {
    const [pair, account, ipLock] = await Promise.all([
      deps.guard(pairKey, { op: 'lock-fail', policy: AUTH_LIMITS.pairLock as unknown as LockPolicy }),
      deps.guard(accountKey, { op: 'lock-fail', policy: AUTH_LIMITS.accountLock as unknown as LockPolicy }),
      deps.guard(ipLockKey, { op: 'lock-fail', policy: AUTH_LIMITS.ipLock as unknown as LockPolicy }),
    ]);
    const wait = Math.max(pair.retryAfterSeconds, account.retryAfterSeconds, ipLock.retryAfterSeconds);
    deps.log('auth_signin', { outcome: 'invalid_credentials', locked: wait > 0, console: Boolean(consoleLink) });
    throw refuse(401, 'invalid_credentials', {
      retryAfterSeconds: wait > 0 ? wait : undefined,
      freeFailuresLeft: wait > 0 ? 0 : pair.freeFailuresLeft,
    });
  }
  deps.log('auth_signin', { outcome: errorCodeOf(result) || `http_${result.status}`, console: Boolean(consoleLink) });
  throw upstreamRefusal(result);
}

async function signup({ body, origin, ip, hostnames, env, deps }: Context): Promise<Response> {
  const name = validateName(body.name);
  const email = validateEmail(body.email);
  const password = validatePassword(body.password, email, true);
  const location = await validateLocation(body.continent, body.country, deps);

  const ipKey = await keyFor(env, 'ip', ip);
  const emailKey = await keyFor(env, 'email', email);
  if (!(await deps.quota(ipKey, 'auth-signup-ip', AUTH_LIMITS.signupPerIp.windowSeconds, AUTH_LIMITS.signupPerIp.max))) {
    throw refuse(429, 'too_many_attempts', { retryAfterSeconds: AUTH_LIMITS.signupPerIp.windowSeconds });
  }
  if (!(await deps.quota(emailKey, 'auth-signup-email', AUTH_LIMITS.signupPerEmail.windowSeconds, AUTH_LIMITS.signupPerEmail.max))) {
    throw refuse(429, 'too_many_attempts', { retryAfterSeconds: AUTH_LIMITS.signupPerEmail.windowSeconds });
  }
  await verifyTurnstile(body.turnstileToken, 'signup', ip, hostnames, env, deps);

  // Only server-checked values reach the account. avatar_url and phone are never taken from the
  // browser: the avatar is uploaded after confirmation through the platform upload path.
  const redirect = encodeURIComponent(`${origin}/`);
  const result = await gotrue(env, deps, `signup?redirect_to=${redirect}`, {
    email,
    password,
    data: { full_name: name, continent: location.continent, country: location.country },
  });
  if (result.status === 200 && result.body) {
    const user = result.body.user ?? result.body;
    // Supabase hides an already-registered address behind a user with no identities.
    if (Array.isArray(user?.identities) && user.identities.length === 0) {
      deps.log('auth_signup', { outcome: 'email_taken' });
      throw refuse(409, 'email_taken', { field: 'email' });
    }
    deps.log('auth_signup', { outcome: 'ok' });
    return respond(deps, 200, { ok: true, status: 'confirmation_sent', name });
  }
  deps.log('auth_signup', { outcome: errorCodeOf(result) || `http_${result.status}` });
  throw upstreamRefusal(result);
}

async function recover({ body, origin, ip, hostnames, env, deps }: Context): Promise<Response> {
  const email = validateEmail(body.email);
  const ipKey = await keyFor(env, 'ip', ip);
  if (!(await deps.quota(ipKey, 'auth-recover-ip', AUTH_LIMITS.recoverPerIp.windowSeconds, AUTH_LIMITS.recoverPerIp.max))) {
    throw refuse(429, 'too_many_attempts', { retryAfterSeconds: AUTH_LIMITS.recoverPerIp.windowSeconds });
  }
  await verifyTurnstile(body.turnstileToken, 'recover', ip, hostnames, env, deps);

  // Keyed by the address typed, registered or not, so the daily limit never reveals which
  // addresses have an account.
  const onceKey = `auth:recover:${await keyFor(env, 'email', email)}`;
  const once = await deps.guard(onceKey, { op: 'once-check', intervalSeconds: AUTH_LIMITS.recoverIntervalSeconds });
  if (!once.allowed) throw refuse(429, 'recovery_already_sent', { retryAfterSeconds: once.retryAfterSeconds });

  const redirect = encodeURIComponent(`${origin}/reset-password`);
  const result = await gotrue(env, deps, `recover?redirect_to=${redirect}`, { email });
  if (result.status === 200) {
    await deps.guard(onceKey, { op: 'once-mark' });
    deps.log('auth_recover', { outcome: 'ok' });
    return respond(deps, 200, { ok: true });
  }
  deps.log('auth_recover', { outcome: errorCodeOf(result) || `http_${result.status}` });
  throw upstreamRefusal(result);
}

const ROUTES: Record<AuthPath, (context: Context) => Promise<Response>> = {
  '/api/auth/signin': signin,
  '/api/auth/signup': signup,
  '/api/auth/recover': recover,
  // The same sign-in; handleAuthRequest has already required a verified console link.
  [CONSOLE_SIGNIN_PATH]: signin,
};

/** Returns null for any path that is not an auth route, so the caller can fall through. */
export async function handleAuthRequest(
  request: Request,
  url: URL,
  env: AuthGatewayEnv,
  deps: AuthGatewayDeps,
): Promise<Response | null> {
  if (!(AUTH_GATEWAY_PATHS as readonly string[]).includes(url.pathname)) return null;
  const route = ROUTES[url.pathname as AuthPath];
  if (request.method !== 'POST') return respond(deps, 405, { ok: false, code: 'invalid_request' }, { Allow: 'POST' });

  try {
    // The console's route opens only with a link the console's Worker signed for this very
    // request; its one allowed origin is the console's own, named inside that link.
    let consoleLink: ConsoleLink | undefined;
    if (url.pathname === CONSOLE_SIGNIN_PATH) {
      const verified = await verifyConsoleLink(
        request.headers.get(CONSOLE_LINK_HEADER),
        consoleLinkSecrets(env),
        { method: request.method, path: url.pathname },
        Math.floor(Date.now() / 1000),
      );
      if (!verified) {
        deps.log('auth_console_link_refused', {});
        throw refuse(403, 'origin_not_allowed');
      }
      consoleLink = verified;
    }
    // The native app's two origins (worker/appCors.ts) sign in, register and recover too — never the
    // console's route. An e-mail link cannot open the app's own origin, so the links it asks for
    // point at the site, whose Universal Links / App Links hand them to the app.
    const siteOrigins = consoleLink ? [`https://${consoleLink.host}`] : allowedOrigins(env);
    const origins = consoleLink ? siteOrigins : [...siteOrigins, ...APP_ORIGINS];
    const requestOrigin = request.headers.get('Origin') ?? '';
    if (!origins.includes(requestOrigin)) throw refuse(403, 'origin_not_allowed');
    const origin = APP_ORIGINS.includes(requestOrigin) ? siteOrigins[0] : requestOrigin;
    if (!(request.headers.get('Content-Type') ?? '').toLowerCase().startsWith('application/json')) throw refuse(415, 'invalid_request');

    let body: Record<string, unknown>;
    try {
      const parsed = await deps.readBoundedJson<unknown>(request, MAX_BODY_BYTES);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
      body = parsed as Record<string, unknown>;
    } catch {
      throw refuse(400, 'invalid_request');
    }
    // Honeypot: a field no person can see or fill. A value means a script filled the form.
    if (body.website !== undefined && body.website !== '') {
      deps.log('auth_honeypot', { path: url.pathname });
      throw refuse(400, 'invalid_request');
    }

    const hostnames = new Set(origins.map((value) => new URL(value).hostname.toLowerCase()));
    return await route({ request, body, origin, ip: clientIp(request), hostnames, env, deps, consoleLink });
  } catch (error) {
    if (error instanceof AuthRefusal) {
      const extra: Record<string, string> = error.body.retryAfterSeconds ? { 'Retry-After': String(error.body.retryAfterSeconds) } : {};
      return respond(deps, error.status, { ok: false, ...error.body }, extra);
    }
    deps.log('auth_gateway_error', { path: url.pathname, error: String(error).slice(0, 160) });
    return respond(deps, 503, { ok: false, code: 'auth_unavailable' });
  }
}
