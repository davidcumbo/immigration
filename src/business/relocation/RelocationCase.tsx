import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Link2, Link2Off, Loader2, Pencil, Plus, Send } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { rpc } from '../api';
import { Avatar, Card, Dialog, EmptyState, ErrorNote, Field, FieldError, Notice, PageHeader, Spinner } from '../ui';
import { countryName, formatDate, formatDateTime } from '../format';
import { useBusinessT } from '../i18n';
import {
  RELOCATION_STAGES, type RelocationCaseDetail, type RelocationEvent, type RelocationStage, type RelocationStatus, type RelocationTaskStatus,
} from './types';
import { CaseForm, CaseStatusBadge, LinkBadge, StageBadge, TaskStatusBadge, caseInputFrom, caseInputToJson, money } from './shared';

const JOURNEY_STAGES = new Set(['planning', 'passport', 'gather_documents', 'apply_visa', 'interview_biometrics', 'consular_review', 'receive_visa', 'prepare_trip', 'checkin_boarding', 'immigration_destination', 'country_entry']);

/** One line of the timeline: who did what, with the values that changed. */
function EventLine({ event }: { event: RelocationEvent }) {
  const { t } = useBusinessT();
  const value = (raw: string | null, kind: RelocationEvent['kind']) => {
    if (!raw) return '';
    if (kind === 'stage_changed') return t(`relocation.stage.${raw}`);
    if (kind === 'status_changed') return t(`relocation.status.${raw}`);
    if (kind === 'task_updated' && ['todo', 'in_progress', 'done'].includes(raw)) return t(`relocation.taskStatus.${raw}`);
    if (kind === 'unlinked' || kind === 'declined') return t(`relocation.link.${raw}`);
    return raw;
  };
  const change = event.from_value || event.to_value
    ? [value(event.from_value, event.kind), value(event.to_value, event.kind)].filter(Boolean).join(' → ')
    : '';
  return (
    <li className="flex gap-3 px-4 py-3">
      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-biz-border-strong" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-biz-text">
          <span className="font-bold">{t(`relocation.event.${event.kind}`)}</span>
          {change ? <span className="text-biz-text-2"> · {change}</span> : null}
        </span>
        {event.note && <span className="mt-0.5 block whitespace-pre-wrap text-sm text-biz-text-2">{event.note}</span>}
        <span className="block text-xs text-biz-muted">
          {event.actor_kind === 'employee' ? t('relocation.actor.employee') : event.actor_name ?? t('relocation.actor.system')} · {formatDateTime(event.created_at)}
        </span>
      </span>
    </li>
  );
}

/**
 * One relocation case: its stage and status, the details, the person (invited by username, and
 * the progress they chose to share), the organization's checklist, the private notes and the
 * timeline. Everything that changes goes through a business_relocation_* function.
 */
