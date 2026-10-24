import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { fetchRelocationDashboard, runConfirmedTool, type DashboardTask, type RelocationDashboardPayload } from '../../lib/relocationClient';
import { UiEmptyState } from '../ui/Surface';
import { RelocationDashboardSkeleton } from './RelocationDashboardSkeleton';
import { ActionPlanCard, ActivityCard, AssessmentCard, AssistantCard, BudgetCard, DocumentsCard, OverviewCard, TimelineCard } from './RelocationCards';
import { QuickActions } from './QuickActions';
import { EmployerInvitations } from './EmployerInvitations';
import { BudgetItemDialog, MilestoneDialog, PlanDialog, TaskDialog } from './dialogs';
import type { JourneyTab } from '../../lib/journeyTabs';
import './relocation.css';

/**
 * The Intelligent Immigration Dashboard itself, with no page around it: the "Relocação" tab of the
 * Painel de Viagem (/my-journey?tab=relocation; the old /relocation address redirects there).
 * Panfilo.ai has no chat of its own here: the panel has one general chat, on its Início tab, and
 * the assistant card below opens it.
 *
 * One read (GET /api/relocation/dashboard → relocation_dashboard_v1 as the member) draws every
 * card from real rows: the plan, the action plan's task states (progress is counted, never
 * estimated), the document centre, planned vs spent budget, milestones, the latest assessment
 * and the member's own audit trail. Every change goes through a Panfilo.ai
 * tool (POST /api/ai/tools/run): the member's own click on a specific button is the explicit
 * confirmation of that one change; a change the ASSISTANT proposes waits for Confirm on its card.
 * No direct database call lives here (scripts/direct-db-audit.mjs).
 *
 * This tab is the panel's hub, not a second copy of its other tabs: the stage and the overall
 * progress are the card above the tabs; documents, expenses and the step-by-step process each
 * live in one place, and the cards here summarise them and open that place (`onOpenTab`). The
 * action plan is the one list of the member's tasks. Notifications are the app's bell.
 */

type Dialog = { kind: 'task'; task: DashboardTask | null } | { kind: 'plan' } | { kind: 'milestone' } | { kind: 'budget' } | null;

export function RelocationDashboardView({ intro, onOpenAssistant, onOpenTab }: {
  intro?: ReactNode;
  /** Opens the Painel de Viagem's chat (optionally sending a first message). Absent: no card for it. */
  onOpenAssistant?: (prompt?: string) => void;
  /** Opens another tab of the Painel de Viagem. Absent: the address of that tab is followed instead. */
  onOpenTab?: (tab: JourneyTab) => void;
} = {}) {
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const [payload, setPayload] = useState<RelocationDashboardPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const navigate = useNavigate();
  const userId = user?.id;
  const openTab = (tab: JourneyTab) => (onOpenTab ? onOpenTab(tab) : navigate(`/my-journey?tab=${tab}`));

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
    <>
      {intro}
      {error && !dashboard && (
        <UiEmptyState icon={<Compass size={28} />} title={t('relocLoadError')} desc={error} action={<button type="button" className="reloc-btn-primary" onClick={() => void load()}>{t('retry')}</button>} />
      )}
      {!dashboard && !error && <RelocationDashboardSkeleton />}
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
          <ActionPlanCard tasks={dashboard.tasks} all={payload?.allTasks ?? null} onAdd={() => setDialog({ kind: 'task', task: null })} onEdit={(task) => setDialog({ kind: 'task', task })} onToggle={toggleTask} busyId={busyId} />
          <DocumentsCard documents={dashboard.documents} onOpen={() => openTab('documents')} />
          <BudgetCard dashboard={dashboard} onAdd={() => setDialog({ kind: 'budget' })} onOpenExpenses={() => openTab('financial')} />
          <TimelineCard milestones={dashboard.milestones} onAdd={() => setDialog({ kind: 'milestone' })} onReach={reachMilestone} busyId={busyId} />
          <AssessmentCard assessment={dashboard.assessment} />
          <QuickActions userId={userId} destination={dashboard.profile?.destination_country ?? null} />
          {onOpenAssistant && <AssistantCard onOpen={onOpenAssistant} />}
          <ActivityCard activity={dashboard.activity} />
        </div>
      )}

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
    </>
  );
}
