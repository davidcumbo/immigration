import { useState, type FormEvent } from 'react';
import { Link2, Link2Off, Loader2 } from 'lucide-react';
import { Avatar, Card, Field } from '../ui';
import { formatDate } from '../format';
import { useBusinessT } from '../i18n';
import type { RelocationCaseDetail } from './types';

const JOURNEY_STAGES = new Set([
  'planning', 'passport', 'gather_documents', 'apply_visa', 'interview_biometrics',
  'consular_review', 'receive_visa', 'prepare_trip', 'checkin_boarding',
  'immigration_destination', 'country_entry',
]);

/**
 * Link a HIMMIH TRIP account to this relocation case (invite by username → person accepts).
 * Same flow as before; surfaced under Advocacia → Casos.
 */
export function RelocationEmployeeLinkCard({
  row,
  manage,
  closed,
  busy,
  onInvite,
  onUnlink,
}: {
  row: RelocationCaseDetail;
  manage: boolean;
  closed: boolean;
  busy: string | null;
  onInvite: (username: string) => Promise<void>;
  onUnlink: () => void;
}) {
  const { t } = useBusinessT();
  const [username, setUsername] = useState('');
  const progress = row.employee_progress;
  const journeyStage = progress?.stage && JOURNEY_STAGES.has(progress.stage)
    ? t(`relocation.journeyStage.${progress.stage}`)
    : null;

  async function invite(event: FormEvent) {
    event.preventDefault();
    const handle = username.trim().replace(/^@/, '');
    if (!handle) return;
    await onInvite(handle);
    setUsername('');
  }

  return (
    <Card title={t('relocation.employee')} description={t('relocation.employeeBody')}>
      {row.employee ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <Avatar name={row.employee.name} url={row.employee.avatar_url} size={40} />
            <span className="min-w-0">
              <span className="block truncate text-sm font-bold text-biz-text">{row.employee.name ?? row.employee.username ?? '—'}</span>
              <span className="block truncate text-xs text-biz-muted">
                {row.employee.username ? `@${row.employee.username}` : ''}
                {row.link_status === 'invited' ? ` · ${t('relocation.waitingForAnswer')}` : ''}
              </span>
            </span>
          </div>
          {progress ? (
            <div className="rounded-lg border border-biz-border p-3">
              <p className="text-xs font-semibold text-biz-muted">{t('relocation.progress')}</p>
              <div className="mt-2 flex items-center gap-3">
                <div
                  className="h-2 flex-1 overflow-hidden rounded-full bg-biz-surface-2"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={progress.progress_percent}
                  aria-label={t('relocation.progress')}
                >
                  <div className="h-full bg-biz-accent" style={{ width: `${Math.min(100, Math.max(0, progress.progress_percent))}%` }} />
                </div>
                <span className="text-sm font-extrabold text-biz-text">{progress.progress_percent}%</span>
              </div>
              <p className="mt-2 text-sm text-biz-text">
                {journeyStage ? `${journeyStage} · ` : ''}
                {t('relocation.progressTasks', { done: progress.tasks_done, total: progress.tasks_total })}
                {progress.tasks_overdue > 0 ? ` · ${t('relocation.progressOverdue', { count: progress.tasks_overdue })}` : ''}
              </p>
              <p className="mt-1 text-xs text-biz-muted">
                {t('relocation.progressBody')}
                {progress.updated_at ? ` · ${t('relocation.progressUpdated', { date: formatDate(progress.updated_at) })}` : ''}
              </p>
            </div>
          ) : (
            <p className="text-sm text-biz-muted">{t('relocation.progressNone')}</p>
          )}
          {manage && !closed && (
            <button type="button" className="biz-btn self-start" disabled={busy !== null} onClick={onUnlink}>
              <Link2Off className="h-4 w-4" aria-hidden="true" />
              {row.link_status === 'linked' ? t('relocation.unlink') : t('relocation.withdrawInvite')}
            </button>
          )}
        </div>
      ) : manage && !closed ? (
        <form className="flex flex-col gap-3" onSubmit={(e) => { void invite(e); }}>
          <Field label={t('relocation.inviteByUsername')} htmlFor="rc-username" hint={t('relocation.inviteHint')}>
            <input
              id="rc-username"
              className="biz-input"
              value={username}
              maxLength={41}
              autoComplete="off"
              placeholder={t('relocation.usernamePlaceholder')}
              onChange={(e) => setUsername(e.target.value)}
            />
          </Field>
          <button type="submit" className="biz-btn-primary self-start" disabled={busy !== null || !username.trim()}>
            {busy === 'invite' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Link2 className="h-4 w-4" aria-hidden="true" />}
            {t('relocation.invite')}
          </button>
          {(row.link_status === 'declined' || row.link_status === 'revoked') && (
            <p className="text-xs text-biz-muted">{t(`relocation.link.${row.link_status}`)}</p>
          )}
        </form>
      ) : (
        <p className="text-sm text-biz-muted">{t('relocation.noEmployee')}</p>
      )}
    </Card>
  );
}
