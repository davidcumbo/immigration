import { useId } from 'react';
import { useLanguage } from '../../../lib/LanguageContext';
import { FormError } from '../FormError';

/**
 * The business zone, typed or picked. The datalist offers the browser's zones and the saved one; a
 * name of the wrong shape is named by `error` before saving, and a name the server does not know comes
 * back as its refusal.
 */
export function TimeZoneField({ value, zones, error, onChange }: {
  value: string;
  zones: readonly string[];
  /** The message for a zone of a shape the server refuses, or null. */
  error: string | null;
  onChange: (zone: string) => void;
}) {
  const { t } = useLanguage();
  const listId = useId();
  return (
    <>
      <label className="dash-field">
        <span className="dash-field-label">{t('availabilityTimeZone')}</span>
        <input
          className="dash-input"
          list={listId}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      <datalist id={listId}>
        {zones.map((zone) => <option key={zone} value={zone} />)}
      </datalist>
      <FormError message={error} />
    </>
  );
}
