import { useState, type ReactNode } from 'react';
import {
  ArrowDownLeft, ArrowLeft, ArrowUpRight, Award, Briefcase, Check, ChevronRight, CircleHelp, Compass,
  DollarSign, FileText, MapPin, Mic, Plane, Plus, Shield, User,
} from 'lucide-react';
import { Avatar } from '../ui';
import { countryName, formatDate, formatDateTime } from '../format';
import { useBusinessT } from '../i18n';
import type { RelocationCaseDetail, SharedDashboard } from './types';
import { money } from './shared';
import {
  CASE_PANEL_TOOLS,
  casePanelDocsBadge,
  casePanelMoneyBadge,
  casePanelProgress,
  type CasePanelTool,
} from './casePanelModel';

type PanelView = 'overview' | CasePanelTool;

const TOOL_ICONS = {
  relocation: Plane,
  planning: Compass,
  documents: FileText,
  financial: DollarSign,
  prep: Mic,
  logistics: Briefcase,
  programs: Award,
  extra: Plus,
} as const;

const PHASE_ICONS = {
  plan: Compass,
  profile: User,
  documents: FileText,
  financial: DollarSign,
  application: Mic,
  travel: Plane,
} as const;

function Meter({ value, label }: { value: number; label: string }) {
  const percent = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className="biz-journey-meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={label}>
      <span style={{ width: `${percent}%` }} />
    </div>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return <h2 className="biz-journey-heading">{children}</h2>;
}

function CardShell({ children, flush = false }: { children: ReactNode; flush?: boolean }) {
  return <div className={`biz-journey-card${flush ? ' biz-journey-card--flush' : ''}`}>{children}</div>;
}

function Row({
  icon: Icon,
  title,
  desc,
  value,
  badge,
  onOpen,
  chevron = true,
}: {
  icon?: typeof Plane;
  title: ReactNode;
  desc?: ReactNode;
  value?: ReactNode;
  badge?: ReactNode;
  onOpen?: () => void;
  chevron?: boolean;
}) {
  const body = (
    <>
      {Icon ? <Icon className="biz-journey-icon" aria-hidden="true" /> : null}
      <span className="biz-journey-main">
        <span className="biz-journey-title">{title}</span>
        {desc ? <span className="biz-journey-desc">{desc}</span> : null}
      </span>
      {value != null ? <span className="biz-journey-value">{value}</span> : null}
      {badge != null ? <span className="biz-journey-badge">{badge}</span> : null}
      {chevron && onOpen ? <ChevronRight className="biz-journey-chevron" aria-hidden="true" /> : null}
    </>
  );
  if (onOpen) {
    return (
      <button type="button" className="biz-journey-row" onClick={onOpen}>
        {body}
      </button>
    );
  }
  return <div className="biz-journey-row">{body}</div>;
}

