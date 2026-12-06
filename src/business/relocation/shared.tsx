import { useState, type FormEvent, type ReactNode } from 'react';
import { useBusinessT } from '../i18n';
import { activeBusinessLocale } from '../i18n/runtime';
import { countryOptions } from '../format';
import { Dialog, DialogCancelButton, DialogPrimaryButton, Field, FieldError } from '../ui';
import type { RelocationCaseInput, RelocationCaseRow, RelocationLinkStatus, RelocationStage, RelocationStatus, RelocationTaskStatus } from './types';

/** Stage drawn by words and a border; only "arrived" uses the accent. */
export function StageBadge({ stage }: { stage: RelocationStage }) {
  const { t } = useBusinessT();
  const tone = stage === 'arrived' ? 'border-biz-accent text-biz-accent-text' : 'border-biz-border-strong text-biz-text-2';
  return <span className={`inline-flex shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${tone}`}>{t(`relocation.stage.${stage}`)}</span>;
}

export function CaseStatusBadge({ status }: { status: RelocationStatus }) {
  const { t } = useBusinessT();
  if (status === 'open') return null;
  const tone = status === 'closed' ? 'border-biz-border text-biz-muted' : 'border-biz-border-strong text-biz-text-2';
  return <span className={`inline-flex shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${tone}`}>{t(`relocation.status.${status}`)}</span>;
}

export function LinkBadge({ status }: { status: RelocationLinkStatus }) {
  const { t } = useBusinessT();
  if (status === 'none') return null;
  const tone = status === 'linked' ? 'border-biz-accent text-biz-accent-text' : status === 'invited' ? 'border-biz-border-strong text-biz-text-2' : 'border-biz-border text-biz-muted';
  return <span className={`inline-flex shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${tone}`}>{t(`relocation.link.${status}`)}</span>;
}

export function TaskStatusBadge({ status }: { status: RelocationTaskStatus }) {
  const { t } = useBusinessT();
  const tone = status === 'done' ? 'border-biz-accent text-biz-accent-text' : status === 'in_progress' ? 'border-biz-border-strong text-biz-text-2' : 'border-biz-border text-biz-muted';
  return <span className={`inline-flex shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${tone}`}>{t(`relocation.taskStatus.${status}`)}</span>;
}

