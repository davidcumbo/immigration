import { Link } from 'react-router-dom';
import { Activity, Bell, CalendarRange, ClipboardCheck, Compass, FileText, Flag, ListChecks, MessageSquare, Sparkles, Wallet } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { PanfiloAvatar } from '../PanfiloAvatar';
import type { DashboardTask, Entitlements, RelocationDashboard } from '../../lib/relocationClient';
import { STAGE_IDS, categoryKey, fill, formatDate, formatMoney, priorityKey, stageIndex, stageTitleKey, statusKey, tierKey } from './format';

/**
 * The dashboard's cards. Every number here is counted by relocation_dashboard_v1() from the
 * member's real rows; nothing is estimated on the page.
 */

export function CardHead({ icon, title, action }: { icon: React.ReactNode; title: string; action?: React.ReactNode }) {
  return (
    <div className="reloc-card-head">
      <h2 className="reloc-card-title">{icon}{title}</h2>
      {action}
    </div>
  );
}

/**
 * Panfilo.ai is not in this tab: the Painel de Viagem has ONE general chat (the Início tab's — it reads
 * this plan, finds jobs, groups and specialists, and proposes changes the member confirms), and this
 * card takes the member to it. `prompt` is sent as the chat opens (the day's summary).
 */
export function AssistantCard({ onOpen }: { onOpen: (prompt?: string) => void }) {
  const { t } = useLanguage();
  return (
    <section className="ui-card reloc-card reloc-card--wide">
      <CardHead icon={<PanfiloAvatar className="h-6 w-6" />} title={t('panfiloPanelTitle')} />
      <p className="reloc-muted">{t('panfiloPanelDesc')}</p>
      <div className="reloc-chips">
        <button type="button" className="reloc-btn-primary reloc-btn--sm" onClick={() => onOpen()}><MessageSquare size={14} aria-hidden="true" />{t('panfiloPanelOpen')}</button>
        <button type="button" className="reloc-btn reloc-btn--sm" onClick={() => onOpen(t('relocBriefingPrompt'))}><Sparkles size={14} aria-hidden="true" />{t('relocBriefingButton')}</button>
      </div>
    </section>
  );
}

export function OverviewCard({ dashboard, entitlements, onEdit }: { dashboard: RelocationDashboard; entitlements: Entitlements | null; onEdit: () => void }) {
  const { t } = useLanguage();
  const profile = dashboard.profile;
  const index = stageIndex(profile?.current_stage);
  const stageKey = stageTitleKey(profile?.current_stage);
  return (
    <section className="ui-card reloc-card reloc-card--wide">
      <CardHead icon={<Compass size={18} />} title={t('relocOverview')} action={<button type="button" className="reloc-btn reloc-btn--sm" onClick={onEdit}>{t('relocEditPlan')}</button>} />
      <dl className="reloc-facts">
        <div><dt>{t('relocDestination')}</dt><dd>{profile?.destination_country ?? '—'}</dd></div>
        <div><dt>{t('relocOrigin')}</dt><dd>{profile?.origin_country ?? profile?.nationality ?? '—'}</dd></div>
        <div><dt>{t('relocGoal')}</dt><dd>{profile?.goal_type ?? profile?.purpose ?? '—'}</dd></div>
        <div><dt>{t('relocVisa')}</dt><dd>{profile?.visa_type ?? '—'}</dd></div>
      </dl>
      <div>
        <p className="reloc-muted">
          {t('relocStage')}: <strong className="text-foreground">{stageKey ? t(stageKey) : '—'}</strong>
          {index >= 0 && <> · {fill(t('relocStageOf'), { n: index + 1, total: STAGE_IDS.length })}</>}
        </p>
        <div className="reloc-stepper mt-2" aria-hidden="true">
          {STAGE_IDS.map((stage, position) => (
            <span key={stage} className={`reloc-step${position < index ? ' reloc-step--done' : position === index ? ' reloc-step--current' : ''}`} />
          ))}
        </div>
      </div>
      <div>
        <p className="reloc-muted">{t('relocProgress')}: <strong className="text-foreground">{dashboard.tasks.progress_percent}%</strong> · {fill(t('relocProgressOf'), { done: dashboard.tasks.done, total: dashboard.tasks.total })}</p>
        <div className="reloc-progress mt-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={dashboard.tasks.progress_percent}>
          <span style={{ width: `${dashboard.tasks.progress_percent}%` }} />
        </div>
      </div>
      {entitlements && (
        <div className="reloc-chips">
          <span className="reloc-chip reloc-chip--on">{t('relocTier')}: {t(tierKey(entitlements.tier))}</span>
          <span className="reloc-chip reloc-chip--muted">{fill(t('relocAssessmentsLeft'), { used: entitlements.usage.assessments_this_month, limit: entitlements.features.assessments_per_month })}</span>
        </div>
      )}
    </section>
  );
}

