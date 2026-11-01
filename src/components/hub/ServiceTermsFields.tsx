import type { ReactNode } from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import { SESSION_MINUTE_OPTIONS, formatSession, type ServiceCurrency, type TurnaroundUnit } from '../../lib/serviceCatalog';
import { UiChips } from '../ui/Surface';
import { FormError } from './FormError';
import { OfferField, OfferSection, OfferSwitch } from './OfferKit';
import type { ServiceTermsDraft } from './serviceDraft';

/**
 * The terms a specialist states for a session: how long it lasts, how long they take to deliver,
 * and what it costs. One set of fields for the service editor and for a Panfilo.ai quote, so a
 * price or a session length reads the same wherever the specialist sets it. Presentational: the
 * caller owns the draft and says what is wrong with each field (what it read, or what the server
 * refused), and `onFree` lets it pick or clear the currency when the price is switched on or off.
 * Two groups of the dashboard's dialog form (OfferKit): the session, and the price.
 */

const TURNAROUND_UNITS: readonly TurnaroundUnit[] = ['days', 'weeks', 'months'];
const TURNAROUND_UNIT_KEYS: Record<TurnaroundUnit, string> = {
  days: 'serviceUnitDays',
  weeks: 'serviceUnitWeeks',
  months: 'serviceUnitMonths',
};

export type ServiceTermField = Exclude<keyof ServiceTermsDraft, 'free'>;

export function ServiceTermsFields({ draft, onEdit, onFree, currencies, messageFor, locale, priceExtra }: {
  draft: ServiceTermsDraft;
  onEdit: (patch: Partial<ServiceTermsDraft>) => void;
  onFree: (free: boolean) => void;
  currencies: readonly ServiceCurrency[];
  /** The message under a field, or null: what the caller found wrong before sending, else what the server refused. */
  messageFor: (field: ServiceTermField) => string | null;
  locale: string;
  /** What belongs to the price and only the caller knows (a quote's "taxes included"): after the price, while it is not free. */
  priceExtra?: ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <>
      <OfferSection title={t('serviceSectionSession')}>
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
        <OfferField label={t('serviceTurnaround')}>
          <div className="hubd-offer-pair">
            <input
              className="dash-input"
              inputMode="numeric"
              aria-label={t('serviceTurnaround')}
              aria-invalid={messageFor('turnaroundValue') ? true : undefined}
              value={draft.turnaroundValue}
              placeholder="—"
              onChange={(event) => onEdit({ turnaroundValue: event.target.value })}
            />
            <select
              className="dash-input"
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
        </OfferField>
        <FormError message={messageFor('turnaroundValue') ?? messageFor('turnaroundUnit')} />
      </OfferSection>

      <OfferSection title={t('serviceSectionPrice')}>
        <OfferSwitch title={t('serviceFree')} desc={t('serviceFreeHint')} checked={draft.free} onChange={onFree} />
        {!draft.free && (
          <div className="hubd-offer-pair">
            <OfferField label={t('serviceValue')}>
              <input
                className="dash-input"
                inputMode="decimal"
                aria-invalid={messageFor('price') ? true : undefined}
                value={draft.price}
                onChange={(event) => onEdit({ price: event.target.value })}
              />
            </OfferField>
            <OfferField label={t('serviceCurrency')}>
              <select
                className="dash-input"
                aria-invalid={messageFor('currency') ? true : undefined}
                value={draft.currency ?? ''}
                onChange={(event) => onEdit({ currency: event.target.value === '' ? null : event.target.value })}
              >
                {draft.currency === null && <option value="">{t('serviceChooseCurrency')}</option>}
                {currencies.map((currency) => (
                  <option key={currency.code} value={currency.code}>{`${currency.code} · ${currency.name}`}</option>
                ))}
              </select>
            </OfferField>
          </div>
        )}
        <FormError message={messageFor('price') ?? messageFor('currency')} />
        {!draft.free && priceExtra}
      </OfferSection>
    </>
  );
}
