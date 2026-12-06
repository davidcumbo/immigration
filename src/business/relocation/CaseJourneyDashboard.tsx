import type { ReactNode } from 'react';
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

function yesNo(t: (key: string) => string, value: boolean | null | undefined): string {
  if (value === true) return t('relocation.yes');
  if (value === false) return t('relocation.no');
  return '—';
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold text-biz-muted">{label}</dt>
      <dd className="font-bold text-biz-text">{value ?? '—'}</dd>
    </div>
  );
}

/**
 * Live mirror of the person's full Painel de Viagem — only after they grant access.
 * Organization stage / checklist / notes stay outside this block.
 */
export function CaseJourneyDashboard({ dashboard }: { dashboard: SharedDashboard }) {
  const { t } = useBusinessT();
  const profile = dashboard.profile;
  const journeyStage = stageLabel(t, profile?.current_stage);
  const tasks = dashboard.tasks;
  const docs = dashboard.documents;
  const budget = {
    planned_items: [] as SharedDashboard['budget']['planned_items'],
    expenses: [] as SharedDashboard['budget']['expenses'],
    ...dashboard.budget,
  };
  const milestones = {
    reached_items: [] as SharedDashboard['milestones']['reached_items'],
    ...dashboard.milestones,
  };
  const logistics = dashboard.logistics ?? {
    packing: { total: 0, packed: 0, items: [] },
    arrival: { total: 0, done: 0, items: [] },
    contacts: [],
  };
  const pendingTasks = tasks.items.filter((item) => item.status !== 'done');
  const doneTasks = tasks.items.filter((item) => item.status === 'done');

  return (
    <section className="flex flex-col gap-5" data-testid="case-journey-dashboard" aria-label={t('relocation.journeyMirrorTitle')}>
      <div>
        <h2 className="text-base font-extrabold text-biz-text">{t('relocation.journeyMirrorTitle')}</h2>
        <p className="mt-1 text-sm text-biz-muted">{t('relocation.journeyMirrorBody')}</p>
      </div>

      <Card title={t('relocation.journeyOverview')}>
        <div className="mb-4">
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
            {journeyStage ? ` · ${journeyStage}` : ''}
          </p>
          <div className="mt-2 flex flex-wrap gap-2 text-xs font-semibold text-biz-muted">
            <span>{t('relocation.journeyTaskTodo', { count: tasks.todo })}</span>
            <span>·</span>
            <span>{t('relocation.journeyTaskInProgress', { count: tasks.in_progress })}</span>
            {tasks.blocked > 0 ? <span>· {t('relocation.journeyTaskBlocked', { count: tasks.blocked })}</span> : null}
          </div>
        </div>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <Fact label={t('relocation.field.originCountry')} value={profile?.origin_country ? countryName(profile.origin_country) : '—'} />
          <Fact
            label={t('relocation.field.destinationCountry')}
            value={`${profile?.destination_country ? countryName(profile.destination_country) : '—'}${profile?.current_city ? ` (${profile.current_city})` : ''}`}
          />
          <Fact label={t('advocacia.casos.goalType')} value={profile?.goal_type ?? profile?.purpose ?? '—'} />
          <Fact label={t('advocacia.casos.visaType')} value={profile?.visa_type ?? '—'} />
          <Fact label={t('relocation.journeyStageLabel')} value={journeyStage ?? '—'} />
          <Fact label={t('relocation.journeyPlanningStage')} value={profile?.planning_stage ?? '—'} />
          <Fact label={t('relocation.field.targetDate')} value={profile?.travel_date ? formatDate(profile.travel_date) : t('relocation.noTarget')} />
          <Fact label={t('relocation.journeyTimeline')} value={profile?.timeline ?? '—'} />
        </dl>
      </Card>

      <Card title={t('relocation.journeyDossier')}>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <Fact label={t('relocation.journeyFullName')} value={profile?.full_name ?? '—'} />
          <Fact label={t('relocation.journeyDob')} value={profile?.date_of_birth ? formatDate(profile.date_of_birth) : '—'} />
          <Fact label={t('relocation.journeyNationality')} value={profile?.nationality ?? '—'} />
          <Fact label={t('relocation.journeyMarital')} value={profile?.marital_status ?? '—'} />
          <Fact label={t('relocation.journeyDependentsCount')} value={profile?.number_of_dependents ?? '—'} />
          <Fact label={t('relocation.journeyCurrentCountry')} value={profile?.current_country ? countryName(profile.current_country) : '—'} />
          <Fact label={t('relocation.journeyLegalStatus')} value={profile?.legal_status ?? '—'} />
          <Fact label={t('relocation.journeyBeenThere')} value={yesNo(t, profile?.has_been_in_destination_country)} />
          <Fact label={t('relocation.journeyEducation')} value={profile?.education_level ?? '—'} />
          <Fact label={t('relocation.journeyFieldOfStudy')} value={profile?.field_of_study ?? '—'} />
          <Fact label={t('relocation.journeyInstitution')} value={profile?.institution_name ?? '—'} />
          <Fact label={t('relocation.journeyGraduation')} value={profile?.graduation_year ?? '—'} />
          <Fact label={t('relocation.field.roleTitle')} value={profile?.current_job_title ?? '—'} />
          <Fact label={t('relocation.journeyExperience')} value={profile?.years_of_experience ?? '—'} />
          <Fact label={t('relocation.journeyProfession')} value={profile?.professional_field ?? '—'} />
          <Fact label={t('relocation.journeyJobOffer')} value={yesNo(t, profile?.has_job_offer_in_destination)} />
          <Fact label={t('relocation.journeyIncome')} value={profile?.monthly_income_range ?? '—'} />
          <Fact label={t('relocation.journeySavings')} value={profile?.savings_range ?? '—'} />
          <Fact label={t('relocation.journeySponsor')} value={yesNo(t, profile?.has_sponsor)} />
          <Fact label={t('relocation.journeyBudgetInitial')} value={money(profile?.initial_budget ?? null, profile?.budget_currency ?? null)} />
          <Fact label={t('relocation.journeyVisaRefusal')} value={yesNo(t, profile?.previous_visa_refusal)} />
          <Fact label={t('relocation.journeyDeportation')} value={yesNo(t, profile?.previous_deportation)} />
          <Fact label={t('relocation.journeyIllegalEntry')} value={yesNo(t, profile?.previous_illegal_entry)} />
          <Fact label={t('relocation.journeyValidVisa')} value={yesNo(t, profile?.has_valid_visa)} />
          <Fact label={t('relocation.journeyRisk')} value={profile?.risk_level ?? '—'} />
          <Fact label={t('relocation.journeyCurrentStatus')} value={profile?.current_status ?? '—'} />
        </dl>
      </Card>

      {dashboard.dependents.length > 0 ? (
        <Card title={t('relocation.journeyDependents')} flush>
          <ul className="divide-y divide-biz-border">
            {dashboard.dependents.map((dep) => (
              <li key={dep.id} className="px-4 py-3 text-sm">
                <span className="font-bold text-biz-text">{dep.label}</span>
                <span className="text-biz-text-2"> · {dep.relationship} · {dep.age_band}</span>
                <span className="mt-0.5 block text-xs text-biz-muted">
                  {dep.needs_visa ? t('relocation.journeyNeedsVisa') : null}
                  {dep.needs_visa && dep.needs_school ? ' · ' : null}
                  {dep.needs_school ? t('relocation.journeyNeedsSchool') : null}
                  {dep.notes ? ` · ${dep.notes}` : null}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title={t('relocation.journeyTasksPending')} description={t('relocation.journeyTasksBody')} flush>
          {pendingTasks.length === 0 ? (
            <EmptyState title={t('relocation.journeyTasksEmptyPending')} />
          ) : (
            <ul className="divide-y divide-biz-border">
              {pendingTasks.map((task) => (
                <li key={task.id} className="flex flex-wrap items-center gap-2 px-4 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-biz-text">{task.title}</span>
                    <span className="block text-xs text-biz-muted">
                      {task.due_date ? t('relocation.taskDueOn', { date: formatDate(task.due_date) }) : t('relocation.taskNoDue')}
                      {stageLabel(t, task.stage) ? ` · ${stageLabel(t, task.stage)}` : ''}
                      {task.priority ? ` · ${task.priority}` : ''}
                      {task.category ? ` · ${task.category}` : ''}
                    </span>
                  </span>
                  <span className="rounded-full border border-biz-border px-2 py-0.5 text-xs font-semibold text-biz-text-2">{task.status}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={t('relocation.journeyTasksDone')} flush>
          {doneTasks.length === 0 ? (
            <EmptyState title={t('relocation.journeyTasksEmptyDone')} />
          ) : (
            <ul className="divide-y divide-biz-border">
              {doneTasks.map((task) => (
                <li key={task.id} className="px-4 py-3">
                  <span className="block truncate text-sm font-bold text-biz-muted line-through">{task.title}</span>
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
            <span>·</span>
            <span>{t('relocation.journeyDocsPending', { count: docs.pending })}</span>
            {docs.needs_correction > 0 ? <span>· {t('relocation.journeyDocsCorrection', { count: docs.needs_correction })}</span> : null}
          </div>
          {docs.items.length === 0 ? (
            <EmptyState title={t('relocation.journeyDocumentsEmpty')} />
          ) : (
            <ul className="divide-y divide-biz-border">
              {docs.items.map((doc) => (
                <li key={doc.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm font-bold text-biz-text">{doc.title}</span>
                    <span className="rounded-full border border-biz-border px-2 py-0.5 text-xs font-semibold text-biz-text-2">{doc.status}</span>
                  </div>
                  {doc.description ? <p className="mt-1 text-xs text-biz-muted">{doc.description}</p> : null}
                  {doc.ai_feedback ? <p className="mt-1 text-xs text-biz-text-2">{doc.ai_feedback}</p> : null}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={t('relocation.journeyMoney')} description={t('relocation.journeyMoneyBody')}>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <Fact
              label={t('relocation.journeyPlanned')}
              value={budget.planned.length === 0 ? '—' : budget.planned.map((row) => money(row.total, row.currency)).join(' · ')}
            />
            <Fact
              label={t('relocation.journeySpent')}
              value={budget.spent.length === 0 ? '—' : budget.spent.map((row) => money(row.total, row.currency)).join(' · ')}
            />
          </dl>
          {budget.planned_items.length > 0 ? (
            <ul className="mt-4 divide-y divide-biz-border border-t border-biz-border">
              {budget.planned_items.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate font-bold text-biz-text">{item.label}</span>
                  <span className="text-xs text-biz-muted">{item.category}</span>
                  <span className="font-bold text-biz-text">{money(item.planned_amount, item.currency)}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {budget.expenses.length > 0 ? (
            <ul className="mt-2 divide-y divide-biz-border border-t border-biz-border">
              {budget.expenses.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate font-bold text-biz-text">{item.description}</span>
                  <span className="text-xs text-biz-muted">{item.date ? formatDate(item.date) : '—'}</span>
                  <span className="font-bold text-biz-text">{money(item.amount, item.currency)}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {budget.items === 0 && budget.expenses.length === 0 ? (
            <p className="mt-3 text-sm text-biz-muted">{t('relocation.journeyMoneyEmpty')}</p>
          ) : null}
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title={t('relocation.journeyMilestones')} description={t('relocation.journeyMilestonesBody')} flush>
          <p className="border-b border-biz-border px-4 py-3 text-sm text-biz-text-2">
            {t('relocation.journeyMilestonesCount', { reached: milestones.reached, total: milestones.total })}
          </p>
          {milestones.upcoming.length === 0 && milestones.reached_items.length === 0 ? (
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
              {milestones.reached_items.map((item) => (
                <li key={item.id} className="px-4 py-3">
                  <span className="block truncate text-sm font-bold text-biz-muted">{item.title}</span>
                  <span className="block text-xs text-biz-muted">
                    {item.reached_at ? formatDate(item.reached_at) : '—'} · {t('relocation.journeyMilestoneReached')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={t('relocation.journeyLogistics')} description={t('relocation.journeyLogisticsBody')}>
          <p className="text-sm text-biz-text-2">
            {t('relocation.journeyPackingCount', { packed: logistics.packing.packed, total: logistics.packing.total })}
            {' · '}
            {t('relocation.journeyArrivalCount', { done: logistics.arrival.done, total: logistics.arrival.total })}
          </p>
          {logistics.packing.items.length > 0 ? (
            <ul className="mt-3 max-h-48 divide-y divide-biz-border overflow-y-auto border-t border-biz-border">
              {logistics.packing.items.map((item) => (
                <li key={item.id} className="flex gap-2 py-2 text-sm">
                  <span className={item.is_packed ? 'text-biz-muted line-through' : 'font-bold text-biz-text'}>{item.item}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {logistics.arrival.items.length > 0 ? (
            <ul className="mt-3 max-h-48 divide-y divide-biz-border overflow-y-auto border-t border-biz-border">
              {logistics.arrival.items.map((item) => (
                <li key={item.id} className="flex gap-2 py-2 text-sm">
                  <span className={item.is_completed ? 'text-biz-muted line-through' : 'font-bold text-biz-text'}>{item.step}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {logistics.contacts.length > 0 ? (
            <ul className="mt-3 divide-y divide-biz-border border-t border-biz-border">
              {logistics.contacts.map((contact) => (
                <li key={contact.id} className="py-2 text-sm">
                  <span className="font-bold text-biz-text">{contact.name}</span>
                  <span className="text-biz-text-2"> · {contact.phone}</span>
                  {contact.type ? <span className="text-xs text-biz-muted"> · {contact.type}</span> : null}
                </li>
              ))}
            </ul>
          ) : null}
          {logistics.packing.items.length === 0 && logistics.arrival.items.length === 0 && logistics.contacts.length === 0 ? (
            <p className="mt-3 text-sm text-biz-muted">{t('relocation.journeyLogisticsEmpty')}</p>
          ) : null}
        </Card>
      </div>

      {dashboard.courses.length > 0 ? (
        <Card title={t('relocation.journeyCourses')} flush>
          <ul className="divide-y divide-biz-border">
            {dashboard.courses.map((course) => (
              <li key={course.id} className="px-4 py-3 text-sm">
                <span className="font-bold text-biz-text">{course.name}</span>
                {course.institution ? <span className="text-biz-text-2"> · {course.institution}</span> : null}
                <span className="mt-0.5 block text-xs text-biz-muted">
                  {course.status ?? '—'}
                  {course.start_date ? ` · ${formatDate(course.start_date)}` : ''}
                  {course.end_date ? ` → ${formatDate(course.end_date)}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {dashboard.notes?.content ? (
        <Card title={t('relocation.journeyNotes')}>
          <p className="whitespace-pre-wrap text-sm text-biz-text">{dashboard.notes.content}</p>
        </Card>
      ) : null}

      {dashboard.plan_outputs && (dashboard.plan_outputs.discovery_plan || dashboard.plan_outputs.situation_analysis || dashboard.plan_outputs.interview_prep_content) ? (
        <Card title={t('relocation.journeyPlanOutputs')}>
          {dashboard.plan_outputs.discovery_plan ? (
            <div className="mb-4">
              <p className="text-xs font-semibold text-biz-muted">{t('relocation.journeyDiscoveryPlan')}</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-biz-text">{dashboard.plan_outputs.discovery_plan}</p>
            </div>
          ) : null}
          {dashboard.plan_outputs.situation_analysis ? (
            <div className="mb-4">
              <p className="text-xs font-semibold text-biz-muted">{t('relocation.journeySituation')}</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-biz-text">{dashboard.plan_outputs.situation_analysis}</p>
            </div>
          ) : null}
          {dashboard.plan_outputs.interview_prep_content ? (
            <div>
              <p className="text-xs font-semibold text-biz-muted">{t('relocation.journeyInterviewPrep')}</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-biz-text">{dashboard.plan_outputs.interview_prep_content}</p>
            </div>
          ) : null}
        </Card>
      ) : null}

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
          {dashboard.assessment.pathway_list && dashboard.assessment.pathway_list.length > 0 ? (
            <ul className="mt-3 divide-y divide-biz-border border-t border-biz-border">
              {dashboard.assessment.pathway_list.map((path) => (
                <li key={`${path.rank}-${path.name}`} className="py-2 text-sm">
                  <span className="font-bold text-biz-text">{path.name}</span>
                  <span className="text-biz-text-2"> · {path.eligibility}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
      ) : null}

      {dashboard.activity.length > 0 ? (
        <Card title={t('relocation.journeyActivity')} flush>
          <ul className="divide-y divide-biz-border">
            {dashboard.activity.map((event) => (
              <li key={event.id} className="px-4 py-3 text-sm">
                <span className="font-bold text-biz-text">{event.title || event.action}</span>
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
