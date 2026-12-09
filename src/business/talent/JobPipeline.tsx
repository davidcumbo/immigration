import { useMemo, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FileText, Pencil } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { rpc } from '../api';
import { Avatar, Card, Dialog, DialogCancelButton, DialogPrimaryButton, EmptyState, ErrorNote, Field, Notice, PageHeader, Spinner, Tabs } from '../ui';
import { countryName, formatDate } from '../format';
import { useBusinessT } from '../i18n';
import { ALL_STAGES, type ApplicationRow, type JobStatus, type Stage, type TalentJob } from './types';
import { JobStatusBadge, StageBadge } from './shared';
import { PromoteWithAds } from './PromoteWithAds';
import { PlanGate, usePlanGate } from '../plans/PlanGate';

const NEXT_STATUS: Record<JobStatus, JobStatus[]> = { DRAFT: ['OPEN', 'CLOSED'], OPEN: ['PAUSED', 'CLOSED'], PAUSED: ['OPEN', 'CLOSED'], CLOSED: [] };

function plusDaysIsoDate(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** CLOSED → OPEN with an optional new closes_at (required path when the previous date expired). */
function ReopenJobDialog({
  open, job, onClose, onDone,
}: {
  open: boolean;
  job: TalentJob;
  onClose(): void;
  onDone(): void;
}) {
  const { organization } = useBusiness();
  const { t } = useBusinessT();
  const expired = Boolean(job.closes_at && new Date(job.closes_at).getTime() <= Date.now());
  const suggested = useMemo(() => plusDaysIsoDate(30), []);
  const [closesAt, setClosesAt] = useState(() => (expired ? suggested : (job.closes_at ? job.closes_at.slice(0, 10) : '')));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await rpc('business_talent_reopen_job', {
        p_org_id: organization!.id,
        p_job_id: job.id,
        p_closes_at: closesAt ? new Date(`${closesAt}T23:59:59`).toISOString() : null,
      });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} title={t('talent.reopenJobTitle')} onClose={onClose}
      footer={<>
        <DialogCancelButton onClick={onClose} label={t('common.cancel')} />
        <DialogPrimaryButton
          type="submit"
          form="biz-reopen-job"
          label={busy ? t('common.saving') : t('talent.reopenJobConfirm')}
          disabled={busy}
          busy={busy}
          icon="check"
        />
      </>}>
      <form id="biz-reopen-job" onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-sm text-biz-text-2">{t('talent.reopenJobDesc')}</p>
        {expired && <Notice tone="info">{t('talent.reopenJobExpiredHint')}</Notice>}
        <Field label={t('talent.field.closesAt')} htmlFor="reopen-closes" hint={t('talent.field.closesAtHint')}>
          <input id="reopen-closes" className="biz-input" type="date" value={closesAt}
            min={plusDaysIsoDate(0)} max={plusDaysIsoDate(366)}
            onChange={(e) => setClosesAt(e.target.value)} />
        </Field>
        <ErrorNote message={error} />
      </form>
    </Dialog>
  );
}

