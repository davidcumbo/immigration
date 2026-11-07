import { Link } from 'react-router-dom';
import { CalendarClock, Plus } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { Card, EmptyState, ErrorNote, Notice, PageHeader, Spinner, Stat } from '../ui';
import { countryName, formatDate, formatDateTime } from '../format';
import { useBusinessT } from '../i18n';
import type { TalentJobRow, TalentSummary } from './types';
import { PlanGate } from '../plans/PlanGate';
import { JobStatusBadge } from './shared';

export function TalentHome() {
  const { organization, can } = useBusiness();
  const { t } = useBusinessT();
  const args = organization ? { p_org_id: organization.id } : null;
  const summary = useRpc<TalentSummary>('business_talent_summary', args);
  const jobs = useRpc<TalentJobRow[]>('business_talent_list_jobs', args);
  const manage = can('talent.manage');
  const verified = organization?.verification_status === 'VERIFIED';
  const active = (stage: string) => summary.data?.applications[stage as keyof TalentSummary['applications']] ?? 0;

  return (
    <div className="flex flex-col gap-5" data-testid="business-talent">
      <PageHeader title={t('nav.jobs')} description={t('talent.description')}
        actions={manage && <Link to="/jobs/new" className="biz-btn-primary" data-guide="biz-new-job"><Plus className="h-4 w-4" aria-hidden="true" />{t('talent.newJob')}</Link>} />
      {!verified && manage && <Notice tone="info">{t('talent.verifyToPublish')} <Link to="/verification" className="font-bold underline">{t('nav.verification')}</Link></Notice>}
      {verified && manage && <PlanGate feature="jobs" />}
      <ErrorNote message={summary.error ?? jobs.error} onRetry={() => { summary.reload(); jobs.reload(); }} />
      {summary.data && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label={t('talent.stat.openJobs')} value={summary.data.jobs.OPEN ?? 0} />
          <Stat label={t('talent.stat.newApplications')} value={active('APPLIED')} />
          <Stat label={t('talent.stat.inProcess')} value={active('SCREENING') + active('INTERVIEW') + active('OFFER')} />
          <Stat label={t('talent.stat.hired')} value={active('HIRED')} />
        </div>
      )}
      {summary.data && summary.data.upcoming_interviews.length > 0 && (
        <Card title={t('talent.upcoming')} flush>
          <ul className="divide-y divide-biz-border">
            {summary.data.upcoming_interviews.map((interview) => (
              <li key={interview.id}>
                <Link to={`/jobs/applications/${interview.application_id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-biz-hover">
                  <CalendarClock className="h-4 w-4 shrink-0 text-biz-accent-text" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-biz-text">{interview.candidate ?? t('members.unnamed')}</span>
                    <span className="block truncate text-xs text-biz-muted">{interview.job} · {t(`talent.mode.${interview.mode}`)}</span>
                  </span>
                  <time className="shrink-0 text-xs text-biz-muted" dateTime={interview.scheduled_at}>{formatDateTime(interview.scheduled_at)}</time>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {!jobs.data && !jobs.error ? <Spinner /> : jobs.data && (
        <Card title={t('talent.jobs')} flush>
          {jobs.data.length === 0 ? (
            <EmptyState title={t('talent.noJobs')} body={t('talent.noJobsBody')}
              action={manage && <Link to="/jobs/new" className="biz-btn-primary">{t('talent.newJob')}</Link>} />
          ) : (
            <ul className="divide-y divide-biz-border">
              {jobs.data.map((job) => (
                <li key={job.id}>
                  <Link to={`/jobs/${job.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-biz-hover">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold text-biz-text">{job.title}</span>
                      <span className="block truncate text-xs text-biz-muted">
                        {[job.city, countryName(job.country_code)].filter(Boolean).join(', ')} · {t(`talent.workplace.${job.workplace}`)}
                        {job.published_at ? ` · ${t('talent.publishedOn', { date: formatDate(job.published_at) })}` : ''}
                      </span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="text-xs text-biz-text-2">{t('talent.applicationsCount', { count: job.applications_count })}</span>
                      <JobStatusBadge status={job.status} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
