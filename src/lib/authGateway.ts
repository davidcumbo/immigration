/**
 * The browser side of the auth gateway (worker/auth/gateway.ts): the ONLY way the auth form signs
 * in, registers or asks for a recovery e-mail. Supabase Auth refuses those calls from a browser
 * directly (its captcha secret is unsatisfiable on purpose); the Worker checks everything and
 * calls Supabase itself.
 *
 * Nothing here is a security decision. The checks the form runs before sending are a courtesy —
 * they explain a problem before a round trip — and the Worker repeats every one of them.
 */
import { validatePersonName, type PersonNameProblem } from './personName';
import { platformUrl } from './platform';

export type AuthAction = 'signin' | 'signup' | 'recover';
/**
 * The staff console's sign-in: the same route family, reachable only through the console's own
 * Worker, which signs every call with the person Cloudflare Access identified (worker/console).
 */
export type GatewayRoute = AuthAction | 'console-signin';

/** Keep in step with AUTH_ERROR_CODES in worker/auth/gateway.ts (authGateway.test.ts checks it). */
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

export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[number] | 'network';
export type AuthField = 'name' | 'email' | 'password' | 'continent' | 'country' | 'captcha';

export interface AuthGatewayError {
  code: AuthErrorCode;
  field?: AuthField;
  retryAfterSeconds?: number;
  freeFailuresLeft?: number;
  reasons?: string[];
}

export interface AuthSession {
  access_token: string;
  refresh_token: string;
  expires_in?: number;
  expires_at?: number;
  token_type?: string;
}

export type AuthGatewayResult<T> = { ok: true; data: T } | { ok: false; error: AuthGatewayError };

const KNOWN = new Set<string>(AUTH_ERROR_CODES);

/** One request to /api/auth/<action>. Never throws: every failure comes back as a coded error. */
export async function callAuthGateway<T>(action: GatewayRoute, body: Record<string, unknown>): Promise<AuthGatewayResult<T>> {
  let response: Response;
  try {
    response = await fetch(platformUrl(`/api/auth/${action}`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
      body: JSON.stringify(body),
    });
  } catch {
    return { ok: false, error: { code: 'network' } };
  }
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (response.ok && payload?.ok === true) return { ok: true, data: payload as T };
  const code = typeof payload?.code === 'string' && KNOWN.has(payload.code) ? (payload.code as AuthErrorCode) : 'auth_unavailable';
  const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.ceil(value) : undefined);
  return {
    ok: false,
    error: {
      code,
      field: typeof payload?.field === 'string' ? (payload.field as AuthField) : undefined,
      retryAfterSeconds: number(payload?.retryAfterSeconds),
      freeFailuresLeft: number(payload?.freeFailuresLeft),
      reasons: Array.isArray(payload?.reasons) ? payload!.reasons.filter((r): r is string => typeof r === 'string') : undefined,
    },
  };
}

// ── The same field rules the Worker applies, run before sending ───────────────────────────

const EMAIL_SHAPE = /^[^\s@]{1,64}@[^\s@]+\.[A-Za-z]{2,63}$/;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_BYTES = 72;

export interface AuthFormValues {
  name: string;
  email: string;
  password: string;
  continent: string;
  country: string;
}

/** Field problems in the order the form shows them; empty when the form may be sent. */
export function validateAuthForm(action: AuthAction, values: AuthFormValues): Partial<Record<AuthField, AuthErrorCode>> {
  const problems: Partial<Record<AuthField, AuthErrorCode>> = {};
  if (action === 'signup') {
    const name = validatePersonName(values.name);
    // Narrowed with `in`: the app's tsconfig is not strict, where `!name.ok` does not narrow.
    if ('problem' in name) {
      problems.name = ({
        required: 'name_required',
        too_short: 'name_too_short',
        too_long: 'name_too_long',
        invalid_characters: 'name_invalid_characters',
      } as Record<PersonNameProblem, AuthErrorCode>)[name.problem];
    }
  }
  const email = values.email.trim().toLowerCase();
  if (!email) problems.email = 'email_required';
  else if (email.length > 254 || !EMAIL_SHAPE.test(email) || email.includes('..')) problems.email = 'email_invalid';

  if (action !== 'recover') {
    if (!values.password) problems.password = 'password_required';
    else if (new TextEncoder().encode(values.password).length > PASSWORD_MAX_BYTES) problems.password = 'password_too_long';
    else if (action === 'signup' && [...values.password].length < PASSWORD_MIN_LENGTH) problems.password = 'password_too_short';
    else if (action === 'signup' && values.password.trim().toLowerCase() === email) problems.password = 'password_same_as_email';
  }
  if (action === 'signup') {
    if (!values.continent) problems.continent = 'continent_required';
    if (!values.country) problems.country = 'country_required';
  }
  return problems;
}

