import { useState, type ReactNode } from 'react';
import {
  AlertCircle, ArrowDownLeft, ArrowLeft, ArrowUpRight, Briefcase, Check, CheckCircle2, ChevronRight, CircleHelp, Compass,
  DollarSign, FileText, GraduationCap, MapPin, Mic, Plane, Plus, Shield, User,
} from 'lucide-react';
import { Avatar } from '../ui';
import { countryName, formatDate, formatDateTime } from '../format';
import { useBusinessT } from '../i18n';
import { ChatMarkdown } from '../../panfiloChat/ChatMarkdown';
import { ANSWER_MARKDOWN } from '../panfilo/chatText';
import type { RelocationCaseDetail, SharedDashboard } from './types';
import { money } from './shared';
import {
  CASE_PANEL_TOOLS,
  casePanelDocsBadge,
  casePanelMoneyBadge,
  casePanelMoneyTotals,
  casePanelProgress,
  type CasePanelTool,
} from './casePanelModel';
import {
  CASE_PANEL_PROFILE_FIELDS,
  CASE_PANEL_PROFILE_LABEL,
  casePanelYesNo,
} from './casePanelDossier';

type PanelView = 'overview' | 'guide' | CasePanelTool;

const TOOL_ICONS = {
  relocation: Plane,
  planning: Compass,
  documents: FileText,
  financial: DollarSign,
  prep: Mic,
  logistics: Briefcase,
  extra: Plus,
} as const;

