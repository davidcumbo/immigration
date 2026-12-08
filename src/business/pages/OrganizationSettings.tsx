import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { Building2, Eye, EyeOff, Link2, Lock } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { rpc, uploadOrganizationImage } from '../api';
import { OrganizationForm, optional, organizationFormErrors, type OrganizationFormValue } from '../OrganizationForm';
import { Card, Dialog, DialogCancelButton, DialogPrimaryButton, ErrorNote, Field, Notice, PageHeader, Spinner } from '../ui';
import { countryName, countryOptions } from '../format';
import type { OrganizationDetail } from '../types';
import { useBusinessT } from '../i18n';
import { PlatformVersionFooter } from '../../lib/PlatformVersionFooter';
import type { PlatformLocale } from '../../lib/platformVersion';

function toForm(org: OrganizationDetail): OrganizationFormValue {
  return {
    name: org.name, legal_name: org.legal_name, org_type: org.org_type, country_code: org.country_code, tax_id: '',
    industry: org.industry ?? '', size_band: org.size_band ?? '', city: org.city ?? '', website_url: org.website_url ?? '',
    description: org.description ?? '',
  };
}

function ProfileCard({ org, onSaved }: { org: OrganizationDetail; onSaved(): void }) {
  const { refresh } = useBusiness();
  const { t } = useBusinessT();
  const [value, setValue] = useState(() => toForm(org));
  const [errors, setErrors] = useState<ReturnType<typeof organizationFormErrors>>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setValue(toForm(org)), [org]);
  const locked = org.verification_status === 'VERIFIED' || org.verification_status === 'PENDING';

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found = organizationFormErrors(value, false);
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await rpc('business_update_organization', {
        p_org_id: org.id, p_name: value.name.trim(), p_legal_name: value.legal_name.trim(), p_org_type: value.org_type,
        p_industry: optional(value.industry), p_size_band: optional(value.size_band), p_city: optional(value.city),
        p_website_url: optional(value.website_url), p_description: optional(value.description),
      });
      setSaved(true);
      onSaved();
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <Card title={t('settings.profile')} description={t('settings.profileDescription')}>
        <OrganizationForm value={value} onChange={(next) => { setValue(next); setSaved(false); }} withTaxId={false} legalNameLocked={locked} errors={errors} />
        <div className="mt-4 flex flex-col gap-3">
          <ErrorNote message={error} />
          {saved && <Notice tone="info">{t('common.saved')}</Notice>}
          <div className="flex justify-end">
            <button type="submit" className="biz-btn-primary" disabled={busy}>{busy ? t('common.saving') : t('common.save')}</button>
          </div>
        </div>
      </Card>
    </form>
  );
}

