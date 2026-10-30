import React from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import { SESSION_MINUTE_OPTIONS, formatSession, type ServiceCurrency, type TurnaroundUnit } from '../../lib/serviceCatalog';
import { Switch } from '../ui/Switch';
import { UiChips, UiField, UiRow } from '../ui/Surface';
import { FormError } from './FormError';
import type { ServiceTermsDraft } from './serviceDraft';

/**
 * The terms a specialist states for a session: how long it lasts, how long they take to deliver,
 * and what it costs. One set of fields for the service editor and for a Panfilo.ai quote, so a
 * price or a session length reads the same wherever the specialist sets it. Presentational: the
 * caller owns the draft and says what is wrong with each field (what it read, or what the server
 * refused), and `onFree` lets it pick or clear the currency when the price is switched on or off.
 */

const TURNAROUND_UNITS: readonly TurnaroundUnit[] = ['days', 'weeks', 'months'];
const TURNAROUND_UNIT_KEYS: Record<TurnaroundUnit, string> = {
  days: 'serviceUnitDays',
  weeks: 'serviceUnitWeeks',
  months: 'serviceUnitMonths',
};

export type ServiceTermField = Exclude<keyof ServiceTermsDraft, 'free'>;

export function ServiceTermsFields({ draft, onEdit, onFree, currencies, messageFor, locale }: {
  draft: ServiceTermsDraft;
  onEdit: (patch: Partial<ServiceTermsDraft>) => void;
  onFree: (free: boolean) => void;
  currencies: readonly ServiceCurrency[];
  /** The message under a field, or null: what the caller found wrong before sending, else what the server refused. */
  messageFor: (field: ServiceTermField) => string | null;
  locale: string;
}) {
  const { t } = useLanguage();
  return (
    <>
      <fieldset className="space-y-3">
        <legend className="ui-row-title mb-2">{t('serviceSectionSession')}</legend>
        <UiChips
          mode="single"
          label={t('serviceSessionLength')}
          options={SESSION_MINUTE_OPTIONS.map(String)}
          selected={[String(draft.sessionMinutes)]}
          renderLabel={(value) => formatSession(Number(value), locale)}
          onToggle={(value) => {
            const minutes = SESSION_MINUTE_OPTIONS.find((option) => String(option) === value);
            if (minutes) onEdit({ sessionMinutes: minutes });
          }}
        />
        <FormError message={messageFor('sessionMinutes')} />
        <UiField label={t('serviceTurnaround')}>
          <div className="grid grid-cols-2 gap-2">
            <input
              inputMode="numeric"
              aria-label={t('serviceTurnaround')}
              aria-invalid={messageFor('turnaroundValue') ? true : undefined}
              value={draft.turnaroundValue}
              placeholder="—"
              onChange={(event) => onEdit({ turnaroundValue: event.target.value })}
            />
            <select
              aria-label={t('serviceTurnaroundUnit')}
              value={draft.turnaroundUnit}
              onChange={(event) => {
                const unit = TURNAROUND_UNITS.find((option) => option === event.target.value);
                if (unit) onEdit({ turnaroundUnit: unit });
              }}
            >
              {TURNAROUND_UNITS.map((unit) => (
                <option key={unit} value={unit}>{t(TURNAROUND_UNIT_KEYS[unit])}</option>
              ))}
            </select>
          </div>
        </UiField>
        <FormError message={messageFor('turnaroundValue') ?? messageFor('turnaroundUnit')} />
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="ui-row-title mb-2">{t('serviceSectionPrice')}</legend>
        <UiRow title={t('serviceFree')} desc={t('serviceFreeHint')}>
          <Switch checked={draft.free} label={t('serviceFree')} onChange={onFree} />
        </UiRow>
        {!draft.free && (
          <div className="grid grid-cols-2 gap-2">
            <UiField label={t('serviceValue')}>
              <input
                inputMode="decimal"
                aria-invalid={messageFor('price') ? true : undefined}
                value={draft.price}
                onChange={(event) => onEdit({ price: event.target.value })}
              />
            </UiField>
            <UiField label={t('serviceCurrency')}>
              <select
                aria-invalid={messageFor('currency') ? true : undefined}
                value={draft.currency ?? ''}
                onChange={(event) => onEdit({ currency: event.target.value === '' ? null : event.target.value })}
              >
                {draft.currency === null && <option value="">{t('serviceChooseCurrency')}</option>}
                {currencies.map((currency) => (
                  <option key={currency.code} value={currency.code}>{`${currency.code} · ${currency.name}`}</option>
                ))}
              </select>
            </UiField>
          </div>
        )}
        <FormError message={messageFor('price') ?? messageFor('currency')} />
      </fieldset>
    </>
  );
}
