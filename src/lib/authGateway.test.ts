import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUTH_ERROR_CODES as WORKER_CODES } from '../../worker/auth/gateway';
import { CONSOLE_SIGNIN_PATH } from '../../worker/console/link';
import {
  AUTH_ERROR_CODES,
  AUTH_ERROR_KEYS,
  authErrorMessage,
  callAuthGateway,
  formatWait,
  validateAuthForm,
} from './authGateway';
import en from './i18n/locales/en';
import es from './i18n/locales/es';
import fr from './i18n/locales/fr';
import pt from './i18n/locales/pt';

const LOCALES = { en, es, fr, pt } as Record<string, Record<string, string>>;

/** Every key the auth form can show, beyond the per-code ones. */
const EXTRA_KEYS = [
  'authErrPasswordPwned',
  'authErrWaitBeforeRetry',
  'authErrAttemptsLeftOne',
  'authErrAttemptsLeftMany',
  'authErrForgotHint',
  'authErrPhotoNotImage',
  'authErrPhotoUnsupported',
  'authErrPhotoTooLarge',
  'authErrPhotoCorrupt',
  'authGoogleRecommended',
  'authGoogleHintSignUp',
  'authGoogleHintSignIn',
  'authCaptchaPrompt',
  'authWaitButton',
  'authPasswordHint',
  'authWeakPasswordNotice',
  'forgot',
];

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('codes and translations', () => {
  it("calls the staff console's sign-in on the exact path the Worker serves", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await callAuthGateway('console-signin', { email: 'a@b.co', password: 'p' });
    expect(fetchMock.mock.calls[0][0]).toBe(CONSOLE_SIGNIN_PATH);
    vi.unstubAllGlobals();
  });

  it('the browser knows exactly the codes the Worker can send', () => {
    expect([...AUTH_ERROR_CODES].sort()).toEqual([...WORKER_CODES].sort());
  });

  it('every message exists, non-empty, in all four languages, with the same placeholders', () => {
    const keys = [...new Set([...Object.values(AUTH_ERROR_KEYS), ...EXTRA_KEYS])];
    for (const key of keys) {
      const reference = placeholders(LOCALES.en[key] ?? '');
      for (const [language, dictionary] of Object.entries(LOCALES)) {
        expect(dictionary[key], `${language}.${key}`).toBeTruthy();
        expect(placeholders(dictionary[key]), `${language}.${key} placeholders`).toEqual(reference);
      }
    }
  });
});

describe('validateAuthForm (the courtesy copy of the Worker rules)', () => {
  const base = { name: 'Ana Costa', email: 'ana@example.com', password: 'uma-password-boa', continent: 'Europa', country: 'Portugal' };

  it('accepts a complete form', () => {
    expect(validateAuthForm('signup', base)).toEqual({});
    expect(validateAuthForm('signin', { ...base, password: 'x' })).toEqual({});
    expect(validateAuthForm('recover', { ...base, password: '' })).toEqual({});
  });

  it('names each problem by field', () => {
    expect(validateAuthForm('signup', { ...base, name: 'Ana 2', email: 'ana@', password: 'short', continent: '', country: '' })).toEqual({
      name: 'name_invalid_characters',
      email: 'email_invalid',
      password: 'password_too_short',
      continent: 'continent_required',
      country: 'country_required',
    });
    expect(validateAuthForm('signup', { ...base, password: 'ANA@example.com' })).toEqual({ password: 'password_same_as_email' });
    expect(validateAuthForm('signin', { ...base, email: '', password: '' })).toEqual({ email: 'email_required', password: 'password_required' });
    expect(validateAuthForm('signin', { ...base, password: 'é'.repeat(37) })).toEqual({ password: 'password_too_long' });
  });
});

describe('authErrorMessage', () => {
  const t = (key: string) => LOCALES.pt[key] ?? key;

  it('says how many attempts are left before a pause, and how to recover', () => {
    const message = authErrorMessage({ code: 'invalid_credentials', freeFailuresLeft: 2 }, t, 'pt');
    expect(message).toContain('E-mail ou senha incorretos.');
    expect(message).toContain('Restam 2 tentativas');
    expect(message).toContain('Esqueceu a senha?');
  });

  it('spells out the wait in the page language', () => {
    expect(authErrorMessage({ code: 'invalid_credentials', retryAfterSeconds: 30 }, t, 'pt')).toContain('30 segundos');
    expect(authErrorMessage({ code: 'too_many_attempts', retryAfterSeconds: 300 }, t, 'pt')).toContain('5 minutos');
    expect(authErrorMessage({ code: 'recovery_already_sent', retryAfterSeconds: 82_800 }, t, 'pt')).toContain('23 horas');
  });

  it('explains a leaked password specifically', () => {
    expect(authErrorMessage({ code: 'weak_password', reasons: ['pwned'] }, t, 'pt')).toBe(LOCALES.pt.authErrPasswordPwned);
  });

  it('formats waits in whole units, rounded up', () => {
    expect(formatWait(61, 'en')).toBe('2 minutes');
    expect(formatWait(3601, 'en')).toBe('2 hours');
    expect(formatWait(0.2, 'en')).toBe('1 second');
  });
});

describe('callAuthGateway', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('posts JSON to the route and returns the data', async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true, status: 'confirmation_sent' }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await callAuthGateway('signup', { email: 'a@b.co' })).toEqual({ ok: true, data: { ok: true, status: 'confirmation_sent' } });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/auth/signup');
    expect(init.method).toBe('POST');
    expect(init.cache).toBe('no-store');
  });

  it('turns every failure into a code — never throws', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    expect(await callAuthGateway('signin', {})).toEqual({ ok: false, error: { code: 'network' } });

    // A Cloudflare challenge page (HTML) or anything unexpected reads as "unavailable".
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<!DOCTYPE html>Just a moment...', { status: 403 })));
    expect((await callAuthGateway('signin', {})).ok).toBe(false);
    expect(((await callAuthGateway('signin', {})) as { error: { code: string } }).error.code).toBe('auth_unavailable');

    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: false, code: 'not_a_real_code' }, { status: 400 })));
    expect(((await callAuthGateway('signin', {})) as { error: { code: string } }).error.code).toBe('auth_unavailable');

    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: false, code: 'too_many_attempts', retryAfterSeconds: 29.2 }, { status: 429 })));
    expect(await callAuthGateway('signin', {})).toEqual({
      ok: false,
      error: { code: 'too_many_attempts', field: undefined, retryAfterSeconds: 30, freeFailuresLeft: undefined, reasons: undefined },
    });
  });
});
