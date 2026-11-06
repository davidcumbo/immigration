import React, { useId, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { AuthError } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { PASSWORD_MAX_BYTES, PASSWORD_MIN_LENGTH } from '../../lib/authGateway';
import { UiCard, UiRow } from '../ui/Surface';
import './settings.css';

/**
 * Settings › Segurança: the password, and the other devices.
 *
 * A new password goes straight to Supabase Auth, with the CURRENT one when the account has a
 * password (the owner, 2026-11-06: "deve primeiro meter a palavra-passe atual"): Auth checks it
 * (security_update_password_require_current_password) and answers current_password_required or
 * current_password_invalid. An account that signed in with Google or Apple only sets its first
 * password without one, and a recovery link from the e-mail needs none — Auth's own rules. The
 * gateway's captcha is for sign-in, not for this. When the project asks for a second proof
 * ("secure password change"), Auth answers reauthentication_needed: a code is sent to the account
 * e-mail and asked for here, then the same request is made with it. The field rules are the
 * gateway's (src/lib/authGateway.ts), run before sending as a courtesy; Auth repeats them.
 *
 * "Sign out of other devices" ends every other session and keeps this one (scope 'others'): the
 * way to answer a phone that was lost, or a shared computer.
 */

type Problem = 'current' | 'short' | 'long' | 'mismatch' | 'same_as_email' | null;

function courtesyCheck(password: string, confirm: string, email: string | undefined, current: string | null): Problem {
  if (current !== null && current.length === 0) return 'current';
  if ([...password].length < PASSWORD_MIN_LENGTH) return 'short';
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) return 'long';
  if (password !== confirm) return 'mismatch';
  if (email && password.trim().toLowerCase() === email.trim().toLowerCase()) return 'same_as_email';
  return null;
}

const PROBLEM_KEYS: Record<NonNullable<Problem>, string> = {
  current: 'passwordCurrentRequired',
  short: 'authErrPasswordShort',
  long: 'authErrPasswordLong',
  mismatch: 'passwordsDontMatch',
  same_as_email: 'authErrPasswordSameAsEmail',
};

/** The sentence for what Auth refused; the code is the contract, the message is not. */
function refusalKey(error: AuthError): string {
  const code = (error as { code?: string }).code;
  if (code === 'weak_password') {
    const reasons = (error as { reasons?: unknown }).reasons;
    return Array.isArray(reasons) && reasons.includes('pwned') ? 'authErrPasswordPwned' : 'authErrWeakPassword';
  }
  if (code === 'same_password') return 'passwordSameAsCurrent';
  if (code === 'current_password_required') return 'passwordCurrentRequired';
  if (code === 'current_password_invalid') return 'passwordCurrentWrong';
  if (code === 'reauthentication_not_valid') return 'passwordCodeInvalid';
  if (code === 'over_request_rate_limit') return 'passwordTooManyAttempts';
  return 'passwordChangeFailed';
}

export function PasswordSettings() {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const { user } = useAuth();
  // An account that signed up with Google or Apple only has no password yet: it may set one.
  const hasPassword = user?.identities?.some((identity) => identity.provider === 'email') ?? true;
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [codeAsked, setCodeAsked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyOthers, setBusyOthers] = useState(false);
  const currentId = useId();
  const passwordId = useId();
  const confirmId = useId();
  const codeId = useId();

  const reset = () => {
    setCurrent('');
    setPassword('');
    setConfirm('');
    setCode('');
    setCodeAsked(false);
    setError(null);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const problem = courtesyCheck(password, confirm, user?.email, hasPassword ? current : null);
    if (problem) {
      setError(t(PROBLEM_KEYS[problem]));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const proof = hasPassword ? { current_password: current } : {};
      const { error: refused } = await supabase.auth.updateUser(codeAsked && code ? { password, nonce: code.trim(), ...proof } : { password, ...proof });
      if (refused) {
        const refusedCode = (refused as { code?: string }).code;
        if (refusedCode === 'reauthentication_needed' || refusedCode === 'reauth_nonce_missing') {
          // A second proof is asked for: Auth sends a code to the account e-mail.
          const { error: notSent } = await supabase.auth.reauthenticate();
          if (notSent) setError(t('passwordChangeFailed'));
          else setCodeAsked(true);
          return;
        }
        setError(t(refusalKey(refused)));
        return;
      }
      addToast(t('passwordUpdatedSuccess'), 'success');
      reset();
      setOpen(false);
    } catch {
      setError(t('passwordChangeFailed'));
    } finally {
      setBusy(false);
    }
  };

  const signOutOthers = async () => {
    if (busyOthers) return;
    setBusyOthers(true);
    try {
      const { error: refused } = await supabase.auth.signOut({ scope: 'others' });
      addToast(refused ? t('signOutOtherDevicesFailed') : t('signOutOtherDevicesDone'), refused ? 'error' : 'success');
    } catch {
      addToast(t('signOutOtherDevicesFailed'), 'error');
    } finally {
      setBusyOthers(false);
    }
  };

  return (
    <UiCard>
      <UiRow title={t(hasPassword ? 'changePassword' : 'setPassword')} desc={t(hasPassword ? 'changePasswordDesc' : 'setPasswordDesc')}>
        <button
          type="button"
          className="ui-chip"
          aria-expanded={open}
          onClick={() => {
            if (open) reset();
            setOpen(!open);
          }}
        >
          {open ? t('cancel') : t(hasPassword ? 'passwordChangeAction' : 'passwordSetAction')}
        </button>
      </UiRow>
      {open && (
        <form className="settings-form" onSubmit={(event) => void submit(event)} noValidate>
          {hasPassword && (
            <>
              <label className="settings-form-label" htmlFor={currentId}>{t('currentPassword')}</label>
              <input
                id={currentId}
                className="settings-form-input"
                type="password"
                autoComplete="current-password"
                value={current}
                onChange={(event) => setCurrent(event.target.value)}
                disabled={busy}
                autoFocus
              />
            </>
          )}
          <label className="settings-form-label" htmlFor={passwordId}>{t('newPassword')}</label>
          <input
            id={passwordId}
            className="settings-form-input"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={busy}
            autoFocus={!hasPassword}
          />
          <label className="settings-form-label" htmlFor={confirmId}>{t('confirmNewPassword')}</label>
          <input
            id={confirmId}
            className="settings-form-input"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            disabled={busy}
          />
          {codeAsked && (
            <>
              <p className="settings-note" style={{ margin: 0 }}>{t('passwordCodeSent')}</p>
              <label className="settings-form-label" htmlFor={codeId}>{t('passwordCodeLabel')}</label>
              <input
                id={codeId}
                className="settings-form-input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\s/g, ''))}
                disabled={busy}
              />
            </>
          )}
          {error && <p className="settings-form-error text-error" role="alert">{error}</p>}
          <div className="settings-form-actions">
            <button type="submit" className="ui-chip ui-chip--on" disabled={busy || (hasPassword && !current) || !password || !confirm || (codeAsked && !code)}>
              {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}
              {t('updatePassword')}
            </button>
          </div>
        </form>
      )}
      <UiRow title={t('signOutOtherDevices')} desc={t('signOutOtherDevicesDesc')}>
        <button type="button" className="ui-chip" disabled={busyOthers} onClick={() => void signOutOthers()}>
          {t('signOutOtherDevicesAction')}
        </button>
      </UiRow>
    </UiCard>
  );
}