// ── Messages: what went wrong and what to do now ──────────────────────────────────────────

type Translate = (key: string) => string;

/** "30 segundos", "5 minutos", "23 horas" — whole units, rounded up, in the page's language. */
export function formatWait(seconds: number, language: string): string {
  const unit = seconds < 60 ? 'second' : seconds < 3600 ? 'minute' : 'hour';
  const value = unit === 'second' ? Math.max(1, Math.ceil(seconds)) : unit === 'minute' ? Math.ceil(seconds / 60) : Math.ceil(seconds / 3600);
  try {
    return new Intl.NumberFormat(language, { style: 'unit', unit, unitDisplay: 'long' }).format(value);
  } catch {
    return `${value} ${unit === 'second' ? 's' : unit === 'minute' ? 'min' : 'h'}`;
  }
}

const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);

/** The translation key for each code. Every key exists in all four locales (authGateway.test.ts). */
export const AUTH_ERROR_KEYS: Record<AuthErrorCode, string> = {
  invalid_request: 'authErrRequest',
  origin_not_allowed: 'authErrRequest',
  captcha_required: 'authErrCaptcha',
  captcha_failed: 'authErrCaptcha',
  captcha_unavailable: 'authErrUnavailable',
  email_required: 'authErrEmailRequired',
  email_invalid: 'authErrEmailInvalid',
  password_required: 'authErrPasswordRequired',
  password_too_short: 'authErrPasswordShort',
  password_too_long: 'authErrPasswordLong',
  password_same_as_email: 'authErrPasswordSameAsEmail',
  name_required: 'authErrNameRequired',
  name_too_short: 'authErrNameShort',
  name_too_long: 'authErrNameLong',
  name_invalid_characters: 'authErrNameCharacters',
  continent_required: 'authErrContinentRequired',
  country_required: 'authErrCountryRequired',
  location_invalid: 'authErrLocationInvalid',
  invalid_credentials: 'authErrInvalidCredentials',
  too_many_attempts: 'authErrTooManyAttempts',
  email_not_confirmed: 'authErrEmailNotConfirmed',
  account_suspended: 'authErrAccountSuspended',
  weak_password: 'authErrWeakPassword',
  email_taken: 'emailAlreadyRegistered',
  recovery_already_sent: 'authErrRecoveryAlreadySent',
  email_send_limited: 'authErrEmailSendLimited',
  auth_unavailable: 'authErrUnavailable',
  network: 'authErrNetwork',
};

/** The full, guiding sentence for an error, with the wait spelled out when there is one. */
export function authErrorMessage(error: AuthGatewayError, t: Translate, language: string, retryAfterSeconds = error.retryAfterSeconds): string {
  if (error.code === 'weak_password' && error.reasons?.includes('pwned')) return t('authErrPasswordPwned');
  if (error.code === 'weak_password' && error.reasons?.includes('length')) return t('authErrPasswordShort');
  let message = t(AUTH_ERROR_KEYS[error.code]);
  const wait = retryAfterSeconds && retryAfterSeconds > 0 ? formatWait(retryAfterSeconds, language) : '';
  if (error.code === 'invalid_credentials') {
    if (wait) message += ` ${fill(t('authErrWaitBeforeRetry'), { time: wait })}`;
    else if (error.freeFailuresLeft !== undefined && error.freeFailuresLeft > 0 && error.freeFailuresLeft <= 2) {
      message += ` ${fill(t(error.freeFailuresLeft === 1 ? 'authErrAttemptsLeftOne' : 'authErrAttemptsLeftMany'), { count: String(error.freeFailuresLeft) })}`;
    }
    return `${message} ${fill(t('authErrForgotHint'), { forgot: t('forgot') })}`;
  }
  if (error.code === 'too_many_attempts' || error.code === 'recovery_already_sent') return fill(message, { time: wait || formatWait(60, language) });
  return message;
}