export function RelocationCase() {
  const { id } = useParams<{ id: string }>();
  const { organization, can } = useBusiness();
  const { t } = useBusinessT();
  const args = organization && id ? { p_org_id: organization.id, p_case_id: id } : null;
  const detail = useRpc<RelocationCaseDetail>('business_relocation_get_case', args);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [addingTask, setAddingTask] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDue, setTaskDue] = useState('');
  const [note, setNote] = useState('');
  const [username, setUsername] = useState('');
  const manage = can('relocation.manage');
  const row = detail.data;
  const closed = row?.status === 'closed';

  async function run(key: string, fn: () => Promise<unknown>) {
    if (busy) return;
    setBusy(key);
    setError(null);
    try {
      await fn();
      detail.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(null);
    }
  }

  const call = (name: string, extra: Record<string, unknown>) => rpc(name, { p_org_id: organization!.id, ...extra });
  const setStage = (stage: RelocationStage) => run(`stage:${stage}`, () => call('business_relocation_set_stage', { p_case_id: row!.id, p_stage: stage }));
  const setStatus = (status: RelocationStatus) => {
    if (status === 'closed' && !window.confirm(t('relocation.closeConfirm', { name: row!.employee_name }))) return;
    void run(`status:${status}`, () => call('business_relocation_set_status', { p_case_id: row!.id, p_status: status }));
  };
  const setTaskStatus = (taskId: string, status: RelocationTaskStatus) => run(`task:${taskId}`, () => call('business_relocation_set_task_status', { p_task_id: taskId, p_status: status }));

  async function addTask(event: FormEvent) {
    event.preventDefault();
    const title = taskTitle.trim();
    if (title.length < 3) { setError(t('relocation.form.errTask')); return; }
    await run('task:new', async () => {
      await call('business_relocation_save_task', { p_case_id: row!.id, p_task_id: null, p_task: { title, due_date: taskDue || null } });
      setTaskTitle('');
      setTaskDue('');
      setAddingTask(false);
    });
  }

  async function addNote(event: FormEvent) {
    event.preventDefault();
    const text = note.trim();
    if (!text) return;
    await run('note', async () => {
      await call('business_relocation_add_note', { p_case_id: row!.id, p_note: text });
      setNote('');
    });
  }

  async function invite(event: FormEvent) {
    event.preventDefault();
    const handle = username.trim().replace(/^@/, '');
    if (!handle) return;
    await run('invite', async () => {
      await call('business_relocation_invite_employee', { p_case_id: row!.id, p_username: handle });
      setUsername('');
    });
  }

  const unlink = () => {
    if (!window.confirm(t('relocation.unlinkConfirm'))) return;
    void run('unlink', () => call('business_relocation_unlink_employee', { p_case_id: row!.id }));
  };

  async function save(input: ReturnType<typeof caseInputFrom>) {
    await call('business_relocation_save_case', { p_case_id: row!.id, p_case: caseInputToJson(input) });
    setEditing(false);
    detail.reload();
  }

  if (!row && !detail.error) return <Spinner />;
  if (!row) return <ErrorNote message={detail.error} onRetry={detail.reload} />;

  const progress = row.employee_progress;
  const journeyStage = progress?.stage && JOURNEY_STAGES.has(progress.stage) ? t(`relocation.journeyStage.${progress.stage}`) : null;

  return (
    <div className="flex flex-col gap-5" data-testid="business-relocation-case">
      <Link to="/advocacia/casos" className="inline-flex items-center gap-1 text-sm font-semibold text-biz-muted hover:text-biz-text">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />{t('relocation.backToCases')}
      </Link>
      <PageHeader
        eyebrow={t('product.relocation.title')}
        title={<span className="flex flex-wrap items-center gap-2">{row.employee_name}<StageBadge stage={row.stage} /><CaseStatusBadge status={row.status} /><LinkBadge status={row.link_status} /></span>}
        description={[row.role_title, `${row.origin_country ? `${countryName(row.origin_country)} → ` : ''}${countryName(row.destination_country)}${row.destination_city ? ` (${row.destination_city})` : ''}`].filter(Boolean).join(' · ')}
        actions={manage && (
          <>
            {!closed && <button type="button" className="biz-btn" onClick={() => setEditing(true)}><Pencil className="h-4 w-4" aria-hidden="true" />{t('relocation.editCase')}</button>}
            {row.status === 'open' && <button type="button" className="biz-btn" disabled={busy !== null} onClick={() => setStatus('on_hold')}>{t('relocation.putOnHold')}</button>}
            {row.status === 'on_hold' && <button type="button" className="biz-btn" disabled={busy !== null} onClick={() => setStatus('open')}>{t('relocation.resume')}</button>}
            {closed
              ? <button type="button" className="biz-btn" disabled={busy !== null} onClick={() => setStatus('open')}>{t('relocation.reopen')}</button>
              : <button type="button" className="biz-btn" disabled={busy !== null} onClick={() => setStatus('closed')}>{t('relocation.close')}</button>}
          </>
        )} />
      <ErrorNote message={error ?? detail.error} onRetry={detail.reload} />
      {closed && <Notice tone="neutral">{t('relocation.closedNotice', { date: formatDate(row.closed_at) })}</Notice>}

      <Card title={t('relocation.stageTitle')} description={t('relocation.stageBody')}>
        <ol className="flex flex-wrap gap-2" aria-label={t('relocation.stageTitle')}>
          {RELOCATION_STAGES.map((stage, index) => {
            const reached = RELOCATION_STAGES.indexOf(row.stage) >= index;
            return (
              <li key={stage}>
                <button type="button" className="biz-chip" aria-pressed={row.stage === stage} disabled={!manage || closed || busy !== null} onClick={() => void setStage(stage)}>
                  {reached && stage !== row.stage ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <span className="text-xs font-bold">{index + 1}</span>}
                  {t(`relocation.stage.${stage}`)}
                </button>
              </li>
            );
          })}
        </ol>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title={t('relocation.details')}>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-xs font-semibold text-biz-muted">{t('relocation.field.targetDate')}</dt><dd className="font-bold text-biz-text">{row.target_date ? formatDate(row.target_date) : t('relocation.noTarget')}</dd></div>
            <div><dt className="text-xs font-semibold text-biz-muted">{t('relocation.field.budget')}</dt><dd className="font-bold text-biz-text">{money(row.budget_amount, row.budget_currency)}</dd></div>
            <div><dt className="text-xs font-semibold text-biz-muted">{t('relocation.field.roleTitle')}</dt><dd className="font-bold text-biz-text">{row.role_title ?? '—'}</dd></div>
            <div><dt className="text-xs font-semibold text-biz-muted">{t('relocation.opened')}</dt><dd className="font-bold text-biz-text">{formatDate(row.created_at)}</dd></div>
          </dl>
          {manage && (
            <div className="mt-4 border-t border-biz-border pt-4">
              <p className="text-xs font-semibold text-biz-muted">{t('relocation.privateNotes')}</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-biz-text">{row.notes || t('relocation.privateNotesEmpty')}</p>
              <p className="mt-2 text-xs text-biz-muted">{t('relocation.privateNotesBody')}</p>
            </div>
          )}
        </Card>

        <Card title={t('relocation.employee')} description={t('relocation.employeeBody')}>
          {row.employee ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <Avatar name={row.employee.name} url={row.employee.avatar_url} size={40} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold text-biz-text">{row.employee.name ?? row.employee.username ?? '—'}</span>
                  <span className="block truncate text-xs text-biz-muted">{row.employee.username ? `@${row.employee.username}` : ''}{row.link_status === 'invited' ? ` · ${t('relocation.waitingForAnswer')}` : ''}</span>
                </span>
              </div>
              {progress ? (
                <div className="rounded-lg border border-biz-border p-3">
                  <p className="text-xs font-semibold text-biz-muted">{t('relocation.progress')}</p>
                  <div className="mt-2 flex items-center gap-3">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-biz-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.progress_percent} aria-label={t('relocation.progress')}>
                      <div className="h-full bg-biz-accent" style={{ width: `${Math.min(100, Math.max(0, progress.progress_percent))}%` }} />
                    </div>
                    <span className="text-sm font-extrabold text-biz-text">{progress.progress_percent}%</span>
                  </div>
                  <p className="mt-2 text-sm text-biz-text">
                    {journeyStage ? `${journeyStage} · ` : ''}{t('relocation.progressTasks', { done: progress.tasks_done, total: progress.tasks_total })}
                    {progress.tasks_overdue > 0 ? ` · ${t('relocation.progressOverdue', { count: progress.tasks_overdue })}` : ''}
                  </p>
                  <p className="mt-1 text-xs text-biz-muted">{t('relocation.progressBody')}{progress.updated_at ? ` · ${t('relocation.progressUpdated', { date: formatDate(progress.updated_at) })}` : ''}</p>
                </div>
              ) : (
                <p className="text-sm text-biz-muted">{t('relocation.progressNone')}</p>
              )}
              {manage && !closed && (
                <button type="button" className="biz-btn self-start" disabled={busy !== null} onClick={unlink}>
                  <Link2Off className="h-4 w-4" aria-hidden="true" />{row.link_status === 'linked' ? t('relocation.unlink') : t('relocation.withdrawInvite')}
                </button>
              )}
            </div>
          ) : manage && !closed ? (
            <form className="flex flex-col gap-3" onSubmit={invite}>
              <Field label={t('relocation.inviteByUsername')} htmlFor="rc-username" hint={t('relocation.inviteHint')}>
                <input id="rc-username" className="biz-input" value={username} maxLength={41} autoComplete="off" placeholder={t('relocation.usernamePlaceholder')} onChange={(e) => setUsername(e.target.value)} />
              </Field>
              <button type="submit" className="biz-btn-primary self-start" disabled={busy !== null || !username.trim()}>
                {busy === 'invite' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Link2 className="h-4 w-4" aria-hidden="true" />}{t('relocation.invite')}
              </button>
              {(row.link_status === 'declined' || row.link_status === 'revoked') && <p className="text-xs text-biz-muted">{t(`relocation.link.${row.link_status}`)}</p>}
            </form>
          ) : (
            <p className="text-sm text-biz-muted">{t('relocation.noEmployee')}</p>
          )}
        </Card>
      </div>

      <Card title={t('relocation.checklist')} description={t('relocation.checklistBody')} flush
        actions={manage && !closed && (
          <button type="button" className="biz-btn" onClick={() => setAddingTask(true)}><Plus className="h-4 w-4" aria-hidden="true" />{t('relocation.newTask')}</button>
        )}>
        {row.tasks.length === 0 ? (
          <EmptyState title={t('relocation.noTasks')} body={t('relocation.noTasksBody')} />
        ) : (
          <ul className="divide-y divide-biz-border">
            {row.tasks.map((task) => (
              <li key={task.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-sm font-bold ${task.status === 'done' ? 'text-biz-muted line-through' : 'text-biz-text'}`}>{task.title}</span>
                  <span className="block text-xs text-biz-muted">
                    {task.due_date ? t('relocation.taskDueOn', { date: formatDate(task.due_date) }) : t('relocation.taskNoDue')}
                    {task.assignee?.name ? ` · ${task.assignee.name}` : ''}
                  </span>
                </span>
                <TaskStatusBadge status={task.status} />
                {manage && !closed && (
                  <span className="flex gap-1">
                    {task.status !== 'done' && <button type="button" className="biz-btn" disabled={busy !== null} onClick={() => void setTaskStatus(task.id, 'done')}>{t('relocation.markDone')}</button>}
                    {task.status === 'todo' && <button type="button" className="biz-btn" disabled={busy !== null} onClick={() => void setTaskStatus(task.id, 'in_progress')}>{t('relocation.markInProgress')}</button>}
                    {task.status === 'done' && <button type="button" className="biz-btn" disabled={busy !== null} onClick={() => void setTaskStatus(task.id, 'todo')}>{t('relocation.markTodo')}</button>}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title={t('relocation.timeline')} flush>
        {manage && !closed && (
          <form className="flex flex-col gap-2 border-b border-biz-border p-4 sm:flex-row sm:items-end" onSubmit={addNote}>
            <Field label={t('relocation.addNote')} htmlFor="rc-note">
              <input id="rc-note" className="biz-input" value={note} maxLength={2000} placeholder={t('relocation.notePlaceholder')} onChange={(e) => setNote(e.target.value)} />
            </Field>
            <button type="submit" className="biz-btn-primary" disabled={busy !== null || !note.trim()} aria-label={t('relocation.addNote')}>
              {busy === 'note' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
            </button>
          </form>
        )}
        {row.events.length === 0 ? <EmptyState title={t('relocation.noEvents')} /> : (
          <ul className="divide-y divide-biz-border">{row.events.map((event) => <EventLine key={event.id} event={event} />)}</ul>
        )}
      </Card>

      {editing && (
        <CaseForm open title={t('relocation.editCase')} initial={caseInputFrom(row)} onClose={() => setEditing(false)} onSubmit={save} />
      )}

      <Dialog open={addingTask} title={t('relocation.newTask')} onClose={() => setAddingTask(false)}
        footer={<>
          <button type="button" className="biz-btn" onClick={() => setAddingTask(false)}>{t('relocation.form.cancel')}</button>
          <button type="submit" form="relocation-task-form" className="biz-btn-primary" disabled={busy !== null}>
            {busy === 'task:new' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{t('relocation.form.save')}
          </button>
        </>}>
        <form id="relocation-task-form" className="flex flex-col gap-4" onSubmit={addTask} noValidate>
          <Field label={t('relocation.taskTitle')} htmlFor="rc-task-title" required>
            <input id="rc-task-title" className="biz-input" value={taskTitle} maxLength={160} autoComplete="off" onChange={(e) => setTaskTitle(e.target.value)} />
          </Field>
          <Field label={t('relocation.taskDue')} htmlFor="rc-task-due">
            <input id="rc-task-due" type="date" className="biz-input" value={taskDue} onChange={(e) => setTaskDue(e.target.value)} />
          </Field>
          {error && <FieldError>{error}</FieldError>}
        </form>
      </Dialog>
    </div>
  );
}
