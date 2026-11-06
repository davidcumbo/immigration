import { useCallback, useEffect, useState } from 'react';
import { Copy, Check } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useToast } from '../../lib/ToastContext';
import { useLanguage } from '../../lib/LanguageContext';
import { qrImageSrc } from '../../lib/mfaQr';
import { Skeleton } from '../ui/Skeleton';
import { UiRow } from '../ui/Surface';
import '../ui/listRows.css';
import '../../pages/screenLists.css';

import { mediaSrc } from '../../lib/platform';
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
      <div className="ui-card" aria-busy="true">
        <div className="ui-row">
          <div className="min-w-0 space-y-2">
            <Skeleton className="h-4 w-48 max-w-full" />
            <Skeleton className="h-3 w-64 max-w-full" />
          </div>
        </div>
      </div>
    );
  }

  // --- Enrolled + verified: show the enabled state and a disable control ---------------------
  if (verifiedFactor && !enroll) {
    return (
      <div className="ui-card">
        <UiRow title={t('mfaTitle') || 'Autenticação de dois fatores'} desc={t('mfaEnabledDesc') || 'Ativa — vão pedir-lhe um código ao iniciar sessão.'}>
          <span className="ui-chip ui-chip--on">{t('active') || 'Ativo'}</span>
        </UiRow>
        <div className="ui-row ui-row--actions">
          <button type="button" onClick={disable} disabled={busy} className="ui-pill disabled:opacity-60">
            {t('mfaDisable') || 'Desativar'}
          </button>
        </div>
      </div>
    );
  }

  // --- Mid-enrollment: QR + secret + code verification --------------------------------------
  if (enroll) {
    return (
      <>
        <h2 className="ui-list-heading">{t('mfaSetupTitle') || 'Configurar autenticação de dois fatores'}</h2>
        <p className="ui-card-hint">
          {t('mfaSetupStep1') ||
            'Leia o código QR com a sua app de autenticação (Google Authenticator, Authy, etc.) e introduza o código de 6 dígitos.'}
        </p>

        <div className="ui-card">
          <div className="flex justify-center p-4">
            {/* QR must sit on white to scan reliably in either theme. Rendered as an <img>
                data-URI (not dangerouslySetInnerHTML) so the SVG cannot execute script. */}
            <div className="size-40 rounded-[var(--ui-radius)] bg-white p-2">
              <img
                src={mediaSrc(qrImageSrc(enroll.qrSvg))}
                alt={t('mfaQrAlt') || 'Código QR de autenticação'}
                className="w-full h-full"
              />
            </div>
          </div>
        </div>

        <p className="ui-card-hint">{t('mfaManualKey') || 'Ou introduza a chave manualmente'}</p>
        <div className="ui-card">
          <button type="button" onClick={copySecret} className="ui-list-row">
            <span className="ui-list-main ui-list-title truncate font-mono">{enroll.secret}</span>
            {copied ? <Check className="ui-list-icon ui-list-icon--accent" aria-hidden /> : <Copy className="ui-list-icon" aria-hidden />}
          </button>
        </div>

        <div className="ui-card">
          <label className="ui-field">
            <span className="ui-field-label">{t('mfaEnterCode') || 'Código de 6 dígitos'}</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/D/g, '').slice(0, 6))}
              onKeyDown={(e) => e.key === 'Enter' && verifyEnroll()}
              placeholder="000000"
              className="text-center tracking-[0.4em]"
              autoFocus
            />
          </label>
          <div className="ui-row ui-row--actions">
            <button type="button" onClick={verifyEnroll} disabled={busy || code.length < 6} className="ui-pill ui-pill--primary disabled:opacity-60">
              {t('mfaActivate') || 'Ativar'}
            </button>
            <button type="button" onClick={cancelEnroll} disabled={busy} className="ui-pill disabled:opacity-60">
              {t('cancel') || 'Cancelar'}
            </button>
          </div>
        </div>
      </>
    );
  }

  // --- Not enrolled: the entry point --------------------------------------------------------
  return (
    <div className="ui-card">
      <UiRow title={t('mfaTitle') || 'Autenticação de dois fatores'} desc={t('mfaDisabledDesc') || 'Adicione uma camada extra de segurança com uma app de autenticação.'}>
        <span />
      </UiRow>
      <div className="ui-row ui-row--actions">
        <button type="button" onClick={startEnroll} disabled={busy} className="ui-pill ui-pill--primary disabled:opacity-60">
          {t('mfaEnable') || 'Ativar'}
        </button>
      </div>
    </div>
  );
}
