import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Briefcase, Link2, Loader2 } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { rpc } from '../api';
import { Avatar, EmptyState, ErrorNote, Notice, Spinner } from '../ui';
import { formatDate } from '../format';
import { useBusinessT } from '../i18n';
import type { ApplicationRow } from '../talent/types';
import type { RelocationCaseDetail, RelocationCaseRow } from '../relocation/types';

/**
 * Hired Talent applicants in Conexões — follow people the organization already hired,
 * with a one-tap invite to share the Painel de Viagem when Relocation is open.
 */
export function HiredConnections() {
  const { organization, can, bootstrap } = useBusiness();
  const { t } = useBusinessT();
  const navigate = useNavigate();
  const args = organization ? { p_org_id: organization.id, p_stage: 'HIRED' } : null;
  const hired = useRpc<ApplicationRow[]>('business_talent_list_applications', args);
  const cases = useRpc<RelocationCaseRow[]>(
    'business_relocation_list_cases',
    organization && can('relocation.read') ? { p_org_id: organization.id } : null,
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const relocationOpen = bootstrap?.flags['business.relocation.enabled'] === true || Boolean(bootstrap?.access.is_staff);
  const canInvite = relocationOpen && can('relocation.manage');

  const linkedUserIds = new Set(
    (cases.data ?? [])
      .filter((row) => row.employee?.id && (row.link_status === 'invited' || row.link_status === 'linked'))
      .map((row) => row.employee!.id),
  );
  const caseByUser = new Map(
    (cases.data ?? [])
      .filter((row) => row.employee?.id)
      .map((row) => [row.employee!.id, row] as const),
  );

  async function follow(row: ApplicationRow) {
    const userId = row.applicant_id ?? row.candidate.id;
    if (!userId || !organization || busyId) return;
    const existing = caseByUser.get(userId);
    if (existing) {
      navigate(`/conexoes/casos/${existing.id}`);
      return;
    }
    setBusyId(row.id);
    setError(null);
    try {
      const created = await rpc<RelocationCaseDetail>('business_relocation_open_from_person', {
        p_org_id: organization.id,
        p_user_id: userId,
      });
      navigate(`/conexoes/casos/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusyId(null);
    }
  }

  if (hired.error && !hired.data) {
    return <ErrorNote message={hired.error} onRetry={hired.reload} />;
  }
  if (hired.loading || (!hired.data && !hired.error)) {
    return <Spinner />;
  }

  const rows = hired.data ?? [];

  return (
    <div className="flex flex-col gap-3" data-testid="conexoes-hired">
      <ErrorNote message={error} onRetry={() => setError(null)} />
      {rows.length === 0 ? (
        <EmptyState
          icon={<Briefcase className="h-6 w-6" aria-hidden="true" />}
          title={t('conexoes.hiredEmpty')}
          body={t('conexoes.hiredEmptyBody')}
          action={<Link to="/jobs" className="dash-btn">{t('conexoes.openJobs')}</Link>}
        />
      ) : (
        <>
          <Notice tone="neutral">{t('conexoes.hiredHint')}</Notice>
          <ul className="dash-rows">
            {rows.map((row) => {
              const userId = row.applicant_id ?? row.candidate.id;
              const linked = userId ? linkedUserIds.has(userId) : false;
              const existing = userId ? caseByUser.get(userId) : undefined;
              return (
                <li key={row.id} className="flex flex-col gap-3 border-b border-biz-border px-1 py-3 last:border-0 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar name={row.candidate.full_name} url={row.candidate.avatar_url} size={40} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold text-biz-text">{row.candidate.full_name ?? t('members.unnamed')}</span>
                      <span className="block truncate text-xs text-biz-muted">
                        {row.job.title}
                        {row.candidate.username ? ` · @${row.candidate.username}` : ''}
                        {` · ${t('conexoes.hiredOn', { date: formatDate(row.stage_changed_at || row.created_at) })}`}
                      </span>
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link to={`/jobs/applications/${row.id}`} className="dash-btn">{t('conexoes.openApplication')}</Link>
                    {existing ? (
                      <Link to={`/conexoes/casos/${existing.id}`} className="dash-btn dash-btn--accent">
                        {linked ? t('conexoes.openLink') : t('conexoes.openCase')}
                      </Link>
                    ) : canInvite && userId ? (
                      <button type="button" className="dash-btn dash-btn--accent" disabled={busyId !== null} onClick={() => void follow(row)}>
                        {busyId === row.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Link2 className="h-4 w-4" aria-hidden="true" />}
                        {t('conexoes.followInvite')}
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
