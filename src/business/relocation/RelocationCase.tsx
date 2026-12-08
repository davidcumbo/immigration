import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Loader2, Pencil, Plus, Send } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { rpc } from '../api';
import { Card, Dialog, DialogCancelButton, DialogPrimaryButton, EmptyState, ErrorNote, Field, FieldError, Notice, PageHeader, Spinner } from '../ui';
import { countryName, formatDate, formatDateTime } from '../format';
import { useBusinessT } from '../i18n';
import {
  RELOCATION_STAGES, type RelocationCaseDetail, type RelocationEvent, type RelocationStage, type RelocationStatus, type RelocationTaskStatus,
} from './types';
import { CaseForm, CaseStatusBadge, LinkBadge, StageBadge, TaskStatusBadge, caseInputFrom, caseInputToJson, money } from './shared';
import { RelocationEmployeeLinkCard } from './RelocationEmployeeLinkCard';
import { CaseJourneyDashboard } from './CaseJourneyDashboard';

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
 * One relocation case. Content is case-only: link / pending / Painel de Viagem mirror when
 * granted, plus the organization's own stage, checklist, notes and timeline. No unrelated
 * Advocacia products are mixed in.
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
  const manage = can('relocation.manage');
  const row = detail.data;
  const closed = row?.status === 'closed';
  const pendingInvite = row?.link_status === 'invited';
  const linked = row?.link_status === 'linked';
  const dashboard = linked ? row?.shared_dashboard ?? null : null;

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

  const profile = dashboard?.profile;
  const routeLine = linked && profile
    ? `${profile.origin_country ? `${countryName(profile.origin_country)} → ` : ''}${profile.destination_country ? countryName(profile.destination_country) : '—'}${profile.current_city ? ` (${profile.current_city})` : ''}`
    : pendingInvite
      ? t('relocation.invitePendingRoute')
      : `${row.origin_country ? `${countryName(row.origin_country)} → ` : ''}${row.destination_country ? countryName(row.destination_country) : '—'}${row.destination_city ? ` (${row.destination_city})` : ''}`;

  return (
    <div className="flex flex-col gap-5" data-testid="business-relocation-case" data-link-status={row.link_status}>
      <Link to="/conexoes" className="inline-flex items-center gap-1 text-sm font-semibold text-biz-muted hover:text-biz-text">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />{t('conexoes.back')}
      </Link>
      {/* Linked cases are the person's Painel de Viagem; office chrome stays secondary below. */}
      <PageHeader
        eyebrow={linked ? t('relocation.journeyMirrorTitle') : t('conexoes.caseEyebrow')}
        title={<span className="flex flex-wrap items-center gap-2">{row.employee_name}<StageBadge stage={row.stage} /><CaseStatusBadge status={row.status} /><LinkBadge status={row.link_status} /></span>}
        description={[row.role_title && linked ? row.role_title : null, routeLine].filter(Boolean).join(' · ')}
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
      {pendingInvite && <Notice tone="info">{t('relocation.invitePendingBanner')}</Notice>}

      {/* Until access is granted: invite / pending only — never a fake Painel. */}
      {!linked ? (
        <RelocationEmployeeLinkCard
          row={row}
          manage={manage}
          closed={closed}
          busy={busy}
          onInvite={async (person) => {
            await run('invite', () => call('business_relocation_invite_employee', {
              p_case_id: row.id,
              p_user_id: person.id,
              p_username: person.username || null,
            }));
          }}
          onUnlink={unlink}
        />
      ) : (
        <>
          <CaseJourneyDashboard
            dashboard={dashboard!}
            employee={row.employee}
            officeStage={row.stage}
            officeStatus={row.status}
          />
          <RelocationEmployeeLinkCard
            row={row}
            manage={manage}
            closed={closed}
            busy={busy}
            onInvite={async () => undefined}
            onUnlink={unlink}
          />
        </>
      )}

      <section
        className="flex flex-col gap-5"
        aria-label={t('relocation.officeSection')}
        data-testid="case-office-file"
      >
        {linked ? (
          <details className="biz-journey-office">
            <summary className="cursor-pointer text-base font-extrabold text-biz-text">{t('relocation.officeSection')}</summary>
            <p className="mt-1 mb-4 text-sm text-biz-muted">{t('relocation.officeSectionBody')}</p>
            <div className="flex flex-col gap-5" data-testid="case-office-body">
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

        <Card title={t('relocation.officeDetails')}>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-xs font-semibold text-biz-muted">{t('relocation.field.budget')}</dt><dd className="font-bold text-biz-text">{money(row.budget_amount, row.budget_currency)}</dd></div>
            <div><dt className="text-xs font-semibold text-biz-muted">{t('relocation.opened')}</dt><dd className="font-bold text-biz-text">{formatDate(row.created_at)}</dd></div>
            {/* While access is pending, do not surface person route fields that may have been seeded earlier. */}
            {!linked && !pendingInvite ? (
              <>
                <div><dt className="text-xs font-semibold text-biz-muted">{t('relocation.field.originCountry')}</dt><dd className="font-bold text-biz-text">{row.origin_country ? countryName(row.origin_country) : '—'}</dd></div>
                <div><dt className="text-xs font-semibold text-biz-muted">{t('relocation.field.destinationCountry')}</dt><dd className="font-bold text-biz-text">{row.destination_country ? countryName(row.destination_country) : '—'}{row.destination_city ? ` (${row.destination_city})` : ''}</dd></div>
                <div><dt className="text-xs font-semibold text-biz-muted">{t('relocation.field.targetDate')}</dt><dd className="font-bold text-biz-text">{row.target_date ? formatDate(row.target_date) : t('relocation.noTarget')}</dd></div>
                <div><dt className="text-xs font-semibold text-biz-muted">{t('relocation.field.roleTitle')}</dt><dd className="font-bold text-biz-text">{row.role_title ?? '—'}</dd></div>
              </>
            ) : null}
          </dl>
          {manage && (
            <div className="mt-4 border-t border-biz-border pt-4">
              <p className="text-xs font-semibold text-biz-muted">{t('relocation.privateNotes')}</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-biz-text">{row.notes || t('relocation.privateNotesEmpty')}</p>
              <p className="mt-2 text-xs text-biz-muted">{t('relocation.privateNotesBody')}</p>
            </div>
          )}
        </Card>

        <Card title={t('relocation.checklist')} description={t('relocation.checklistBody')} flush
          actions={manage && !closed && (
            <button type="button" className="biz-btn" onClick={() => setAddingTask(true)}><Plus className="h-4 w-4" aria-hidden="true" />{t('relocation.newTask')}</button>
          )}>
          {row.tasks.length === 0 ? (
            <EmptyState title={t('relocation.noTasks')} body={t('relocation.noTasksBody')} />
          ) : (
            <ul className="divide-y divide-biz-border">
              {row.tasks.map((task) => (
                <li key={task.id} className="biz-action-row">
                  <span className="biz-action-row-main min-w-0">
                    <span className={`block text-sm font-bold ${task.status === 'done' ? 'text-biz-muted line-through' : 'text-biz-text'}`}>{task.title}</span>
                    <span className="block text-xs text-biz-muted">
                      {task.due_date ? t('relocation.taskDueOn', { date: formatDate(task.due_date) }) : t('relocation.taskNoDue')}
                      {task.assignee?.name ? ` · ${task.assignee.name}` : ''}
                    </span>
                  </span>
                  <div className="biz-action-row-actions items-center">
                    <TaskStatusBadge status={task.status} />
                    {manage && !closed && (
                      <>
                        {task.status !== 'done' && <button type="button" className="biz-btn" disabled={busy !== null} onClick={() => void setTaskStatus(task.id, 'done')}>{t('relocation.markDone')}</button>}
                        {task.status === 'todo' && <button type="button" className="biz-btn" disabled={busy !== null} onClick={() => void setTaskStatus(task.id, 'in_progress')}>{t('relocation.markInProgress')}</button>}
                        {task.status === 'done' && <button type="button" className="biz-btn" disabled={busy !== null} onClick={() => void setTaskStatus(task.id, 'todo')}>{t('relocation.markTodo')}</button>}
                      </>
                    )}
                  </div>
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

            </div>
          </details>
        ) : (
          <>
            <div>
              <h2 className="text-base font-extrabold text-biz-text">{t('relocation.officeSection')}</h2>
              <p className="mt-1 text-sm text-biz-muted">{t('relocation.officeSectionBody')}</p>
            </div>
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

        <Card title={t('relocation.officeDetails')}>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-xs font-semibold text-biz-muted">{t('relocation.field.budget')}</dt><dd className="font-bold text-biz-text">{money(row.budget_amount, row.budget_currency)}</dd></div>
            <div><dt className="text-xs font-semibold text-biz-muted">{t('relocation.opened')}</dt><dd className="font-bold text-biz-text">{formatDate(row.created_at)}</dd></div>
            {/* While access is pending, do not surface person route fields that may have been seeded earlier. */}
            {!linked && !pendingInvite ? (
              <>
                <div><dt className="text-xs font-semibold text-biz-muted">{t('relocation.field.originCountry')}</dt><dd className="font-bold text-biz-text">{row.origin_country ? countryName(row.origin_country) : '—'}</dd></div>
                <div><dt className="text-xs font-semibold text-biz-muted">{t('relocation.field.destinationCountry')}</dt><dd className="font-bold text-biz-text">{row.destination_country ? countryName(row.destination_country) : '—'}{row.destination_city ? ` (${row.destination_city})` : ''}</dd></div>
                <div><dt className="text-xs font-semibold text-biz-muted">{t('relocation.field.targetDate')}</dt><dd className="font-bold text-biz-text">{row.target_date ? formatDate(row.target_date) : t('relocation.noTarget')}</dd></div>
                <div><dt className="text-xs font-semibold text-biz-muted">{t('relocation.field.roleTitle')}</dt><dd className="font-bold text-biz-text">{row.role_title ?? '—'}</dd></div>
              </>
            ) : null}
          </dl>
          {manage && (
            <div className="mt-4 border-t border-biz-border pt-4">
              <p className="text-xs font-semibold text-biz-muted">{t('relocation.privateNotes')}</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-biz-text">{row.notes || t('relocation.privateNotesEmpty')}</p>
              <p className="mt-2 text-xs text-biz-muted">{t('relocation.privateNotesBody')}</p>
            </div>
          )}
        </Card>

        <Card title={t('relocation.checklist')} description={t('relocation.checklistBody')} flush
          actions={manage && !closed && (
            <button type="button" className="biz-btn" onClick={() => setAddingTask(true)}><Plus className="h-4 w-4" aria-hidden="true" />{t('relocation.newTask')}</button>
          )}>
          {row.tasks.length === 0 ? (
            <EmptyState title={t('relocation.noTasks')} body={t('relocation.noTasksBody')} />
          ) : (
            <ul className="divide-y divide-biz-border">
              {row.tasks.map((task) => (
                <li key={task.id} className="biz-action-row">
                  <span className="biz-action-row-main min-w-0">
                    <span className={`block text-sm font-bold ${task.status === 'done' ? 'text-biz-muted line-through' : 'text-biz-text'}`}>{task.title}</span>
                    <span className="block text-xs text-biz-muted">
                      {task.due_date ? t('relocation.taskDueOn', { date: formatDate(task.due_date) }) : t('relocation.taskNoDue')}
                      {task.assignee?.name ? ` · ${task.assignee.name}` : ''}
                    </span>
                  </span>
                  <div className="biz-action-row-actions items-center">
                    <TaskStatusBadge status={task.status} />
                    {manage && !closed && (
                      <>
                        {task.status !== 'done' && <button type="button" className="biz-btn" disabled={busy !== null} onClick={() => void setTaskStatus(task.id, 'done')}>{t('relocation.markDone')}</button>}
                        {task.status === 'todo' && <button type="button" className="biz-btn" disabled={busy !== null} onClick={() => void setTaskStatus(task.id, 'in_progress')}>{t('relocation.markInProgress')}</button>}
                        {task.status === 'done' && <button type="button" className="biz-btn" disabled={busy !== null} onClick={() => void setTaskStatus(task.id, 'todo')}>{t('relocation.markTodo')}</button>}
                      </>
                    )}
                  </div>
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

          </>
        )}
      </section>

      {editing && (
        <CaseForm
          open
          title={t('relocation.editCase')}
          initial={caseInputFrom(row)}
          onClose={() => setEditing(false)}
          onSubmit={save}
          destinationRequired={false}
          personLocked={row.link_status === 'linked'}
          banner={row.link_status === 'linked' || row.link_status === 'invited' ? (
            <Notice tone="info">{t('advocacia.casos.linkedEditBody')}</Notice>
          ) : undefined}
        />
      )}

      <Dialog open={addingTask} title={t('relocation.newTask')} onClose={() => setAddingTask(false)}
        footer={<>
          <DialogCancelButton onClick={() => setAddingTask(false)} label={t('relocation.form.cancel')} />
          <DialogPrimaryButton
            type="submit"
            form="relocation-task-form"
            label={t('relocation.form.save')}
            disabled={busy !== null}
            busy={busy === 'task:new'}
            icon="check"
          />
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
