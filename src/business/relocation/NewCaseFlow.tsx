import { Link2, PenLine } from 'lucide-react';
import { Dialog, DialogCancelButton, DialogPrimaryButton } from '../ui';
import { useBusinessT } from '../i18n';
import { BizPersonSuggest, type BizPersonHit } from './BizPersonSuggest';

/** First step after "+ Novo caso": manual form vs link a HIMMIH profile. */
export function NewCaseChooser({ open, onClose, onManual, onLink }: {
  open: boolean;
  onClose(): void;
  onManual(): void;
  onLink(): void;
}) {
  const { t } = useBusinessT();
  return (
    <Dialog open={open} title={t('advocacia.casos.newCaseHow')} onClose={onClose}>
      <div className="flex flex-col gap-2" data-testid="new-case-chooser">
        <button
          type="button"
          className="flex items-start gap-3 rounded-lg border border-biz-border bg-biz-surface-2 px-4 py-3 text-left hover:bg-biz-hover"
          onClick={onManual}
        >
          <PenLine className="mt-0.5 h-5 w-5 shrink-0 text-biz-accent-text" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-sm font-bold text-biz-text">{t('advocacia.casos.manualFill')}</span>
            <span className="mt-0.5 block text-xs text-biz-muted">{t('advocacia.casos.manualFillBody')}</span>
          </span>
        </button>
        <button
          type="button"
          className="flex items-start gap-3 rounded-lg border border-biz-border bg-biz-surface-2 px-4 py-3 text-left hover:bg-biz-hover"
          onClick={onLink}
        >
          <Link2 className="mt-0.5 h-5 w-5 shrink-0 text-biz-accent-text" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-sm font-bold text-biz-text">{t('advocacia.casos.linkProfile')}</span>
            <span className="mt-0.5 block text-xs text-biz-muted">{t('advocacia.casos.linkProfileBody')}</span>
          </span>
        </button>
      </div>
    </Dialog>
  );
}

/** Pick a HIMMIH person (@ search) and open the case + invite in one step (no form). */
export function LinkProfileStep({ open, onClose, selected, onSelect, onClear, onSend, busy, error }: {
  open: boolean;
  onClose(): void;
  selected: BizPersonHit | null;
  onSelect(person: BizPersonHit): void;
  onClear(): void;
  onSend(): void;
  busy?: boolean;
  error?: string | null;
}) {
  const { t } = useBusinessT();
  return (
    <Dialog
      open={open}
      title={t('advocacia.casos.linkProfile')}
      onClose={onClose}
      footer={(
        <>
          <DialogCancelButton onClick={onClose} disabled={busy} label={t('relocation.form.cancel')} />
          <DialogPrimaryButton
            label={t('advocacia.casos.sendInviteOpen')}
            disabled={!selected || busy}
            busy={busy}
            onClick={onSend}
            icon="send"
          />
        </>
      )}
    >
      <p className="mb-3 text-sm text-biz-muted">{t('advocacia.casos.linkNoFormBody')}</p>
      <BizPersonSuggest
        label={t('advocacia.casos.mentionLabel')}
        hint={t('advocacia.casos.mentionHint')}
        selected={selected}
        onSelect={onSelect}
        onClear={onClear}
      />
      {error ? <p className="mt-3 text-sm text-biz-danger" role="alert">{error}</p> : null}
    </Dialog>
  );
}
