import { useId } from 'react';
import { CreditCard, Landmark } from 'lucide-react';
import { useAdsT } from '../i18n';

export type DepositMethod = 'card' | 'manual';

const ICONS = { card: CreditCard, manual: Landmark } as const;

/**
 * The two ways of adding funds, each with the promise the owner made for it (card: faster and
 * automatic; bank transfer: confirmed by hand, up to 3 days). Native radios, so the arrow keys, the
 * group label and the checked state belong to the browser. `methods` holds only the ways that are
 * open: with one, the group still shows it as the checked choice and says nothing about the other.
 */
export function PaymentMethodChoice({ methods, value, onChange, disabled = false }: {
  methods: readonly DepositMethod[]; value: DepositMethod; onChange(method: DepositMethod): void; disabled?: boolean;
}) {
  const { t } = useAdsT();
  const name = useId();
  return (
    <fieldset className="min-w-0 space-y-2" disabled={disabled}>
      <legend className="ads-label">{t('billing.method.title')}</legend>
      {methods.map((method) => {
        const Icon = ICONS[method];
        const checked = value === method;
        return (
          <label key={method}
            className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ads-accent ${checked ? 'border-ads-accent bg-ads-accent-soft' : 'border-ads-border bg-ads-surface'}`}>
            <input type="radio" name={name} value={method} checked={checked} onChange={() => onChange(method)}
              className="mt-1 h-4 w-4 shrink-0" style={{ accentColor: 'var(--ads-accent)' }} />
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 text-sm font-bold text-ads-text">
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />{t(`billing.method.${method}.title`)}
              </span>
              <span className="mt-0.5 block text-xs text-ads-muted">{t(`billing.method.${method}.promise`)}</span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
