import React, { useState, useEffect, useLayoutEffect, useRef, useId } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Mail, Lock, User, Camera, Globe, ChevronDown, Loader2, CircleAlert, Phone, Eye, EyeOff,
  ArrowLeft, MailCheck, MapPin,
} from 'lucide-react';
import { motion, AnimatePresence, LayoutGroup, useReducedMotion, type Variants } from 'motion/react';
import { supabase } from '../lib/supabase';
import { NativeSignInError, nativeBridge, type NativeSignInProvider } from '../lib/nativeBridge';
import { fetchContinents as fetchContinentsReference, fetchCountriesByContinent } from '../lib/referenceGeo';
import { checkPickedImage, type PickedImageProblem } from '../lib/storage';
import {
  authErrorMessage, callAuthGateway, validateAuthForm,
  type AuthAction, type AuthField, type AuthGatewayError, type AuthSession,
} from '../lib/authGateway';
import { normalizePersonName, PERSON_NAME_MAX_LENGTH } from '../lib/personName';
import { useImageCropper } from '../components/useImageCropper';
import { savePendingAvatar } from '../lib/pendingAvatar';
import { useLanguage } from '../lib/LanguageContext';
import { useTheme } from '../lib/ThemeContext';
import { useToast } from '../lib/ToastContext';
import { TurnstileWidget, TurnstileWidgetHandle } from '../components/TurnstileWidget';
import { LanguageSymbolMenu } from '../components/LanguageSymbolMenu';
import './auth.css';

// The brand's slogan logo (icons/ChatGPT Image 12 de set. de 2026, 13_53_57.png), cut from its
// white ground. The dark-theme file is the same drawing reversed for the black canvas: the plane
// and slogan white, the blue as the platform accent (#1d9bf0) — the artwork's royal blue is ~2:1
// on black and disappears there.
import logoDark from '../assets/images/himmih-logo-slogan-dark.png';
import logoLight from '../assets/images/himmih-logo-slogan-light.png';
import himmihIcon from '../assets/images/himmih-icon-hd.png';
import { mediaSrc } from '../lib/platform';

type AuthMode = 'signin' | 'signup' | 'forgot';

// Which way a change of mode slides: forward (create account, forgot password) comes in from
// the right, back to sign in comes in from the left.
const MODE_RANK: Record<AuthMode, number> = { signin: 0, signup: 1, forgot: 1 };
const EASE_OUT = [0.22, 1, 0.36, 1] as const;
const EASE_IN = [0.4, 0, 1, 1] as const;
const TURNSTILE_ENABLED = !!import.meta.env.VITE_TURNSTILE_SITE_KEY;
/** Which Turnstile action (and gateway route) each screen uses; the Worker refuses a mismatch. */
const ACTION_FOR_MODE: Record<AuthMode, AuthAction> = { signin: 'signin', signup: 'signup', forgot: 'recover' };
/** The order the fields appear in, so the first problem gets the focus. */
const FIELD_ORDER: AuthField[] = ['name', 'email', 'password', 'continent', 'country'];
const AVATAR_ERROR_KEYS: Record<PickedImageProblem, string> = {
  not_image: 'authErrPhotoNotImage',
  unsupported: 'authErrPhotoUnsupported',
  too_large: 'authErrPhotoTooLarge',
  corrupt: 'authErrPhotoCorrupt',
};