function FactList({ items }: { items: Array<{ label: string; value: ReactNode }> }) {
  return (
    <dl className="biz-journey-facts">
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd>{item.value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

function EmptyLine({ text }: { text: string }) {
  return <p className="biz-journey-empty">{text}</p>;
}

function ValueRow({ label, value, accent = false }: { label: string; value: ReactNode; accent?: boolean }) {
  return (
    <div className="biz-journey-row">
      <span className="biz-journey-main">
        <span className="biz-journey-title">{label}</span>
      </span>
      <span className={`biz-journey-value${accent ? ' biz-journey-accent' : ''}`}>{value}</span>
    </div>
  );
}

function ChecklistRow({ done, title, note }: { done: boolean; title: string; note?: string | null }) {
  return (
    <div className="biz-journey-row">
      <span className={`biz-journey-check${done ? ' biz-journey-check--done' : ''}`} aria-hidden="true">
        {done ? <Check className="h-3.5 w-3.5" /> : null}
      </span>
      <span className="biz-journey-main">
        <span className={`biz-journey-title${done ? ' biz-journey-muted' : ''}`}>{title}</span>
        {note ? <span className="biz-journey-desc">{note}</span> : null}
      </span>
    </div>
  );
}

/**
 * Live mirror of the member's Painel de Viagem inside the Business case — same home
 * composition (profile, readiness, process, tools) and the same tool contents, read-only,
 * from `shared_dashboard` after access is granted.
 */
export function CaseJourneyDashboard({
  dashboard,
  employee,
}: {
  dashboard: SharedDashboard;
  employee?: RelocationCaseDetail['employee'];
}) {
  const { t } = useBusinessT();
  const [view, setView] = useState<PanelView>('overview');
  const [screen, setScreen] = useState<string | null>(null);
  const profile = dashboard.profile;
  const progress = casePanelProgress(dashboard);
  const phase = progress.phases[progress.phaseIndex];
  const PhaseIcon = PHASE_ICONS[phase.id];

  const displayName = employee?.name || profile?.full_name || employee?.username || t('members.unnamed');
  const originLabel = profile?.origin_country ? countryName(profile.origin_country) : t('relocation.panel.originTbd');
  const destinationLabel = profile?.destination_country ? countryName(profile.destination_country) : t('relocation.panel.destinationTbd');
  const routeLine = `${originLabel} — ${destinationLabel}`;

  const nextTitle = t(`relocation.panel.next.${progress.nextKind}.title` as 'relocation.panel.next.start.title');
  const nextDesc = t(`relocation.panel.next.${progress.nextKind}.description` as 'relocation.panel.next.start.description');
  const nextTool: PanelView =
    progress.nextKind === 'documents' || progress.nextKind === 'generate-docs' ? 'documents'
      : progress.nextKind === 'financial' ? 'financial'
        : progress.nextKind === 'prep' ? 'prep'
          : progress.nextKind === 'logistics' ? 'logistics'
            : progress.nextKind === 'discover' ? 'planning'
              : 'overview';

  const docsBadge = casePanelDocsBadge(dashboard);
  const moneyBadge = casePanelMoneyBadge(dashboard, money);

  function openTool(tool: CasePanelTool) {
    setScreen(null);
    setView(tool);
  }

  function backFromTool() {
    if (screen) {
      setScreen(null);
      return;
    }
    setView('overview');
  }

  if (view !== 'overview') {
    return (
      <section
        className="biz-journey"
        data-testid="case-journey-dashboard"
        data-view={view}
        data-screen={screen ?? ''}
        aria-label={t('relocation.journeyMirrorTitle')}
      >
        <button type="button" className="biz-journey-back" onClick={backFromTool}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {screen ? t(`relocation.panel.tool.${view}`) : t('relocation.journeyMirrorTitle')}
        </button>
        <Heading>{screen ? t(`relocation.panel.screen.${screen}` as 'relocation.panel.screen.packing') : t(`relocation.panel.tool.${view}`)}</Heading>
        <ToolPanel tool={view} dashboard={dashboard} screen={screen} onOpenScreen={setScreen} />
      </section>
    );
  }

  return (
    <section className="biz-journey" data-testid="case-journey-dashboard" data-view="overview" aria-label={t('relocation.journeyMirrorTitle')}>
      <div className="biz-journey-page-title">
        <h2>{t('relocation.journeyMirrorTitle')}</h2>
        <p>{t('relocation.journeyMirrorBody')}</p>
      </div>

      <div className="biz-journey-list">
        <CardShell flush>
          <button type="button" className="biz-journey-row" onClick={() => openTool('planning')}>
            <span className="biz-journey-avatar">
              <Avatar name={displayName} url={employee?.avatar_url} size={48} />
            </span>
            <span className="biz-journey-main">
              <span className="biz-journey-title biz-journey-name">{displayName}</span>
              <span className="biz-journey-desc">{routeLine}</span>
            </span>
            <ChevronRight className="biz-journey-chevron" aria-hidden="true" />
          </button>
          <div className="biz-journey-row">
            <span className="biz-journey-main">
              <span className="biz-journey-title">{t('relocation.panel.readiness')}</span>
              <Meter value={progress.readiness} label={t('relocation.panel.readiness')} />
              <span className="biz-journey-desc">
                {progress.readiness < 100 ? t('relocation.panel.readinessMore') : t('relocation.panel.readinessDone')}
              </span>
            </span>
            <span className="biz-journey-value biz-journey-accent">{progress.readiness}%</span>
          </div>
          <Row
            icon={CircleHelp}
            title={t('relocation.panel.viewGuide')}
            onOpen={() => openTool('planning')}
          />
        </CardShell>

        {(profile?.planning_stage === 'exploring' || profile?.planning_stage === 'has_plans' || dashboard.plan_outputs?.discovery_plan) ? (
          <section>
            <Heading>{t('relocation.panel.organiseIdea')}</Heading>
            <CardShell flush>
              <div className="biz-journey-row">
                <span className="biz-journey-main">
                  <span className="biz-journey-desc">{t('relocation.panel.organiseIdeaBody')}</span>
                </span>
              </div>
              <Row
                icon={Compass}
                title={t('relocation.panel.openPlanning')}
                onOpen={() => openTool('planning')}
              />
            </CardShell>
          </section>
        ) : null}

        <section>
          <Heading>{t('relocation.panel.processHeading')}</Heading>
          <CardShell flush>
            <div className="biz-journey-row">
              <span className="biz-journey-main">
                <span className="biz-journey-title">
                  {t('relocation.panel.stepOf', {
                    n: String(progress.phaseIndex + 1),
                    total: String(progress.phases.length),
                    label: t(`relocation.panel.phase.${phase.id}`),
                  })}
                </span>
                <Meter value={progress.overall} label={t('relocation.panel.overall')} />
              </span>
              <span className="biz-journey-value biz-journey-accent">{progress.overall}%</span>
            </div>
            <Row
              icon={PhaseIcon}
              title={nextTitle}
              desc={nextDesc}
              badge={t('relocation.panel.continue')}
              onOpen={() => (nextTool === 'overview' ? openTool('planning') : openTool(nextTool))}
            />
            <div className="biz-journey-row">
              <span className="biz-journey-main">
                <span className="biz-journey-title">{t('relocation.panel.status')}</span>
              </span>
              <span className="biz-journey-value biz-journey-accent">{progress.statusLabel}</span>
            </div>
          </CardShell>
        </section>

        <section>
          <Heading>{t('relocation.panel.tools')}</Heading>
          <CardShell flush>
            <nav aria-label={t('relocation.panel.tools')}>
              {CASE_PANEL_TOOLS.map((tool) => {
                const Icon = TOOL_ICONS[tool];
                const value = tool === 'documents'
                  ? docsBadge
                  : tool === 'financial'
                    ? moneyBadge
                    : undefined;
                return (
                  <Row
                    key={tool}
                    icon={Icon}
                    title={t(`relocation.panel.tool.${tool}`)}
                    value={value}
                    onOpen={() => openTool(tool)}
                  />
                );
              })}
            </nav>
          </CardShell>
        </section>
      </div>
    </section>
  );
}

function ToolPanel({
  tool,
  dashboard,
  screen,
  onOpenScreen,
}: {
  tool: CasePanelTool;
  dashboard: SharedDashboard;
  screen: string | null;
  onOpenScreen: (screen: string | null) => void;
}) {
  const { t } = useBusinessT();
  const profile = dashboard.profile;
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
  const spentTotal = budget.spent.reduce((sum, row) => sum + row.total, 0);
  const currency = profile?.budget_currency ?? budget.spent[0]?.currency ?? budget.planned[0]?.currency ?? null;
  const balance = profile?.initial_budget != null ? Math.max(0, Number(profile.initial_budget) - spentTotal) : null;

  if (tool === 'relocation') {
    if (screen === 'tasks-pending') {
      return (
        <CardShell flush>
          {pendingTasks.length === 0 ? <EmptyLine text={t('relocation.journeyTasksEmptyPending')} /> : pendingTasks.map((task) => (
            <div key={task.id} className="biz-journey-row">
              <span className="biz-journey-main">
                <span className="biz-journey-title">{task.title}</span>
                <span className="biz-journey-desc">
                  {task.due_date ? t('relocation.taskDueOn', { date: formatDate(task.due_date) }) : t('relocation.taskNoDue')}
                  {task.status ? ` · ${task.status}` : ''}
                </span>
              </span>
            </div>
          ))}
        </CardShell>
      );
    }
    if (screen === 'tasks-done') {
      return (
        <CardShell flush>
          {doneTasks.length === 0 ? <EmptyLine text={t('relocation.journeyTasksEmptyDone')} /> : doneTasks.map((task) => (
            <div key={task.id} className="biz-journey-row">
              <span className="biz-journey-title biz-journey-muted">{task.title}</span>
            </div>
          ))}
        </CardShell>
      );
    }
    if (screen === 'milestones') {
      return (
        <CardShell flush>
          {milestones.upcoming.length === 0 && milestones.reached_items.length === 0 ? (
            <EmptyLine text={t('relocation.journeyMilestonesEmpty')} />
          ) : (
            <>
              {milestones.upcoming.map((item) => (
                <div key={item.id} className="biz-journey-row">
                  <span className="biz-journey-main">
                    <span className="biz-journey-title">{item.title}</span>
                    <span className="biz-journey-desc">{item.target_date ? formatDate(item.target_date) : t('relocation.noTarget')}</span>
                  </span>
                </div>
              ))}
              {milestones.reached_items.map((item) => (
                <div key={item.id} className="biz-journey-row">
                  <span className="biz-journey-main">
                    <span className="biz-journey-title biz-journey-muted">{item.title}</span>
                    <span className="biz-journey-desc">{item.reached_at ? formatDate(item.reached_at) : '—'} · {t('relocation.journeyMilestoneReached')}</span>
                  </span>
                </div>
              ))}
            </>
          )}
        </CardShell>
      );
    }
    return (
      <div className="biz-journey-list">
        <section>
          <Heading>{t('relocation.journeyOverview')}</Heading>
          <CardShell flush>
            <ValueRow label={t('relocation.progress')} value={`${tasks.progress_percent}%`} accent />
            <ValueRow label={t('relocation.journeyStageLabel')} value={profile?.current_stage ?? '—'} />
            <ValueRow label={t('relocation.field.originCountry')} value={profile?.origin_country ? countryName(profile.origin_country) : '—'} />
            <ValueRow label={t('relocation.field.destinationCountry')} value={profile?.destination_country ? countryName(profile.destination_country) : '—'} />
            <ValueRow label={t('relocation.field.targetDate')} value={profile?.travel_date ? formatDate(profile.travel_date) : t('relocation.noTarget')} />
          </CardShell>
        </section>
        <section>
          <Heading>{t('relocation.journeyTasks')}</Heading>
          <CardShell flush>
            <Row icon={Briefcase} title={t('relocation.journeyTasksPending')} value={String(pendingTasks.length)} onOpen={() => onOpenScreen('tasks-pending')} />
            <Row icon={Check} title={t('relocation.journeyTasksDone')} value={String(doneTasks.length)} onOpen={() => onOpenScreen('tasks-done')} />
            <Row icon={Plane} title={t('relocation.journeyMilestones')} value={`${milestones.reached}/${milestones.total}`} onOpen={() => onOpenScreen('milestones')} />
          </CardShell>
        </section>
      </div>
    );
  }

  if (tool === 'planning') {
    return (
      <div className="biz-journey-list">
        <CardShell>
          <FactList items={[
            { label: t('relocation.journeyFullName'), value: profile?.full_name ?? '—' },
            { label: t('relocation.journeyDob'), value: profile?.date_of_birth ? formatDate(profile.date_of_birth) : '—' },
            { label: t('relocation.journeyNationality'), value: profile?.nationality ?? '—' },
            { label: t('advocacia.casos.goalType'), value: profile?.goal_type ?? profile?.purpose ?? '—' },
            { label: t('advocacia.casos.visaType'), value: profile?.visa_type ?? '—' },
            { label: t('relocation.journeyPlanningStage'), value: profile?.planning_stage ?? '—' },
            { label: t('relocation.journeyTimeline'), value: profile?.timeline ?? '—' },
            { label: t('relocation.journeyEducation'), value: profile?.education_level ?? '—' },
            { label: t('relocation.field.roleTitle'), value: profile?.current_job_title ?? '—' },
            { label: t('relocation.journeyRisk'), value: profile?.risk_level ?? '—' },
          ]} />
        </CardShell>
        {dashboard.dependents.length > 0 ? (
          <CardShell flush>
            <div className="biz-journey-section-label">{t('relocation.journeyDependents')}</div>
            {dashboard.dependents.map((dep) => (
              <div key={dep.id} className="biz-journey-row">
                <span className="biz-journey-main">
                  <span className="biz-journey-title">{dep.label}</span>
                  <span className="biz-journey-desc">{dep.relationship} · {dep.age_band}</span>
                </span>
              </div>
            ))}
          </CardShell>
        ) : null}
        {dashboard.plan_outputs?.discovery_plan || dashboard.plan_outputs?.situation_analysis ? (
          <CardShell>
            {dashboard.plan_outputs.discovery_plan ? (
              <div className="biz-journey-block">
                <p className="biz-journey-section-label">{t('relocation.journeyDiscoveryPlan')}</p>
                <p className="biz-journey-prose">{dashboard.plan_outputs.discovery_plan}</p>
              </div>
            ) : null}
            {dashboard.plan_outputs.situation_analysis ? (
              <div className="biz-journey-block">
                <p className="biz-journey-section-label">{t('relocation.journeySituation')}</p>
                <p className="biz-journey-prose">{dashboard.plan_outputs.situation_analysis}</p>
              </div>
            ) : null}
          </CardShell>
        ) : null}
        {dashboard.assessment ? (
          <CardShell flush>
            <div className="biz-journey-block">
              <p className="biz-journey-section-label">{t('relocation.journeyAssessment')}</p>
              <p className="biz-journey-prose">{dashboard.assessment.summary}</p>
              <p className="biz-journey-desc" style={{ padding: '0 16px 12px' }}>
                {dashboard.assessment.destination_country}
                {dashboard.assessment.pathways > 0 ? ` · ${t('relocation.journeyPathways', { count: dashboard.assessment.pathways })}` : ''}
                {dashboard.assessment.top ? ` · ${dashboard.assessment.top.name} (${dashboard.assessment.top.eligibility})` : ''}
              </p>
            </div>
            {(dashboard.assessment.pathway_list ?? []).map((path) => (
              <div key={`${path.rank}-${path.name}`} className="biz-journey-row">
                <span className="biz-journey-main">
                  <span className="biz-journey-title">{path.name}</span>
                  <span className="biz-journey-desc">{path.eligibility}</span>
                </span>
              </div>
            ))}
          </CardShell>
        ) : null}
      </div>
    );
  }

  if (tool === 'documents') {
    return (
      <div className="biz-journey-list">
        <section>
          <Heading>{t('relocation.journeyDocuments')}</Heading>
          <CardShell flush>
            <ValueRow label={t('relocation.panel.docsTotal')} value={String(docs.total)} />
            <ValueRow label={t('relocation.panel.docsUploaded')} value={String(docs.uploaded)} />
            <ValueRow label={t('relocation.panel.docsApproved')} value={String(docs.approved)} accent />
            <ValueRow label={t('relocation.panel.docsPending')} value={String(docs.pending)} />
          </CardShell>
        </section>
        <section>
          <Heading>{t('relocation.panel.docList')}</Heading>
          <CardShell flush>
            {docs.items.length === 0 ? (
              <EmptyLine text={t('relocation.journeyDocumentsEmpty')} />
            ) : docs.items.map((doc) => (
              <div key={doc.id} className="biz-journey-row">
                <FileText className="biz-journey-icon" aria-hidden="true" />
                <span className="biz-journey-main">
                  <span className="biz-journey-title">{doc.title}</span>
                  <span className="biz-journey-desc">
                    {doc.status}
                    {doc.description ? ` · ${doc.description}` : ''}
                  </span>
                </span>
              </div>
            ))}
          </CardShell>
        </section>
      </div>
    );
  }

  if (tool === 'financial') {
    if (screen === 'planned') {
      return (
        <CardShell flush>
          {budget.planned_items.length === 0 ? (
            <EmptyLine text={t('relocation.journeyMoneyEmpty')} />
          ) : budget.planned_items.map((item) => (
            <div key={item.id} className="biz-journey-row">
              <span className="biz-journey-main">
                <span className="biz-journey-title">{item.label}</span>
                <span className="biz-journey-desc">{item.category}</span>
              </span>
              <span className="biz-journey-value">{money(item.planned_amount, item.currency)}</span>
            </div>
          ))}
        </CardShell>
      );
    }
    if (screen === 'expenses') {
      return (
        <CardShell flush>
          {budget.expenses.length === 0 ? (
            <EmptyLine text={t('relocation.journeyMoneyEmpty')} />
          ) : budget.expenses.map((item) => (
            <div key={item.id} className="biz-journey-row">
              <span className="biz-journey-main">
                <span className="biz-journey-title">{item.description}</span>
                <span className="biz-journey-desc">{item.date ? formatDate(item.date) : '—'}</span>
              </span>
              <span className="biz-journey-value">{money(item.amount, item.currency)}</span>
            </div>
          ))}
        </CardShell>
      );
    }
    return (
      <div className="biz-journey-list">
        <section>
          <Heading>{t('relocation.panel.financialSummary')}</Heading>
          <CardShell flush>
            <ValueRow label={t('relocation.journeyBudgetInitial')} value={money(profile?.initial_budget ?? null, currency)} />
            <ValueRow label={t('relocation.journeySpent')} value={money(spentTotal, currency)} />
            <ValueRow label={t('relocation.panel.currentBalance')} value={money(balance, currency)} accent />
          </CardShell>
        </section>
        <section>
          <Heading>{t('relocation.panel.transactions')}</Heading>
          <CardShell flush>
            <Row icon={ArrowDownLeft} title={t('relocation.panel.plannedItems')} value={String(budget.planned_items.length)} onOpen={() => onOpenScreen('planned')} />
            <Row icon={ArrowUpRight} title={t('relocation.panel.expenses')} value={String(budget.expenses.length)} onOpen={() => onOpenScreen('expenses')} />
          </CardShell>
        </section>
        {budget.by_category.length > 0 ? (
          <section>
            <Heading>{t('relocation.panel.byCategory')}</Heading>
            <CardShell flush>
              {budget.by_category.map((row) => (
                <ValueRow key={`${row.category}-${row.currency}`} label={row.category} value={money(row.total, row.currency)} />
              ))}
            </CardShell>
          </section>
        ) : null}
      </div>
    );
  }

  if (tool === 'prep') {
    const prep = dashboard.plan_outputs?.interview_prep_content;
    return (
      <div className="biz-journey-list">
        <CardShell>
          {prep ? <p className="biz-journey-prose">{prep}</p> : <EmptyLine text={t('relocation.panel.toolEmpty.prep')} />}
        </CardShell>
      </div>
    );
  }

  if (tool === 'logistics') {
    if (screen === 'packing') {
      return (
        <CardShell flush>
          {logistics.packing.items.length === 0 ? (
            <EmptyLine text={t('relocation.journeyLogisticsEmpty')} />
          ) : logistics.packing.items.map((item) => (
            <ChecklistRow key={item.id} done={item.is_packed} title={item.item} note={item.category} />
          ))}
        </CardShell>
      );
    }
    if (screen === 'arrival') {
      return (
        <CardShell flush>
          {logistics.arrival.items.length === 0 ? (
            <EmptyLine text={t('relocation.journeyLogisticsEmpty')} />
          ) : logistics.arrival.items.map((item) => (
            <ChecklistRow key={item.id} done={item.is_completed} title={item.step} />
          ))}
        </CardShell>
      );
    }
    if (screen === 'contacts') {
      return (
        <CardShell flush>
          {logistics.contacts.length === 0 ? (
            <EmptyLine text={t('relocation.journeyLogisticsEmpty')} />
          ) : logistics.contacts.map((contact) => (
            <div key={contact.id} className="biz-journey-row">
              <span className="biz-journey-main">
                <span className="biz-journey-title">{contact.name}</span>
                <span className="biz-journey-desc">{contact.type ?? ''}</span>
              </span>
              <span className="biz-journey-value">{contact.phone}</span>
            </div>
          ))}
        </CardShell>
      );
    }
    return (
      <div className="biz-journey-list">
        <section>
          <Heading>{t('relocation.panel.yourLists')}</Heading>
          <CardShell flush>
            <Row
              icon={Briefcase}
              title={t('relocation.panel.packing')}
              value={`${logistics.packing.packed}/${logistics.packing.total}`}
              onOpen={() => onOpenScreen('packing')}
            />
            <Row
              icon={MapPin}
              title={t('relocation.panel.arrival')}
              value={`${logistics.arrival.done}/${logistics.arrival.total}`}
              onOpen={() => onOpenScreen('arrival')}
            />
            <Row
              icon={Shield}
              title={t('relocation.panel.contacts')}
              value={String(logistics.contacts.length)}
              onOpen={() => onOpenScreen('contacts')}
            />
          </CardShell>
        </section>
      </div>
    );
  }

  if (tool === 'programs') {
    return (
      <div className="biz-journey-list">
        <CardShell flush>
          {dashboard.courses.length === 0 ? (
            <EmptyLine text={t('relocation.panel.toolEmpty.programs')} />
          ) : dashboard.courses.map((course) => (
            <div key={course.id} className="biz-journey-row">
              <span className="biz-journey-main">
                <span className="biz-journey-title">{course.name}</span>
                <span className="biz-journey-desc">
                  {[course.institution, course.status, course.start_date ? formatDate(course.start_date) : null].filter(Boolean).join(' · ')}
                </span>
              </span>
            </div>
          ))}
        </CardShell>
      </div>
    );
  }

  if (tool === 'extra') {
    return (
      <div className="biz-journey-list">
        {dashboard.notes?.content ? (
          <CardShell>
            <p className="biz-journey-section-label">{t('relocation.journeyNotes')}</p>
            <p className="biz-journey-prose">{dashboard.notes.content}</p>
          </CardShell>
        ) : null}
        <CardShell flush>
          <div className="biz-journey-section-label">{t('relocation.journeyActivity')}</div>
          {dashboard.activity.length === 0 ? (
            <EmptyLine text={t('relocation.panel.toolEmpty.extra')} />
          ) : dashboard.activity.map((event) => (
            <div key={event.id} className="biz-journey-row">
              <span className="biz-journey-main">
                <span className="biz-journey-title">{event.title || event.action}</span>
                <span className="biz-journey-desc">{event.entity} · {formatDateTime(event.created_at)}</span>
              </span>
            </div>
          ))}
        </CardShell>
      </div>
    );
  }

  return null;
}
