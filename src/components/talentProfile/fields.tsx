import { useId, useMemo, useState, type ReactNode } from 'react';
import { CircleAlert, Plus, X } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { COUNTRY_CODES } from '../../lib/ads/geoNames';
import { countryName } from '../../talentProfile/format';
import type { Issue } from '../../talentProfile/validate';
import './editor.css';

/**
 * The Professional Profile editor's form controls. Plain controlled inputs: every value is the
 * member's own text, rendered by React as text. Nothing here builds HTML.
 */

export const ISSUE_KEYS: Record<Issue['code'], string> = {
  phone: 'tpErrPhone', email: 'tpErrEmail', linkedin: 'tpErrLinkedin', https: 'tpErrHttps', year: 'tpErrYear',
  tooLong: 'tpErrTooLong', tooMany: 'tpErrTooMany',
};

export function issueFor(issues: Issue[], path: string): Issue | undefined {
  return issues.find((issue) => issue.path === path);
}

export function Field({ label, hint, issue, children, id, className = '' }: {
  label: ReactNode; hint?: ReactNode; issue?: Issue; children: (id: string, describedBy?: string) => ReactNode; id?: string; className?: string;
}) {
  const { t } = useLanguage();
  const auto = useId();
  const fieldId = id ?? auto;
  const describedBy = issue ? `${fieldId}-issue` : hint ? `${fieldId}-hint` : undefined;
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      <label htmlFor={fieldId} className="text-[13px] font-semibold text-muted-foreground">{label}</label>
      {children(fieldId, describedBy)}
      {issue ? (
        <p id={`${fieldId}-issue`} className="flex items-start gap-1.5 text-xs font-semibold text-foreground">
          <CircleAlert size={14} className="mt-px shrink-0 text-[#1d9bf0]" aria-hidden="true" />{t(ISSUE_KEYS[issue.code])}
        </p>
      ) : hint ? <p id={`${fieldId}-hint`} className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function TextInput({ label, value, onChange, max, issue, hint, type = 'text', placeholder, autoComplete, inputMode, className }: {
  label: ReactNode; value: string | null | undefined; onChange(value: string): void; max: number; issue?: Issue; hint?: ReactNode;
  type?: 'text' | 'email' | 'tel' | 'url' | 'date'; placeholder?: string; autoComplete?: string;
  inputMode?: 'text' | 'email' | 'tel' | 'url' | 'numeric'; className?: string;
}) {
  return (
    <Field label={label} issue={issue} hint={hint} className={className}>
      {(id, describedBy) => (
        <input id={id} type={type} className="ui-input" value={value ?? ''} maxLength={max} placeholder={placeholder}
          autoComplete={autoComplete ?? 'off'} inputMode={inputMode} aria-invalid={issue ? true : undefined} aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  );
}

export function TextArea({ label, value, onChange, max, issue, hint, rows = 4, placeholder }: {
  label: ReactNode; value: string | null | undefined; onChange(value: string): void; max: number; issue?: Issue; hint?: ReactNode; rows?: number; placeholder?: string;
}) {
  const length = (value ?? '').length;
  return (
    <Field label={label} issue={issue} hint={hint ?? <span>{length}/{max}</span>}>
      {(id, describedBy) => (
        <textarea id={id} className="ui-input" rows={rows} value={value ?? ''} maxLength={max} placeholder={placeholder}
          aria-invalid={issue ? true : undefined} aria-describedby={describedBy} onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  );
}

export function SelectInput<T extends string>({ label, value, onChange, options, renderLabel, empty, hint }: {
  label: ReactNode; value: T | null | undefined; onChange(value: T | null): void; options: readonly T[];
  renderLabel(value: T): string; empty?: string; hint?: ReactNode;
}) {
  return (
    <Field label={label} hint={hint}>
      {(id, describedBy) => (
        <select id={id} className="ui-input" value={value ?? ''} aria-describedby={describedBy}
          onChange={(e) => onChange((e.target.value || null) as T | null)}>
          {empty !== undefined && <option value="">{empty}</option>}
          {options.map((option) => <option key={option} value={option}>{renderLabel(option)}</option>)}
        </select>
      )}
    </Field>
  );
}

/** Countries in the reader's language, alphabetically — computed once per language, not per field. */
const countryOptionsCache = new Map<string, Array<{ code: string; name: string }>>();
export function useCountryOptions(): Array<{ code: string; name: string }> {
  const { language } = useLanguage();
  return useMemo(() => {
    const locale = language === 'pt' ? 'pt-PT' : language;
    let options = countryOptionsCache.get(locale);
    if (!options) {
      const collator = new Intl.Collator(locale);
      options = COUNTRY_CODES.map((code) => ({ code, name: countryName(locale, code) })).sort((a, b) => collator.compare(a.name, b.name));
      countryOptionsCache.set(locale, options);
    }
    return options;
  }, [language]);
}

export function CountrySelect({ label, value, onChange }: { label: ReactNode; value: string | null | undefined; onChange(code: string | null): void }) {
  const { t } = useLanguage();
  const options = useCountryOptions();
  return (
    <Field label={label}>
      {(id) => (
        <select id={id} className="ui-input" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">{t('tpChooseCountry')}</option>
          {options.map((option) => <option key={option.code} value={option.code}>{option.name}</option>)}
        </select>
      )}
    </Field>
  );
}

export function CountryMulti({ label, values, onChange, max = 20, hint }: {
  label: ReactNode; values: string[] | undefined; onChange(codes: string[]): void; max?: number; hint?: ReactNode;
}) {
  const { t } = useLanguage();
  const options = useCountryOptions();
  const chosen = values ?? [];
  const names = new Map(options.map((option) => [option.code, option.name]));
  return (
    <Field label={label} hint={hint}>
      {(id, describedBy) => (
        <div className="flex flex-col gap-2">
          {chosen.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {chosen.map((code) => (
                <li key={code}>
                  <button type="button" className="ui-chip ui-chip--sm" onClick={() => onChange(chosen.filter((c) => c !== code))}
                    aria-label={`${t('tpRemove')}: ${names.get(code) ?? code}`}>
                    {names.get(code) ?? code}<X size={12} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {chosen.length < max && (
            <select id={id} className="ui-input" value="" aria-describedby={describedBy}
              onChange={(e) => { if (e.target.value) onChange([...chosen, e.target.value]); }}>
              <option value="">{t('tpAddCountry')}</option>
              {options.filter((option) => !chosen.includes(option.code)).map((option) => (
                <option key={option.code} value={option.code}>{option.name}</option>
              ))}
            </select>
          )}
        </div>
      )}
    </Field>
  );
}

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

export function MonthYear({ label, month, year, onChange, issue, disabled }: {
  label: ReactNode; month: number | null | undefined; year: number | null | undefined;
  onChange(value: { month: number | null; year: number | null }): void; issue?: Issue; disabled?: boolean;
}) {
  const { t, language } = useLanguage();
  const monthNames = useMemo(() => {
    const format = new Intl.DateTimeFormat(language === 'pt' ? 'pt-PT' : language, { month: 'long', timeZone: 'UTC' });
    return MONTHS.map((m) => format.format(new Date(Date.UTC(2000, m - 1, 15))));
  }, [language]);
  return (
    <Field label={label} issue={issue}>
      {(id, describedBy) => (
        <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-2">
          <select id={id} className="ui-input" disabled={disabled} value={month ?? ''} aria-label={t('tpMonth')}
            onChange={(e) => onChange({ month: e.target.value ? Number(e.target.value) : null, year: year ?? null })}>
            <option value="">{t('tpMonth')}</option>
            {MONTHS.map((m) => <option key={m} value={m}>{monthNames[m - 1]}</option>)}
          </select>
          <input className="ui-input" type="number" inputMode="numeric" min={1950} max={2100} placeholder={t('tpYear')}
            disabled={disabled} aria-label={t('tpYear')} aria-invalid={issue ? true : undefined} aria-describedby={describedBy}
            value={year ?? ''} onChange={(e) => {
              const raw = e.target.value.replace(/\D/g, '').slice(0, 4);
              onChange({ month: month ?? null, year: raw ? Number(raw) : null });
            }} />
        </div>
      )}
    </Field>
  );
}

/** Yes / No / not said — for facts a member may prefer not to state. */
export function TriState({ label, value, onChange, yes, no }: {
  label: ReactNode; value: boolean | null | undefined; onChange(value: boolean | null): void; yes: string; no: string;
}) {
  const { t } = useLanguage();
  const options: Array<[boolean | null, string]> = [[true, yes], [false, no], [null, t('tpNotSaid')]];
  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5">
      <legend className="mb-1.5 text-[13px] font-semibold text-muted-foreground">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([option, text]) => (
          <button key={String(option)} type="button" aria-pressed={(value ?? null) === option} onClick={() => onChange(option)} className="tp-choice">
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** Who sees one contact detail. */
export function VisibilityChoice({ value, onChange, allowPublic = true, label }: {
  value: string | null | undefined; onChange(value: 'hidden' | 'recruiters' | 'public'): void; allowPublic?: boolean; label: string;
}) {
  const { t } = useLanguage();
  const options = (allowPublic ? ['hidden', 'recruiters', 'public'] : ['hidden', 'recruiters']) as Array<'hidden' | 'recruiters' | 'public'>;
  return (
    <select className="ui-input !w-auto !py-1.5 !text-[13px]" aria-label={label} value={value ?? 'hidden'}
      onChange={(e) => onChange(e.target.value as 'hidden' | 'recruiters' | 'public')}>
      {options.map((option) => <option key={option} value={option}>{t(`tpVis_${option}`)}</option>)}
    </select>
  );
}

/** Short labels (characteristics, interests): type and press Enter, or pick a suggestion. */
export function TagInput({ label, values, onChange, max, maxLength, suggestions = [], placeholder }: {
  label: ReactNode; values: string[]; onChange(values: string[]): void; max: number; maxLength: number; suggestions?: string[]; placeholder?: string;
}) {
  const { t } = useLanguage();
  const [draft, setDraft] = useState('');
  const has = (value: string) => values.some((v) => v.toLowerCase() === value.toLowerCase());
  const add = (value: string) => {
    const label = value.trim().slice(0, maxLength);
    if (!label || has(label) || values.length >= max) return;
    onChange([...values, label]);
    setDraft('');
  };
  const left = suggestions.filter((s) => !has(s));
  return (
    <Field label={label} hint={`${values.length}/${max}`}>
      {(id, describedBy) => (
        <div className="flex flex-col gap-3">
          {values.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {values.map((value) => (
                <li key={value}>
                  <button type="button" className="ui-chip" onClick={() => onChange(values.filter((v) => v !== value))} aria-label={`${t('tpRemove')}: ${value}`}>
                    {value}<X size={13} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {values.length < max && (
            <div className="flex gap-2">
              <input id={id} className="ui-input" value={draft} maxLength={maxLength} placeholder={placeholder} aria-describedby={describedBy}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(draft); } }} />
              <button type="button" className="ui-pill shrink-0" onClick={() => add(draft)} disabled={!draft.trim()}>
                <Plus size={15} aria-hidden="true" /><span className="ui-pill-label">{t('tpAdd')}</span>
              </button>
            </div>
          )}
          {left.length > 0 && values.length < max && (
            <div className="flex flex-wrap gap-2" aria-label={t('tpSuggestions')}>
              {left.map((s) => (
                <button key={s} type="button" className="ui-chip ui-chip--sm" onClick={() => add(s)}>
                  <Plus size={12} aria-hidden="true" />{s}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </Field>
  );
}
