import React, { useEffect, useState } from 'react';
import { AlertCircle, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import * as fin from '../../lib/financeClient';

/**
 * "Type the security code to confirm": the one panel for every sensitive staff action (prices, bank
 * accounts, the financial reset, real payment notices, the post-approval kill switch). The code is
 * judged by the database — five wrong tries lock the action for 15 minutes — and is created and
 * rotated here. It used to be written twice, in the Financeiro and in the post approvals.
 */
export function SecurityCodeGate({ securityKey, onConfirm, confirmLabel, busy, prompt }: {
  securityKey: string;
  /** Runs the action with the typed code; a refusal's `reason` is shown as the sentence for it. */
  onConfirm: (code: string) => Promise<{ ok: boolean; reason?: string }>;
  confirmLabel: string;
  busy: boolean;
  /** A line above the field, for actions whose consequence needs saying. */
  prompt?: string;
}) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [hasCode, setHasCode] = useState<boolean | null>(null);
  const [code, setCode] = useState('');
  const [newCode, setNewCode] = useState('');
  const [currentCode, setCurrentCode] = useState('');
  const [savingCode, setSavingCode] = useState(false);

  useEffect(() => {
    fin.hasSecurityCode(securityKey).then(setHasCode).catch(() => setHasCode(null));
  }, [securityKey]);

  const errorMessage = (reason?: string) => {
    const messages: Record<string, string> = {
      locked: t('adminCodeLocked') || 'Demasiadas tentativas falhadas. Tente de novo em 15 minutos.',
      no_code: t('adminNoCodeSet') || 'Defina primeiro um código de segurança.',
      invalid_code: t('adminInvalidCode') || 'Código de segurança inválido.',
    };
    return messages[reason || ''] || t('adminModerationError') || 'Não foi possível concluir a operação.';
  };

  const handleConfirm = async () => {
    const result = await onConfirm(code);
    if (!result.ok) {
      addToast(errorMessage(result.reason), 'error');
      return;
    }
    setCode('');
  };

  const saveCode = async () => {
    setSavingCode(true);
    try {
      const result = await fin.setSecurityCode(securityKey, newCode, currentCode || undefined);
      if (!result.ok) {
        const messages: Record<string, string> = {
          too_short: t('adminCodeTooShort') || 'O código deve ter pelo menos 8 caracteres.',
          locked: t('adminCodeLocked') || 'Demasiadas tentativas falhadas. Tente de novo em 15 minutos.',
          invalid_current_code: t('adminInvalidCurrentCode') || 'O código atual está incorreto.',
        };
        addToast(messages[result.reason || ''] || t('adminModerationError') || 'Não foi possível guardar.', 'error');
        return;
      }
      setHasCode(true);
      setNewCode('');
      setCurrentCode('');
      addToast(t('adminCodeSaved') || 'Código de segurança guardado.', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Erro ao guardar o código.', 'error');
    } finally {
      setSavingCode(false);
    }
  };

  const newCodePlaceholder = t('adminNewCodePlaceholder') || 'Novo código (mín. 8 caracteres)';

  if (hasCode === false) {
    return (
      <div className="fin-gate">
        <p className="fin-gate-note">
          <AlertCircle size={14} aria-hidden="true" />
          <span>{t('adminNoCodeSet') || 'Ainda não existe código de segurança para esta ação. Defina um primeiro.'}</span>
        </p>
        <div className="fin-gate-row">
          <input
            type="password" className="dash-input" value={newCode} onChange={(e) => setNewCode(e.target.value)}
            placeholder={newCodePlaceholder} aria-label={newCodePlaceholder} autoComplete="new-password"
          />
          <button
            type="button" onClick={saveCode} disabled={savingCode || newCode.trim().length < 8}
            className="dash-btn dash-btn--ink"
          >
            {savingCode ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <KeyRound size={14} aria-hidden="true" />}
            {t('adminSaveCode') || 'Guardar código'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fin-gate">
      {prompt && <p className="fin-gate-note">{prompt}</p>}
      <div className="fin-gate-row">
        <input
          type="password" className="dash-input" value={code} onChange={(e) => setCode(e.target.value)}
          placeholder={t('adminSecurityCode') || 'Código de segurança'} aria-label={t('adminSecurityCode') || 'Código de segurança'} autoComplete="off"
        />
        <button
          type="button" onClick={handleConfirm} disabled={busy || !code}
          className="dash-btn dash-btn--ink"
        >
          {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <ShieldCheck size={14} aria-hidden="true" />}
          {confirmLabel}
        </button>
      </div>
      <details>
        <summary>{t('adminRotateCode') || 'Alterar o código de segurança'}</summary>
        <div className="fin-gate-row">
          <input
            type="password" className="dash-input" value={currentCode} onChange={(e) => setCurrentCode(e.target.value)}
            placeholder={t('adminCurrentCode') || 'Código atual'} aria-label={t('adminCurrentCode') || 'Código atual'} autoComplete="off"
          />
          <input
            type="password" className="dash-input" value={newCode} onChange={(e) => setNewCode(e.target.value)}
            placeholder={newCodePlaceholder} aria-label={newCodePlaceholder} autoComplete="new-password"
          />
          <button
            type="button" onClick={saveCode} disabled={savingCode || newCode.trim().length < 8}
            className="dash-btn"
          >
            {t('adminSaveCode') || 'Guardar'}
          </button>
        </div>
      </details>
    </div>
  );
}
