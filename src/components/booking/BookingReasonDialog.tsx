import React, { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import { Modal } from '../ui/Modal';
import {
  REASON_MAX_LENGTH, REASON_RULES, reasonTooShort, trimmedReason, type ReasonKind,
} from './bookingCardModel';

/**
 * The dialog that asks for the reason behind a decline or a cancellation. The reason reaches the other
 * party, so the dialog names them; a specialist's cancellation cannot go without one. The server checks
 * the same rules again, so the dialog only spares a round trip and never decides anything itself.
 */
export function BookingReasonDialog({ kind, pending, error, onConfirm, onClose }: {
  kind: ReasonKind;
  pending: boolean;
  /** The server's refusal, already translated; null while there is none. */
  error: string | null;
  onConfirm: (reason: string | null) => void;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const rule = REASON_RULES[kind];
  const [text, setText] = useState('');
  const [missing, setMissing] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);

  // The field takes the focus, not the heading: the dialog is there to be written in. This effect runs
  // before Modal's, and Modal leaves the focus alone once it is inside the dialog.
  useEffect(() => {
    field.current?.focus();
  }, []);

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const reason = trimmedReason(text);
    if (reasonTooShort(reason, rule.required)) {
      setMissing(true);
      return;
    }
    onConfirm(reason);
  };

  return (
    <Modal title={t(rule.titleKey)} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm font-semibold text-foreground">{t(rule.consequenceKey)}</p>
        <label className="ui-field">
          <span className="ui-field-label">
            {t('bookingReasonLabel')} · {t(rule.required ? 'bookingReasonRequired' : 'bookingReasonOptional')}
          </span>
          <textarea
            ref={field}
            value={text}
            maxLength={REASON_MAX_LENGTH}
            rows={4}
            aria-required={rule.required}
            aria-invalid={missing || undefined}
            onChange={(event) => {
              setText(event.target.value);
              setMissing(false);
            }}
          />
        </label>
        <p className="text-xs font-semibold text-muted-foreground">{t(rule.shownToKey)}</p>
        <p className="text-xs font-semibold text-muted-foreground tabular-nums" aria-live="polite">
          {text.length}/{REASON_MAX_LENGTH}
        </p>
        {missing && (
          <p role="alert" className="text-sm font-semibold text-error">{t('bookingReasonTooShort')}</p>
        )}
        {error && <p role="alert" className="text-sm font-semibold text-error">{error}</p>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" className="ui-pill" onClick={onClose} disabled={pending}>
            {t('back')}
          </button>
          <button type="submit" className="ui-pill ui-pill--primary" disabled={pending}>
            {pending ? t('bookingSending') : t(rule.confirmKey)}
          </button>
        </div>
      </form>
    </Modal>
  );
}
