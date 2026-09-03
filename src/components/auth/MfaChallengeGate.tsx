import React, { useEffect, useState } from 'react';
import { ShieldCheck, Loader2, LogOut } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';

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

            {error && <p className="text-xs text-danger text-center">{error}</p>}

            <button
              type="button"
              onClick={submit}
              disabled={busy || code.length < 6 || !challengeId}
              className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-accent text-accent-foreground rounded-md text-sm font-medium transition-all hover:opacity-90 disabled:opacity-50"
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
              {t('mfaVerify') || 'Verificar'}
            </button>
          </div>
        )}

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
