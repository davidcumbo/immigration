import { Card, EmptyState } from '../ui';
import { countryName, formatDate, formatDateTime } from '../format';
import { useBusinessT } from '../i18n';
import type { SharedDashboard } from './types';
import { money } from './shared';

const JOURNEY_STAGES = new Set([
  'planning', 'passport', 'gather_documents', 'apply_visa', 'interview_biometrics',
  'consular_review', 'receive_visa', 'prepare_trip', 'checkin_boarding',
  'immigration_destination', 'country_entry',
]);

function stageLabel(t: (key: string) => string, stage: string | null | undefined): string | null {
  if (!stage) return null;
  if (JOURNEY_STAGES.has(stage)) return t(`relocation.journeyStage.${stage}`);
  return stage;
}

/**
 * Live mirror of the person's Relocação dashboard (Painel de Viagem) — only rendered
 * after they grant access. Case-only org tools stay outside this block.
 */
export function CaseJourneyDashboard({ dashboard }: { dashboard: SharedDashboard }) {
  const { t } = useBusinessT();
  const profile = dashboard.profile;
  const journeyStage = stageLabel(t, profile?.current_stage);
  const tasks = dashboard.tasks;
  const docs = dashboard.documents;
  const budget = dashboard.budget;
  const milestones = dashboard.milestones;

  return (
    <section className="flex flex-col gap-5" data-testid="case-journey-dashboard" aria-label={t('relocation.journeyMirrorTitle')}>
      <div>
        <h2 className="text-base font-extrabold text-biz-text">{t('relocation.journeyMirrorTitle')}</h2>
        <p className="mt-1 text-sm text-biz-muted">{t('relocation.journeyMirrorBody')}</p>
      </div>

      <Card title={t('relocation.journeyOverview')}>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-semibold text-biz-muted">{t('relocation.field.originCountry')}</dt>
            <dd className="font-bold text-biz-text">{profile?.origin_country ? countryName(profile.origin_country) : '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-biz-muted">{t('relocation.field.destinationCountry')}</dt>
            <dd className="font-bold text-biz-text">
              {profile?.destination_country ? countryName(profile.destination_country) : '—'}
              {profile?.current_city ? ` (${profile.current_city})` : ''}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-biz-muted">{t('advocacia.casos.goalType')}</dt>
            <dd className="font-bold text-biz-text">{profile?.goal_type ?? profile?.purpose ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-biz-muted">{t('advocacia.casos.visaType')}</dt>
            <dd className="font-bold text-biz-text">{profile?.visa_type ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-biz-muted">{t('relocation.journeyStageLabel')}</dt>
            <dd className="font-bold text-biz-text">{journeyStage ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-biz-muted">{t('relocation.field.targetDate')}</dt>
            <dd className="font-bold text-biz-text">{profile?.travel_date ? formatDate(profile.travel_date) : t('relocation.noTarget')}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-biz-muted">{t('relocation.field.roleTitle')}</dt>
            <dd className="font-bold text-biz-text">{profile?.current_job_title ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-biz-muted">{t('relocation.journeyBudgetInitial')}</dt>
            <dd className="font-bold text-biz-text">{money(profile?.initial_budget ?? null, profile?.budget_currency ?? null)}</dd>
          </div>
          {profile?.timeline ? (
            <div className="sm:col-span-2">
              <dt className="text-xs font-semibold text-biz-muted">{t('relocation.journeyTimeline')}</dt>
              <dd className="font-bold text-biz-text">{profile.timeline}</dd>
            </div>
          ) : null}
        </dl>
        <div className="mt-4">
          <p className="text-xs font-semibold text-biz-muted">{t('relocation.progress')}</p>
          <div className="mt-2 flex items-center gap-3">
            <div
              className="h-2 flex-1 overflow-hidden rounded-full bg-biz-surface-2"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={tasks.progress_percent}
              aria-label={t('relocation.progress')}
            >
              <div className="h-full bg-biz-accent" style={{ width: `${Math.min(100, Math.max(0, tasks.progress_percent))}%` }} />
            </div>
            <span className="text-sm font-extrabold text-biz-text">{tasks.progress_percent}%</span>
          </div>
          <p className="mt-2 text-sm text-biz-text-2">
            {t('relocation.progressTasks', { done: tasks.done, total: tasks.total })}
            {tasks.overdue > 0 ? ` · ${t('relocation.progressOverdue', { count: tasks.overdue })}` : ''}
          </p>
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title={t('relocation.journeyTasks')} description={t('relocation.journeyTasksBody')} flush>
          {tasks.items.length === 0 ? (
            <EmptyState title={t('relocation.journeyTasksEmpty')} />
          ) : (
            <ul className="divide-y divide-biz-border">
              {tasks.items.map((task) => (
                <li key={task.id} className="flex flex-wrap items-center gap-2 px-4 py-3">
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-sm font-bold ${task.status === 'done' ? 'text-biz-muted line-through' : 'text-biz-text'}`}>{task.title}</span>
                    <span className="block text-xs text-biz-muted">
                      {task.due_date ? t('relocation.taskDueOn', { date: formatDate(task.due_date) }) : t('relocation.taskNoDue')}
                      {stageLabel(t, task.stage) ? ` · ${stageLabel(t, task.stage)}` : ''}
                    </span>
                  </span>
                  <span className="rounded-full border border-biz-border px-2 py-0.5 text-xs font-semibold text-biz-text-2">{task.status}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={t('relocation.journeyDocuments')} description={t('relocation.journeyDocumentsBody')} flush>
          <div className="flex flex-wrap gap-2 border-b border-biz-border px-4 py-3 text-xs font-semibold text-biz-muted">
            <span>{t('relocation.journeyDocsTotal', { count: docs.total })}</span>
            <span>·</span>
            <span>{t('relocation.journeyDocsUploaded', { count: docs.uploaded })}</span>
            <span>·</span>
            <span>{t('relocation.journeyDocsApproved', { count: docs.approved })}</span>
            {docs.needs_correction > 0 ? <span>· {t('relocation.journeyDocsCorrection', { count: docs.needs_correction })}</span> : null}
          </div>
          {docs.items.length === 0 ? (
            <EmptyState title={t('relocation.journeyDocumentsEmpty')} />
          ) : (
            <ul className="divide-y divide-biz-border">
              {docs.items.map((doc) => (
                <li key={doc.id} className="flex flex-wrap items-center gap-2 px-4 py-3">
                  <span className="min-w-0 flex-1 truncate text-sm font-bold text-biz-text">{doc.title}</span>
                  <span className="rounded-full border border-biz-border px-2 py-0.5 text-xs font-semibold text-biz-text-2">{doc.status}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={t('relocation.journeyMoney')} description={t('relocation.journeyMoneyBody')}>
          {budget.items === 0 && budget.spent.length === 0 ? (
            <p className="text-sm text-biz-muted">{t('relocation.journeyMoneyEmpty')}</p>
          ) : (
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold text-biz-muted">{t('relocation.journeyPlanned')}</dt>
                <dd className="font-bold text-biz-text">
                  {budget.planned.length === 0
                    ? '—'
                    : budget.planned.map((row) => money(row.total, row.currency)).join(' · ')}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-biz-muted">{t('relocation.journeySpent')}</dt>
                <dd className="font-bold text-biz-text">
                  {budget.spent.length === 0
                    ? '—'
                    : budget.spent.map((row) => money(row.total, row.currency)).join(' · ')}
                </dd>
              </div>
              {budget.by_category.slice(0, 8).map((row) => (
                <div key={`${row.category}:${row.currency}`}>
                  <dt className="text-xs font-semibold text-biz-muted">{row.category}</dt>
                  <dd className="font-bold text-biz-text">{money(row.total, row.currency)}</dd>
                </div>
              ))}
            </dl>
          )}
        </Card>

        <Card title={t('relocation.journeyMilestones')} description={t('relocation.journeyMilestonesBody')} flush>
          <p className="border-b border-biz-border px-4 py-3 text-sm text-biz-text-2">
            {t('relocation.journeyMilestonesCount', { reached: milestones.reached, total: milestones.total })}
          </p>
          {milestones.upcoming.length === 0 ? (
            <EmptyState title={t('relocation.journeyMilestonesEmpty')} />
          ) : (
            <ul className="divide-y divide-biz-border">
              {milestones.upcoming.map((item) => (
                <li key={item.id} className="px-4 py-3">
                  <span className="block truncate text-sm font-bold text-biz-text">{item.title}</span>
                  <span className="block text-xs text-biz-muted">
                    {item.target_date ? formatDate(item.target_date) : t('relocation.noTarget')}
                    {stageLabel(t, item.stage) ? ` · ${stageLabel(t, item.stage)}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {dashboard.assessment ? (
        <Card title={t('relocation.journeyAssessment')}>
          <p className="text-sm text-biz-text">{dashboard.assessment.summary}</p>
          <p className="mt-2 text-xs text-biz-muted">
            {dashboard.assessment.destination_country}
            {dashboard.assessment.pathways > 0
              ? ` · ${t('relocation.journeyPathways', { count: dashboard.assessment.pathways })}`
              : ''}
            {dashboard.assessment.top
              ? ` · ${dashboard.assessment.top.name} (${dashboard.assessment.top.eligibility})`
              : ''}
          </p>
        </Card>
      ) : null}

      {dashboard.activity.length > 0 ? (
        <Card title={t('relocation.journeyActivity')} flush>
          <ul className="divide-y divide-biz-border">
            {dashboard.activity.map((event) => (
              <li key={event.id} className="px-4 py-3 text-sm">
                <span className="font-bold text-biz-text">{event.action}</span>
                <span className="text-biz-text-2"> · {event.entity}</span>
                <span className="mt-0.5 block text-xs text-biz-muted">{formatDateTime(event.created_at)}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </section>
  );
}
