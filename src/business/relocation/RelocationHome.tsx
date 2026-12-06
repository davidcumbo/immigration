import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpRight, CalendarClock, Compass, Link2, Plus, Scale, Users } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { rpc } from '../api';
import { EmptyState, ErrorNote, Notice, Spinner } from '../ui';
import { countryName, formatCount, formatDate } from '../format';
import { useBusinessT } from '../i18n';
import {
  DashBars, DashCard, DashCluster, DashFigure, DashGreeting, DashGrid, DashPage, DashSkeleton,
} from '../../dashboard/DashKit';
import { RELOCATION_STAGES, RELOCATION_STATUSES, type RelocationCaseDetail, type RelocationCaseRow, type RelocationStatus, type RelocationSummary } from './types';
import { CaseForm, CaseStatusBadge, LinkBadge, StageBadge, caseInputToJson, emptyCaseInput, money } from './shared';
import { BizPersonSuggest, type BizPersonHit } from './BizPersonSuggest';
import { LinkProfileStep, NewCaseChooser } from './NewCaseFlow';

const FILTERS = ['all', ...RELOCATION_STATUSES] as const;
type Filter = typeof FILTERS[number];
type CreateStep = 'closed' | 'choose' | 'manual' | 'link-pick';

/**
 * Conexões → Ligações: Painel de Viagem invites and relocation cases (DashKit).
 * When `embedded`, the Conexões shell already draws the page chrome.
 * When `listFocus`, the overview metrics/charts stay on the Conexões overview tab.
 */