const PHASE_ICONS = {
  plan: Compass,
  profile: User,
  documents: FileText,
  financial: DollarSign,
  application: Shield,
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

function ChipRow({ chips }: { chips: Array<{ label: string; danger?: boolean }> }) {
  if (chips.length === 0) return null;
  return (
    <div className="biz-journey-chips" role="list">
      {chips.map((chip) => (
        <span key={chip.label} className={`biz-journey-chip${chip.danger ? ' biz-journey-chip--danger' : ''}`} role="listitem">
          {chip.label}
        </span>
      ))}
    </div>
  );
}

function PaperBlock({ label, text }: { label: string; text: string }) {
  return (
    <div className="biz-journey-paper">
      <p className="biz-journey-section-label">{label}</p>
      <div className="biz-journey-paper-body">
        <ChatMarkdown components={ANSWER_MARKDOWN}>{text}</ChatMarkdown>
      </div>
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
  officeStage,
  officeStatus,
  layout = 'standalone',
}: {
  dashboard: SharedDashboard;
  employee?: RelocationCaseDetail['employee'];
  /** Organization case stage — shown on the process card like member case-portal status. */
  officeStage?: string | null;
  officeStatus?: string | null;
  /**
   * `embedded` — under the org dossier: no second page title, no repeated name/route,
   * no duplicate office stage/status (those live in the case header + dossier).
   */
  layout?: 'standalone' | 'embedded';
}) {
  const { t } = useBusinessT();
  const embedded = layout === 'embedded';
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

  const nextTitle = progress.nextKind === 'documents' && progress.nextDocumentTitle
    ? progress.nextDocumentTitle
    : t(`relocation.panel.next.${progress.nextKind}.title` as 'relocation.panel.next.start.title');
  const nextDesc = progress.nextKind === 'documents' && progress.nextDocumentTitle
    ? t(progress.nextDocumentUploaded
      ? 'relocation.panel.next.documents.reviewDescription'
      : 'relocation.panel.next.documents.uploadDescription')
    : t(`relocation.panel.next.${progress.nextKind}.description` as 'relocation.panel.next.start.description');
  const nextTool: PanelView =
    progress.nextKind === 'documents' || progress.nextKind === 'generate-docs' ? 'documents'
      : progress.nextKind === 'financial' ? 'financial'
        : progress.nextKind === 'prep' ? 'prep'
          : progress.nextKind === 'logistics' ? 'logistics'
            : progress.nextKind === 'discover' ? 'planning'
              : progress.nextKind === 'start' || progress.nextKind === 'profile' ? 'planning'
                : 'overview';

  const docsBadge = casePanelDocsBadge(dashboard);
  const moneyBadge = casePanelMoneyBadge(dashboard, money);
  const moneyTotals = casePanelMoneyTotals(dashboard);
  const overviewCurrency = moneyTotals.currency;
  const overviewBalance = moneyTotals.balance;
  const showLowBalance = overviewBalance != null
    && profile?.initial_budget
    && overviewBalance < Number(profile.initial_budget) * 0.2
    && progress.nextKind !== 'financial';
  const todayIso = new Date().toISOString().slice(0, 10);
  const overdueTasks = (dashboard.tasks?.items ?? []).filter((item) => {
    if (item.status === 'done') return false;
    const due = item.due_date?.slice(0, 10);
    return !!due && due < todayIso;
  });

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

  if (view === 'guide') {
    return (
      <section
        className="biz-journey"
        data-testid="case-journey-dashboard"
        data-view="guide"
        aria-label={t('relocation.panel.viewGuide')}
      >
        <button type="button" className="biz-journey-back" onClick={() => setView('overview')}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t('relocation.journeyMirrorTitle')}
        </button>
        <Heading>{t('relocation.panel.viewGuide')}</Heading>
        <div className="biz-journey-list" data-testid="case-panel-overview-guide">
          <CardShell>
            <p className="biz-journey-prose">{t('relocation.panel.guideOverview')}</p>
          </CardShell>
          <CardShell flush>
            <Row icon={FileText} title={t('relocation.panel.guideDocuments')} onOpen={() => openTool('documents')} />
            <Row icon={DollarSign} title={t('relocation.panel.guideFinancial')} onOpen={() => openTool('financial')} />
            <Row icon={Mic} title={t('relocation.panel.guidePrep')} onOpen={() => openTool('prep')} />
            <Row icon={Briefcase} title={t('relocation.panel.guideLogistics')} onOpen={() => openTool('logistics')} />
            <Row icon={Plus} title={t('relocation.panel.guideExtra')} onOpen={() => openTool('extra')} />
          </CardShell>
        </div>
      </section>
    );
  }

  if (view !== 'overview') {
    const screenTitle = screen?.startsWith('doc:')
      ? t('relocation.panel.screen.document')
      : screen
        ? t(`relocation.panel.screen.${screen}` as 'relocation.panel.screen.packing')
        : t(`relocation.panel.tool.${view}`);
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
        <Heading>{screenTitle}</Heading>
        <ToolPanel
          tool={view}
          dashboard={dashboard}
          screen={screen}
          onOpenScreen={setScreen}
          onOpenTool={openTool}
        />
      </section>
    );
  }

  return (
    <section
      className="biz-journey"
      data-testid="case-journey-dashboard"
      data-view="overview"
      data-layout={layout}
      aria-label={t('relocation.journeyMirrorTitle')}
    >
      {!embedded ? (
        <div className="biz-journey-page-title">
          <h2>{t('relocation.journeyMirrorTitle')}</h2>
          <p>{t('relocation.journeyMirrorBody')}</p>
        </div>
      ) : null}

      <div className="biz-journey-list">
        <CardShell flush>
          {embedded ? (
            <Row
              icon={User}
              title={t('relocation.panel.openPlanning')}
              desc={routeLine}
              onOpen={() => openTool('planning')}
            />
          ) : (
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
          )}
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
            onOpen={() => { setScreen(null); setView('guide'); }}
          />
        </CardShell>

        {!profile?.planning_stage ? (
          <section data-testid="case-panel-entry-pending">
            <Heading>{t('relocation.panel.entryHeading')}</Heading>
            <CardShell flush>
              <div className="biz-journey-row">
                <span className="biz-journey-main">
                  <span className="biz-journey-desc">{t('relocation.panel.entryBody')}</span>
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

        {profile?.planning_stage === 'exploring' ? (
          <section data-testid="case-panel-exploring">
            <Heading>{t('relocation.panel.organiseIdea')}</Heading>
            <CardShell flush>
              <div className="biz-journey-row">
                <span className="biz-journey-main">
                  <span className="biz-journey-desc">{t('relocation.panel.organiseIdeaBody')}</span>
                </span>
              </div>
              {dashboard.plan_outputs?.discovery_plan ? (
                <div className="biz-journey-block">
                  <p className="biz-journey-section-label">{t('relocation.journeyDiscoveryPlan')}</p>
                  <div className="biz-journey-paper-body" style={{ maxHeight: 160, overflow: 'hidden' }}>
                    <ChatMarkdown components={ANSWER_MARKDOWN}>
                      {dashboard.plan_outputs.discovery_plan.slice(0, 600)}
                    </ChatMarkdown>
                  </div>
                </div>
              ) : null}
              <Row
                icon={Compass}
                title={t('relocation.panel.openPlanning')}
                onOpen={() => openTool('planning')}
              />
            </CardShell>
          </section>
        ) : null}

        {profile?.planning_stage === 'has_plans' ? (
          <section data-testid="case-panel-has-plans">
            <Heading>{t('relocation.panel.panfiloPanel')}</Heading>
            <CardShell flush>
              <div className="biz-journey-row">
                <span className="biz-journey-main">
                  <span className="biz-journey-desc">{t('relocation.panel.panfiloPanelBody')}</span>
                </span>
              </div>
              {(dashboard.plan_outputs?.situation_analysis || dashboard.plan_outputs?.discovery_plan) ? (
                <div className="biz-journey-block">
                  <p className="biz-journey-section-label">
                    {dashboard.plan_outputs?.situation_analysis
                      ? t('relocation.journeySituation')
                      : t('relocation.journeyDiscoveryPlan')}
                  </p>
                  <div className="biz-journey-paper-body" style={{ maxHeight: 160, overflow: 'hidden' }}>
                    <ChatMarkdown components={ANSWER_MARKDOWN}>
                      {(dashboard.plan_outputs.situation_analysis || dashboard.plan_outputs.discovery_plan || '').slice(0, 600)}
                    </ChatMarkdown>
                  </div>
                </div>
              ) : null}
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
            {!embedded && officeStage && ['intake', 'assessment', 'visa', 'relocation', 'arrived'].includes(officeStage) ? (
              <ValueRow
                label={t('relocation.panel.officeStage')}
                value={t(`relocation.stage.${officeStage}` as 'relocation.stage.intake')}
              />
            ) : null}
            {!embedded && officeStatus ? (
              <ValueRow
                label={t('relocation.panel.officeStatus')}
                value={t(`relocation.status.${officeStatus}` as 'relocation.status.active')}
                accent
              />
            ) : null}
            {overdueTasks.map((item) => (
              <button
                key={item.id}
                type="button"
                className="biz-journey-row"
                data-testid="case-panel-task-overdue"
                onClick={() => openTool('relocation')}
              >
                <AlertCircle className="biz-journey-icon biz-journey-icon--danger" aria-hidden="true" />
                <span className="biz-journey-main">
                  <span className="biz-journey-title biz-journey-title--danger">{t('relocation.panel.taskOverdueRow')}</span>
                  <span className="biz-journey-desc">{item.title}</span>
                </span>
                <ChevronRight className="biz-journey-chevron" aria-hidden="true" />
              </button>
            ))}
            {dashboard.tasks.overdue > overdueTasks.length ? (
              <ValueRow
                label={t('relocation.panel.taskOverdue')}
                value={String(dashboard.tasks.overdue)}
              />
            ) : null}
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

        {showLowBalance ? (
          <section data-testid="case-panel-low-balance">
            <Heading>{t('relocation.panel.alerts')}</Heading>
            <CardShell flush>
              <Row
                icon={AlertCircle}
                title={t('relocation.panel.lowBalance')}
                desc={`${t('relocation.panel.currentBalance')}: ${money(overviewBalance, overviewCurrency)}`}
                onOpen={() => openTool('financial')}
              />
            </CardShell>
          </section>
        ) : null}

        {dashboard.generated_at ? (
          <p className="biz-journey-empty" data-testid="case-panel-generated-at">
            {t('relocation.panel.snapshotAt')}: {formatDateTime(dashboard.generated_at)}
          </p>
        ) : null}
      </div>
    </section>
  );
}

function ToolPanel({
  tool,
  dashboard,
  screen,
  onOpenScreen,
  onOpenTool,
}: {
  tool: CasePanelTool;
  dashboard: SharedDashboard;
  screen: string | null;
  onOpenScreen: (screen: string | null) => void;
  onOpenTool: (tool: CasePanelTool) => void;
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
  const moneyTotals = casePanelMoneyTotals(dashboard);
  const spentTotal = moneyTotals.spent;
  const incomeTotal = moneyTotals.income;
  const plannedRows = budget.planned ?? [];
  const spentRows = budget.spent ?? [];
  const currency = moneyTotals.currency;
  const balance = moneyTotals.balance;
  const incomeItems = budget.expenses.filter((item) => item.category === 'income');
  const expenseItems = budget.expenses.filter((item) => item.category !== 'income');
  const originDocs = docs.items.filter((item) => item.level === 1);
  const destinationDocs = docs.items.filter((item) => item.level === 2);

  function ToolGuide({ body }: { body: string }) {
    return (
      <section data-testid="case-panel-tool-guide">
        <Heading>{t('relocation.panel.viewGuide')}</Heading>
        <CardShell>
          <p className="biz-journey-prose">{body}</p>
        </CardShell>
      </section>
    );
  }

  function taskMeta(task: SharedDashboard['tasks']['items'][number]): string {
    return [
      task.status,
      task.priority,
      task.category,
      task.stage,
      task.source === 'panfilo' ? 'Panfilo.ai' : null,
      task.due_date ? t('relocation.taskDueOn', { date: formatDate(task.due_date) }) : t('relocation.taskNoDue'),
    ].filter(Boolean).join(' · ');
  }

  if (tool === 'relocation') {
    if (screen === 'tasks-pending') {
      return (
        <CardShell flush>
          {pendingTasks.length === 0 ? <EmptyLine text={t('relocation.journeyTasksEmptyPending')} /> : pendingTasks.map((task) => (
            <div key={task.id} className="biz-journey-row" data-task-id={task.id}>
              <span className="biz-journey-main">
                <span className="biz-journey-title">{task.title}</span>
                <span className="biz-journey-desc">{taskMeta(task)}</span>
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
            <div key={task.id} className="biz-journey-row" data-task-id={task.id}>
              <span className="biz-journey-main">
                <span className="biz-journey-title biz-journey-muted">{task.title}</span>
                <span className="biz-journey-desc">{taskMeta(task)}</span>
              </span>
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
                    <span className="biz-journey-desc">
                      {[item.stage, item.target_date ? formatDate(item.target_date) : t('relocation.noTarget'), item.description]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                </div>
              ))}
              {milestones.reached_items.map((item) => (
                <div key={item.id} className="biz-journey-row">
                  <span className="biz-journey-main">
                    <span className="biz-journey-title biz-journey-muted">{item.title}</span>
                    <span className="biz-journey-desc">
                      {[item.stage, item.reached_at ? formatDate(item.reached_at) : '—', t('relocation.journeyMilestoneReached'), item.description]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                </div>
              ))}
            </>
          )}
        </CardShell>
      );
    }
    if (screen === 'activity') {
      return (
        <CardShell flush>
          {dashboard.activity.length === 0 ? (
            <EmptyLine text={t('relocation.panel.toolEmpty.activity')} />
          ) : dashboard.activity.map((event) => (
            <div key={event.id} className="biz-journey-row">
              <span className="biz-journey-main">
                <span className="biz-journey-title">{event.title || event.action}</span>
                <span className="biz-journey-desc">
                  {[event.actor, event.entity, formatDateTime(event.created_at)].filter(Boolean).join(' · ')}
                </span>
              </span>
            </div>
          ))}
        </CardShell>
      );
    }
    if (screen === 'budget') {
      return (
        <CardShell flush>
          <ValueRow label={t('relocation.journeyBudgetInitial')} value={money(profile?.initial_budget ?? null, currency)} />
          {plannedRows.length > 0 ? plannedRows.map((row) => (
            <ValueRow key={`plan-${row.currency}`} label={`${t('relocation.panel.plannedTotal')} (${row.currency})`} value={money(row.total, row.currency)} />
          )) : (
            <ValueRow label={t('relocation.panel.plannedTotal')} value={money(0, currency)} />
          )}
          {spentRows.length > 0 ? spentRows.map((row) => (
            <ValueRow key={`spent-${row.currency}`} label={`${t('relocation.journeySpent')} (${row.currency})`} value={money(row.total, row.currency)} />
          )) : (
            <ValueRow label={t('relocation.journeySpent')} value={money(spentTotal, currency)} />
          )}
          <ValueRow label={t('relocation.panel.income')} value={money(incomeTotal, currency)} />
          <ValueRow label={t('relocation.panel.currentBalance')} value={money(balance, currency)} accent />
          {budget.planned_items.length === 0 ? (
            <EmptyLine text={t('relocation.journeyMoneyEmpty')} />
          ) : budget.planned_items.map((item) => (
            <div key={item.id} className="biz-journey-row">
              <span className="biz-journey-main">
                <span className="biz-journey-title">{item.label}</span>
                <span className="biz-journey-desc">{[item.category, item.stage].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="biz-journey-value">{money(item.planned_amount, item.currency)}</span>
            </div>
          ))}
        </CardShell>
      );
    }
    return (
      <div className="biz-journey-reloc-grid" data-testid="case-panel-relocation">
        <article className="biz-journey-reloc-card biz-journey-reloc-card--wide">
          <header className="biz-journey-reloc-head">
            <Compass className="biz-journey-icon" aria-hidden="true" />
            <h3 className="biz-journey-reloc-title">{t('relocation.journeyOverview')}</h3>
          </header>
          <dl className="biz-journey-facts">
            <div><dt>{t('relocation.field.destinationCountry')}</dt><dd>{profile?.destination_country ? countryName(profile.destination_country) : '—'}</dd></div>
            <div><dt>{t('relocation.field.originCountry')}</dt><dd>{profile?.origin_country ? countryName(profile.origin_country) : '—'}</dd></div>
            <div><dt>{t('advocacia.casos.goalType')}</dt><dd>{profile?.goal_type ?? profile?.purpose ?? '—'}</dd></div>
            <div><dt>{t('advocacia.casos.visaType')}</dt><dd>{profile?.visa_type ?? '—'}</dd></div>
            <div><dt>{t('relocation.journeyStageLabel')}</dt><dd>{profile?.current_stage ?? '—'}</dd></div>
            <div><dt>{t('relocation.field.targetDate')}</dt><dd>{profile?.travel_date ? formatDate(profile.travel_date) : t('relocation.noTarget')}</dd></div>
          </dl>
        </article>

        <article className="biz-journey-reloc-card">
          <header className="biz-journey-reloc-head">
            <Briefcase className="biz-journey-icon" aria-hidden="true" />
            <h3 className="biz-journey-reloc-title">{t('relocation.journeyTasks')}</h3>
            <button type="button" className="biz-journey-reloc-link" onClick={() => onOpenScreen('tasks-pending')}>
              {t('relocation.journeyTasksPending')}
            </button>
          </header>
          <p className="biz-journey-desc">
            {t('relocation.progress')}: <strong className="biz-journey-accent">{tasks.progress_percent}%</strong>
            {' · '}
            {t('relocation.panel.progressOf', { done: String(tasks.done), total: String(tasks.total) })}
          </p>
          <Meter value={tasks.progress_percent} label={t('relocation.progress')} />
          <ChipRow
            chips={[
              { label: `${t('relocation.panel.taskTodo')} ${tasks.todo}` },
              { label: `${t('relocation.panel.taskInProgress')} ${tasks.in_progress}` },
              ...(tasks.blocked > 0 ? [{ label: `${t('relocation.panel.taskBlocked')} ${tasks.blocked}` }] : []),
              ...(tasks.overdue > 0 ? [{ label: `${t('relocation.panel.taskOverdue')} ${tasks.overdue}`, danger: true }] : []),
            ]}
          />
          {pendingTasks.length === 0 ? (
            <p className="biz-journey-empty" style={{ padding: '8px 0 0' }}>{t('relocation.journeyTasksEmptyPending')}</p>
          ) : (
            <ul className="biz-journey-reloc-list">
              {pendingTasks.slice(0, 5).map((task) => (
                <li key={task.id} className="biz-journey-reloc-item" data-task-id={task.id}>
                  <span className="biz-journey-title">{task.title}</span>
                  <span className="biz-journey-desc">{taskMeta(task)}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="biz-journey-reloc-actions">
            <button type="button" className="biz-journey-reloc-link" onClick={() => onOpenScreen('tasks-done')}>
              {t('relocation.journeyTasksDone')} ({doneTasks.length})
            </button>
          </div>
        </article>

        <article className="biz-journey-reloc-card">
          <header className="biz-journey-reloc-head">
            <FileText className="biz-journey-icon" aria-hidden="true" />
            <h3 className="biz-journey-reloc-title">{t('relocation.journeyDocuments')}</h3>
            <button type="button" className="biz-journey-reloc-link" onClick={() => onOpenTool('documents')}>
              {t('relocation.panel.tool.documents')}
            </button>
          </header>
          {docs.total === 0 ? (
            <p className="biz-journey-empty" style={{ padding: 0 }}>{t('relocation.journeyDocumentsEmpty')}</p>
          ) : (
            <>
              <p className="biz-journey-desc">
                {docs.uploaded}/{docs.total} · {t('relocation.panel.docsApproved')} {docs.approved} · {t('relocation.panel.docsPending')} {docs.pending}
              </p>
              {docs.needs_correction > 0 ? (
                <ChipRow chips={[{ label: `${t('relocation.panel.docsNeedsCorrection')} ${docs.needs_correction}`, danger: true }]} />
              ) : null}
              {docs.items[0] ? (
                <div className="biz-journey-reloc-item" data-doc-id={docs.items[0].id}>
                  <span className="biz-journey-title">{docs.items[0].title}</span>
                  <span className="biz-journey-desc">
                    {[
                      docs.items[0].uploaded ? t('relocation.panel.docUploaded') : t('relocation.panel.docMissing'),
                      docs.items[0].ai_verified ? t('relocation.panel.docVerified') : null,
                    ].filter(Boolean).join(' · ')}
                  </span>
                </div>
              ) : null}
            </>
          )}
        </article>

        <article className="biz-journey-reloc-card">
          <header className="biz-journey-reloc-head">
            <DollarSign className="biz-journey-icon" aria-hidden="true" />
            <h3 className="biz-journey-reloc-title">{t('relocation.panel.budgetCard')}</h3>
            <button type="button" className="biz-journey-reloc-link" onClick={() => onOpenScreen('budget')}>
              {t('relocation.panel.budgetCard')}
            </button>
          </header>
          <dl className="biz-journey-facts">
            <div><dt>{t('relocation.journeyBudgetInitial')}</dt><dd>{money(profile?.initial_budget ?? null, currency)}</dd></div>
            {plannedRows.length > 0 ? plannedRows.map((row) => (
              <div key={`p-${row.currency}`}><dt>{t('relocation.panel.plannedTotal')} ({row.currency})</dt><dd>{money(row.total, row.currency)}</dd></div>
            )) : (
              <div><dt>{t('relocation.panel.plannedTotal')}</dt><dd>{money(0, currency)}</dd></div>
            )}
            {spentRows.length > 0 ? spentRows.map((row) => (
              <div key={`s-${row.currency}`}><dt>{t('relocation.journeySpent')} ({row.currency})</dt><dd>{money(row.total, row.currency)}</dd></div>
            )) : (
              <div><dt>{t('relocation.journeySpent')}</dt><dd>{money(spentTotal, currency)}</dd></div>
            )}
            <div><dt>{t('relocation.panel.currentBalance')}</dt><dd>{money(balance, currency)}</dd></div>
          </dl>
          {budget.by_category.length > 0 ? (
            <ul className="biz-journey-reloc-list">
              {budget.by_category.slice(0, 6).map((row) => (
                <li key={`${row.category}-${row.currency}`} className="biz-journey-reloc-item">
                  <span className="biz-journey-title">{row.category}</span>
                  <span className="biz-journey-desc">{money(row.total, row.currency)}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <button type="button" className="biz-journey-reloc-link" onClick={() => onOpenTool('financial')}>
            {t('relocation.panel.tool.financial')}
          </button>
        </article>

        <article className="biz-journey-reloc-card">
          <header className="biz-journey-reloc-head">
            <Plane className="biz-journey-icon" aria-hidden="true" />
            <h3 className="biz-journey-reloc-title">{t('relocation.journeyMilestones')}</h3>
            <button type="button" className="biz-journey-reloc-link" onClick={() => onOpenScreen('milestones')}>
              {milestones.reached}/{milestones.total}
            </button>
          </header>
          {milestones.upcoming.length === 0 && milestones.reached_items.length === 0 ? (
            <p className="biz-journey-empty" style={{ padding: 0 }}>{t('relocation.journeyMilestonesEmpty')}</p>
          ) : (
            <ul className="biz-journey-reloc-list">
              {milestones.upcoming.slice(0, 3).map((item) => (
                <li key={item.id} className="biz-journey-reloc-item">
                  <span className="biz-journey-title">{item.title}</span>
                  <span className="biz-journey-desc">{item.target_date ? formatDate(item.target_date) : t('relocation.noTarget')}</span>
                </li>
              ))}
              {milestones.reached_items.slice(0, 2).map((item) => (
                <li key={item.id} className="biz-journey-reloc-item">
                  <span className="biz-journey-title biz-journey-muted">{item.title}</span>
                  <span className="biz-journey-desc">{item.reached_at ? formatDate(item.reached_at) : '—'}</span>
                </li>
              ))}
            </ul>
          )}
        </article>

        <article className="biz-journey-reloc-card">
          <header className="biz-journey-reloc-head">
            <Shield className="biz-journey-icon" aria-hidden="true" />
            <h3 className="biz-journey-reloc-title">{t('relocation.journeyAssessment')}</h3>
          </header>
          {dashboard.assessment ? (
            <>
              <p className="biz-journey-prose" style={{ padding: 0 }}>{dashboard.assessment.summary}</p>
              <p className="biz-journey-desc">
                {[
                  dashboard.assessment.destination_country,
                  dashboard.assessment.destination_code,
                  dashboard.assessment.created_at ? formatDate(dashboard.assessment.created_at) : null,
                  dashboard.assessment.pathways > 0
                    ? t('relocation.journeyPathways', { count: dashboard.assessment.pathways })
                    : null,
                  dashboard.assessment.top
                    ? `${dashboard.assessment.top.name} (${dashboard.assessment.top.eligibility})`
                    : null,
                ].filter(Boolean).join(' · ')}
              </p>
              {(dashboard.assessment.pathway_list ?? []).slice(0, 4).map((path) => (
                <div key={`${path.rank}-${path.name}`} className="biz-journey-reloc-item">
                  <span className="biz-journey-title">{path.name}</span>
                  <span className="biz-journey-desc">{path.eligibility}</span>
                </div>
              ))}
            </>
          ) : (
            <p className="biz-journey-empty" style={{ padding: 0 }}>{t('relocation.panel.assessmentEmpty')}</p>
          )}
        </article>

        <article className="biz-journey-reloc-card">
          <header className="biz-journey-reloc-head">
            <FileText className="biz-journey-icon" aria-hidden="true" />
            <h3 className="biz-journey-reloc-title">{t('relocation.journeyActivity')}</h3>
            <button type="button" className="biz-journey-reloc-link" onClick={() => onOpenScreen('activity')}>
              {dashboard.activity.length}
            </button>
          </header>
          {dashboard.activity.length === 0 ? (
            <p className="biz-journey-empty" style={{ padding: 0 }}>{t('relocation.panel.toolEmpty.activity')}</p>
          ) : (
            <ul className="biz-journey-reloc-list">
              {dashboard.activity.slice(0, 4).map((event) => (
                <li key={event.id} className="biz-journey-reloc-item">
                  <span className="biz-journey-title">{event.title || event.action}</span>
                  <span className="biz-journey-desc">
                    {[event.actor, event.entity, formatDateTime(event.created_at)].filter(Boolean).join(' · ')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </article>
      </div>
    );
  }

  if (tool === 'planning') {
    const dossierItems = CASE_PANEL_PROFILE_FIELDS.map((field) => {
      const label = t(CASE_PANEL_PROFILE_LABEL[field]);
      const raw = profile?.[field];
      let value: ReactNode = '—';
      if (typeof raw === 'boolean') value = casePanelYesNo(t, raw);
      else if (field === 'date_of_birth' || field === 'travel_date' || field === 'updated_at') {
        value = typeof raw === 'string' && raw ? formatDate(raw) : '—';
      } else if (field === 'origin_country' || field === 'destination_country' || field === 'current_country') {
        value = typeof raw === 'string' && raw ? countryName(raw) : '—';
      } else if (field === 'initial_budget' || field === 'financial_capacity') {
        value = money(typeof raw === 'number' ? raw : null, profile?.budget_currency ?? null);
      } else if (raw !== null && raw !== undefined && raw !== '') {
        value = String(raw);
      }
      return { displayLabel: label, value, field };
    });
    const planBody = dashboard.plan_outputs?.discovery_plan
      || dashboard.plan_outputs?.situation_analysis
      || t('relocation.panel.planMissing');
    const issued = dashboard.plan_outputs?.updated_at
      || dashboard.plan_outputs?.discovery_completed_at
      || dashboard.generated_at;
    return (
      <div className="biz-journey-list" data-testid="case-panel-planning">
        <article className="biz-journey-report" data-testid="case-panel-planning-paper">
          <header className="biz-journey-report-head">
            <div className="biz-journey-report-brand">
              <Avatar name="Panfilo.ai" size={44} />
              <div>
                <p className="biz-journey-report-kicker">HIMMIH TRIP · Panfilo.ai</p>
                <h1 className="biz-journey-report-title">{t('relocation.panel.planTitle')}</h1>
                <p className="biz-journey-report-sub">
                  {dashboard.plan_outputs?.discovery_plan
                    ? t('relocation.panel.planAgreed')
                    : t('relocation.panel.planDeep')}
                </p>
              </div>
            </div>
            <dl className="biz-journey-report-meta">
              <div>
                <dt>{t('relocation.panel.planHolder')}</dt>
                <dd>{profile?.full_name || t('relocation.panel.planToDefine')}</dd>
              </div>
              <div>
                <dt>{t('relocation.field.originCountry')}</dt>
                <dd>{profile?.origin_country ? countryName(profile.origin_country) : t('relocation.panel.planToDefine')}</dd>
              </div>
              <div>
                <dt>{t('relocation.field.destinationCountry')}</dt>
                <dd>{profile?.destination_country ? countryName(profile.destination_country) : t('relocation.panel.planToDefine')}</dd>
              </div>
              <div>
                <dt>{t('relocation.panel.planRoute')}</dt>
                <dd>{profile?.visa_type || profile?.goal_type || t('relocation.panel.planInReview')}</dd>
              </div>
            </dl>
          </header>
          <div className="biz-journey-report-body">
            <div className="biz-journey-report-bar">
              <p className="biz-journey-report-section">{t('relocation.panel.planGuidance')}</p>
              <p className="biz-journey-report-issued">
                {issued
                  ? t('relocation.panel.planIssued', { date: formatDate(issued) })
                  : null}
              </p>
            </div>
            <div className="biz-journey-report-prose">
              <ChatMarkdown components={ANSWER_MARKDOWN}>{planBody}</ChatMarkdown>
            </div>
          </div>
          <footer className="biz-journey-report-foot">
            <p>{t('relocation.panel.planFooter')}</p>
            <p>{t('relocation.panel.planDisclaimer')}</p>
          </footer>
        </article>

        <section>
          <Heading>{t('relocation.journeyDossier')}</Heading>
          <CardShell flush>
            {dossierItems.map((item) => (
              <div key={item.field} className="biz-journey-row" data-profile-field={item.field}>
                <span className="biz-journey-main">
                  <span className="biz-journey-title">{item.displayLabel}</span>
                </span>
                <span className="biz-journey-value">{item.value}</span>
              </div>
            ))}
          </CardShell>
        </section>
        {dashboard.dependents.length > 0 ? (
          <CardShell flush>
            <div className="biz-journey-section-label">{t('relocation.journeyDependents')}</div>
            {dashboard.dependents.map((dep) => (
              <div key={dep.id} className="biz-journey-row">
                <span className="biz-journey-main">
                  <span className="biz-journey-title">{dep.label}</span>
                  <span className="biz-journey-desc">
                    {dep.relationship} · {dep.age_band}
                    {dep.needs_visa ? ` · ${t('relocation.journeyNeedsVisa')}` : ''}
                    {dep.needs_school ? ` · ${t('relocation.journeyNeedsSchool')}` : ''}
                    {dep.notes ? ` · ${dep.notes}` : ''}
                  </span>
                </span>
              </div>
            ))}
          </CardShell>
        ) : null}
        {dashboard.assessment ? (
          <CardShell flush>
            <div className="biz-journey-block">
              <p className="biz-journey-section-label">{t('relocation.journeyAssessment')}</p>
              <p className="biz-journey-prose">{dashboard.assessment.summary}</p>
              <p className="biz-journey-desc" style={{ padding: '0 16px 12px' }}>
                {dashboard.assessment.destination_country}
                {dashboard.assessment.created_at ? ` · ${formatDate(dashboard.assessment.created_at)}` : ''}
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
    if (screen?.startsWith('doc:')) {
      const docId = screen.slice(4);
      const doc = docs.items.find((item) => item.id === docId);
      if (!doc) return <EmptyLine text={t('relocation.journeyDocumentsEmpty')} />;
      return (
        <div className="biz-journey-list" data-testid="case-panel-document-detail" data-doc-id={doc.id}>
          <CardShell flush>
            <ValueRow label={t('relocation.panel.docTitle')} value={doc.title} />
            <ValueRow label={t('relocation.panel.docLevel')} value={doc.level === 2 ? t('relocation.panel.docsDestination') : t('relocation.panel.docsOrigin')} />
            <ValueRow
              label={t('relocation.panel.docStatus')}
              value={(
                doc.status === 'validated' ? t('relocation.panel.docStatusValidated')
                  : doc.status === 'approved' ? t('relocation.panel.docStatusApproved')
                    : doc.status === 'rejected' ? t('relocation.panel.docStatusRejected')
                      : doc.status === 'needs_correction' ? t('relocation.panel.docStatusNeedsCorrection')
                        : doc.status === 'analyzing' ? t('relocation.panel.docStatusAnalyzing')
                          : doc.status === 'uploaded' ? t('relocation.panel.docUploaded')
                            : t('relocation.panel.docStatusPending')
              )}
            />
            <ValueRow
              label={t('relocation.panel.docUploaded')}
              value={doc.uploaded ? t('relocation.yes') : t('relocation.panel.docMissing')}
            />
            <ValueRow label={t('relocation.panel.docVerified')} value={casePanelYesNo(t, doc.ai_verified)} />
            <ValueRow label={t('relocation.panel.docPinned')} value={casePanelYesNo(t, doc.is_pinned)} />
            <ValueRow label={t('relocation.panel.docCompleted')} value={casePanelYesNo(t, doc.is_completed)} />
          </CardShell>
          {doc.description ? (
            <CardShell>
              <p className="biz-journey-section-label">{t('relocation.panel.docDescription')}</p>
              <p className="biz-journey-prose">{doc.description}</p>
            </CardShell>
          ) : null}
          {doc.ai_feedback ? (
            <CardShell>
              <p className="biz-journey-section-label">{t('relocation.panel.docFeedback')}</p>
              <p className="biz-journey-prose">{doc.ai_feedback}</p>
            </CardShell>
          ) : null}
        </div>
      );
    }

    const docStatusLabel = (status: string) => {
      if (status === 'validated') return t('relocation.panel.docStatusValidated');
      if (status === 'approved') return t('relocation.panel.docStatusApproved');
      if (status === 'rejected') return t('relocation.panel.docStatusRejected');
      if (status === 'needs_correction') return t('relocation.panel.docStatusNeedsCorrection');
      if (status === 'analyzing') return t('relocation.panel.docStatusAnalyzing');
      if (status === 'uploaded') return t('relocation.panel.docUploaded');
      return t('relocation.panel.docStatusPending');
    };

    const renderDocList = (items: SharedDashboard['documents']['items'], level: 1 | 2) => {
      const doneCount = items.filter((doc) => (
        level === 1
          ? doc.status === 'approved' || doc.status === 'validated'
          : doc.is_completed
      )).length;
      const percent = items.length === 0 ? 0 : Math.round((doneCount / items.length) * 100);
    const pendingApproval = level === 1
      ? items.filter((doc) => doc.uploaded && doc.status !== 'approved' && doc.status !== 'validated').length
      : 0;
    return (
      <div className="biz-journey-list" data-testid={`case-panel-documents-level-${level}`}>
          <section>
            <div className="biz-journey-heading-row">
              <Heading>
                {level === 1 ? t('relocation.panel.docsOriginProgress') : t('relocation.panel.docsDestinationProgress')}
              </Heading>
              <span className="biz-journey-value biz-journey-muted-value">
                {percent}% {t('relocation.panel.completed')}
              </span>
            </div>
            <CardShell flush>
              {items.length === 0 ? (
                <EmptyLine text={t('relocation.journeyDocumentsEmpty')} />
              ) : items.map((doc) => {
                const done = level === 1
                  ? doc.status === 'approved' || doc.status === 'validated'
                  : doc.is_completed;
                const Mark = done ? CheckCircle2 : FileText;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    className="biz-journey-row"
                    onClick={() => onOpenScreen(`doc:${doc.id}`)}
                  >
                    <Mark
                      className={`biz-journey-icon${done ? ' biz-journey-icon--accent' : ''}`}
                      aria-hidden="true"
                    />
                    <span className="biz-journey-main">
                      <span className="biz-journey-title">{doc.title}</span>
                      {doc.description ? <span className="biz-journey-desc">{doc.description}</span> : null}
                    </span>
                    <span className={`biz-journey-chip${doc.status === 'needs_correction' ? ' biz-journey-chip--danger' : ''}`}>
                      {docStatusLabel(doc.status)}
                    </span>
                    <ChevronRight className="biz-journey-chevron" aria-hidden="true" />
                  </button>
                );
              })}
            </CardShell>
          </section>
          {level === 1 ? (
            <section>
              <Heading>{t('relocation.panel.docsLevel1Ready')}</Heading>
              <CardShell flush>
                <Row
                  icon={Plane}
                  title={pendingApproval > 0
                    ? t('relocation.panel.docsMissingApprovals', { n: String(pendingApproval) })
                    : t('relocation.panel.docsReadyToStart')}
                  desc={t('relocation.panel.docsApprovedCanStart')}
                  onOpen={() => onOpenScreen('destination')}
                />
              </CardShell>
            </section>
          ) : (
            <section>
              <CardShell flush>
                <Row
                  icon={ArrowLeft}
                  title={t('relocation.panel.docsBackToOrigin')}
                  onOpen={() => onOpenScreen('origin')}
                />
              </CardShell>
            </section>
          )}
        </div>
      );
    };

    if (screen === 'origin') return renderDocList(originDocs, 1);
    if (screen === 'destination') return renderDocList(destinationDocs, 2);
    if (screen === 'generate') {
      return <EmptyLine text={t('relocation.panel.toolEmpty.generate')} />;
    }

    return (
      <div className="biz-journey-list" data-testid="case-panel-documents">
        <ToolGuide body={t('relocation.panel.guideDocuments')} />
        <section>
          <Heading>{t('relocation.journeyDocuments')}</Heading>
          <CardShell flush>
            <Row
              icon={FileText}
              title={t('relocation.panel.docsOrigin')}
              desc={t('relocation.panel.docsOriginNote')}
              value={`${originDocs.filter((d) => d.status === 'approved' || d.status === 'validated').length}/${originDocs.length}`}
              onOpen={() => onOpenScreen('origin')}
            />
            <Row
              icon={FileText}
              title={t('relocation.panel.docsDestination')}
              desc={t('relocation.panel.docsDestinationNote')}
              value={`${destinationDocs.filter((d) => d.is_completed).length}/${destinationDocs.length}`}
              onOpen={() => onOpenScreen('destination')}
            />
            <Row
              icon={Plus}
              title={t('relocation.panel.docsGenerate')}
              desc={t('relocation.panel.docsGenerateNote')}
              onOpen={() => onOpenScreen('generate')}
            />
          </CardShell>
          <p className="biz-journey-empty">{t('relocation.panel.docsFlowHint')}</p>
        </section>
        {(docs.needs_correction > 0 || docs.pending > 0) ? (
          <section>
            <Heading>{t('relocation.panel.docsSnapshot')}</Heading>
            <CardShell flush>
              <ValueRow label={t('relocation.panel.docsApproved')} value={`${docs.approved}/${docs.total}`} accent />
              {docs.needs_correction > 0 ? (
                <ValueRow label={t('relocation.panel.docsNeedsCorrection')} value={String(docs.needs_correction)} />
              ) : null}
              {docs.pending > 0 ? (
                <ValueRow label={t('relocation.panel.docsPending')} value={String(docs.pending)} />
              ) : null}
            </CardShell>
          </section>
        ) : null}
      </div>
    );
  }

  if (tool === 'financial') {
    if (screen === 'income') {
      return (
        <CardShell flush>
          {incomeItems.length === 0 ? (
            <EmptyLine text={t('relocation.journeyMoneyEmpty')} />
          ) : incomeItems.map((item) => (
            <div key={item.id} className="biz-journey-row">
              <span className="biz-journey-main">
                <span className="biz-journey-title">{item.description}</span>
                <span className="biz-journey-desc">
                  {[item.category, item.date ? formatDate(item.date) : null].filter(Boolean).join(' · ') || '—'}
                </span>
              </span>
              <span className="biz-journey-value biz-journey-accent">+{money(item.amount, item.currency)}</span>
            </div>
          ))}
        </CardShell>
      );
    }
    if (screen === 'expenses') {
      return (
        <CardShell flush>
          {expenseItems.length === 0 ? (
            <EmptyLine text={t('relocation.journeyMoneyEmpty')} />
          ) : expenseItems.map((item) => (
            <div key={item.id} className="biz-journey-row">
              <span className="biz-journey-main">
                <span className="biz-journey-title">{item.description}</span>
                <span className="biz-journey-desc">
                  {[item.category, item.date ? formatDate(item.date) : null].filter(Boolean).join(' · ') || '—'}
                </span>
              </span>
              <span className="biz-journey-value">-{money(item.amount, item.currency)}</span>
            </div>
          ))}
        </CardShell>
      );
    }
    return (
      <div className="biz-journey-list" data-testid="case-panel-financial">
        <ToolGuide body={t('relocation.panel.guideFinancial')} />
        <section>
          <Heading>{t('relocation.panel.financialSummary')}</Heading>
          <CardShell flush>
            <ValueRow label={t('relocation.journeyBudgetInitial')} value={money(profile?.initial_budget ?? null, currency)} />
            <ValueRow label={t('relocation.panel.income')} value={money(incomeTotal, currency)} />
            <ValueRow label={t('relocation.journeySpent')} value={money(spentTotal, currency)} />
            <ValueRow label={t('relocation.panel.currentBalance')} value={money(balance, currency)} accent />
          </CardShell>
        </section>
        <section>
          <Heading>{t('relocation.panel.transactions')}</Heading>
          <CardShell flush>
            <Row icon={ArrowDownLeft} title={t('relocation.panel.income')} value={String(incomeItems.length)} onOpen={() => onOpenScreen('income')} />
            <Row icon={ArrowUpRight} title={t('relocation.panel.expenses')} value={String(expenseItems.length)} onOpen={() => onOpenScreen('expenses')} />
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
    // Shared interview guide only — member chat / simulator is not copied onto the case.
    const prep = dashboard.plan_outputs?.interview_prep_content;
    return (
      <div className="biz-journey-list" data-testid="case-panel-prep">
        <ToolGuide body={t('relocation.panel.guidePrep')} />
        <section>
          <Heading>{t('relocation.panel.prepGuide')}</Heading>
          <CardShell>
            {prep ? (
              <div className="biz-journey-paper-body" data-testid="case-panel-prep-guide">
                <ChatMarkdown components={ANSWER_MARKDOWN}>{prep}</ChatMarkdown>
              </div>
            ) : (
              <EmptyLine text={t('relocation.panel.toolEmpty.prep')} />
            )}
          </CardShell>
        </section>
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
        <ToolGuide body={t('relocation.panel.guideLogistics')} />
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

  if (tool === 'extra') {
    if (screen === 'courses') {
      return (
        <CardShell flush>
          {dashboard.courses.length === 0 ? (
            <EmptyLine text={t('relocation.panel.toolEmpty.courses')} />
          ) : dashboard.courses.map((course) => (
            <div key={course.id} className="biz-journey-row">
              <span className="biz-journey-main">
                <span className="biz-journey-title">{course.name}</span>
                <span className="biz-journey-desc">
                  {[
                    course.institution,
                    course.start_date ? formatDate(course.start_date) : null,
                    course.end_date ? formatDate(course.end_date) : null,
                  ].filter(Boolean).join(' · ')}
                </span>
              </span>
              {course.status ? <span className="biz-journey-chip">{course.status}</span> : null}
            </div>
          ))}
        </CardShell>
      );
    }
    if (screen === 'notes') {
      return (
        <CardShell>
          {dashboard.notes?.content ? (
            <>
              <p className="biz-journey-prose">{dashboard.notes.content}</p>
              {dashboard.notes.updated_at ? (
                <p className="biz-journey-empty">
                  {t('relocation.panel.notesUpdated')}: {formatDate(dashboard.notes.updated_at)}
                </p>
              ) : null}
            </>
          ) : (
            <EmptyLine text={t('relocation.panel.toolEmpty.notes')} />
          )}
        </CardShell>
      );
    }
    return (
      <div className="biz-journey-list" data-testid="case-panel-extra">
        <ToolGuide body={t('relocation.panel.guideExtra')} />
        <section>
          <Heading>{t('relocation.panel.yourLists')}</Heading>
          <CardShell flush>
            <Row
              icon={CheckCircle2}
              title={t('relocation.journeyTasks')}
              desc={t('relocation.panel.tasksLiveInPlan')}
              onOpen={() => onOpenTool('relocation')}
            />
            <Row
              icon={GraduationCap}
              title={t('relocation.panel.courses')}
              value={String(dashboard.courses.length)}
              onOpen={() => onOpenScreen('courses')}
            />
            <Row
              icon={FileText}
              title={t('relocation.journeyNotes')}
              onOpen={() => onOpenScreen('notes')}
            />
          </CardShell>
        </section>
      </div>
    );
  }

  return null;
}
