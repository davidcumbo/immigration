import { lazy, Suspense, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CalendarClock, Download } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { rpc } from '../api';
import { Avatar, Card, Dialog, DialogCancelButton, DialogPrimaryButton, ErrorNote, Field, Notice, PageHeader, Spinner } from '../ui';
import { formatDateTime } from '../format';
import { useBusinessT } from '../i18n';
import { CLOSED_STAGES, INTERVIEW_MODES, PIPELINE, type ApplicationDetail } from './types';
import { StageBadge } from './shared';

// The CV templates load only when an application is opened.
const CandidateProfile = lazy(() => import('./CandidateProfile'));

function ScheduleDialog({ open, onClose, onDone, applicationId }: { open: boolean; onClose(): void; onDone(): void; applicationId: string }) {
  const { organization } = useBusiness();
  const { t } = useBusinessT();
  const [when, setWhen] = useState('');
  const [duration, setDuration] = useState('45');
  const [mode, setMode] = useState<string>('VIDEO');
  const [details, setDetails] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await rpc('business_talent_schedule_interview', {
        p_org_id: organization!.id, p_application_id: applicationId, p_scheduled_at: new Date(when).toISOString(),
        p_duration_minutes: Number(duration), p_mode: mode, p_details: details.trim() || null,
      });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} title={t('talent.scheduleInterview')} onClose={onClose}
      footer={<>
        <DialogCancelButton onClick={onClose} label={t('common.cancel')} />
        <DialogPrimaryButton
          type="submit"
          form="biz-interview"
          label={busy ? t('common.saving') : t('talent.schedule')}
          disabled={busy || !when}
          busy={busy}
          icon="check"
        />
      </>}>
      <form id="biz-interview" onSubmit={submit} className="flex flex-col gap-4">
        <Field label={t('talent.field.when')} htmlFor="int-when" required>
          <input id="int-when" className="biz-input" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} required />
        </Field>
        <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('talent.field.duration')} htmlFor="int-duration">
            <select id="int-duration" className="biz-select" value={duration} onChange={(e) => setDuration(e.target.value)}>
              {[15, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{t('talent.minutes', { count: m })}</option>)}
            </select>
          </Field>
          <Field label={t('talent.field.mode')} htmlFor="int-mode">
            <select id="int-mode" className="biz-select" value={mode} onChange={(e) => setMode(e.target.value)}>
              {INTERVIEW_MODES.map((m) => <option key={m} value={m}>{t(`talent.mode.${m}`)}</option>)}
            </select>
          </Field>
        </div>
        <Field label={t('talent.field.details')} htmlFor="int-details" hint={t('talent.field.detailsHint')}>
          <textarea id="int-details" className="biz-textarea" rows={3} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={500} />
        </Field>
        <ErrorNote message={error} />
      </form>
    </Dialog>
  );
}

