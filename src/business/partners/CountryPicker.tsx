import { useMemo } from 'react';
import { X } from 'lucide-react';
import { countryName, countryOptions } from '../format';
import { useBusinessT } from '../i18n';

/** Several countries: chosen ones as removable chips, the rest in a select. */
export function CountryPicker({ id, value, onChange, max = 60 }: { id: string; value: string[]; onChange(next: string[]): void; max?: number }) {
  const { t, language } = useBusinessT();
  const options = useMemo(() => countryOptions(), [language]);
  return (
    <div className="flex flex-col gap-2">
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {value.map((code) => (
            <li key={code}>
              <button type="button" className="biz-btn h-7 px-2 text-xs" onClick={() => onChange(value.filter((c) => c !== code))}
                aria-label={t('partners.removeCountry', { name: countryName(code) })}>
                {countryName(code)}<X className="h-3 w-3" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {value.length < max && (
        <select id={id} className="biz-select" value="" onChange={(e) => { if (e.target.value) onChange([...value, e.target.value]); }}>
          <option value="">{t('partners.addCountry')}</option>
          {options.filter((o) => !value.includes(o.code)).map((o) => <option key={o.code} value={o.code}>{o.name}</option>)}
        </select>
      )}
    </div>
  );
}
