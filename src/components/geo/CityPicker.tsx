import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { UiField } from '../ui/Surface';
import { useLanguage } from '../../lib/LanguageContext';
import { ensureInitial, loadCountryCities, searchCities, type CountryCities } from '../../lib/geo/cities';
import type { GeoCity, GeoLanguage } from '../../lib/geo/types';

export interface CityChoice {
  /** The GeoNames id as text, or '' for a city typed outside the list. */
  id: string;
  text: string;
}

/**
 * A city field that only offers cities of the chosen country.
 *
 * Nothing loads until the field is focused, and then only that country's file (lib/geo/cities.ts:
 * ≤ 32 KB, cached for a year). The matches are rows of the SAME card, right under the field — the
 * editor's own row style, no floating popover and no card inside a card. A place outside the list
 * can still be typed ("A minha cidade não está na lista"): it is kept as text, with no id, and
 * counts only at country level. The database refuses an id from another country, so the list here
 * is a convenience, never the guarantee.
 */
export function CityPicker({ label, countryCode, value, language, onChange }: {
  label: React.ReactNode;
  countryCode: string;
  value: CityChoice;
  language: GeoLanguage;
  onChange: (next: CityChoice) => void;
}) {
  const { t } = useLanguage();
  const listId = useId();
  const [country, setCountry] = useState<CountryCities | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [query, setQuery] = useState(value.text);
  // Bumped when a letter file merges into `country` in place, so the matches are recomputed.
  const [revision, setRevision] = useState(0);
  const blurTimer = useRef<number | null>(null);

  // A different country, or a value set from outside (a reload, a cleared country): start again.
  useEffect(() => {
    setQuery(value.text);
  }, [value.text, value.id]);
  useEffect(() => {
    setCountry(null);
    setFailed(false);
    setOpen(false);
  }, [countryCode]);

  const load = () => {
    if (!countryCode || country) return;
    loadCountryCities(countryCode)
      .then((loaded) => { setCountry(loaded); setFailed(false); })
      .catch(() => setFailed(true));
  };

  // The five largest countries keep their smaller cities in per-letter files: fetch the one this
  // query starts with, then search again.
  useEffect(() => {
    if (!country || !query.trim()) return;
    let alive = true;
    ensureInitial(country, query).then((merged) => { if (merged && alive) setRevision((n) => n + 1); });
    return () => { alive = false; };
  }, [country, query]);

  const results: GeoCity[] = useMemo(
    () => (country && open ? searchCities(country, query, language) : []),
    [country, query, language, open, revision],
  );
  const freeText = value.id === '' && value.text.trim() !== '';
  const showList = open && query.trim() !== '' && countryCode !== '';
  const optionCount = results.length + 1;

  const choose = (city: GeoCity) => {
    onChange({ id: String(city.id), text: city.name });
    setQuery(city.name);
    setOpen(false);
  };
  const keepTyped = () => {
    onChange({ id: '', text: query.trim() });
    setOpen(false);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showList) return;
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((i) => (i + 1) % optionCount); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((i) => (i - 1 + optionCount) % optionCount); }
    else if (event.key === 'Enter') {
      event.preventDefault();
      if (active < results.length) choose(results[active]);
      else keepTyped();
    } else if (event.key === 'Escape') { setOpen(false); }
  };

  const optionId = (index: number) => `${listId}-option-${index}`;

  return (
    <>
      <UiField label={label}>
        <input
          value={query}
          disabled={!countryCode}
          placeholder={countryCode ? t('geoCityPlaceholder') : t('geoChooseCountryFirst')}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={showList ? optionId(active) : undefined}
          autoComplete="off"
          onFocus={() => {
            if (blurTimer.current) window.clearTimeout(blurTimer.current);
            load();
            setOpen(true);
          }}
          onBlur={() => {
            // Let a tap on an option land before the list closes.
            blurTimer.current = window.setTimeout(() => setOpen(false), 150);
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            setOpen(true);
            // Typing over a chosen city un-chooses it; the text is kept only if the person says so.
            if (value.id !== '') onChange({ id: '', text: '' });
          }}
          onKeyDown={onKeyDown}
        />
      </UiField>
      {showList && (
        <ul id={listId} role="listbox" aria-label={String(label)} className="divide-y divide-border border-t border-border">
          {failed && (
            <li className="px-4 py-3 text-xs font-medium text-error" role="presentation">{t('geoCitiesLoadFailed')}</li>
          )}
          {results.map((city, index) => (
            <li
              key={city.id}
              id={optionId(index)}
              role="option"
              aria-selected={index === active}
              className={index === active ? 'bg-surface-2' : undefined}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(city)}
            >
              <div className="cursor-pointer px-4 py-3">
                <p className="ui-row-title">{city.name}</p>
                {city.region && <p className="ui-row-desc">{city.region}</p>}
              </div>
            </li>
          ))}
          {!failed && country && results.length === 0 && (
            <li className="px-4 py-3 text-xs font-medium text-muted-foreground" role="presentation">{t('geoNoCityMatch')}</li>
          )}
          <li
            id={optionId(results.length)}
            role="option"
            aria-selected={active === results.length}
            className={active === results.length ? 'bg-surface-2' : undefined}
            onMouseDown={(event) => event.preventDefault()}
            onClick={keepTyped}
          >
            <div className="cursor-pointer px-4 py-3">
              <p className="ui-row-title">{t('geoCityNotListed')}</p>
              <p className="ui-row-desc">{t('geoCityFreeTextHint')}</p>
            </div>
          </li>
          {/* The city list is GeoNames data, licensed CC BY 4.0: the credit travels with it. */}
          <li className="px-4 py-2 text-[11px] font-medium text-muted-foreground" role="presentation">{t('geoCitiesCredit')}</li>
        </ul>
      )}
      {!showList && freeText && countryCode && (
        <p className="border-t border-border px-4 py-2.5 text-xs font-medium text-muted-foreground">{t('geoCityConfirmHint')}</p>
      )}
    </>
  );
}
