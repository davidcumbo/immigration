import React, { useEffect, useState } from 'react';
import { ShieldCheck, Loader2, LogOut, HelpCircle, Mail, Check } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';

/** "4h 12m" / "12m" — turns the server's retry_after_seconds into something a person can read. */
function formatWait(seconds: number): string {
  const total = Math.max(0, Math.ceil(seconds / 60));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/**
 * Login-time second-factor challenge. Rendered by App.tsx only when the current session is AAL1
 * but the user has a verified TOTP factor (i.e. they enabled 2FA in Settings). Verifying elevates
 * the session to AAL2 and dismisses the gate.
 *
 * Deliberately bounded and escapable: users without MFA never see this, and there is always a
 * sign-out button so a person who lost their authenticator is never trapped in the app.
 */
export function MfaChallengeGate({ onVerified }: { onVerified: () => void }) {
  const { t } = useLanguage();
  const [factorId, setFactorId] = useState<string | null>(null);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(true);

  // Self-service recovery for a lost authenticator: a single-use link is emailed to the account's
  // own address. Collapsed by default so it never competes with the normal code entry.
  const [helpOpen, setHelpOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);

  const requestRecovery = async () => {
    if (sending) return;
    setSending(true);
    setRecoveryNotice(null);
    try {
      const { data, error: rpcError } = await supabase.rpc('request_mfa_reset');
      const result = data as any;
      if (rpcError || !result) {
        setRecoveryNotice(t('mfaRecoveryError'));
      } else if (result.sent) {
        setSentTo(result.email_masked ?? null);
      } else if (result.reason === 'cooldown' || result.reason === 'daily_limit') {
        const wait = formatWait(Number(result.retry_after_seconds) || 0);
        setRecoveryNotice(
          `${result.reason === 'cooldown' ? t('mfaRecoveryCooldown') : t('mfaRecoveryLimit')} (${wait})`,
        );
      } else if (result.reason === 'no_factor') {
        setRecoveryNotice(t('mfaRecoveryNoFactor'));
      } else {
        setRecoveryNotice(t('mfaRecoveryError'));
      }
    } catch {
      setRecoveryNotice(t('mfaRecoveryError'));
    } finally {
      setSending(false);
    }
  };

  // Look up the verified factor and open a challenge for it.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await supabase.auth.mfa.listFactors();
        const verified = (data?.totp ?? []).find((f: any) => f.status === 'verified');
        if (!verified) {
          // Nothing to challenge — let the app through rather than trapping the user.
          if (!cancelled) onVerified();
          return;
        }
        const challenge = await supabase.auth.mfa.challenge({ factorId: verified.id });
        if (cancelled) return;
        if (challenge.error || !challenge.data) {
          setError(t('mfaChallengeError') || 'Não foi possível iniciar a verificação.');
        } else {
          setFactorId(verified.id);
          setChallengeId(challenge.data.id);
        }
      } catch {
        if (!cancelled) setError(t('mfaChallengeError') || 'Não foi possível iniciar a verificação.');
      } finally {
        if (!cancelled) setPreparing(false);
      }
    })();
    return () => { cancelled = true; };
  }, [onVerified, t]);

  const submit = async () => {
    if (!factorId || !challengeId || code.length < 6 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId,
        challengeId,
        code: code.trim(),
      });
      if (verifyError) {
        // A used/expired challenge can't be retried — open a fresh one for the next attempt.
        const next = await supabase.auth.mfa.challenge({ factorId });
        if (next.data) setChallengeId(next.data.id);
        setCode('');
        setError(t('mfaInvalidCode') || 'Código inválido. Verifique a app e tente de novo.');
        return;
      }
      onVerified();
    } catch {
      setError(t('mfaInvalidCode') || 'Código inválido. Verifique a app e tente de novo.');
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    await supabase.auth.signOut().catch(() => {});
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center px-4">
      <div className="w-full max-w-sm bg-surface border border-border rounded-lg p-8">
        <div className="w-12 h-12 rounded-md bg-accent/10 border border-accent/20 flex items-center justify-center mx-auto">
          <ShieldCheck size={24} className="text-accent" />
        </div>
        <h1 className="text-base font-semibold text-foreground text-center mt-4">
          {t('mfaVerifyTitle') || 'Verificação em dois passos'}
        </h1>
        <p className="text-sm text-muted-foreground text-center mt-1 leading-relaxed">
          {t('mfaVerifyDesc') || 'Introduza o código de 6 dígitos da sua app de autenticação.'}
        </p>

        {preparing ? (
          <div className="flex items-center justify-center gap-2 mt-8 text-muted-foreground">
            <Loader2 size={16} className="animate-spin" />
            <span className="text-sm">{t('loading') || 'A carregar…'}</span>
          </div>
        ) : (
          <div className="mt-6 space-y-4">
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              onKeyDown={(e) => e.key === 'Enter' && submit()}
              placeholder="000000"
              className={cn(
                'w-full bg-surface-2 border border-border focus:border-accent focus:outline-none',
                'rounded-md text-center text-xl font-semibold tracking-[0.5em] px-3 py-3 text-foreground transition-all',
              )}
              autoFocus
            />

            {error && <p role="alert" className="text-xs text-error text-center">{error}</p>}

            <button
              type="button"
              onClick={submit}
              disabled={busy || code.length < 6 || !challengeId}
              className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-cta text-cta-foreground rounded-md text-sm font-medium transition-all hover:opacity-90 disabled:opacity-50"
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
              {t('mfaVerify') || 'Verificar'}
            </button>
          </div>
        )}

        {/* Help / lost-authenticator recovery. Always available, per the account-recovery
            requirement — a person who lost their phone must never be stranded here. */}
        <div className="mt-6 pt-5 border-t border-border">
          {!helpOpen && !sentTo && (
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="w-full flex items-center justify-center gap-2 text-sm font-medium text-accent hover:opacity-80 transition-all"
            >
              <HelpCircle size={14} />
              {t('mfaLostAccess')}
            </button>
          )}

          {helpOpen && !sentTo && (
            <div className="text-left">
              <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <HelpCircle size={14} className="text-accent" />
                {t('mfaRecoveryHowTitle')}
              </h2>
              <ol className="mt-3 space-y-2">
                {[t('mfaRecoveryStep1'), t('mfaRecoveryStep2'), t('mfaRecoveryStep3'), t('mfaRecoveryStep4')].map(
                  (step, i) => (
                    <li key={step} className="flex gap-2.5 text-xs text-muted-foreground leading-relaxed">
                      <span className="shrink-0 w-4 h-4 rounded-full bg-accent/10 border border-accent/20 text-accent text-[10px] font-semibold flex items-center justify-center mt-0.5">
                        {i + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ),
                )}
              </ol>

              {recoveryNotice && (
                <p role="alert" className="text-xs text-error mt-3 leading-relaxed">{recoveryNotice}</p>
              )}

              <button
                type="button"
                onClick={requestRecovery}
                disabled={sending}
                className="w-full flex items-center justify-center gap-2 mt-4 px-4 py-2.5 bg-accent/10 hover:bg-accent/20 text-accent rounded-md text-sm font-medium transition-all border border-accent/20 disabled:opacity-50"
              >
                {sending ? <Loader2 size={14} className="animate-spin" /> : <Mail size={14} />}
                {t('mfaSendRecovery')}
              </button>
            </div>
          )}

          {sentTo && (
            <div className="text-left">
              <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Check size={14} className="text-accent" />
                {t('mfaRecoverySentTitle')}
              </h2>
              <p className="text-xs text-muted-foreground mt-2 leading-relaxed">{t('mfaRecoverySentDesc')}</p>
              <p className="text-sm font-semibold text-foreground mt-1 break-all">{sentTo}</p>
              <p className="text-xs text-muted-foreground mt-3 leading-relaxed">{t('mfaRecoveryExpiry')}</p>
              <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{t('mfaRecoveryCheckSpam')}</p>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={signOut}
          className="w-full flex items-center justify-center gap-2 mt-4 px-4 py-2.5 text-muted-foreground hover:text-foreground text-sm font-medium transition-all"
        >
          <LogOut size={14} />
          {t('signOut') || 'Terminar sessão'}
        </button>
      </div>
    </div>
  );
}
