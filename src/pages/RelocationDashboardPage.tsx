import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { fetchRelocationDashboard, runConfirmedTool, type DashboardTask, type RelocationDashboardPayload } from '../lib/relocationClient';
import { PageHeader } from '../components/ui/PageHeader';
import { UiEmptyState } from '../components/ui/Surface';
import { Skeleton } from '../components/ui/Skeleton';
import { ActionPlanCard, ActivityCard, AssessmentCard, BudgetCard, DocumentsCard, NotificationsCard, OverviewCard, TimelineCard } from '../components/relocation/RelocationCards';
import { QuickActions } from '../components/relocation/QuickActions';
import { DashboardAssistant } from '../components/relocation/DashboardAssistant';
import { EmployerInvitations } from '../components/relocation/EmployerInvitations';
import { BudgetItemDialog, MilestoneDialog, PlanDialog, TaskDialog } from '../components/relocation/dialogs';
import '../components/relocation/relocation.css';

/**
 * /relocation — the Intelligent Immigration Dashboard.
 *
 * One read (GET /api/relocation/dashboard → relocation_dashboard_v1 as the member) draws every
 * card from real rows: the plan, the action plan's task states (progress is counted, never
 * estimated), the document centre, planned vs spent budget, milestones, notifications, the
 * latest assessment and the member's own audit trail. Every change goes through a Panfilo.ai
 * tool (POST /api/ai/tools/run): the member's own click on a specific button is the explicit
 * confirmation of that one change; a change the ASSISTANT proposes waits for Confirm on its card.
 * No direct database call lives here (scripts/direct-db-audit.mjs).
 */

type Dialog = { kind: 'task'; task: DashboardTask | null } | { kind: 'plan' } | { kind: 'milestone' } | { kind: 'budget' } | null;

function DashboardSkeleton() {
  return (
    <div className="reloc-grid" aria-busy="true">
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className={`ui-card reloc-card${index === 0 ? ' reloc-card--wide' : ''}`}>
          <Skeleton className="h-5 w-40 rounded" />
          <Skeleton className="h-3 w-full rounded" />
          <Skeleton className="h-3 w-5/6 rounded" />
          <Skeleton className="h-10 w-full rounded-xl" />
        </div>
      ))}
    </div>
  );
}

export function RelocationDashboardPage() {
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const [payload, setPayload] = useState<RelocationDashboardPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const userId = user?.id;

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      setPayload(await fetchRelocationDashboard(userId));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('relocLoadError'));
    }
  }, [userId, t]);

  useEffect(() => { void load(); }, [load]);

  /** A change the member asked for with a specific button: their click is the confirmation. */
  const change = useCallback(async (tool: string, args: Record<string, unknown>, successKey: string) => {
    const outcome = await runConfirmedTool({ tool, args, language }, async () => true, userId);
    if (!outcome) return;
    if (outcome.status !== 'ok') throw new Error('message' in outcome ? outcome.message : t('relocToolError'));
    addToast(t(successKey), 'success');
    await load();
  }, [language, userId, t, addToast, load]);

  const toggleTask = async (task: DashboardTask) => {
    setBusyId(task.id);
    try {
      await change('create_or_update_task', { id: task.id, status: task.status === 'done' ? 'todo' : 'done' }, 'relocTaskSaved');
    } catch (err) {
      addToast(err instanceof Error ? err.message : t('relocToolError'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const reachMilestone = async (id: string) => {
    setBusyId(id);
    try {
      await change('create_or_update_milestone', { id, reached: true }, 'relocTaskSaved');
    } catch (err) {
      addToast(err instanceof Error ? err.message : t('relocToolError'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const dashboard = payload?.dashboard ?? null;
  const hasPlan = Boolean(dashboard?.profile?.destination_country);

  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="ui-shell ui-shell--wide">
        <PageHeader
          backTo="/"
          title={t('relocTitle')}
          subtitle={t('relocSubtitle')}
          right={<Link to="/my-journey" className="reloc-btn reloc-btn--sm">{t('myJourney')}</Link>}
        />
        {error && !dashboard && (
          <UiEmptyState icon={<Compass size={28} />} title={t('relocLoadError')} desc={error} action={<button type="button" className="reloc-btn-primary" onClick={() => void load()}>{t('retry')}</button>} />
        )}
        {!dashboard && !error && <DashboardSkeleton />}
        {dashboard && !hasPlan && (
          <UiEmptyState
            icon={<Compass size={28} />}
            title={t('relocNoPlanTitle')}
            desc={t('relocNoPlanDesc')}
            action={<button type="button" className="reloc-btn-primary" onClick={() => setDialog({ kind: 'plan' })}>{t('relocStartPlan')}</button>}
          />
        )}
        {dashboard && hasPlan && userId && (
          <div className="reloc-grid">
            <OverviewCard dashboard={dashboard} entitlements={payload?.entitlements ?? null} onEdit={() => setDialog({ kind: 'plan' })} />
            <EmployerInvitations invitations={payload?.employerInvitations ?? []} userId={userId} onChanged={() => void load()} />
            <ActionPlanCard tasks={dashboard.tasks} onAdd={() => setDialog({ kind: 'task', task: null })} onEdit={(task) => setDialog({ kind: 'task', task })} onToggle={toggleTask} busyId={busyId} />
            <DocumentsCard documents={dashboard.documents} />
            <BudgetCard dashboard={dashboard} onAdd={() => setDialog({ kind: 'budget' })} />
            <TimelineCard milestones={dashboard.milestones} onAdd={() => setDialog({ kind: 'milestone' })} onReach={reachMilestone} busyId={busyId} />
            <NotificationsCard notifications={dashboard.notifications} />
            <AssessmentCard assessment={dashboard.assessment} />
            <QuickActions userId={userId} destination={dashboard.profile?.destination_country ?? null} />
            <DashboardAssistant userId={userId} onChanged={() => void load()} />
            <ActivityCard activity={dashboard.activity} />
          </div>
        )}
      </div>

      {dialog?.kind === 'task' && (
        <TaskDialog task={dialog.task} onClose={() => setDialog(null)} onSubmit={(args) => change('create_or_update_task', args, 'relocTaskSaved')} />
      )}
      {dialog?.kind === 'plan' && (
        <PlanDialog profile={dashboard?.profile ?? null} onClose={() => setDialog(null)} onSubmit={(args) => change('create_relocation_plan', args, 'relocPlanSaved')} />
      )}
      {dialog?.kind === 'milestone' && (
        <MilestoneDialog onClose={() => setDialog(null)} onSubmit={(args) => change('create_or_update_milestone', args, 'relocTaskSaved')} />
      )}
      {dialog?.kind === 'budget' && (
        <BudgetItemDialog currency={dashboard?.profile?.budget_currency ?? 'EUR'} onClose={() => setDialog(null)} onSubmit={(args) => change('create_or_update_budget_item', args, 'relocTaskSaved')} />
      )}
    </div>
  );
}
