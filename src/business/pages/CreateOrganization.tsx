import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useBusiness } from '../BusinessContext';
import { rpc } from '../api';
import { EMPTY_ORGANIZATION, OrganizationForm, optional, organizationFormErrors, type OrganizationFormValue } from '../OrganizationForm';
import { Card, ErrorNote, Notice, PageHeader } from '../ui';
import { LocationCapture, type CapturedLocation } from '../LocationCapture';
import { useBusinessT } from '../i18n';

export function CreateOrganization() {
  const { refresh, selectOrganization, bootstrap } = useBusiness();
  const { t } = useBusinessT();
  const navigate = useNavigate();
  const [value, setValue] = useState<OrganizationFormValue>(EMPTY_ORGANIZATION);
  const [errors, setErrors] = useState<ReturnType<typeof organizationFormErrors>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [location, setLocation] = useState<CapturedLocation | null>(null);
  const locationRequired = bootstrap?.flags['business.organizations.requireLocation'] === true;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found = organizationFormErrors(value, true);
    setErrors(found);
    if (Object.keys(found).length) return;
    if (locationRequired && !location) {
      setError(t('location.needed'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await rpc<{ id: string }>('business_create_organization', {
        p_name: value.name.trim(),
        p_legal_name: value.legal_name.trim(),
        p_org_type: value.org_type,
        p_country_code: value.country_code,
        p_tax_id: value.tax_id,
        p_industry: optional(value.industry),
        p_size_band: optional(value.size_band),
        p_city: optional(value.city),
        p_website_url: optional(value.website_url),
        p_description: optional(value.description),
        ...(location ? {
          p_latitude: location.latitude,
          p_longitude: location.longitude,
          p_accuracy_m: location.accuracy,
          p_located_at: location.at,
        } : {}),
      });
      selectOrganization(created.id);
      await refresh();
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  if (!bootstrap?.access.can_create_organization) {
    return <Notice tone="warning">{t('create.notAllowed')}</Notice>;
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5" data-testid="business-create-organization">
      <PageHeader title={t('create.title')} description={t('create.description')} />
      <Card>
        <OrganizationForm value={value} onChange={setValue} withTaxId errors={errors} />
      </Card>
      <Card>
        <LocationCapture required={locationRequired} onChange={setLocation} />
      </Card>
      <Notice icon={<Lock className="mt-0.5 h-4 w-4 shrink-0 text-biz-accent-text" aria-hidden="true" />}>{t('create.taxIdPrivacy')}</Notice>
      <ErrorNote message={error} />
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="biz-btn" onClick={() => navigate(-1)} disabled={busy}>{t('common.cancel')}</button>
        <button type="submit" className="biz-btn-primary" data-guide="biz-org-submit" disabled={busy}>{busy ? t('common.saving') : t('create.submit')}</button>
      </div>
    </form>
  );
}
