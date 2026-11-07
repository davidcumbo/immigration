import { useId, useMemo } from 'react';
import { ORG_TYPES, SIZE_BANDS } from './types';
import { countryOptions, orgTypeLabel } from './format';
import { Field, FieldError } from './ui';
import { useBusinessT } from './i18n';

export interface OrganizationFormValue {
  name: string;
  legal_name: string;
  org_type: string;
  country_code: string;
  tax_id: string;
  industry: string;
  size_band: string;
  city: string;
  website_url: string;
  description: string;
}

export const EMPTY_ORGANIZATION: OrganizationFormValue = {
  name: '', legal_name: '', org_type: '', country_code: '', tax_id: '', industry: '', size_band: '', city: '', website_url: '', description: '',
};

/** https:// and a real host name — the same rule as the database's business_website_valid. */
export const WEBSITE_RE = /^https:\/\/[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+(:[0-9]{1,5})?([/?#]\S*)?$/;

/**
 * Client-side checks mirror the database's (business_validate_profile, business_tax_id_valid)
 * only to give early feedback; the database is the authority and re-validates everything.
 */
export function organizationFormErrors(value: OrganizationFormValue, withTaxId: boolean): Partial<Record<keyof OrganizationFormValue, string>> {
  const errors: Partial<Record<keyof OrganizationFormValue, string>> = {};
  if (value.name.trim().length < 2 || value.name.trim().length > 120) errors.name = 'form.error.name';
  if (value.legal_name.trim().length < 2 || value.legal_name.trim().length > 200) errors.legal_name = 'form.error.legalName';
  if (!(ORG_TYPES as readonly string[]).includes(value.org_type)) errors.org_type = 'form.error.type';
  if (withTaxId && !/^[A-Z]{2}$/.test(value.country_code)) errors.country_code = 'form.error.country';
  if (withTaxId && value.tax_id.replace(/[^A-Za-z0-9]/g, '').length < 4) errors.tax_id = 'form.error.taxId';
  if (value.website_url.trim() && !WEBSITE_RE.test(value.website_url.trim())) errors.website_url = 'form.error.website';
  if (value.description.length > 2000) errors.description = 'form.error.description';
  return errors;
}

export function OrganizationForm({ value, onChange, withTaxId, legalNameLocked = false, errors = {} }: {
  value: OrganizationFormValue;
  onChange(next: OrganizationFormValue): void;
  withTaxId: boolean;
  legalNameLocked?: boolean;
  errors?: Partial<Record<keyof OrganizationFormValue, string>>;
}) {
  const { t, language } = useBusinessT();
  const id = useId();
  const countries = useMemo(() => countryOptions(), [language]);
  const set = (key: keyof OrganizationFormValue) => (event: { target: { value: string } }) => onChange({ ...value, [key]: event.target.value });
  const errorId = (key: keyof OrganizationFormValue) => `${id}-${key}-error`;
  const err = (key: keyof OrganizationFormValue) => (errors[key] ? <FieldError id={errorId(key)}>{t(errors[key]!)}</FieldError> : null);
  const invalid = (key: keyof OrganizationFormValue) => (errors[key] ? { 'aria-invalid': true, 'aria-describedby': errorId(key) } : {});

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label={t('form.name')} htmlFor={`${id}-name`} hint={t('form.nameHint')} required>
        <input id={`${id}-name`} className="biz-input" data-guide="biz-org-name" value={value.name} onChange={set('name')} maxLength={120} autoComplete="organization" required {...invalid('name')} />
        {err('name')}
      </Field>
      <Field label={t('form.legalName')} htmlFor={`${id}-legal`} hint={legalNameLocked ? t('form.legalNameLocked') : t('form.legalNameHint')} required>
        <input id={`${id}-legal`} className="biz-input" value={value.legal_name} onChange={set('legal_name')} maxLength={200} disabled={legalNameLocked} required {...invalid('legal_name')} />
        {err('legal_name')}
      </Field>
      <Field label={t('form.type')} htmlFor={`${id}-type`} required>
        <select id={`${id}-type`} className="biz-select" value={value.org_type} onChange={set('org_type')} required {...invalid('org_type')}>
          <option value="">{t('form.choose')}</option>
          {ORG_TYPES.map((type) => <option key={type} value={type}>{orgTypeLabel(type)}</option>)}
        </select>
        {err('org_type')}
      </Field>
      <Field label={t('form.size')} htmlFor={`${id}-size`}>
        <select id={`${id}-size`} className="biz-select" value={value.size_band} onChange={set('size_band')}>
          <option value="">{t('form.notSaying')}</option>
          {SIZE_BANDS.map((band) => <option key={band} value={band}>{t('form.sizeBand', { band })}</option>)}
        </select>
      </Field>
      {withTaxId && (
        <>
          <Field label={t('form.country')} htmlFor={`${id}-country`} hint={t('form.countryHint')} required>
            <select id={`${id}-country`} className="biz-select" value={value.country_code} onChange={set('country_code')} required {...invalid('country_code')}>
              <option value="">{t('form.choose')}</option>
              {countries.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
            </select>
            {err('country_code')}
          </Field>
          <Field label={t('form.taxId')} htmlFor={`${id}-tax`} hint={t('form.taxIdHint')} required>
            <input id={`${id}-tax`} className="biz-input" value={value.tax_id} onChange={set('tax_id')} maxLength={40} autoComplete="off" spellCheck={false} required {...invalid('tax_id')} />
            {err('tax_id')}
          </Field>
        </>
      )}
      <Field label={t('form.industry')} htmlFor={`${id}-industry`}>
        <input id={`${id}-industry`} className="biz-input" value={value.industry} onChange={set('industry')} maxLength={80} />
      </Field>
      <Field label={t('form.city')} htmlFor={`${id}-city`}>
        <input id={`${id}-city`} className="biz-input" value={value.city} onChange={set('city')} maxLength={120} autoComplete="address-level2" />
      </Field>
      <div className="sm:col-span-2">
        <Field label={t('form.website')} htmlFor={`${id}-web`} hint={t('form.websiteHint')}>
          <input id={`${id}-web`} className="biz-input" type="url" inputMode="url" value={value.website_url} onChange={set('website_url')} maxLength={300} placeholder="https://" {...invalid('website_url')} />
          {err('website_url')}
        </Field>
      </div>
      <div className="sm:col-span-2">
        <Field label={t('form.description')} htmlFor={`${id}-desc`} hint={t('form.descriptionHint', { count: 2000 - value.description.length })}>
          <textarea id={`${id}-desc`} className="biz-textarea" rows={4} value={value.description} onChange={set('description')} maxLength={2000} {...invalid('description')} />
          {err('description')}
        </Field>
      </div>
    </div>
  );
}

/** Empty strings become null, so optional fields are stored as "not given", not as "". */
export function optional(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}
