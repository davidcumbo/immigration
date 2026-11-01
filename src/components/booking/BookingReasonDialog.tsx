import React, { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import { Modal } from '../ui/Modal';
import {
  REASON_MAX_LENGTH, REASON_RULES, reasonTooShort, trimmedReason, type ReasonKind,
} from './bookingCardModel';

/** The classes of each look: the platform's own, and the dashboard kit's for the specialist's Hub. */
const LOOK = {
  default: {
    form: 'space-y-4',
    lead: 'text-sm font-semibold text-foreground',
    field: 'ui-field',
    label: 'ui-field-label',
    input: undefined,
    hint: 'text-xs font-semibold text-muted-foreground',
    count: 'text-xs font-semibold text-muted-foreground tabular-nums',
    actions: 'flex flex-col-reverse gap-2 sm:flex-row sm:justify-end',
    back: 'ui-pill',
    confirm: 'ui-pill ui-pill--primary',
  },
  dash: {
    form: 'dash hubd-reason',
    lead: 'hubd-reason-lead',
    field: 'dash-field',
    label: 'dash-field-label',
    input: 'dash-textarea',
    hint: 'dash-card-desc',
    count: 'dash-card-desc tabular-nums',
    actions: 'dash-dialog-actions',
    back: 'dash-btn',
    confirm: 'dash-btn dash-btn--ink',
  },
} as const;

/**
 * The dialog that asks for the reason behind a decline or a cancellation. The reason reaches the other
 * party, so the dialog names them; a specialist's cancellation cannot go without one. The server checks
 * the same rules again, so the dialog only spares a round trip and never decides anything itself.
 * `tone="dash"` is the Hub's look (the dashboard kit inside the same platform dialog); the default is unchanged.
 */
export function BookingReasonDialog({ kind, pending, error, tone = 'default', onConfirm, onClose }: {
  kind: ReasonKind;
  pending: boolean;
  /** The server's refusal, already translated; null while there is none. */
  error: string | null;
  tone?: 'default' | 'dash';
  onConfirm: (reason: string | null) => void;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const rule = REASON_RULES[kind];
  const look = LOOK[tone];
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
      <form onSubmit={submit} className={look.form}>
        <p className={look.lead}>{t(rule.consequenceKey)}</p>
        <label className={look.field}>
          <span className={look.label}>
            {t('bookingReasonLabel')} · {t(rule.required ? 'bookingReasonRequired' : 'bookingReasonOptional')}
          </span>
          <textarea
            ref={field}
            className={look.input}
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
        <p className={look.hint}>{t(rule.shownToKey)}</p>
        <p className={look.count} aria-live="polite">
          {text.length}/{REASON_MAX_LENGTH}
        </p>
        {missing && (
          <p role="alert" className="text-sm font-semibold text-error">{t('bookingReasonTooShort')}</p>
        )}
        {error && <p role="alert" className="text-sm font-semibold text-error">{error}</p>}
        <div className={look.actions}>
          <button type="button" className={look.back} onClick={onClose} disabled={pending}>
            {t('back')}
          </button>
          <button type="submit" className={look.confirm} disabled={pending}>
            {pending ? t('bookingSending') : t(rule.confirmKey)}
          </button>
        </div>
      </form>
    </Modal>
  );
}