function TaxIdCard({ org, onChanged }: { org: OrganizationDetail; onChanged(): void }) {
  const { can, refresh } = useBusiness();
  const { t } = useBusinessT();
  const [revealed, setRevealed] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [country, setCountry] = useState(org.tax_id.country_code);
  const [taxId, setTaxId] = useState('');
  const [busy, setBusy] = useState(false);
  const countries = editing ? countryOptions() : [];

  // A revealed value is dropped as soon as it is not needed on screen any more.
  useEffect(() => {
    if (!revealed) return;
    const timer = window.setTimeout(() => setRevealed(null), 60_000);
    return () => window.clearTimeout(timer);
  }, [revealed]);

  async function reveal() {
    setError(null);
    try {
      const result = await rpc<{ tax_id: string }>('business_reveal_tax_id', { p_org_id: org.id });
      setRevealed(result.tax_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await rpc('business_update_tax_id', { p_org_id: org.id, p_country_code: country, p_tax_id: taxId });
      setEditing(false);
      setTaxId('');
      setRevealed(null);
      onChanged();
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={t('settings.taxId')} description={t('settings.taxIdDescription')}>
      <dl className="biz-dl">
        <dt>{t('form.country')}</dt><dd>{countryName(org.tax_id.country_code)}</dd>
        <dt>{t('form.taxId')}</dt>
        <dd className="flex flex-wrap items-center gap-2">
          <span className="font-mono">{revealed ?? org.tax_id.masked ?? '—'}</span>
          {can('taxid.reveal') && (revealed
            ? <button type="button" className="biz-btn h-8" onClick={() => setRevealed(null)}><EyeOff className="h-4 w-4" aria-hidden="true" />{t('settings.hide')}</button>
            : <button type="button" className="biz-btn h-8" onClick={reveal}><Eye className="h-4 w-4" aria-hidden="true" />{t('settings.reveal')}</button>)}
        </dd>
      </dl>
      <p className="mt-3 flex items-start gap-2 text-xs text-biz-muted"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />{t('settings.taxIdAudited')}</p>
      <div className="mt-3"><ErrorNote message={error} /></div>
      {can('taxid.manage') && (
        <div className="mt-3">
          <button type="button" className="biz-btn" onClick={() => setEditing(true)}>{t('settings.changeTaxId')}</button>
        </div>
      )}
      <Dialog open={editing} title={t('settings.changeTaxId')} onClose={() => setEditing(false)}
        footer={<>
          <DialogCancelButton onClick={() => setEditing(false)} label={t('common.cancel')} />
          <DialogPrimaryButton
            type="submit"
            form="biz-taxid"
            label={busy ? t('common.saving') : t('common.save')}
            disabled={busy || !taxId.trim()}
            busy={busy}
            icon="check"
          />
        </>}>
        <form id="biz-taxid" onSubmit={save} className="flex flex-col gap-4">
          <Notice tone="warning">{t('settings.changeTaxIdWarning')}</Notice>
          <Field label={t('form.country')} htmlFor="biz-tax-country" required>
            <select id="biz-tax-country" className="biz-select" value={country} onChange={(e) => setCountry(e.target.value)}>
              {countries.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
            </select>
          </Field>
          <Field label={t('form.taxId')} htmlFor="biz-tax-value" hint={t('form.taxIdHint')} required>
            <input id="biz-tax-value" className="biz-input" value={taxId} onChange={(e) => setTaxId(e.target.value)} maxLength={40} autoComplete="off" spellCheck={false} />
          </Field>
          <ErrorNote message={error} />
        </form>
      </Dialog>
    </Card>
  );
}

function PageLinkCard({ org, onChanged }: { org: OrganizationDetail; onChanged(): void }) {
  const { t } = useBusinessT();
  const pages = useRpc<Array<{ id: string; name: string | null }>>('business_my_pages', {});
  const [choice, setChoice] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function link(pageId: string | null) {
    setError(null);
    try {
      await rpc('business_link_page', { p_org_id: org.id, p_page_id: pageId });
      setChoice('');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    }
  }

  return (
    <Card title={t('settings.page')} description={t('settings.pageDescription')}>
      {org.page ? (
        <div className="biz-action-row px-0">
          <span className="biz-action-row-main flex min-w-0 items-center gap-2 text-sm font-bold text-biz-text">
            <Link2 className="h-4 w-4 shrink-0 text-biz-accent-text" aria-hidden="true" />
            <span className="min-w-0">{org.page.name ?? t('settings.untitledPage')}</span>
          </span>
          <div className="biz-action-row-actions">
            <button type="button" className="biz-btn" onClick={() => link(null)}>{t('settings.unlink')}</button>
          </div>
        </div>
      ) : pages.data && pages.data.length > 0 ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 max-w-full flex-1 sm:min-w-[14rem]">
            <Field label={t('settings.choosePage')} htmlFor="biz-page">
              <select id="biz-page" className="biz-select" value={choice} onChange={(e) => setChoice(e.target.value)}>
                <option value="">{t('form.choose')}</option>
                {pages.data.map((page) => <option key={page.id} value={page.id}>{page.name ?? t('settings.untitledPage')}</option>)}
              </select>
            </Field>
          </div>
          <button type="button" className="biz-btn-primary" disabled={!choice} onClick={() => link(choice)}>{t('settings.link')}</button>
        </div>
      ) : (
        <p className="text-sm text-biz-muted">{pages.loading ? t('common.loading') : t('settings.noPages')}</p>
      )}
      <div className="mt-3"><ErrorNote message={error ?? pages.error} /></div>
    </Card>
  );
}

/**
 * The pictures of the organization's page on HIMMIH: a round logo and a wide cover. Each upload is
 * compressed here, measured by the Worker, then saved at once with the other picture as it is.
 */
function BrandingCard({ org, onChanged }: { org: OrganizationDetail; onChanged(): void }) {
  const { t } = useBusinessT();
  const logoInput = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'logo' | 'cover' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save(next: { logo: string | null; cover: string | null }) {
    await rpc('business_set_org_branding', { p_org_id: org.id, p_logo_url: next.logo, p_cover_url: next.cover });
    onChanged();
  }

  async function upload(slot: 'logo' | 'cover', file: File | undefined) {
    if (!file) return;
    setBusy(slot);
    setError(null);
    try {
      const url = await uploadOrganizationImage(org.id, file);
      await save(slot === 'logo' ? { logo: url, cover: org.cover_url } : { logo: org.logo_url, cover: url });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(null);
    }
  }

  async function remove(slot: 'logo' | 'cover') {
    setBusy(slot);
    setError(null);
    try {
      await save(slot === 'logo' ? { logo: null, cover: org.cover_url } : { logo: org.logo_url, cover: null });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(null);
    }
  }

  const controls = (slot: 'logo' | 'cover', current: string | null, input: RefObject<HTMLInputElement | null>) => (
    <div className="flex flex-wrap items-center gap-2">
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1}
        aria-label={slot === 'logo' ? t('settings.logo') : t('settings.cover')}
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; void upload(slot, file); }} />
      <button type="button" className="biz-btn" disabled={busy !== null} onClick={() => input.current?.click()}>
        {busy === slot ? t('settings.uploadingPicture') : current ? t('settings.changePicture') : t('settings.uploadPicture')}
      </button>
      {current && (
        <button type="button" className="biz-btn" disabled={busy !== null} onClick={() => void remove(slot)}>{t('settings.removePicture')}</button>
      )}
    </div>
  );

  return (
    <Card title={t('settings.branding')} description={t('settings.brandingDescription')}>
      <div className="flex flex-col gap-5">
        <div>
          <p className="mb-2 text-sm font-bold text-biz-text">{t('settings.cover')}</p>
          <div className="mb-3 aspect-[16/6] w-full overflow-hidden rounded-xl border border-biz-border bg-biz-surface-2">
            {org.cover_url && <img src={org.cover_url} alt="" className="h-full w-full object-cover" />}
          </div>
          {controls('cover', org.cover_url, coverInput)}
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-full border border-biz-border bg-biz-surface-2">
            {org.logo_url
              ? <img src={org.logo_url} alt="" className="h-full w-full object-cover" />
              : <Building2 className="h-7 w-7 text-biz-muted" aria-hidden="true" />}
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-sm font-bold text-biz-text">{t('settings.logo')}</p>
            {controls('logo', org.logo_url, logoInput)}
          </div>
        </div>
        <p className="text-xs text-biz-muted">{t('settings.pictureHint')}</p>
        <ErrorNote message={error} />
      </div>
    </Card>
  );
}