export function ApplicationView() {
  const { id } = useParams();
  const { organization, can } = useBusiness();
  const { t } = useBusinessT();
  const detail = useRpc<ApplicationDetail>('business_talent_get_application', organization && id ? { p_org_id: organization.id, p_application_id: id } : null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const app = detail.data;
  if (detail.error) return <ErrorNote message={detail.error} onRetry={detail.reload} />;
  if (!app || !organization) return <Spinner />;
  const closed = CLOSED_STAGES.includes(app.stage);
  const review = can('talent.review');
  const manage = can('talent.manage');

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      detail.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    }
  }

  const move = (stage: string) => act(() => rpc('business_talent_move_application', { p_org_id: organization.id, p_application_id: app.id, p_stage: stage }));
  const addNote = (event: FormEvent) => {
    event.preventDefault();
    if (!note.trim()) return;
    void act(async () => { await rpc('business_talent_add_note', { p_org_id: organization.id, p_application_id: app.id, p_body: note.trim() }); setNote(''); });
  };

  return (
    <div className="flex flex-col gap-5" data-testid="business-talent-application">
      <PageHeader eyebrow={<Link to={`/jobs/${app.job.id}`} className="hover:underline">{app.job.title}</Link>}
        title={app.candidate.full_name ?? t('members.unnamed')} actions={<StageBadge stage={app.stage} />} />
      <ErrorNote message={error} />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-5">
          <Card title={t('talent.candidate')}>
            <div className="flex items-start gap-4">
              <Avatar name={app.candidate.full_name} url={app.candidate.avatar_url} size={56} />
              <dl className="biz-dl flex-1">
                {app.candidate.profession && <><dt>{t('talent.profession')}</dt><dd>{app.candidate.profession}</dd></>}
                {(app.candidate.current_city || app.candidate.country) && <><dt>{t('talent.livesIn')}</dt><dd>{[app.candidate.current_city, app.candidate.country].filter(Boolean).join(', ')}</dd></>}
                {app.candidate.spoken_languages?.length ? <><dt>{t('talent.languages')}</dt><dd>{app.candidate.spoken_languages.join(', ')}</dd></> : null}
                <dt>{t('talent.appliedAt')}</dt><dd>{formatDateTime(app.created_at)}</dd>
              </dl>
            </div>
            <p className="mt-3 text-xs text-biz-muted">{t('talent.contactViaHimmih')}</p>
          </Card>
          <Suspense fallback={<Spinner />}>
            <CandidateProfile organizationId={organization.id} applicationId={app.id} />
          </Suspense>
          <Card title={t('talent.coverLetter')}>
            {app.cover_letter ? <p className="whitespace-pre-line text-sm text-biz-text-2">{app.cover_letter}</p> : <p className="text-sm text-biz-muted">{t('talent.noCoverLetter')}</p>}
            {app.has_cv && review && (
              <a href={`/api/biz/talent/cv?org=${encodeURIComponent(organization.id)}&application=${encodeURIComponent(app.id)}`} className="biz-btn mt-4" download>
                <Download className="h-4 w-4" aria-hidden="true" />{t('talent.downloadCv')}
              </a>
            )}
            {app.has_cv && review && <p className="mt-2 text-xs text-biz-muted">{t('talent.cvAudited')}</p>}
          </Card>
          {review && (
            <Card title={t('talent.notes')} description={t('talent.notesPrivate')}>
              <form onSubmit={addNote} className="flex flex-col gap-2">
                <label htmlFor="biz-note" className="sr-only">{t('talent.addNote')}</label>
                <textarea id="biz-note" className="biz-textarea" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000} placeholder={t('talent.addNote')} />
                <div className="flex justify-end"><button type="submit" className="biz-btn" disabled={!note.trim()}>{t('talent.saveNote')}</button></div>
              </form>
              <ul className="mt-3 flex flex-col gap-3">
                {app.notes.map((n) => (
                  <li key={n.id} className="rounded-lg border border-biz-border p-3">
                    <p className="whitespace-pre-line text-sm text-biz-text">{n.body}</p>
                    <p className="mt-1 text-xs text-biz-muted">{n.author_name ?? t('members.unnamed')} · {formatDateTime(n.created_at)}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          {review && !closed && (
            <Card title={t('talent.moveTo')}>
              <div className="flex flex-col gap-2">
                {PIPELINE.filter((s) => s !== app.stage).map((s) => (
                  <button key={s} type="button" className={s === 'HIRED' || s === 'OFFER' ? 'biz-btn-primary' : 'biz-btn'}
                    onClick={() => { if (!['HIRED', 'REJECTED'].includes(s) || window.confirm(t('talent.finalConfirm'))) void move(s); }}>
                    {t(`talent.stage.${s}`)}
                  </button>
                ))}
              </div>
              <p className="mt-3 text-xs text-biz-muted">{t('talent.candidateNotified')}</p>
            </Card>
          )}
          {closed && <Notice>{t('talent.closedApplication')}</Notice>}
          {app.stage === 'HIRED' && (
            <Card title={t('nav.conexoes')} description={t('talent.hiredConexoesHint')}>
              <Link to="/conexoes" className="biz-btn-primary">
                {t('talent.openInConexoes')}
              </Link>
            </Card>
          )}
          <Card title={t('talent.interviews')}
            actions={manage && !closed && <button type="button" className="biz-btn h-8" onClick={() => setScheduling(true)}><CalendarClock className="h-4 w-4" aria-hidden="true" />{t('talent.schedule')}</button>}>
            {app.interviews.length === 0 ? <p className="text-sm text-biz-muted">{t('talent.noInterviews')}</p> : (
              <ul className="flex flex-col gap-3">
                {app.interviews.map((i) => (
                  <li key={i.id} className="text-sm">
                    <p className={`font-bold ${i.status === 'CANCELLED' ? 'text-biz-muted line-through' : 'text-biz-text'}`}>{formatDateTime(i.scheduled_at)}</p>
                    <p className="text-xs text-biz-muted">{t(`talent.mode.${i.mode}`)} · {t('talent.minutes', { count: i.duration_minutes })}{i.status === 'CANCELLED' ? ` · ${t('talent.cancelled')}` : ''}</p>
                    {i.details && <p className="mt-1 whitespace-pre-line text-xs text-biz-text-2">{i.details}</p>}
                    {manage && i.status === 'SCHEDULED' && (
                      <button type="button" className="mt-1 text-xs font-semibold text-biz-accent-text hover:underline"
                        onClick={() => act(() => rpc('business_talent_cancel_interview', { p_org_id: organization.id, p_interview_id: i.id }))}>
                        {t('talent.cancelInterview')}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title={t('talent.history')}>
            <ol className="flex flex-col gap-2">
              {app.events.map((e) => (
                <li key={e.id} className="text-xs">
                  <span className="font-semibold text-biz-text">
                    {e.kind === 'STAGE_CHANGED' && e.to_stage ? t('talent.event.movedTo', { stage: t(`talent.stage.${e.to_stage}`) }) : t(`talent.event.${e.kind}`)}
                  </span>
                  <span className="block text-biz-muted">
                    {e.actor_kind === 'applicant' ? t('talent.byCandidate') : (e.actor_name ?? '')}{e.actor_name || e.actor_kind === 'applicant' ? ' · ' : ''}{formatDateTime(e.created_at)}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
      <ScheduleDialog open={scheduling} onClose={() => setScheduling(false)} applicationId={app.id}
        onDone={() => { setScheduling(false); detail.reload(); }} />
    </div>
  );
}
