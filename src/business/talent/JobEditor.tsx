import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { rpc } from '../api';
import { Card, ErrorNote, Field, FieldError, Notice, PageHeader, Spinner } from '../ui';
import { countryOptions } from '../format';
import { useBusinessT } from '../i18n';
import { EMPLOYMENT_TYPES, SALARY_PERIODS, WORKPLACES, type TalentJob } from './types';

interface JobForm {
  title: string; description: string; employment_type: string; workplace: string; country_code: string; city: string;
  salary_min: string; salary_max: string; salary_currency: string; salary_period: string;
  visa_sponsorship: boolean; relocation_support: boolean; closes_at: string;
}

const EMPTY: JobForm = {
  title: '', description: '', employment_type: 'FULL_TIME', workplace: 'ONSITE', country_code: '', city: '',
  salary_min: '', salary_max: '', salary_currency: 'EUR', salary_period: 'MONTH',
  visa_sponsorship: false, relocation_support: false, closes_at: '',
};

/** Mirrors the database rule (talent_jobs_no_external_apply) for early feedback; the database decides. */
export const EXTERNAL_APPLY_RE = /(https?:\/\/|www\.|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/i;

function fromJob(job: TalentJob): JobForm {
  return {
    title: job.title, description: job.description, employment_type: job.employment_type, workplace: job.workplace,
    country_code: job.country_code, city: job.city ?? '',
    salary_min: job.salary_min?.toString() ?? '', salary_max: job.salary_max?.toString() ?? '',
    salary_currency: job.salary_currency ?? 'EUR', salary_period: job.salary_period ?? 'MONTH',
    visa_sponsorship: job.visa_sponsorship, relocation_support: job.relocation_support,
    closes_at: job.closes_at ? job.closes_at.slice(0, 10) : '',
  };
}

export function JobEditor() {
  const { id } = useParams();
  const { organization } = useBusiness();
  const { t, language } = useBusinessT();
  const navigate = useNavigate();
  const existing = useRpc<TalentJob>('business_talent_get_job', organization && id ? { p_org_id: organization.id, p_job_id: id } : null);
  const [form, setForm] = useState<JobForm>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const countries = useMemo(() => countryOptions(), [language]);
  useEffect(() => { if (existing.data) setForm(fromJob(existing.data)); }, [existing.data]);

  if (!organization) return null;
  if (id && existing.error) return <ErrorNote message={existing.error} onRetry={existing.reload} />;
  if (id && !existing.data) return <Spinner />;

  const set = <K extends keyof JobForm>(key: K, value: JobForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const external = EXTERNAL_APPLY_RE.test(`${form.title} ${form.description}`);
  const hasSalary = form.salary_min.trim() !== '' || form.salary_max.trim() !== '';
  const number = (value: string) => (value.trim() === '' ? null : Math.round(Number(value)));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (external) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await rpc<{ id: string }>('business_talent_save_job', {
        p_org_id: organization!.id, p_job_id: id ?? null,
        p_title: form.title.trim(), p_description: form.description.trim(),
        p_employment_type: form.employment_type, p_workplace: form.workplace, p_country_code: form.country_code,
        p_city: form.city.trim() || null,
        p_salary_min: number(form.salary_min), p_salary_max: number(form.salary_max),
        p_salary_currency: hasSalary ? form.salary_currency : null, p_salary_period: hasSalary ? form.salary_period : null,
        p_visa_sponsorship: form.visa_sponsorship, p_relocation_support: form.relocation_support,
        p_closes_at: form.closes_at ? new Date(`${form.closes_at}T23:59:59`).toISOString() : null,
      });
      navigate(`/talent/jobs/${saved.id}`, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5" data-testid="business-talent-editor">
      <PageHeader title={id ? t('talent.editJob') : t('talent.newJob')} description={t('talent.editorDescription')} />
      <Card>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label={t('talent.field.title')} htmlFor="job-title" required>
              <input id="job-title" className="biz-input" value={form.title} onChange={(e) => set('title', e.target.value)} maxLength={120} required />
            </Field>
          </div>
          <Field label={t('talent.field.type')} htmlFor="job-type" required>
            <select id="job-type" className="biz-select" value={form.employment_type} onChange={(e) => set('employment_type', e.target.value)}>
              {EMPLOYMENT_TYPES.map((v) => <option key={v} value={v}>{t(`talent.type.${v}`)}</option>)}
            </select>
          </Field>
          <Field label={t('talent.field.workplace')} htmlFor="job-workplace" required>
            <select id="job-workplace" className="biz-select" value={form.workplace} onChange={(e) => set('workplace', e.target.value)}>
              {WORKPLACES.map((v) => <option key={v} value={v}>{t(`talent.workplace.${v}`)}</option>)}
            </select>
          </Field>
          <Field label={t('form.country')} htmlFor="job-country" required>
            <select id="job-country" className="biz-select" value={form.country_code} onChange={(e) => set('country_code', e.target.value)} required>
              <option value="">{t('form.choose')}</option>
              {countries.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
            </select>
          </Field>
          <Field label={t('form.city')} htmlFor="job-city">
            <input id="job-city" className="biz-input" value={form.city} onChange={(e) => set('city', e.target.value)} maxLength={120} />
          </Field>
          <div className="sm:col-span-2">
            <Field label={t('talent.field.description')} htmlFor="job-desc" hint={t('talent.field.descriptionHint')} required>
              <textarea id="job-desc" className="biz-textarea" rows={10} value={form.description} onChange={(e) => set('description', e.target.value)} maxLength={10000} required
                aria-invalid={external || undefined} aria-describedby={external ? 'job-desc-error' : undefined} />
            </Field>
            {external && <FieldError id="job-desc-error">{t('talent.noExternalApply')}</FieldError>}
          </div>
        </div>
      </Card>
      <Card title={t('talent.salary')} description={t('talent.salaryDescription')}>
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label={t('talent.field.salaryMin')} htmlFor="job-smin">
            <input id="job-smin" className="biz-input" type="number" min={0} inputMode="numeric" value={form.salary_min} onChange={(e) => set('salary_min', e.target.value)} />
          </Field>
          <Field label={t('talent.field.salaryMax')} htmlFor="job-smax">
            <input id="job-smax" className="biz-input" type="number" min={0} inputMode="numeric" value={form.salary_max} onChange={(e) => set('salary_max', e.target.value)} />
          </Field>
          <Field label={t('talent.field.currency')} htmlFor="job-cur">
            <input id="job-cur" className="biz-input uppercase" value={form.salary_currency} maxLength={3} onChange={(e) => set('salary_currency', e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} />
          </Field>
          <Field label={t('talent.field.period')} htmlFor="job-period">
            <select id="job-period" className="biz-select" value={form.salary_period} onChange={(e) => set('salary_period', e.target.value)}>
              {SALARY_PERIODS.map((v) => <option key={v} value={v}>{t(`talent.period.${v}`)}</option>)}
            </select>
          </Field>
        </div>
      </Card>
      <Card title={t('talent.support')}>
        <div className="flex flex-col gap-3">
          <label className="flex items-center gap-2 text-sm text-biz-text">
            <input type="checkbox" className="biz-checkbox" checked={form.visa_sponsorship} onChange={(e) => set('visa_sponsorship', e.target.checked)} />
            {t('talent.field.visa')}
          </label>
          <label className="flex items-center gap-2 text-sm text-biz-text">
            <input type="checkbox" className="biz-checkbox" checked={form.relocation_support} onChange={(e) => set('relocation_support', e.target.checked)} />
            {t('talent.field.relocation')}
          </label>
          <div className="max-w-xs">
            <Field label={t('talent.field.closesAt')} htmlFor="job-closes" hint={t('talent.field.closesAtHint')}>
              <input id="job-closes" className="biz-input" type="date" value={form.closes_at} onChange={(e) => set('closes_at', e.target.value)} />
            </Field>
          </div>
        </div>
      </Card>
      <Notice icon={<ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-biz-accent-text" aria-hidden="true" />}>{t('talent.applyInsideHimmih')}</Notice>
      <ErrorNote message={error} />
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="biz-btn" onClick={() => navigate(-1)} disabled={busy}>{t('common.cancel')}</button>
        <button type="submit" className="biz-btn-primary" disabled={busy || external}>{busy ? t('common.saving') : t('talent.saveDraft')}</button>
      </div>
    </form>
  );
}