function CloseCard({ org }: { org: OrganizationDetail }) {
  const { refresh } = useBusiness();
  const { t } = useBusinessT();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function close() {
    setError(null);
    try {
      await rpc('business_close_organization', { p_org_id: org.id });
      setOpen(false);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    }
  }

  return (
    <Card title={t('settings.close')} description={t('settings.closeDescription')}>
      <button type="button" className="biz-btn" onClick={() => setOpen(true)}>{t('settings.closeButton')}</button>
      <Dialog open={open} title={t('settings.closeTitle')} onClose={() => setOpen(false)}
        footer={<>
          <DialogCancelButton onClick={() => setOpen(false)} label={t('common.cancel')} />
          <DialogPrimaryButton
            label={t('settings.closeButton')}
            disabled={confirm.trim() !== org.name}
            onClick={close}
            icon="check"
          />
        </>}>
        <p className="text-sm text-biz-text-2">{t('settings.closeBody')}</p>
        <div className="mt-4">
          <Field label={t('settings.closeConfirm', { name: org.name })} htmlFor="biz-close-confirm">
            <input id="biz-close-confirm" className="biz-input" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
          </Field>
        </div>
        <div className="mt-3"><ErrorNote message={error} /></div>
      </Dialog>
    </Card>
  );
}

export function OrganizationSettings() {
  const { organization, can } = useBusiness();
  const { t, language } = useBusinessT();
  const detail = useRpc<OrganizationDetail>('business_get_organization', organization ? { p_org_id: organization.id } : null);
  const org = detail.data;
  if (detail.error) return <ErrorNote message={detail.error} onRetry={detail.reload} />;
  if (!org) return <Spinner />;
  const manage = can('org.manage');

  return (
    <div className="flex flex-col gap-5" data-testid="business-organization">
      <PageHeader title={t('settings.title')} description={manage ? t('settings.description') : t('settings.readOnly')} />
      {manage ? <ProfileCard org={org} onSaved={detail.reload} /> : (
        <Card title={t('settings.profile')}>
          <dl className="biz-dl">
            <dt>{t('form.name')}</dt><dd>{org.name}</dd>
            <dt>{t('form.legalName')}</dt><dd>{org.legal_name}</dd>
            <dt>{t('form.country')}</dt><dd>{countryName(org.country_code)}</dd>
            {org.website_url && <><dt>{t('form.website')}</dt><dd>{org.website_url}</dd></>}
            {org.description && <><dt>{t('form.description')}</dt><dd className="whitespace-pre-line">{org.description}</dd></>}
          </dl>
        </Card>
      )}
      {manage && <BrandingCard org={org} onChanged={detail.reload} />}
      <TaxIdCard org={org} onChanged={detail.reload} />
      {manage && <PageLinkCard org={org} onChanged={detail.reload} />}
      {can('org.close') && <CloseCard org={org} />}
      <PlatformVersionFooter language={(language as PlatformLocale) || 'en'} productLine="Business" />
    </div>
  );
}