/** "0:28", "4:05", "1:02:00" — the live wait on the button. */
function clock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`;
}

/**
 * Animates its own height to whatever its content measures, so the card grows and shrinks
 * smoothly when the form changes (sign in ↔ create account) and everything below it — the
 * captcha, the button — glides instead of jumping.
 */
function AutoHeight({ children, instant }: { children: React.ReactNode; instant: boolean }) {
  const innerRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | 'auto'>('auto');

  useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const measure = () => setHeight(el.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <motion.div
      className="auth-stage"
      initial={false}
      animate={{ height }}
      transition={instant ? { duration: 0 } : { duration: 0.38, ease: EASE_OUT }}
    >
      <div ref={innerRef} className="auth-stage-inner">{children}</div>
    </motion.div>
  );
}

/** A field's own problem, right under it, in the platform's error red. */
function FieldError({ id, message, instant }: { id: string; message?: string; instant: boolean }) {
  return (
    <Reveal show={!!message} instant={instant}>
      <p id={id} className="auth-field-error">
        <CircleAlert size={14} aria-hidden="true" />
        <span>{message}</span>
      </p>
    </Reveal>
  );
}

/** Opens and closes a block by its height, for the error message and the legal line. */
function Reveal({ show, instant, children }: { show: boolean; instant: boolean; children: React.ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={instant ? { duration: 0 } : { duration: 0.28, ease: EASE_OUT }}
          style={{ overflow: 'hidden' }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Apple's mark for its own button (Human Interface Guidelines: white button, black mark and text). */
function AppleMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </svg>
  );
}

function GoogleMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
    </svg>
  );
}

export function AuthPage() {
  const location = useLocation();
  // `/auth?mode=signup` opens on Create account (the landing's "Get started" links there).
  const [mode, setMode] = useState<AuthMode>(() =>
    new URLSearchParams(location.search).get('mode') === 'signup' ? 'signup' : 'signin'
  );
  const [direction, setDirection] = useState(1);
  const [usePhone] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const { language, t } = useLanguage();
  const { theme } = useTheme();
  const [resetEmailSent, setResetEmailSent] = useState(false);
  const { addToast } = useToast();
  const turnstileRef = useRef<TurnstileWidgetHandle>(null);
  // Each field's own problem, shown under it (client courtesy first, then whatever the Worker says).
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<AuthField, string>>>({});
  // A wait the server imposed (wrong passwords, daily recovery limit), counted down live.
  const [lock, setLock] = useState<{ mode: AuthMode; until: number; total: number; error: AuthGatewayError } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  // True only while Cloudflare asks this visitor to interact; the check is invisible otherwise.
  const [captchaInteractive, setCaptchaInteractive] = useState(false);
  // A field no person can see. Anything in it means a script filled the form; the Worker refuses it.
  const [honeypot, setHoneypot] = useState('');
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const tabRefs = useRef<Partial<Record<AuthMode, HTMLButtonElement | null>>>({});
  const reduceMotion = !!useReducedMotion();
  const uid = useId();

  const isLogin = mode === 'signin';
  const isForgotPassword = mode === 'forgot';

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    avatar_url: '',
    continent: '',
    country: '',
  });

  const [continents, setContinents] = useState<any[]>([]);
  const [countries, setCountries] = useState<any[]>([]);
  const [loadingLocations, setLoadingLocations] = useState(false);
  const [signUpSuccess, setSignUpSuccess] = useState(false);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const { requestCrop, cropper } = useImageCropper();
  const [avatarPreview, setAvatarPreview] = useState('');

  useEffect(() => {
    if (mode === 'signup' && continents.length === 0) {
      fetchContinents();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // The server's wait, counted down once a second; the form opens again by itself when it ends.
  useEffect(() => {
    if (!lock) return;
    const tick = () => {
      const now = Date.now();
      setNowMs(now);
      if (now >= lock.until) setLock(null);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [lock]);
  const activeLock = lock && lock.mode === mode ? lock : null;
  const lockRemaining = activeLock ? Math.max(0, Math.ceil((activeLock.until - nowMs) / 1000)) : 0;

  // Signup runs with no session, so these cannot query Supabase directly — anonymous database
  // access was revoked platform-wide. Both go through the public Worker route instead, which
  // serves a fixed public projection and needs no token. One request per page load; switching
  // continent filters the payload already in memory rather than asking again.
  const fetchContinents = async () => {
    try {
      setContinents(await fetchContinentsReference());
    } catch (err) {
      console.error('Error fetching continents:', err);
    }
  };

  const fetchCountries = async (continentId: string) => {
    try {
      setLoadingLocations(true);
      setCountries(await fetchCountriesByContinent(continentId));
    } catch (err) {
      console.error('Error fetching countries:', err);
    } finally {
      setLoadingLocations(false);
    }
  };

  const handleContinentChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const continentName = e.target.value;
    const continent = continents.find(c => c.name === continentName);
    setFormData({ ...formData, continent: continentName, country: '' });
    if (continent) {
      fetchCountries(continent.id);
    } else {
      setCountries([]);
    }
  };

  const goTo = (next: AuthMode) => {
    if (next === mode) return;
    setDirection(Math.sign(MODE_RANK[next] - MODE_RANK[mode]) || 1);
    setMode(next);
    setError(null);
    setFieldErrors({});
  };

  const backToSignIn = () => {
    setSignUpSuccess(false);
    setResetEmailSent(false);
    setDirection(-1);
    setMode('signin');
    setError(null);
    setFieldErrors({});
  };

  /** A short horizontal shake of the field's box — skipped when the system asks for less motion. */
  const shakeField = (field: AuthField) => {
    if (reduceMotion) return;
    const control = document.getElementById(fieldId(field))?.closest('.auth-control') as HTMLElement | null;
    control?.animate?.(
      [
        { transform: 'translateX(0)' },
        { transform: 'translateX(-6px)' },
        { transform: 'translateX(5px)' },
        { transform: 'translateX(-3px)' },
        { transform: 'translateX(2px)' },
        { transform: 'translateX(0)' },
      ],
      { duration: 380, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
  };

  /** Shows each field's problem under it and moves the focus to the first one. */
  const showFieldProblems = (problems: Partial<Record<AuthField, AuthGatewayError['code']>>) => {
    const messages: Partial<Record<AuthField, string>> = {};
    for (const [field, code] of Object.entries(problems) as Array<[AuthField, AuthGatewayError['code']]>) {
      messages[field] = authErrorMessage({ code }, t, language);
    }
    setFieldErrors(messages);
    const first = FIELD_ORDER.find((field) => messages[field]);
    if (first) {
      document.getElementById(fieldId(first))?.focus();
      shakeField(first);
    }
  };

  const clearFieldError = (field: AuthField) => {
    if (fieldErrors[field]) setFieldErrors((current) => ({ ...current, [field]: undefined }));
  };

  const handleGoogleLogin = async () => {
    setLoading(true);
    setError(null);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/`,
        },
      });
      if (error) throw error;
    } catch (err: any) {
      console.error('OAuth Google Error:', err);
      setError(err.message || t('authGoogleError'));
      setLoading(false);
    }
  };

  /**
   * Sign in, create the account or ask for a recovery e-mail — always through the Worker's
   * gateway (src/lib/authGateway.ts), which checks every field, the Turnstile token, the per-account
   * waits and the daily recovery limit before Supabase is asked anything. What runs here first is
   * only a courtesy that explains a problem before the round trip.
   */
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || lockRemaining > 0) return;
    const action = ACTION_FOR_MODE[mode];
    const values = { ...formData, name: action === 'signup' ? normalizePersonName(formData.name) : formData.name };
    if (values.name !== formData.name) setFormData((current) => ({ ...current, name: values.name }));

    const problems = validateAuthForm(action, values);
    if (Object.keys(problems).length > 0) {
      setError(null);
      showFieldProblems(problems);
      return;
    }

    setLoading(true);
    setError(null);
    setFieldErrors({});
    try {
      let turnstileToken = '';
      try {
        turnstileToken = TURNSTILE_ENABLED ? (await turnstileRef.current?.getToken()) ?? '' : '';
      } catch {
        turnstileRef.current?.reset();
        setError(authErrorMessage({ code: 'captcha_failed' }, t, language));
        return;
      }

      const email = values.email.trim().toLowerCase();
      const body =
        action === 'signin'
          ? { email, password: values.password }
          : action === 'recover'
            ? { email }
            : { name: values.name, email, password: values.password, continent: values.continent, country: values.country };
      const result = await callAuthGateway<{ session?: AuthSession; weakPassword?: string[] }>(action, {
        ...body,
        turnstileToken,
        website: honeypot,
      });
      // The server spent the token whatever the outcome; earn the next one in the background.
      turnstileRef.current?.reset();

      if ('error' in result) {
        const failure = result.error;
        if (failure.retryAfterSeconds && (failure.code === 'too_many_attempts' || failure.code === 'invalid_credentials' || failure.code === 'recovery_already_sent')) {
          setLock({ mode, until: Date.now() + failure.retryAfterSeconds * 1000, total: failure.retryAfterSeconds, error: failure });
        }
        const fieldOwned = failure.field && failure.field !== 'captcha' && FIELD_ORDER.includes(failure.field);
        if (fieldOwned) {
          showFieldProblems({ [failure.field as AuthField]: failure.code });
        } else {
          setError(authErrorMessage(failure, t, language));
          if (failure.code === 'invalid_credentials') shakeField('password');
        }
        return;
      }

      if (action === 'signin') {
        const session = result.data.session;
        if (!session?.access_token || !session.refresh_token) {
          setError(authErrorMessage({ code: 'auth_unavailable' }, t, language));
          return;
        }
        const { error: sessionError } = await supabase.auth.setSession({
          access_token: session.access_token,
          refresh_token: session.refresh_token,
        });
        if (sessionError) {
          setError(authErrorMessage({ code: 'auth_unavailable' }, t, language));
          return;
        }
        if (result.data.weakPassword?.includes('pwned')) addToast(t('authWeakPasswordNotice'), 'info');
        // AuthContext hears SIGNED_IN and the route takes the member in.
      } else if (action === 'signup') {
        // Email confirmation is on, so there is no session yet: the picture waits in the browser and
        // AuthContext uploads it through the platform upload path after the first sign-in
        // (src/lib/pendingAvatar.ts → uploadToR2 → the Worker's image checks).
        if (avatarFile) await savePendingAvatar(avatarFile, email);
        setSignUpSuccess(true);
        addToast(t('checkEmailConfirmation'), 'info');
      } else {
        setResetEmailSent(true);
        addToast(t('resetEmailSent'), 'info');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleAvatarPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    // The platform's own check on the bytes before anything opens the file; the Worker measures
    // them again when the photo is uploaded after the first sign-in.
    const problem = await checkPickedImage(picked);
    if (problem) {
      setAvatarError(t(AVATAR_ERROR_KEYS[problem]));
      return;
    }
    setAvatarError(null);
    // Framed square here rather than after signup: the file is
    // parked in pendingAvatar.ts and claimed by AuthContext once
    // a session exists, so this is the only moment the person
    // who chose it is still around to frame it.
    const file = await requestCrop(picked, 'avatar');
    if (!file) return;
    // Preview only; the avatar is uploaded to R2 after signup
    // (or later in Settings), since R2 uploads require a session.
    setAvatarFile(file);
    setAvatarPreview((previous) => {
      // Revoke a previously-picked file's preview before
      // replacing it — picking twice used to leak the
      // first blob URL for the rest of the session.
      if (previous) URL.revokeObjectURL(previous);
      return URL.createObjectURL(file);
    });
  };

  const onTabKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const next: AuthMode = event.key === 'ArrowRight' ? 'signup' : 'signin';
    goTo(next);
    tabRefs.current[next]?.focus();
  };

  // A panel slides out one way as the next slides in from the other, while the stage around it
  // eases to the new height. With reduced motion it only cross-fades.
  const panelVariants: Variants = {
    enter: (dir: number) => ({ opacity: 0, x: reduceMotion ? 0 : dir * 36 }),
    center: {
      opacity: 1,
      x: 0,
      transition: { duration: reduceMotion ? 0.12 : 0.4, ease: EASE_OUT, delay: reduceMotion ? 0 : 0.06 },
    },
    exit: (dir: number) => ({
      opacity: 0,
      x: reduceMotion ? 0 : dir * -36,
      transition: { duration: reduceMotion ? 0.1 : 0.2, ease: EASE_IN },
    }),
  };

  const fieldId = (name: string) => `${uid}-${mode}-${name}`;
  const sent = signUpSuccess || resetEmailSent;
  const selectedTab: AuthMode = mode === 'signup' ? 'signup' : 'signin';
  const submitLabel = isForgotPassword
    ? t('authSendLink')
    : isLogin
      ? t('authTabSignIn')
      : t('authTabSignUp');

  const renderEmailField = () => (
    <div className="auth-field">
      <label className="auth-label" htmlFor={fieldId('email')}>
        {usePhone ? t('authPhoneLabel') : t('authEmailLabel')}
      </label>
      <div className="auth-control">
        {usePhone ? <Phone size={18} className="auth-icon" /> : <Mail size={18} className="auth-icon" />}
        {usePhone ? (
          <input
            id={fieldId('email')}
            type="tel"
            name="phone"
            required
            autoComplete="tel"
            className="auth-input"
            placeholder="+351 910 000 000"
            value={formData.phone}
            onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
          />
        ) : (
          <input
            id={fieldId('email')}
            type="email"
            name="email"
            required
            maxLength={254}
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            className="auth-input"
            placeholder={t('authEmailPlaceholder')}
            aria-invalid={!!fieldErrors.email || undefined}
            aria-describedby={fieldErrors.email ? fieldId('email-error') : undefined}
            value={formData.email}
            onChange={(e) => {
              clearFieldError('email');
              setFormData({ ...formData, email: e.target.value });
            }}
          />
        )}
      </div>
      <FieldError id={fieldId('email-error')} message={fieldErrors.email} instant={reduceMotion} />
    </div>
  );

  const renderPasswordField = () => (
    <div className="auth-field">
      <div className="auth-label-row">
        <label className="auth-label" htmlFor={fieldId('password')}>{t('password')}</label>
        {isLogin && (
          <button type="button" className="auth-link" onClick={() => goTo('forgot')}>
            {t('forgot')}
          </button>
        )}
      </div>
      <div className="auth-control">
        <Lock size={18} className="auth-icon" />
        <input
          id={fieldId('password')}
          type={showPassword ? 'text' : 'password'}
          name="password"
          required
          maxLength={72}
          autoComplete={isLogin ? 'current-password' : 'new-password'}
          className="auth-input"
          placeholder="••••••••"
          aria-invalid={!!fieldErrors.password || undefined}
          aria-describedby={fieldErrors.password ? fieldId('password-error') : !isLogin ? fieldId('password-hint') : undefined}
          value={formData.password}
          onChange={(e) => {
            clearFieldError('password');
            setFormData({ ...formData, password: e.target.value });
          }}
        />
        <button
          type="button"
          className="auth-eye"
          onClick={() => setShowPassword(!showPassword)}
          aria-label={showPassword ? t('authHidePassword') : t('authShowPassword')}
          aria-pressed={showPassword}
        >
          {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
      {!isLogin && !fieldErrors.password && (
        <p id={fieldId('password-hint')} className="auth-field-hint">{t('authPasswordHint')}</p>
      )}
      <FieldError id={fieldId('password-error')} message={fieldErrors.password} instant={reduceMotion} />
    </div>
  );

  /**
   * The phone signs in natively (src/native/auth.ts): Apple's own sheet on iOS, Google's on
   * both, each ending in an identity token Supabase verifies. No browser, no redirect back.
   */
  const handleNativeLogin = async (provider: NativeSignInProvider) => {
    const bridge = nativeBridge();
    if (!bridge) return;
    setLoading(true);
    setError(null);
    try {
      const result = await bridge.signIn(provider);
      const { error } = await supabase.auth.signInWithIdToken({ provider, token: result.idToken, nonce: result.nonce });
      if (error) throw error;
    } catch (err) {
      // A sheet the person closed is not a failure worth a message.
      if (err instanceof NativeSignInError && err.reason === 'cancelled') return;
      setError(t('authNativeSignInFailed'));
    } finally {
      setLoading(false);
    }
  };

  const renderSocial = () => {
    const bridge = nativeBridge();
    if (bridge) {
      if (bridge.signInProviders.length === 0) return null;
      return (
        <>
          {bridge.signInProviders.includes('apple') && (
            <button type="button" className="auth-google auth-apple" onClick={() => handleNativeLogin('apple')} disabled={loading}>
              <AppleMark />
              <span>{t('authContinueWithApple')}</span>
            </button>
          )}
          {bridge.signInProviders.includes('google') && (
            <button type="button" className="auth-google" onClick={() => handleNativeLogin('google')} disabled={loading}>
              <GoogleMark />
              <span>{t('authContinueWithGoogle')}</span>
            </button>
          )}
          <div className="auth-divider" role="separator">{t('authOrDivider')}</div>
        </>
      );
    }
    return (
      <>
        <button
          type="button"
          className="auth-google"
          onClick={handleGoogleLogin}
          disabled={loading}
          aria-describedby={fieldId('google-hint')}
        >
          <GoogleMark />
          <span>{t('authContinueWithGoogle')}</span>
          <motion.span
            className="auth-google-badge"
            initial={reduceMotion ? false : { opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ type: 'spring', stiffness: 420, damping: 26, delay: reduceMotion ? 0 : 0.18 }}
          >
            {t('authGoogleRecommended')}
          </motion.span>
        </button>
        <p id={fieldId('google-hint')} className="auth-google-hint">
          {mode === 'signup' ? t('authGoogleHintSignUp') : t('authGoogleHintSignIn')}
        </p>
        <div className="auth-divider" role="separator">{t('authOrDivider')}</div>
      </>
    );
  };

  const renderPanel = () => {
    if (mode === 'forgot') {
      return (
        <>
          <button type="button" className="auth-back" onClick={() => goTo('signin')}>
            <ArrowLeft size={16} />
            <span>{t('backToLogin')}</span>
          </button>
          <div className="auth-head">
            <h1 className="auth-title">{t('authForgotTitle')}</h1>
            <p className="auth-subtitle">{t('authForgotSubtitle')}</p>
          </div>
          <div className="auth-fields">{renderEmailField()}</div>
        </>
      );
    }

    if (mode === 'signup') {
      return (
        <>
          <div className="auth-head">
            <h1 className="auth-title">{t('authSignUpTitle')}</h1>
            <p className="auth-subtitle">{t('authSignUpSubtitle')}</p>
          </div>
          {renderSocial()}
          <div className="auth-fields">
            <div className="auth-photo">
              <div className="auth-avatar">
                {(avatarPreview || formData.avatar_url) ? (
                  <img src={mediaSrc(avatarPreview || formData.avatar_url)} alt={t('avatarAlt')} />
                ) : (
                  <User size={24} />
                )}
              </div>
              <div className="auth-photo-text">
                <p className="auth-photo-title">{t('authPhotoLabel')}</p>
                <p className="auth-photo-hint">{t('authPhotoHint')}</p>
              </div>
              <label className="auth-photo-btn">
                <Camera size={15} />
                <span className="auth-photo-btn-label">{avatarPreview ? t('authPhotoChange') : t('authPhotoChoose')}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic"
                  className="sr-only"
                  onChange={handleAvatarPick}
                  aria-describedby={avatarError ? fieldId('photo-error') : undefined}
                />
              </label>
            </div>
            <FieldError id={fieldId('photo-error')} message={avatarError ?? undefined} instant={reduceMotion} />

            <div className="auth-field">
              <label className="auth-label" htmlFor={fieldId('name')}>{t('authNameLabel')}</label>
              <div className="auth-control">
                <User size={18} className="auth-icon" />
                <input
                  id={fieldId('name')}
                  type="text"
                  name="name"
                  required
                  maxLength={PERSON_NAME_MAX_LENGTH}
                  autoComplete="name"
                  autoCapitalize="words"
                  className="auth-input"
                  aria-invalid={!!fieldErrors.name || undefined}
                  aria-describedby={fieldErrors.name ? fieldId('name-error') : undefined}
                  value={formData.name}
                  onChange={(e) => {
                    clearFieldError('name');
                    setFormData({ ...formData, name: e.target.value });
                  }}
                  // Written the way names are written as soon as the member leaves the field:
                  // "JOÃO SILVA" and "joão silva" both become "João Silva" (the server does the same).
                  onBlur={() => setFormData((current) => ({ ...current, name: normalizePersonName(current.name) }))}
                />
              </div>
              <FieldError id={fieldId('name-error')} message={fieldErrors.name} instant={reduceMotion} />
            </div>

            {renderEmailField()}
            {renderPasswordField()}

            <div className="auth-grid-2">
              <div className="auth-field">
                <label className="auth-label" htmlFor={fieldId('continent')}>{t('continent')}</label>
                <div className="auth-control">
                  <Globe size={18} className="auth-icon" />
                  <select
                    id={fieldId('continent')}
                    required
                    className="auth-input"
                    aria-invalid={!!fieldErrors.continent || undefined}
                    aria-describedby={fieldErrors.continent ? fieldId('continent-error') : undefined}
                    value={formData.continent}
                    onChange={(e) => {
                      clearFieldError('continent');
                      clearFieldError('country');
                      handleContinentChange(e);
                    }}
                  >
                    <option value="">{t('authSelectPlaceholder')}</option>
                    {continents.map(c => (
                      <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                  </select>
                  <ChevronDown size={16} className="auth-chevron" />
                </div>
                <FieldError id={fieldId('continent-error')} message={fieldErrors.continent} instant={reduceMotion} />
              </div>

              <div className="auth-field">
                <label className="auth-label" htmlFor={fieldId('country')}>{t('country')}</label>
                <div className="auth-control" data-disabled={!formData.continent || loadingLocations}>
                  <MapPin size={18} className="auth-icon" />
                  <select
                    id={fieldId('country')}
                    required
                    disabled={!formData.continent || loadingLocations}
                    className="auth-input"
                    aria-invalid={!!fieldErrors.country || undefined}
                    aria-describedby={fieldErrors.country ? fieldId('country-error') : undefined}
                    value={formData.country}
                    onChange={(e) => {
                      clearFieldError('country');
                      setFormData({ ...formData, country: e.target.value });
                    }}
                  >
                    <option value="">{t('authSelectPlaceholder')}</option>
                    {countries.map(c => (
                      <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                  </select>
                  {loadingLocations
                    ? <Loader2 size={16} className="auth-chevron animate-spin" />
                    : <ChevronDown size={16} className="auth-chevron" />}
                </div>
                <FieldError id={fieldId('country-error')} message={fieldErrors.country} instant={reduceMotion} />
              </div>
            </div>
          </div>
        </>
      );
    }

    return (
      <>
        <div className="auth-head">
          <h1 className="auth-title">{t('authSignInTitle')}</h1>
          <p className="auth-subtitle">{t('authSignInSubtitle')}</p>
        </div>
        {renderSocial()}
        <div className="auth-fields">
          {renderEmailField()}
          {renderPasswordField()}
        </div>
      </>
    );
  };

  return (
    <div className="auth-page">
      <header className="auth-top">
        <Link to="/" className="auth-brand" aria-label="HIMMIH">
          <img src={himmihIcon} alt="" width={493} height={146} />
          <span>HIMMIH</span>
        </Link>

        <div className="auth-lang">
          <LanguageSymbolMenu />
        </div>
      </header>

      <div className="auth-main">
        <motion.div
          className="auth-hero"
          initial={reduceMotion ? false : { opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.7, ease: EASE_OUT }}
        >
          <img
            className="auth-logo"
            src={mediaSrc(theme === 'light' ? logoLight : logoDark)}
            alt={t('authLogoAlt')}
            width={1058}
            height={437}
            fetchPriority="high"
            draggable={false}
          />
        </motion.div>

        <motion.section
          className="auth-card"
          initial={reduceMotion ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: EASE_OUT, delay: 0.08 }}
        >
          <AnimatePresence mode="wait" initial={false}>
            {sent ? (
              <motion.div
                key="sent"
                className="auth-sent"
                role="status"
                initial={{ opacity: 0, scale: reduceMotion ? 1 : 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reduceMotion ? 0.1 : 0.3, ease: EASE_OUT }}
              >
                <motion.div
                  className="auth-sent-icon"
                  initial={reduceMotion ? false : { scale: 0.6, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 380, damping: 22, delay: 0.12 }}
                >
                  <MailCheck size={28} />
                </motion.div>
                <h1 className="auth-title">{t('checkEmailConfirmationTitle')}</h1>
                <p className="auth-subtitle">{signUpSuccess ? t('checkEmailConfirmation') : t('resetEmailSent')}</p>
                {formData.email && (
                  <p className="auth-sent-to">
                    {t('authSentTo')} <strong>{formData.email}</strong>
                  </p>
                )}
                <button type="button" className="auth-submit" onClick={backToSignIn}>
                  {t('backToLogin')}
                </button>
              </motion.div>
            ) : (
              <motion.div
                key="form"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reduceMotion ? 0.1 : 0.2 }}
              >
                <LayoutGroup id="auth-switch">
                  <div className="auth-switch" role="tablist" aria-label={t('authModeSwitchLabel')} onKeyDown={onTabKeyDown}>
                    {(['signin', 'signup'] as const).map((tab) => {
                      const selected = selectedTab === tab;
                      return (
                        <button
                          key={tab}
                          ref={(el) => { tabRefs.current[tab] = el; }}
                          type="button"
                          role="tab"
                          aria-selected={selected}
                          tabIndex={selected ? 0 : -1}
                          className="auth-switch-tab"
                          onClick={() => goTo(tab)}
                        >
                          {selected && (
                            <motion.span
                              layoutId="auth-switch-pill"
                              className="auth-switch-pill"
                              transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 520, damping: 42 }}
                            />
                          )}
                          <span className="auth-switch-label">
                            {tab === 'signin' ? t('authTabSignIn') : t('authTabSignUp')}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </LayoutGroup>

                <form
                  onSubmit={handleSubmit}
                  noValidate
                  // The check starts at the first touch of the form, invisibly, so the token is
                  // usually ready before the member presses the button.
                  onFocusCapture={() => turnstileRef.current?.prime()}
                  onPointerDownCapture={() => turnstileRef.current?.prime()}
                >
                  {/* Honeypot: off-screen, unfocusable, unlabelled for assistive tech. People never
                      fill it; form-filling scripts do, and the Worker refuses those requests. */}
                  <div className="auth-hp" aria-hidden="true">
                    <label htmlFor={fieldId('website')}>Website</label>
                    <input
                      id={fieldId('website')}
                      type="text"
                      name="website"
                      tabIndex={-1}
                      autoComplete="off"
                      value={honeypot}
                      onChange={(e) => setHoneypot(e.target.value)}
                    />
                  </div>
                  <AutoHeight instant={reduceMotion}>
                    <AnimatePresence mode="popLayout" initial={false} custom={direction}>
                      <motion.div
                        key={mode}
                        custom={direction}
                        variants={panelVariants}
                        initial="enter"
                        animate="center"
                        exit="exit"
                      >
                        {renderPanel()}
                      </motion.div>
                    </AnimatePresence>
                  </AutoHeight>

                  <Reveal show={!!(activeLock || error)} instant={reduceMotion}>
                    <div className="auth-error" role="alert">
                      <CircleAlert size={16} />
                      <span>{activeLock ? authErrorMessage(activeLock.error, t, language, lockRemaining) : error}</span>
                    </div>
                  </Reveal>

                  {/* Always mounted (Cloudflare must be able to show its check at any moment) but
                      folded to nothing unless this visitor is asked to interact. */}
                  {TURNSTILE_ENABLED && (
                    <motion.div
                      className="auth-captcha"
                      initial={false}
                      animate={captchaInteractive ? { height: 'auto', opacity: 1, marginTop: 16 } : { height: 0, opacity: 0, marginTop: 0 }}
                      transition={reduceMotion ? { duration: 0 } : { duration: 0.34, ease: EASE_OUT }}
                      aria-hidden={!captchaInteractive}
                    >
                      <p className="auth-captcha-prompt" aria-live="polite">{captchaInteractive ? t('authCaptchaPrompt') : ''}</p>
                      <TurnstileWidget
                        ref={turnstileRef}
                        action={ACTION_FOR_MODE[mode]}
                        size="flexible"
                        theme={theme}
                        language={language}
                        onInteractiveChange={setCaptchaInteractive}
                      />
                    </motion.div>
                  )}

                  <button
                    type="submit"
                    className="auth-submit"
                    disabled={loading || lockRemaining > 0}
                    aria-busy={loading || undefined}
                  >
                    {activeLock && lockRemaining > 0 && (
                      <span
                        className="auth-submit-progress"
                        aria-hidden="true"
                        style={{ transform: `scaleX(${Math.min(1, lockRemaining / Math.max(1, activeLock.total))})` }}
                      />
                    )}
                    {loading ? (
                      <Loader2 size={20} className="animate-spin" />
                    ) : (
                      <AnimatePresence mode="popLayout" initial={false}>
                        <motion.span
                          key={lockRemaining > 0 ? 'wait' : submitLabel}
                          className="auth-submit-label"
                          initial={{ opacity: 0, y: reduceMotion ? 0 : 14 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: reduceMotion ? 0 : -14 }}
                          transition={{ duration: 0.24, ease: EASE_OUT }}
                        >
                          {lockRemaining > 0 ? t('authWaitButton').replace('{time}', clock(lockRemaining)) : submitLabel}
                        </motion.span>
                      </AnimatePresence>
                    )}
                  </button>
                </form>

                <Reveal show={!isForgotPassword} instant={reduceMotion}>
                  <p className="auth-legal">
                    {t('legalAgreePrefix')}{' '}
                    <Link to="/terms">{t('termsOfServiceLink')}</Link>
                    ,{' '}
                    <Link to="/privacy">{t('privacyPolicyLink')}</Link>{' '}
                    {t('and')}{' '}
                    <Link to="/cookies">{t('cookieUseLink')}</Link>.
                  </p>
                </Reveal>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.section>
      </div>

      <footer className="auth-foot">
        <nav>
          <Link to="/about">{t('about')}</Link>
          <a
            href="#download"
            onClick={(e) => {
              e.preventDefault();
              addToast(t('authAppComingSoon'), 'info');
            }}
          >
            {t('authFooterDownload')}
          </a>
          <a
            href="#help"
            onClick={(e) => {
              e.preventDefault();
              addToast(t('authSupportContact'), 'info');
            }}
          >
            {t('authFooterHelp')}
          </a>
          <Link to="/terms">{t('authFooterTerms')}</Link>
          <Link to="/privacy">{t('authFooterPrivacy')}</Link>
          <Link to="/cookies">{t('authFooterCookies')}</Link>
          <Link to="/accessibility">{t('authFooterAccessibility')}</Link>
        </nav>
        <span>© {new Date().getFullYear()} HIMMIH, Inc.</span>
      </footer>
      {cropper}
    </div>
  );
}