export function JobPipeline() {
  const { id } = useParams();
  const { organization, can } = useBusiness();
  const { t } = useBusinessT();
  const args = organization && id ? { p_org_id: organization.id, p_job_id: id } : null;
  const job = useRpc<TalentJob>('business_talent_get_job', args);
  const applications = useRpc<ApplicationRow[]>('business_talent_list_applications', args);
  const [stage, setStage] = useState<Stage | 'ALL'>('ALL');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reopening, setReopening] = useState(false);
  const manage = can('talent.manage');
  // Publishing or reopening needs a plan once plans are on; pausing and closing never do.
  const planStops = usePlanGate('jobs');

  if (job.error) return <ErrorNote message={job.error} onRetry={job.reload} />;
  if (!job.data) return <Spinner />;

  async function setStatus(status: JobStatus) {
    setBusy(true);
    setError(null);
    try {
      await rpc('business_talent_set_job_status', { p_org_id: organization!.id, p_job_id: id, p_status: status });
      job.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  const rows = applications.data ?? [];
  const counts = rows.reduce<Record<string, number>>((acc, row) => ({ ...acc, [row.stage]: (acc[row.stage] ?? 0) + 1 }), {});
  const shown = stage === 'ALL' ? rows : rows.filter((row) => row.stage === stage);
  const statusLabel = (next: JobStatus) => t(`talent.action.${job.data!.status === 'DRAFT' && next === 'OPEN' ? 'publish' : next}`);

  return (
    <div className="flex flex-col gap-5" data-testid="business-talent-job">
      <PageHeader eyebrow={<Link to="/jobs" className="hover:underline">{t('nav.jobs')}</Link>} title={job.data.title}
        description={<span className="flex flex-wrap items-center gap-2">
          <span>{[job.data.city, countryName(job.data.country_code)].filter(Boolean).join(', ')} · {t(`talent.workplace.${job.data.workplace}`)}</span>
          <JobStatusBadge status={job.data.status} />
        </span>}
        actions={manage && (
          <>
            {job.data.status === 'OPEN' && <PromoteWithAds jobId={job.data.id} />}
            <Link to={`/jobs/${job.data.id}/edit`} className="biz-btn"><Pencil className="h-4 w-4" aria-hidden="true" />{t('talent.edit')}</Link>
            {job.data.status === 'CLOSED' && (
              <button type="button" className="biz-btn-primary" disabled={busy || planStops !== null}
                data-testid="business-talent-reopen"
                onClick={() => setReopening(true)}>
                {t('talent.reopenJob')}
              </button>
            )}
            {NEXT_STATUS[job.data.status].map((next) => (
              <button key={next} type="button" className={next === 'OPEN' ? 'biz-btn-primary' : 'biz-btn'} disabled={busy || (next === 'OPEN' && planStops !== null)}
                onClick={() => { if (next !== 'CLOSED' || window.confirm(t('talent.closeConfirm'))) void setStatus(next); }}>
                {statusLabel(next)}
              </button>
            ))}
          </>
        )} />
      {manage && job.data.status !== 'OPEN' && <PlanGate feature="jobs" />}
      <ErrorNote message={error} />
      {manage && job.data.status === 'CLOSED' && (
        <ReopenJobDialog
          open={reopening}
          job={job.data}
          onClose={() => setReopening(false)}
          onDone={() => { setReopening(false); job.reload(); applications.reload(); }}
        />
      )}
      <Card flush>
        <div className="px-4 pt-3">
          <Tabs<Stage | 'ALL'> label={t('talent.pipeline')} value={stage} onChange={setStage}
            tabs={[{ value: 'ALL' as const, label: t('talent.allStages', { count: rows.length }) },
              ...ALL_STAGES.map((s) => ({ value: s, label: `${t(`talent.stage.${s}`)} (${counts[s] ?? 0})` }))]} />
        </div>
        <ErrorNote message={applications.error} onRetry={applications.reload} />
        {!applications.data && !applications.error ? <Spinner /> : shown.length === 0 ? (
          <EmptyState title={job.data.status === 'DRAFT' ? t('talent.draftNoApplications') : t('talent.noApplications')} />
        ) : (
          <ul className="divide-y divide-biz-border">
            {shown.map((row) => (
              <li key={row.id}>
                <Link to={`/jobs/applications/${row.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-biz-hover">
                  <span className="flex min-w-0 items-center gap-3">
                    <Avatar name={row.candidate.full_name} url={row.candidate.avatar_url} size={36} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold text-biz-text">{row.candidate.full_name ?? t('members.unnamed')}</span>
                      <span className="block truncate text-xs text-biz-muted">
                        {[row.candidate.profession, row.candidate.current_city ?? row.candidate.country].filter(Boolean).join(' · ')}
                        {' · '}{t('talent.appliedOn', { date: formatDate(row.created_at) })}
                      </span>
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    {row.has_cv && <FileText className="h-4 w-4 text-biz-muted" aria-label={t('talent.hasCv')} />}
                    <StageBadge stage={row.stage} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
