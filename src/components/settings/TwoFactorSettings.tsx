import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, ShieldOff, Loader2, KeyRound, Copy, Check, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useToast } from '../../lib/ToastContext';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';

/**
 * Two-factor authentication (TOTP) enrollment + management, shown in Settings > Account.
 *
 * The Supabase project already has TOTP MFA enabled server-side; this is the missing user-facing
 * half. Enrolling here only sets up the SECOND factor — it is the login challenge gate
 * (App.tsx / MfaChallengeGate) that actually enforces it on subsequent sign-ins. The two ship
 * together so MFA is real protection, not just a stored secret.
 */

interface TotpFactor {
  id: string;
  status: 'verified' | 'unverified';
  factor_type: string;
}

type EnrollState = { factorId: string; qrSvg: string; secret: string } | null;

// This renders as Settings > Account's ONLY card for this section — Settings wraps it
// with just a section label, no card of its own, so this must never be nested inside one.
const CARD = 'ui-card ui-card--padded';
const CODE_INPUT =
  'w-full bg-surface border border-border focus:border-accent focus:outline-none rounded-md ' +
  'text-center text-lg font-semibold tracking-[0.4em] px-3.5 py-2.5 text-foreground transition-all';

export function TwoFactorSettings() {
  const { t } = useLanguage();
  const { addToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [verifiedFactor, setVerifiedFactor] = useState<TotpFactor | null>(null);
  const [enroll, setEnroll] = useState<EnrollState>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const refresh = useCallback(async () => {
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error) {
      setVerifiedFactor(null);
    } else {
      const totp = (data?.totp ?? []) as TotpFactor[];
      setVerifiedFactor(totp.find((f) => f.status === 'verified') ?? null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Remove any half-finished (unverified) TOTP factors so a fresh enroll never collides with a
  // leftover from an abandoned attempt.
  const clearUnverified = useCallback(async () => {
    const { data } = await supabase.auth.mfa.listFactors();
    const stale = ((data?.totp ?? []) as TotpFactor[]).filter((f) => f.status === 'unverified');
    for (const f of stale) {
      await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
  }, []);

  const startEnroll = async () => {
    setBusy(true);
    try {
      await clearUnverified();
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp' });
      if (error || !data) throw error ?? new Error('enroll failed');
      setEnroll({ factorId: data.id, qrSvg: data.totp.qr_code, secret: data.totp.secret });
      setCode('');
    } catch (err: any) {
      addToast(t('mfaEnrollError') || 'Não foi possível iniciar a ativação. Tente novamente.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const cancelEnroll = async () => {
    if (enroll) await supabase.auth.mfa.unenroll({ factorId: enroll.factorId }).catch(() => {});
    setEnroll(null);
    setCode('');
  };

  const verifyEnroll = async () => {
    if (!enroll || code.length < 6 || busy) return;
    setBusy(true);
    try {
      const challenge = await supabase.auth.mfa.challenge({ factorId: enroll.factorId });
      if (challenge.error || !challenge.data) throw challenge.error ?? new Error('challenge failed');
      const verify = await supabase.auth.mfa.verify({
        factorId: enroll.factorId,
        challengeId: challenge.data.id,
        code: code.trim(),
      });
      if (verify.error) throw verify.error;
      setEnroll(null);
      setCode('');
      await refresh();
      addToast(t('mfaEnabledToast') || 'Autenticação de dois fatores ativada.', 'success');
    } catch (err: any) {
      addToast(t('mfaInvalidCode') || 'Código inválido. Verifique a app e tente de novo.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    if (!verifiedFactor || busy) return;
    if (!confirm(t('mfaDisableConfirm') || 'Desativar a autenticação de dois fatores desta conta?')) return;
    setBusy(true);
    try {
      const { error } = await supabase.auth.mfa.unenroll({ factorId: verifiedFactor.id });
      if (error) throw error;
      await refresh();
      addToast(t('mfaDisabledToast') || 'Autenticação de dois fatores desativada.', 'info');
    } catch (err: any) {
      addToast(t('mfaDisableError') || 'Não foi possível desativar. Tente novamente.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const copySecret = async () => {
    if (!enroll) return;
    try {
      await navigator.clipboard.writeText(enroll.secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable — the secret is shown on screen anyway */
    }
  };

  if (loading) {
    return (
      <div className={cn(CARD, 'flex items-center gap-3')}>
        <Loader2 size={16} className="animate-spin text-muted-foreground" />
        <span className="text-sm text-muted-foreground">{t('loading') || 'A carregar…'}</span>
      </div>
    );
  }

  // --- Enrolled + verified: show the enabled state and a disable control ---------------------
  if (verifiedFactor && !enroll) {
    return (
      <div className={CARD}>
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-md bg-accent/10 border border-accent/20 flex items-center justify-center shrink-0">
              <ShieldCheck size={18} className="text-accent" />
            </div>
            <div className="min-w-0">
              <h4 className="font-medium text-sm text-foreground">
                {t('mfaTitle') || 'Autenticação de dois fatores'}
              </h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t('mfaEnabledDesc') || 'Ativa — vão pedir-lhe um código ao iniciar sessão.'}
              </p>
            </div>
          </div>
          <span className="text-xs font-medium text-accent bg-accent/10 px-2 py-1 rounded-md border border-accent/20 shrink-0">
            {t('active') || 'Ativo'}
          </span>
        </div>
        <button
          type="button"
          onClick={disable}
          disabled={busy}
          className="mt-5 flex items-center gap-2 px-4 py-2.5 bg-danger/10 hover:bg-danger/20 text-danger rounded-md text-sm font-medium transition-all border border-danger/20 disabled:opacity-50"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <ShieldOff size={14} />}
          {t('mfaDisable') || 'Desativar'}
        </button>
      </div>
    );
  }

  // --- Mid-enrollment: QR + secret + code verification --------------------------------------
  if (enroll) {
    return (
      <div className={CARD}>
        <h4 className="font-medium text-sm text-foreground flex items-center gap-2">
          <KeyRound size={16} className="text-accent" />
          {t('mfaSetupTitle') || 'Configurar autenticação de dois fatores'}
        </h4>
        <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
          {t('mfaSetupStep1') ||
            'Leia o código QR com a sua app de autenticação (Google Authenticator, Authy, etc.) e introduza o código de 6 dígitos.'}
        </p>

        <div className="mt-5 flex flex-col sm:flex-row gap-6">
          <div className="shrink-0 mx-auto sm:mx-0">
            {/* QR must sit on white to scan reliably in either theme. Rendered as an <img>
                data-URI (not dangerouslySetInnerHTML) so the SVG cannot execute script. */}
            <div className="w-40 h-40 bg-white rounded-md p-2 border border-border">
              <img
                src={
                  enroll.qrSvg.startsWith('data:')
                    ? enroll.qrSvg
                    : `data:image/svg+xml;utf8,${encodeURIComponent(enroll.qrSvg)}`
                }
                alt={t('mfaQrAlt') || 'Código QR de autenticação'}
                className="w-full h-full"
              />
            </div>
          </div>

          <div className="flex-1 min-w-0 space-y-4">
            <div>
              <label className="text-xs font-semibold text-muted-foreground">
                {t('mfaManualKey') || 'Ou introduza a chave manualmente'}
              </label>
              <button
                type="button"
                onClick={copySecret}
                className="mt-1.5 w-full flex items-center justify-between gap-2 bg-surface border border-border rounded-md px-3 py-2 text-xs font-mono text-foreground hover:border-accent/40 transition-all"
              >
                <span className="truncate">{enroll.secret}</span>
                {copied ? <Check size={14} className="text-accent shrink-0" /> : <Copy size={14} className="text-muted-foreground shrink-0" />}
              </button>
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground">
                {t('mfaEnterCode') || 'Código de 6 dígitos'}
              </label>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                onKeyDown={(e) => e.key === 'Enter' && verifyEnroll()}
                placeholder="000000"
                className={cn(CODE_INPUT, 'mt-1.5')}
                autoFocus
              />
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={verifyEnroll}
                disabled={busy || code.length < 6}
                className="flex items-center gap-2 px-5 py-2.5 bg-cta text-cta-foreground rounded-md text-sm font-medium transition-all hover:opacity-90 disabled:opacity-50"
              >
                {busy ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
                {t('mfaActivate') || 'Ativar'}
              </button>
              <button
                type="button"
                onClick={cancelEnroll}
                disabled={busy}
                className="flex items-center gap-2 px-4 py-2.5 text-muted-foreground hover:text-foreground rounded-md text-sm font-medium transition-all disabled:opacity-50"
              >
                <X size={14} />
                {t('cancel') || 'Cancelar'}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --- Not enrolled: the entry point --------------------------------------------------------
  return (
    <div className={CARD}>
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-md bg-surface border border-border flex items-center justify-center shrink-0">
            <ShieldOff size={18} className="text-muted-foreground" />
          </div>
          <div className="min-w-0">
            <h4 className="font-medium text-sm text-foreground">
              {t('mfaTitle') || 'Autenticação de dois fatores'}
            </h4>
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
              {t('mfaDisabledDesc') ||
                'Adicione uma camada extra de segurança com uma app de autenticação.'}
            </p>
          </div>
        </div>
      </div>
      <button
        type="button"
        onClick={startEnroll}
        disabled={busy}
        className="mt-5 flex items-center gap-2 px-5 py-2.5 bg-accent/10 hover:bg-accent/20 text-accent rounded-md text-sm font-medium transition-all border border-accent/20 disabled:opacity-50"
      >
        {busy ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
        {t('mfaEnable') || 'Ativar'}
      </button>
    </div>
  );
}
