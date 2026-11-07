import { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { Modal } from '../ui/Modal';
import type { DashboardTask, RelocationDashboard } from '../../lib/relocationClient';
import { BUDGET_CATEGORIES, STAGE_IDS, TASK_CATEGORIES, TASK_PRIORITIES, TASK_STATUSES, budgetCategoryKey, categoryKey, priorityKey, stageTitleKey, statusKey } from './format';

/**
 * The dashboard's own forms. Each one hands its values to a Panfilo.ai tool (relocationClient
 * runPanfiloTool): the server validates the fields again, writes as the member through the
 * audited RPC, and the dashboard reloads. Nothing here touches the database directly.
 */

type Submit = (args: Record<string, unknown>) => Promise<void>;

function Footer({ busy, onClose, formId, label }: { busy: boolean; onClose: () => void; formId: string; label: string }) {
  const { t } = useLanguage();
  return (
    <>
      <button type="button" className="reloc-btn" onClick={onClose} disabled={busy}>{t('cancel')}</button>
      <button type="submit" form={formId} className="reloc-btn-primary" disabled={busy}>
        {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null}
        {label}
      </button>
    </>
  );
}

function StageSelect({ value, onChange, id }: { value: string; onChange: (value: string) => void; id: string }) {
  const { t } = useLanguage();
  return (
    <select id={id} className="ui-input" value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">{t('relocNoStage')}</option>
      {STAGE_IDS.map((stage) => <option key={stage} value={stage}>{t(stageTitleKey(stage) ?? '')}</option>)}
    </select>
  );
}

export function TaskDialog({ task, onClose, onSubmit }: { task: DashboardTask | null; onClose: () => void; onSubmit: Submit }) {
  const { t } = useLanguage();
  const [title, setTitle] = useState(task?.title ?? '');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<string>(task?.status ?? 'todo');
  const [priority, setPriority] = useState<string>(task?.priority ?? 'normal');
  const [category, setCategory] = useState<string>(task?.category ?? 'other');
  const [stage, setStage] = useState<string>(task?.stage ?? '');
  const [dueDate, setDueDate] = useState(task?.due_date ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit({
        ...(task ? { id: task.id } : {}),
        title: title.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
        status, priority, category,
        ...(stage ? { stage } : {}),
        ...(dueDate ? { due_date: dueDate } : {}),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('relocToolError'));
      setBusy(false);
    }
  }

  return (
    <Modal title={task ? task.title : t('relocAddTask')} onClose={onClose} footer={<Footer busy={busy} onClose={onClose} formId="reloc-task-form" label={t('save')} />}>
      <form id="reloc-task-form" className="reloc-form" onSubmit={submit}>
        <label htmlFor="reloc-task-title">{t('title')}
          <input id="reloc-task-title" className="ui-input" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} required autoComplete="off" />
        </label>
        <label htmlFor="reloc-task-desc">{t('relocTaskDescription')}
          <textarea id="reloc-task-desc" className="ui-input" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={2000} />
        </label>
        <div className="reloc-form-row">
          <label htmlFor="reloc-task-status">{t('relocStatusTodo')} / {t('relocStatusDone')}
            <select id="reloc-task-status" className="ui-input" value={status} onChange={(event) => setStatus(event.target.value)}>
              {TASK_STATUSES.map((value) => <option key={value} value={value}>{t(statusKey(value))}</option>)}
            </select>
          </label>
          <label htmlFor="reloc-task-priority">{t('relocTaskPriority')}
            <select id="reloc-task-priority" className="ui-input" value={priority} onChange={(event) => setPriority(event.target.value)}>
              {TASK_PRIORITIES.map((value) => <option key={value} value={value}>{t(priorityKey(value))}</option>)}
            </select>
          </label>
          <label htmlFor="reloc-task-category">{t('relocTaskCategory')}
            <select id="reloc-task-category" className="ui-input" value={category} onChange={(event) => setCategory(event.target.value)}>
              {TASK_CATEGORIES.map((value) => <option key={value} value={value}>{t(categoryKey(value))}</option>)}
            </select>
          </label>
          <label htmlFor="reloc-task-stage">{t('relocTaskStage')}
            <StageSelect id="reloc-task-stage" value={stage} onChange={setStage} />
          </label>
          <label htmlFor="reloc-task-due">{t('relocTaskDue')}
            <input id="reloc-task-due" type="date" className="ui-input" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
          </label>
        </div>
        {error && <p className="reloc-error" role="alert">{error}</p>}
      </form>
    </Modal>
  );
}