export function RelocationHome({ embedded = false, listFocus = false }: { embedded?: boolean; listFocus?: boolean } = {}) {
  const { organization, can } = useBusiness();
  const { t } = useBusinessT();
  const navigate = useNavigate();
  const args = organization ? { p_org_id: organization.id } : null;
  const summary = useRpc<RelocationSummary>('business_relocation_summary', args);
  const cases = useRpc<RelocationCaseRow[]>('business_relocation_list_cases', args);
  const [filter, setFilter] = useState<Filter>('all');
  const [createStep, setCreateStep] = useState<CreateStep>('closed');
  const [linkPerson, setLinkPerson] = useState<BizPersonHit | null>(null);
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [linkPick, setLinkPick] = useState<BizPersonHit | null>(null);
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const manage = can('relocation.manage');
  const count = (status: RelocationStatus) => summary.data?.cases[status] ?? 0;

  function openNewCase() {
    setLinkPerson(null);
    setCreateStep('choose');
  }

  function closeCreate(force = false) {
    if (linkBusy && !force) return;
    setCreateStep('closed');
    setLinkPerson(null);
    setLinkError(null);
  }

  async function create(input: ReturnType<typeof emptyCaseInput>) {
    const created = await rpc<RelocationCaseDetail>('business_relocation_save_case', {
      p_org_id: organization!.id,
      p_case_id: null,
      p_case: caseInputToJson(input),
    });
    closeCreate(true);
    navigate(`/conexoes/casos/${created.id}`);
  }

  /** @ search → case + invite in one step (no form). Person fields fill when they accept. */
  async function openFromPerson() {
    if (!linkPerson || linkBusy || !organization) return;
    // Refuse a crafted / stale pick before it hits the Worker.
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(linkPerson.id)) {
      setLinkError(t('error.generic'));
      return;
    }
    setLinkBusy(true);
    setLinkError(null);
    try {
      const created = await rpc<RelocationCaseDetail>('business_relocation_open_from_person', {
        p_org_id: organization.id,
        p_user_id: linkPerson.id,
      });
      closeCreate(true);
      navigate(`/conexoes/casos/${created.id}`);
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setLinkBusy(false);
    }
  }

  async function sendLink(caseId: string, person: BizPersonHit) {
    if (linkBusy) return;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(person.id)) {
      setLinkError(t('error.generic'));
      return;
    }
    setLinkBusy(true);
    setLinkError(null);
    try {
      await rpc('business_relocation_invite_employee', {
        p_org_id: organization!.id,
        p_case_id: caseId,
        p_user_id: person.id,
        p_username: person.username || null,
      });
      setLinkingId(null);
      setLinkPick(null);
      cases.reload();
      summary.reload();
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setLinkBusy(false);
    }
  }

  if (summary.error && !summary.data) {
    return <ErrorNote message={summary.error} onRetry={summary.reload} />;
  }
  if (summary.loading || (!summary.data && !summary.error)) {
    return <DashSkeleton blocks={[{ span: 12, height: 88 }, { span: 4, height: 200 }, { span: 4, height: 200 }, { span: 4, height: 200 }, { span: 12, height: 280 }] as const} />;
  }

  const stats = summary.data!;
  const open = count('open');
  const onHold = count('on_hold');
  const closed = count('closed');
  const overdue = stats.overdue_tasks;
  const visible = (cases.data ?? []).filter((c) => filter === 'all' || c.status === filter);
  const needLink = (cases.data ?? []).filter(
    (c) => c.status !== 'closed' && (c.link_status === 'none' || c.link_status === 'declined' || c.link_status === 'revoked'),
  );
  const stageBars = RELOCATION_STAGES.map((stage) => ({
    key: stage,
    label: t(`relocation.stage.${stage}`),
    value: stats.stages[stage] ?? 0,
  }));
  const hasStages = stageBars.some((bar) => bar.value > 0);

  let order = 0;
  const next = () => order++;

  const body = (
    <>
      {!embedded ? (
        <DashGreeting
          text={t('conexoes.linksTitle')}
          subtitle={t('conexoes.linksLead')}
          actions={manage ? (
            <div className="dash-actions">
              <button type="button" className="dash-btn dash-btn--accent" onClick={openNewCase}>
                <Plus className="h-4 w-4" aria-hidden="true" />{t('relocation.newCase')}
              </button>
            </div>
          ) : undefined}
        />
      ) : manage ? (
        <div className="dash-actions mb-4 justify-end">
          <button type="button" className="dash-btn dash-btn--accent" onClick={openNewCase}>
            <Plus className="h-4 w-4" aria-hidden="true" />{t('relocation.newCase')}
          </button>
        </div>
      ) : null}

      <ErrorNote message={cases.error ?? linkError} onRetry={() => { cases.reload(); summary.reload(); setLinkError(null); }} />

      <DashGrid>
        {!listFocus && (
          <>
            <DashCluster span={4}>
              <DashCard index={next()} lift tone="accent" title={t('relocation.stat.open')}
                action={<span className="dash-icon-btn" aria-hidden="true"><Scale className="h-4 w-4" /></span>}>
                <DashFigure value={open} format={formatCount} small />
                <p className="dash-card-desc">{t('relocation.stat.openHint', { onHold, closed })}</p>
              </DashCard>
              <DashCard index={next()} lift title={t('relocation.stat.linked')}
                action={<span className="dash-icon-btn" aria-hidden="true"><Users className="h-4 w-4" /></span>}>
                <DashFigure value={stats.linked} format={formatCount} small />
                <p className="dash-card-desc">{t('relocation.stat.linkedHint', { invited: stats.invited })}</p>
              </DashCard>
              <DashCard index={next()} lift tone={overdue > 0 ? 'accent' : 'default'} title={t('relocation.stat.tasks')}
                action={<span className="dash-icon-btn" aria-hidden="true"><CalendarClock className="h-4 w-4" /></span>}>
                <DashFigure value={stats.open_tasks} format={formatCount} small />
                <p className="dash-card-desc">{t('relocation.stat.tasksHint', { overdue })}</p>
              </DashCard>
              <DashCard index={next()} lift title={t('relocation.stat.budget')}>
                {stats.budget.currency
                  ? <p className="dash-figure dash-figure--sm">{money(stats.budget.total, stats.budget.currency)}</p>
                  : <p className="dash-figure dash-figure--text">—</p>}
                <p className="dash-card-desc">
                  {stats.budget.other_currencies > 0
                    ? t('relocation.stat.budgetHint', { count: stats.budget.other_currencies })
                    : t('relocation.stat.budgetOpen')}
                </p>
              </DashCard>
            </DashCluster>

            <DashCard span={4} index={next()} title={t('advocacia.casos.chartStages')} description={t('advocacia.casos.chartStagesBody')}>
              {hasStages
                ? <DashBars data={stageBars} label={t('advocacia.casos.chartStages')} format={formatCount} />
                : <p className="dash-empty">{t('advocacia.casos.chartStagesEmpty')}</p>}
            </DashCard>

            <DashCard span={4} index={next()} title={t('relocation.upcoming')} description={t('relocation.upcomingBody')}>
              {stats.upcoming.length === 0 ? (
                <p className="dash-empty">{t('advocacia.casos.upcomingEmpty')}</p>
              ) : (
                <ul className="dash-rows">
                  {stats.upcoming.map((item) => (
                    <li key={item.id}>
                      <Link to={`/conexoes/casos/${item.id}`} className="dash-row">
                        <CalendarClock className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="dash-row-main">
                          <span className="dash-row-title">{item.employee_name}</span>
                          <span className="dash-row-desc">{countryName(item.destination_country)} · {formatDate(item.target_date)}</span>
                        </span>
                        <StageBadge stage={item.stage} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </DashCard>
          </>
        )}

        {manage && needLink.length > 0 && (
          <DashCard span={12} index={next()} title={t('advocacia.casos.linkTitle')} description={t('advocacia.casos.linkBody')}>
            <Notice tone="info">{t('advocacia.casos.linkAutoHint')}</Notice>
            <ul className="dash-rows mt-3">
              {needLink.map((row) => (
                <li key={row.id} className="dash-conexoes-need-row flex flex-col gap-3 px-1 py-3 sm:flex-row sm:items-start">
                  <span className="dash-row-main min-w-0 flex-1">
                    <span className="dash-row-title">{row.employee_name}</span>
                    <span className="dash-row-desc">
                      {countryName(row.destination_country)}
                      {row.link_status !== 'none' ? ` · ${t(`relocation.link.${row.link_status}`)}` : ''}
                    </span>
                  </span>
                  {linkingId === row.id ? (
                    <div className="w-full max-w-sm space-y-2">
                      <BizPersonSuggest
                        label={t('advocacia.casos.mentionLabel')}
                        hint={t('advocacia.casos.mentionHint')}
                        selected={linkPick}
                        onSelect={setLinkPick}
                        onClear={() => setLinkPick(null)}
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="dash-btn dash-btn--accent"
                          disabled={linkBusy || !linkPick}
                          onClick={() => linkPick && void sendLink(row.id, linkPick)}
                        >
                          <Link2 className="h-4 w-4" aria-hidden="true" />{t('relocation.invite')}
                        </button>
                        <button type="button" className="dash-btn" disabled={linkBusy} onClick={() => { setLinkingId(null); setLinkPick(null); }}>
                          {t('relocation.form.cancel')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button type="button" className="dash-btn self-start" onClick={() => { setLinkingId(row.id); setLinkPick(null); setLinkError(null); }}>
                      <Link2 className="h-4 w-4" aria-hidden="true" />{t('advocacia.casos.linkAction')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </DashCard>
        )}

        {listFocus ? (
          <div className="dash-span-12" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {cases.data && cases.data.length > 0 && (
              <div className="dash-creator-periods" role="group" aria-label={t('relocation.filterByStatus')}>
                {FILTERS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className="dash-creator-period"
                    aria-pressed={filter === value}
                    onClick={() => setFilter(value)}
                  >
                    {value === 'all' ? t('relocation.filter.all') : t(`relocation.status.${value}`)}
                    {value !== 'all' ? ` ${count(value)}` : ''}
                  </button>
                ))}
              </div>
            )}
            {!cases.data && !cases.error ? (
              <Spinner />
            ) : cases.data && cases.data.length === 0 ? (
              <EmptyState
                icon={<Compass className="h-6 w-6" aria-hidden="true" />}
                title={t('relocation.noCases')}
                body={t('relocation.noCasesBody')}
                action={manage && (
                  <button type="button" className="dash-btn dash-btn--accent" onClick={openNewCase}>
                    <Plus className="h-4 w-4" aria-hidden="true" />{t('relocation.newCase')}
                  </button>
                )}
              />
            ) : visible.length === 0 ? (
              <p className="dash-empty">{t('relocation.noCasesInFilter')}</p>
            ) : (
              <div className="dash-creator-community">
                {visible.map((row) => (
                  <Link key={row.id} to={`/conexoes/casos/${row.id}`} className="dash-creator-community-row">
                    <span
                      className="dash-avatar"
                      style={{
                        background: row.link_status === 'linked' ? 'var(--dash-good)' : 'var(--dash-blue)',
                        color: '#ffffff',
                      }}
                      aria-hidden="true"
                    >
                      {row.link_status === 'linked' ? <Users className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}
                    </span>
                    <span className="dash-creator-community-main min-w-0">
                      <p className="dash-creator-community-name">
                        {row.employee_name}
                        <span className="dash-creator-community-meta">
                          {' · '}
                          {t(`relocation.stage.${row.stage}`)}
                          {row.status !== 'open' ? ` · ${t(`relocation.status.${row.status}`)}` : ''}
                        </span>
                      </p>
                      <p className="dash-creator-community-text">
                        {row.role_title ? `${row.role_title} · ` : ''}
                        {row.origin_country ? `${countryName(row.origin_country)} → ` : ''}
                        {countryName(row.destination_country)}
                        {row.target_date ? ` · ${formatDate(row.target_date)}` : ''}
                      </p>
                    </span>
                    {row.link_status !== 'none' && (
                      <span className={`dash-chip${row.link_status === 'linked' ? ' dash-chip--good' : row.link_status === 'invited' ? ' dash-chip--accent' : ''}`}>
                        {t(`relocation.link.${row.link_status}`)}
                      </span>
                    )}
                  </Link>
                ))}
              </div>
            )}
          </div>
        ) : (
          <DashCard
            span={12}
            index={next()}
            title={t('relocation.cases')}
            description={cases.data ? t('advocacia.casos.listHint', { count: cases.data.length }) : undefined}
            action={cases.data && cases.data.length > 0 ? (
              <div className="dash-tabs" role="group" aria-label={t('relocation.filterByStatus')}>
                {FILTERS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className="dash-tab"
                    aria-pressed={filter === value}
                    aria-selected={filter === value}
                    onClick={() => setFilter(value)}
                  >
                    {value === 'all' ? t('relocation.filter.all') : t(`relocation.status.${value}`)}
                    {value !== 'all' ? ` ${count(value)}` : ''}
                  </button>
                ))}
              </div>
            ) : manage ? (
              <button type="button" className="dash-btn dash-btn--ink" onClick={openNewCase}>
                <Plus className="h-4 w-4" aria-hidden="true" />{t('relocation.newCase')}
              </button>
            ) : undefined}
          >
            {!cases.data && !cases.error ? (
              <Spinner />
            ) : cases.data && cases.data.length === 0 ? (
              <EmptyState
                icon={<Compass className="h-6 w-6" aria-hidden="true" />}
                title={t('relocation.noCases')}
                body={t('relocation.noCasesBody')}
                action={manage && (
                  <button type="button" className="dash-btn dash-btn--accent" onClick={openNewCase}>
                    <Plus className="h-4 w-4" aria-hidden="true" />{t('relocation.newCase')}
                  </button>
                )}
              />
            ) : visible.length === 0 ? (
              <p className="dash-empty">{t('relocation.noCasesInFilter')}</p>
            ) : (
              <ul className="dash-rows">
                {visible.map((row) => (
                  <li key={row.id}>
                    <Link to={`/conexoes/casos/${row.id}`} className="dash-row">
                      <span className="dash-row-main min-w-0">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="dash-row-title">{row.employee_name}</span>
                          <StageBadge stage={row.stage} />
                          <CaseStatusBadge status={row.status} />
                          <LinkBadge status={row.link_status} />
                        </span>
                        <span className="dash-row-desc">
                          {row.role_title ? `${row.role_title} · ` : ''}
                          {row.origin_country ? `${countryName(row.origin_country)} → ` : ''}
                          {countryName(row.destination_country)}
                          {row.destination_city ? ` (${row.destination_city})` : ''}
                          {row.target_date ? ` · ${t('relocation.target', { date: formatDate(row.target_date) })}` : ''}
                          {` · ${t('relocation.tasksOpen', { open: row.tasks_open, total: row.tasks_total })}`}
                          {row.budget_amount !== null && row.budget_currency ? ` · ${money(row.budget_amount, row.budget_currency)}` : ''}
                        </span>
                      </span>
                      {row.link_status === 'linked'
                        ? <Users className="h-4 w-4 shrink-0" style={{ color: 'var(--dash-good)' }} aria-hidden="true" />
                        : <ArrowUpRight className="h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </DashCard>
        )}
      </DashGrid>

      <NewCaseChooser
        open={createStep === 'choose'}
        onClose={closeCreate}
        onManual={() => setCreateStep('manual')}
        onLink={() => { setLinkPerson(null); setCreateStep('link-pick'); }}
      />

      <LinkProfileStep
        open={createStep === 'link-pick'}
        onClose={closeCreate}
        selected={linkPerson}
        onSelect={(person) => { setLinkError(null); setLinkPerson(person); }}
        onClear={() => setLinkPerson(null)}
        onSend={() => { void openFromPerson(); }}
        busy={linkBusy}
        error={linkError}
      />

      {createStep === 'manual' && (
        <CaseForm
          open
          title={t('relocation.newCase')}
          initial={emptyCaseInput()}
          onClose={closeCreate}
          onSubmit={(input) => create(input)}
        />
      )}
    </>
  );

  if (embedded) {
    return <div data-testid="business-relocation">{body}</div>;
  }
  return <DashPage testId="business-relocation">{body}</DashPage>;
}