export function ActionPlanCard({ tasks, onAdd, onEdit, onToggle, busyId }: {
  tasks: RelocationDashboard['tasks'];
  onAdd: () => void;
  onEdit: (task: DashboardTask) => void;
  onToggle: (task: DashboardTask) => void;
  busyId: string | null;
}) {
  const { t, language } = useLanguage();
  return (
    <section className="ui-card reloc-card">
      <CardHead icon={<ListChecks size={18} />} title={t('relocActionPlan')} action={<button type="button" className="reloc-btn-primary reloc-btn--sm" onClick={onAdd}>{t('relocAddTask')}</button>} />
      <div className="reloc-chips">
        <span className="reloc-chip">{t('relocStatusTodo')} {tasks.todo}</span>
        <span className="reloc-chip">{t('relocStatusInProgress')} {tasks.in_progress}</span>
        {tasks.blocked > 0 && <span className="reloc-chip">{t('relocStatusBlocked')} {tasks.blocked}</span>}
        {tasks.overdue > 0 && <span className="reloc-chip reloc-chip--error">{fill(t('relocOverdue'), { n: tasks.overdue })}</span>}
      </div>
      {tasks.next.length === 0 ? <p className="reloc-muted">{t('relocNoTasks')}</p> : (
        <ul className="reloc-list">
          {tasks.next.map((task) => (
            <li key={task.id} className={`reloc-row${task.status === 'done' ? ' reloc-row--done' : ''}`}>
              <button type="button" className="reloc-row-main text-left" onClick={() => onEdit(task)}>
                <p className="reloc-row-title">{task.title}</p>
                <p className="reloc-row-meta">
                  <span>{t(statusKey(task.status))}</span>
                  <span>{t(priorityKey(task.priority))}</span>
                  <span>{t(categoryKey(task.category))}</span>
                  {task.due_date && <span>{formatDate(task.due_date, language)}</span>}
                  {task.source === 'panfilo' && <span>{t('relocActorPanfilo')}</span>}
                </p>
              </button>
              <button type="button" className="reloc-btn reloc-btn--sm" disabled={busyId === task.id} onClick={() => onToggle(task)}>
                {task.status === 'done' ? t('relocReopen') : t('relocMarkDone')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function DocumentsCard({ documents }: { documents: RelocationDashboard['documents'] }) {
  const { t } = useLanguage();
  return (
    <section className="ui-card reloc-card">
      <CardHead icon={<FileText size={18} />} title={t('relocDocuments')} action={<Link to="/my-journey?tab=documents" className="reloc-btn reloc-btn--sm">{t('relocOpenDocuments')}</Link>} />
      {documents.total === 0 ? <p className="reloc-muted">{t('relocNoDocuments')}</p> : (
        <>
          <p className="reloc-muted">{fill(t('relocDocsSummary'), { uploaded: documents.uploaded, approved: documents.approved, pending: documents.pending })}</p>
          <ul className="reloc-list">
            {documents.next.map((document) => (
              <li key={document.id} className="reloc-row">
                <div className="reloc-row-main">
                  <p className="reloc-row-title">{document.title}</p>
                  <p className="reloc-row-meta">
                    <span>{document.uploaded ? t('relocDocUploaded') : t('relocDocMissing')}</span>
                    <span>{document.status}</span>
                    {document.ai_verified && <span>{t('verified')}</span>}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function BudgetCard({ dashboard, onAdd }: { dashboard: RelocationDashboard; onAdd: () => void }) {
  const { t, language } = useLanguage();
  const { budget, profile } = dashboard;
  const money = (list: Array<{ currency: string; total: number }>) => list.map((entry) => formatMoney(entry.total, entry.currency, language)).join(' · ');
  return (
    <section className="ui-card reloc-card">
      <CardHead icon={<Wallet size={18} />} title={t('relocBudget')} action={<button type="button" className="reloc-btn reloc-btn--sm" onClick={onAdd}>{t('relocAddBudgetItem')}</button>} />
      <dl className="reloc-facts">
        <div><dt>{t('relocInitialBudget')}</dt><dd>{profile?.initial_budget ? formatMoney(profile.initial_budget, profile.budget_currency ?? 'EUR', language) : '—'}</dd></div>
        <div><dt>{t('relocPlanned')}</dt><dd>{budget.planned.length > 0 ? money(budget.planned) : '—'}</dd></div>
        <div><dt>{t('relocSpent')}</dt><dd>{budget.spent.length > 0 ? money(budget.spent) : '—'}</dd></div>
      </dl>
      {budget.by_category.length === 0 ? <p className="reloc-muted">{t('relocNoBudget')}</p> : (
        <ul className="reloc-list">
          {budget.by_category.slice(0, 6).map((entry) => (
            <li key={`${entry.category}-${entry.currency}`} className="reloc-row">
              <div className="reloc-row-main"><p className="reloc-row-title">{t(`relocBudgetCat_${entry.category}`) || entry.category}</p></div>
              <span className="reloc-chip">{formatMoney(entry.total, entry.currency, language)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function TimelineCard({ milestones, onAdd, onReach, busyId }: { milestones: RelocationDashboard['milestones']; onAdd: () => void; onReach: (id: string) => void; busyId: string | null }) {
  const { t, language } = useLanguage();
  return (
    <section className="ui-card reloc-card">
      <CardHead icon={<CalendarRange size={18} />} title={t('relocMilestones')} action={<button type="button" className="reloc-btn reloc-btn--sm" onClick={onAdd}>{t('relocAddMilestone')}</button>} />
      <p className="reloc-muted">{fill(t('relocReached'), { reached: milestones.reached, total: milestones.total })}</p>
      {milestones.upcoming.length === 0 ? <p className="reloc-muted">{t('relocNoMilestones')}</p> : (
        <ul className="reloc-list">
          {milestones.upcoming.map((milestone) => {
            const key = stageTitleKey(milestone.stage);
            return (
              <li key={milestone.id} className="reloc-row">
                <Flag size={16} aria-hidden="true" className="shrink-0 text-muted-foreground" />
                <div className="reloc-row-main">
                  <p className="reloc-row-title">{milestone.title}</p>
                  <p className="reloc-row-meta">
                    {key && <span>{t(key)}</span>}
                    {milestone.target_date && <span>{formatDate(milestone.target_date, language)}</span>}
                  </p>
                </div>
                <button type="button" className="reloc-btn reloc-btn--sm" disabled={busyId === milestone.id} onClick={() => onReach(milestone.id)}>{t('relocMarkReached')}</button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function NotificationsCard({ notifications }: { notifications: RelocationDashboard['notifications'] }) {
  const { t, language } = useLanguage();
  return (
    <section className="ui-card reloc-card">
      <CardHead icon={<Bell size={18} />} title={t('relocNotifications')} action={<Link to="/notifications" className="reloc-btn reloc-btn--sm">{fill(t('relocUnread'), { n: notifications.unread })}</Link>} />
      {notifications.latest.length === 0 ? <p className="reloc-muted">{t('relocNoNotifications')}</p> : (
        <ul className="reloc-list">
          {notifications.latest.map((notification) => (
            <li key={notification.id} className="reloc-row">
              <div className="reloc-row-main">
                <p className="reloc-row-title">{notification.title ?? notification.type}</p>
                <p className="reloc-row-meta"><span>{formatDate(notification.created_at, language, true)}</span>{!notification.is_read && <span>•</span>}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function AssessmentCard({ assessment }: { assessment: RelocationDashboard['assessment'] }) {
  const { t, language } = useLanguage();
  return (
    <section className="ui-card reloc-card">
      <CardHead icon={<ClipboardCheck size={18} />} title={t('relocAssessment')} action={
        <Link to="/assessment" className={assessment ? 'reloc-btn reloc-btn--sm' : 'reloc-btn-primary reloc-btn--sm'}>{assessment ? t('relocViewAssessment') : t('relocRunAssessment')}</Link>
      } />
      {assessment ? (
        <>
          <p className="reloc-muted">{assessment.destination_country} · {formatDate(assessment.created_at, language)} · {fill(t('relocPathways'), { n: assessment.pathways })}</p>
          {assessment.top && <div className="reloc-chips"><span className="reloc-chip reloc-chip--on">{assessment.top.name}</span><span className="reloc-chip">{t(`assessEligibility_${assessment.top.eligibility}`)}</span></div>}
          <p className="text-sm text-foreground">{assessment.summary}</p>
        </>
      ) : <p className="reloc-muted">{t('relocAssessmentNone')}</p>}
    </section>
  );
}

export function ActivityCard({ activity }: { activity: RelocationDashboard['activity'] }) {
  const { t, language } = useLanguage();
  const actor = (value: string) => (value === 'panfilo' ? t('relocActorPanfilo') : value === 'member' ? t('relocActorMember') : t('relocActorSystem'));
  return (
    <section className="ui-card reloc-card">
      <CardHead icon={<Activity size={18} />} title={t('relocActivity')} />
      {activity.length === 0 ? <p className="reloc-muted">{t('relocNoActivity')}</p> : (
        <ul className="reloc-list">
          {activity.map((event) => (
            <li key={event.id} className="reloc-row">
              <div className="reloc-row-main">
                <p className="reloc-row-title">{typeof event.details.title === 'string' ? event.details.title : typeof event.details.label === 'string' ? event.details.label : event.action}</p>
                <p className="reloc-row-meta"><span>{actor(event.actor)}</span><span>{event.action}</span><span>{formatDate(event.created_at, language, true)}</span></p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