export function PlanDialog({ profile, onClose, onSubmit }: { profile: RelocationDashboard['profile']; onClose: () => void; onSubmit: Submit }) {
  const { t } = useLanguage();
  const [destination, setDestination] = useState(profile?.destination_country ?? '');
  const [origin, setOrigin] = useState(profile?.origin_country ?? '');
  const [goal, setGoal] = useState(profile?.goal_type ?? '');
  const [visa, setVisa] = useState(profile?.visa_type ?? '');
  const [timeline, setTimeline] = useState(profile?.timeline ?? '');
  const [travelDate, setTravelDate] = useState(profile?.travel_date ?? '');
  const [stage, setStage] = useState(profile?.current_stage ?? 'planning');
  const [budget, setBudget] = useState(profile?.initial_budget ? String(profile.initial_budget) : '');
  const [currency, setCurrency] = useState(profile?.budget_currency ?? 'USD');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!destination.trim()) return;
    setBusy(true);
    setError(null);
    const amount = Number(budget);
    try {
      await onSubmit({
        destination_country: destination.trim(),
        ...(origin.trim() ? { origin_country: origin.trim() } : {}),
        ...(goal.trim() ? { goal_type: goal.trim() } : {}),
        ...(visa.trim() ? { visa_type: visa.trim() } : {}),
        ...(timeline.trim() ? { timeline: timeline.trim() } : {}),
        ...(travelDate ? { travel_date: travelDate } : {}),
        ...(stage ? { current_stage: stage } : {}),
        ...(budget && Number.isFinite(amount) && amount >= 0 ? { initial_budget: amount } : {}),
        ...(currency.trim().length === 3 ? { budget_currency: currency.trim().toUpperCase() } : {}),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('relocToolError'));
      setBusy(false);
    }
  }

  return (
    <Modal title={profile?.destination_country ? t('relocEditPlan') : t('relocStartPlan')} onClose={onClose} footer={<Footer busy={busy} onClose={onClose} formId="reloc-plan-form" label={t('save')} />}>
      <form id="reloc-plan-form" className="reloc-form" onSubmit={submit}>
        <div className="reloc-form-row">
          <label htmlFor="reloc-plan-destination">{t('relocDestination')}
            <input id="reloc-plan-destination" className="ui-input" value={destination} onChange={(event) => setDestination(event.target.value)} maxLength={80} required autoComplete="country-name" />
          </label>
          <label htmlFor="reloc-plan-origin">{t('relocOrigin')}
            <input id="reloc-plan-origin" className="ui-input" value={origin} onChange={(event) => setOrigin(event.target.value)} maxLength={80} autoComplete="off" />
          </label>
          <label htmlFor="reloc-plan-goal">{t('relocGoal')}
            <input id="reloc-plan-goal" className="ui-input" value={goal} onChange={(event) => setGoal(event.target.value)} maxLength={80} autoComplete="off" />
          </label>
          <label htmlFor="reloc-plan-visa">{t('relocVisa')}
            <input id="reloc-plan-visa" className="ui-input" value={visa} onChange={(event) => setVisa(event.target.value)} maxLength={120} autoComplete="off" />
          </label>
          <label htmlFor="reloc-plan-timeline">{t('relocTimelineField')}
            <input id="reloc-plan-timeline" className="ui-input" value={timeline} onChange={(event) => setTimeline(event.target.value)} maxLength={80} autoComplete="off" />
          </label>
          <label htmlFor="reloc-plan-travel">{t('relocTravelDate')}
            <input id="reloc-plan-travel" type="date" className="ui-input" value={travelDate} onChange={(event) => setTravelDate(event.target.value)} />
          </label>
          <label htmlFor="reloc-plan-stage">{t('relocStage')}
            <StageSelect id="reloc-plan-stage" value={stage} onChange={setStage} />
          </label>
          <label htmlFor="reloc-plan-budget">{t('relocInitialBudget')}
            <input id="reloc-plan-budget" type="number" min={0} step="1" className="ui-input" value={budget} onChange={(event) => setBudget(event.target.value)} inputMode="numeric" />
          </label>
          <label htmlFor="reloc-plan-currency">{t('relocCurrency')}
            <input id="reloc-plan-currency" className="ui-input" value={currency} onChange={(event) => setCurrency(event.target.value.toUpperCase())} maxLength={3} pattern="[A-Za-z]{3}" autoComplete="off" />
          </label>
        </div>
        {error && <p className="reloc-error" role="alert">{error}</p>}
      </form>
    </Modal>
  );
}