/** A budget in its own currency ("4 500,00 US$"); a code the browser does not know is printed as is. */
export function money(amount: number | string | null | undefined, currency: string | null | undefined): string {
  if (amount === null || amount === undefined || !currency) return '—';
  const n = Number(amount);
  if (!Number.isFinite(n)) return '—';
  try {
    return new Intl.NumberFormat(activeBusinessLocale(), { style: 'currency', currency, maximumFractionDigits: 2 }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
}

const CURRENCIES = ['USD', 'EUR', 'GBP', 'CHF', 'CAD', 'AUD', 'BRL', 'AOA', 'MZN', 'CVE', 'ZAR', 'AED', 'QAR', 'MAD', 'NZD'] as const;

export function emptyCaseInput(): RelocationCaseInput {
  return { employee_name: '', role_title: '', origin_country: '', destination_country: '', destination_city: '', target_date: '', budget_amount: null, budget_currency: 'USD', notes: '' };
}

export function caseInputFrom(row: RelocationCaseRow & { notes?: string | null }): RelocationCaseInput {
  return {
    employee_name: row.employee_name,
    role_title: row.role_title ?? '',
    origin_country: row.origin_country ?? '',
    destination_country: row.destination_country ?? '',
    destination_city: row.destination_city ?? '',
    target_date: row.target_date ?? '',
    budget_amount: row.budget_amount === null ? null : Number(row.budget_amount),
    budget_currency: row.budget_currency ?? 'USD',
    notes: row.notes ?? '',
  };
}

/** What business_relocation_save_case receives: the form, with empty strings as absent values. */
export function caseInputToJson(input: RelocationCaseInput): Record<string, unknown> {
  return {
    employee_name: input.employee_name,
    role_title: input.role_title || null,
    origin_country: input.origin_country || null,
    destination_country: input.destination_country || null,
    destination_city: input.destination_city || null,
    target_date: input.target_date || null,
    budget_amount: input.budget_amount,
    budget_currency: input.budget_amount === null ? null : input.budget_currency,
    notes: input.notes || null,
  };
}

/**
 * The case form, for a new case and for an edit. The database validates everything again; this
 * only keeps the obvious mistakes from leaving the device.
 */
export function CaseForm({ open, title, initial, onClose, onSubmit, banner, destinationRequired = true, personLocked = false }: {
  open: boolean;
  title: string;
  initial: RelocationCaseInput;
  onClose(): void;
  onSubmit(input: RelocationCaseInput): Promise<void>;
  /** Optional notice above the fields (e.g. linked profile invite). */
  banner?: ReactNode;
  /** New manual cases need a destination; linked / invite edits may leave gaps for the org. */
  destinationRequired?: boolean;
  /** When the case is linked, the person's name stays with their HIMMIH account. */
  personLocked?: boolean;
}) {
  const { t } = useBusinessT();
  const [input, setInput] = useState<RelocationCaseInput>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const countries = countryOptions();
  const set = <K extends keyof RelocationCaseInput>(key: K, value: RelocationCaseInput[K]) => setInput((previous) => ({ ...previous, [key]: value }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!personLocked && input.employee_name.trim().length < 2) { setError(t('relocation.form.errName')); return; }
    if (destinationRequired && !/^[A-Z]{2}$/.test(input.destination_country)) { setError(t('relocation.form.errDestination')); return; }
    if (!destinationRequired && input.destination_country && !/^[A-Z]{2}$/.test(input.destination_country)) {
      setError(t('relocation.form.errDestination'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSubmit({ ...input, employee_name: input.employee_name.trim() });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} title={title} onClose={onClose}
      footer={<>
        <DialogCancelButton onClick={onClose} disabled={saving} label={t('relocation.form.cancel')} />
        <DialogPrimaryButton
          type="submit"
          form="relocation-case-form"
          label={t('relocation.form.save')}
          disabled={saving}
          busy={saving}
          icon="check"
        />
      </>}>
      <form id="relocation-case-form" className="flex w-full min-w-0 max-w-full flex-col gap-4" onSubmit={submit} noValidate>
        {banner}
        <Field
          label={t('relocation.field.employeeName')}
          htmlFor="rc-name"
          required={!personLocked}
          hint={personLocked ? t('advocacia.casos.personLockedHint') : t('relocation.field.employeeNameHint')}
        >
          <input
            id="rc-name"
            className="biz-input"
            value={input.employee_name}
            maxLength={120}
            autoComplete="off"
            readOnly={personLocked}
            onChange={(e) => set('employee_name', e.target.value)}
          />
        </Field>
        <Field label={t('relocation.field.roleTitle')} htmlFor="rc-role">
          <input id="rc-role" className="biz-input" value={input.role_title} maxLength={120} autoComplete="off" onChange={(e) => set('role_title', e.target.value)} />
        </Field>
        <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('relocation.field.originCountry')} htmlFor="rc-origin">
            <select id="rc-origin" className="biz-select" value={input.origin_country} onChange={(e) => set('origin_country', e.target.value)}>
              <option value="">{t('relocation.field.noCountry')}</option>
              {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          </Field>
          <Field label={t('relocation.field.destinationCountry')} htmlFor="rc-destination" required={destinationRequired}>
            <select id="rc-destination" className="biz-select" value={input.destination_country} onChange={(e) => set('destination_country', e.target.value)}>
              <option value="">{t('relocation.field.noCountry')}</option>
              {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          </Field>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('relocation.field.destinationCity')} htmlFor="rc-city">
            <input id="rc-city" className="biz-input" value={input.destination_city} maxLength={120} autoComplete="off" onChange={(e) => set('destination_city', e.target.value)} />
          </Field>
          <Field label={t('relocation.field.targetDate')} htmlFor="rc-date">
            <input id="rc-date" type="date" className="biz-input" value={input.target_date} onChange={(e) => set('target_date', e.target.value)} />
          </Field>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('relocation.field.budget')} htmlFor="rc-budget" hint={t('relocation.field.budgetHint')}>
            <input id="rc-budget" type="number" min={0} step="0.01" className="biz-input" value={input.budget_amount ?? ''} inputMode="decimal"
              onChange={(e) => set('budget_amount', e.target.value === '' ? null : Number(e.target.value))} />
          </Field>
          <Field label={t('relocation.field.budgetCurrency')} htmlFor="rc-currency">
            <select id="rc-currency" className="biz-select" value={input.budget_currency} onChange={(e) => set('budget_currency', e.target.value)}>
              {CURRENCIES.map((code) => <option key={code} value={code}>{code}</option>)}
            </select>
          </Field>
        </div>
        <Field label={t('relocation.field.notes')} htmlFor="rc-notes" hint={t('relocation.field.notesHint')}>
          <textarea id="rc-notes" className="biz-textarea" rows={4} value={input.notes} maxLength={5000} onChange={(e) => set('notes', e.target.value)} />
        </Field>
        {error && <FieldError>{error}</FieldError>}
      </form>
    </Dialog>
  );
}
