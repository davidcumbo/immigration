import React, { useId } from 'react';
import { useLanguage } from '../../../lib/LanguageContext';
import { UiField } from '../../ui/Surface';
import { FormError } from '../FormError';

/**
 * The business zone, typed or picked. The browser's datalist filters the zones the server accepts as
 * the specialist types, so no name the server would refuse is offered; a name typed anyway is named
 * by `error` before saving.
 */
export function TimeZoneField({ value, zones, error, onChange }: {
  value: string;
  zones: readonly string[];
  /** The message for a zone the server would refuse, or null. */
  error: string | null;
  onChange: (zone: string) => void;
}) {
  const { t } = useLanguage();
  const listId = useId();
  return (
    <>
      <UiField label={t('availabilityTimeZone')}>
        <input
          list={listId}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </UiField>
      <datalist id={listId}>
        {zones.map((zone) => <option key={zone} value={zone} />)}
      </datalist>
      <FormError message={error} />
    </>
  );
}