export function MilestoneDialog({ onClose, onSubmit }: { onClose: () => void; onSubmit: Submit }) {
  const { t } = useLanguage();
  const [title, setTitle] = useState('');
  const [stage, setStage] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ title: title.trim(), ...(stage ? { stage } : {}), ...(targetDate ? { target_date: targetDate } : {}) });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('relocToolError'));
      setBusy(false);
    }
  }

  return (
    <Modal title={t('relocAddMilestone')} onClose={onClose} footer={<Footer busy={busy} onClose={onClose} formId="reloc-milestone-form" label={t('save')} />}>
      <form id="reloc-milestone-form" className="reloc-form" onSubmit={submit}>
        <label htmlFor="reloc-milestone-title">{t('title')}
          <input id="reloc-milestone-title" className="ui-input" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} required autoComplete="off" />
        </label>
        <div className="reloc-form-row">
          <label htmlFor="reloc-milestone-stage">{t('relocTaskStage')}
            <StageSelect id="reloc-milestone-stage" value={stage} onChange={setStage} />
          </label>
          <label htmlFor="reloc-milestone-date">{t('relocTargetDate')}
            <input id="reloc-milestone-date" type="date" className="ui-input" value={targetDate} onChange={(event) => setTargetDate(event.target.value)} />
          </label>
        </div>
        {error && <p className="reloc-error" role="alert">{error}</p>}
      </form>
    </Modal>
  );
}

export function BudgetItemDialog({ currency: defaultCurrency, onClose, onSubmit }: { currency: string; onClose: () => void; onSubmit: Submit }) {
  const { t } = useLanguage();
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency || 'USD');
  const [category, setCategory] = useState<string>('other');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const planned = Number(amount);
    if (!label.trim() || !Number.isFinite(planned) || planned < 0) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ label: label.trim(), planned_amount: planned, currency: currency.trim().toUpperCase(), category });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('relocToolError'));
      setBusy(false);
    }
  }

  return (
    <Modal title={t('relocAddBudgetItem')} onClose={onClose} footer={<Footer busy={busy} onClose={onClose} formId="reloc-budget-form" label={t('save')} />}>
      <form id="reloc-budget-form" className="reloc-form" onSubmit={submit}>
        <label htmlFor="reloc-budget-label">{t('relocBudgetLabel')}
          <input id="reloc-budget-label" className="ui-input" value={label} onChange={(event) => setLabel(event.target.value)} maxLength={160} required autoComplete="off" />
        </label>
        <div className="reloc-form-row">
          <label htmlFor="reloc-budget-amount">{t('relocBudgetAmount')}
            <input id="reloc-budget-amount" type="number" min={0} step="0.01" className="ui-input" value={amount} onChange={(event) => setAmount(event.target.value)} required inputMode="decimal" />
          </label>
          <label htmlFor="reloc-budget-currency">{t('relocCurrency')}
            <input id="reloc-budget-currency" className="ui-input" value={currency} onChange={(event) => setCurrency(event.target.value.toUpperCase())} maxLength={3} pattern="[A-Za-z]{3}" required autoComplete="off" />
          </label>
          <label htmlFor="reloc-budget-category">{t('relocBudgetCategory')}
            <select id="reloc-budget-category" className="ui-input" value={category} onChange={(event) => setCategory(event.target.value)}>
              {BUDGET_CATEGORIES.map((value) => <option key={value} value={value}>{t(budgetCategoryKey(value))}</option>)}
            </select>
          </label>
        </div>
        {error && <p className="reloc-error" role="alert">{error}</p>}
      </form>
    </Modal>
  );
}
