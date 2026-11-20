import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarClock, Compass, Link2, Plus, Users } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { rpc } from '../api';
import { Card, EmptyState, ErrorNote, Notice, PageHeader, Spinner, Stat } from '../ui';
import { countryName, formatDate } from '../format';
import { useBusinessT } from '../i18n';
import { RELOCATION_STATUSES, type RelocationCaseDetail, type RelocationCaseRow, type RelocationStatus, type RelocationSummary } from './types';
import { CaseForm, CaseStatusBadge, LinkBadge, StageBadge, caseInputToJson, emptyCaseInput, money } from './shared';

const FILTERS = ['all', ...RELOCATION_STATUSES] as const;
type Filter = typeof FILTERS[number];

/**
 * Advocacia → Casos: relocation cases for the organization, with link-to-HIMMIH invites.
 */
export function RelocationHome() {
  const { organization, can } = useBusiness();
  const { t } = useBusinessT();
  const navigate = useNavigate();
  const args = organization ? { p_org_id: organization.id } : null;
  const summary = useRpc<RelocationSummary>('business_relocation_summary', args);
  const cases = useRpc<RelocationCaseRow[]>('business_relocation_list_cases', args);
  const [filter, setFilter] = useState<Filter>('all');
  const [creating, setCreating] = useState(false);
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [linkUser, setLinkUser] = useState('');
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const manage = can('relocation.manage');
  const count = (status: RelocationStatus) => summary.data?.cases[status] ?? 0;

  async function create(input: ReturnType<typeof emptyCaseInput>, inviteUsername?: string) {
    const created = await rpc<RelocationCaseDetail>('business_relocation_save_case', {
      p_org_id: organization!.id,
      p_case_id: null,
      p_case: caseInputToJson(input),
    });
    if (inviteUsername) {
      await rpc('business_relocation_invite_employee', {
        p_org_id: organization!.id,
        p_case_id: created.id,
        p_username: inviteUsername,
      });
    }
    setCreating(false);
    navigate(`/advocacia/casos/${created.id}`);
  }

  async function sendLink(caseId: string) {
    const handle = linkUser.trim().replace(/^@/, '');
    if (!handle || linkBusy) return;
    setLinkBusy(true);
    setLinkError(null);
    try {
      await rpc('business_relocation_invite_employee', {
        p_org_id: organization!.id,
        p_case_id: caseId,
        p_username: handle,
      });
      setLinkingId(null);
      setLinkUser('');
      cases.reload();
      summary.reload();
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setLinkBusy(false);
    }
  }

  const visible = (cases.data ?? []).filter((c) => filter === 'all' || c.status === filter);
  const needLink = (cases.data ?? []).filter(
    (c) => c.status !== 'closed' && (c.link_status === 'none' || c.link_status === 'declined' || c.link_status === 'revoked'),
  );

  return (
    <div className="flex flex-col gap-5" data-testid="business-relocation">
      <PageHeader
        title={t('advocacia.casos.title')}
        description={t('advocacia.casos.lead')}
        actions={manage && (
          <button type="button" className="biz-btn-primary" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />{t('relocation.newCase')}
          </button>
        )}
      />
      <ErrorNote message={summary.error ?? cases.error ?? linkError} onRetry={() => { summary.reload(); cases.reload(); setLinkError(null); }} />

      {summary.data && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label={t('relocation.stat.open')} value={count('open')} hint={t('relocation.stat.openHint', { onHold: count('on_hold'), closed: count('closed') })} />
          <Stat label={t('relocation.stat.linked')} value={summary.data.linked} hint={t('relocation.stat.linkedHint', { invited: summary.data.invited })} />
          <Stat label={t('relocation.stat.tasks')} value={summary.data.open_tasks} hint={t('relocation.stat.tasksHint', { overdue: summary.data.overdue_tasks })} />
          <Stat
            label={t('relocation.stat.budget')}
            value={summary.data.budget.currency ? money(summary.data.budget.total, summary.data.budget.currency) : '—'}
            hint={summary.data.budget.other_currencies > 0 ? t('relocation.stat.budgetHint', { count: summary.data.budget.other_currencies }) : t('relocation.stat.budgetOpen')}
          />
        </div>
      )}

      {manage && needLink.length > 0 && (
        <Card title={t('advocacia.casos.linkTitle')} description={t('advocacia.casos.linkBody')}>
          <Notice tone="info">{t('advocacia.casos.linkAutoHint')}</Notice>
          <ul className="mt-3 divide-y divide-biz-border rounded-lg border border-biz-border">
            {needLink.map((row) => (
              <li key={row.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-biz-text">{row.employee_name}</span>
                  <span className="block truncate text-xs text-biz-muted">
                    {countryName(row.destination_country)}
                    {row.link_status !== 'none' ? ` · ${t(`relocation.link.${row.link_status}`)}` : ''}
                  </span>
                </span>
                {linkingId === row.id ? (
                  <form
                    className="flex flex-wrap items-center gap-2"
                    onSubmit={(e) => { e.preventDefault(); void sendLink(row.id); }}
                  >
                    <input
                      className="biz-input w-40"
                      value={linkUser}
                      maxLength={41}
                      autoComplete="off"
                      placeholder={t('relocation.usernamePlaceholder')}
                      onChange={(e) => setLinkUser(e.target.value)}
                      aria-label={t('relocation.inviteByUsername')}
                    />
                    <button type="submit" className="biz-btn-primary" disabled={linkBusy || !linkUser.trim()}>
                      <Link2 className="h-4 w-4" aria-hidden="true" />{t('relocation.invite')}
                    </button>
                    <button type="button" className="biz-btn" disabled={linkBusy} onClick={() => { setLinkingId(null); setLinkUser(''); }}>
                      {t('relocation.form.cancel')}
                    </button>
                  </form>
                ) : (
                  <button type="button" className="biz-btn self-start" onClick={() => { setLinkingId(row.id); setLinkUser(''); setLinkError(null); }}>
                    <Link2 className="h-4 w-4" aria-hidden="true" />{t('advocacia.casos.linkAction')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {summary.data && summary.data.upcoming.length > 0 && (
        <Card title={t('relocation.upcoming')} description={t('relocation.upcomingBody')} flush>
          <ul className="divide-y divide-biz-border">
            {summary.data.upcoming.map((item) => (
              <li key={item.id}>
                <Link to={`/advocacia/casos/${item.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-biz-hover">
                  <CalendarClock className="h-4 w-4 shrink-0 text-biz-muted" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-sm font-bold text-biz-text">{item.employee_name}</span>
                  <span className="shrink-0 text-xs text-biz-muted">{countryName(item.destination_country)} · {formatDate(item.target_date)}</span>
                  <StageBadge stage={item.stage} />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {!cases.data && !cases.error ? <Spinner /> : cases.data && (
        <Card
          title={t('relocation.cases')}
          flush
          actions={cases.data.length > 0 && (
            <div className="flex flex-wrap gap-1" aria-label={t('relocation.filterByStatus')}>
              {FILTERS.map((value) => (
                <button key={value} type="button" aria-pressed={filter === value} className="biz-chip" onClick={() => setFilter(value)}>
                  {value === 'all' ? t('relocation.filter.all') : t(`relocation.status.${value}`)}
                  {value !== 'all' && summary.data ? ` ${count(value)}` : ''}
                </button>
              ))}
            </div>
          )}
        >
          {cases.data.length === 0 ? (
            <EmptyState
              icon={<Compass className="h-6 w-6" aria-hidden="true" />}
              title={t('relocation.noCases')}
              body={t('relocation.noCasesBody')}
              action={manage && (
                <button type="button" className="biz-btn-primary" onClick={() => setCreating(true)}>
                  <Plus className="h-4 w-4" aria-hidden="true" />{t('relocation.newCase')}
                </button>
              )}
            />
          ) : visible.length === 0 ? (
            <EmptyState title={t('relocation.noCasesInFilter')} />
          ) : (
            <ul className="divide-y divide-biz-border">
              {visible.map((row) => (
                <li key={row.id}>
                  <Link to={`/advocacia/casos/${row.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-biz-hover">
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-bold text-biz-text">{row.employee_name}</span>
                        <StageBadge stage={row.stage} />
                        <CaseStatusBadge status={row.status} />
                        <LinkBadge status={row.link_status} />
                      </span>
                      <span className="block truncate text-xs text-biz-muted">
                        {row.role_title ? `${row.role_title} · ` : ''}
                        {row.origin_country ? `${countryName(row.origin_country)} → ` : ''}{countryName(row.destination_country)}
                        {row.destination_city ? ` (${row.destination_city})` : ''}
                        {row.target_date ? ` · ${t('relocation.target', { date: formatDate(row.target_date) })}` : ''}
                        {` · ${t('relocation.tasksOpen', { open: row.tasks_open, total: row.tasks_total })}`}
                        {row.budget_amount !== null && row.budget_currency ? ` · ${money(row.budget_amount, row.budget_currency)}` : ''}
                      </span>
                    </span>
                    {row.link_status === 'linked' && <Users className="h-4 w-4 shrink-0 text-biz-accent-text" aria-hidden="true" />}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {creating && (
        <CaseForm
          open
          title={t('relocation.newCase')}
          initial={emptyCaseInput()}
          withInvite={manage}
          onClose={() => setCreating(false)}
          onSubmit={create}
        />
      )}
    </div>
  );
}
