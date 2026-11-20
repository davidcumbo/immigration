import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ClipboardList, FileWarning, Inbox, MessageSquare, X } from 'lucide-react';
import { panfiloPost, rpc, BusinessApiError } from '../api';
import { useBusiness } from '../BusinessContext';
import { ErrorNote, Spinner } from '../ui';
import { useBusinessT } from '../i18n';
import {
  DashCard, DashCluster, DashFigure, DashGreeting, DashGrid, DashPage, DashSkeleton,
} from '../../dashboard/DashKit';
import { formatCount } from '../format';

interface CaseDeskSnapshot {
  available?: boolean;
  uploads?: number;
  forms?: number;
  email?: string;
  messaging?: string;
  cases?: number;
  openCases?: number;
  openTasks?: number;
  tasksWithOwner?: number;
  pendingDocuments?: number;
  pendingApprovals?: number;
  cycleTimeDays?: number | null;
  revenue?: null;
  invoicing?: string;
  deadlines?: Array<{ title: string; dueAt: string; overdue: boolean }>;
  documentIssues?: Array<{ documentType: string; status: string; issues: string[] }>;
  missingChecklist?: number;
  documentGapPercent?: number | null;
  notAVisaDecision?: boolean;
  signed?: boolean;
}

interface DeskCase {
  id: string;
  case_type: string;
  status: string;
  title: string | null;
  destination_country?: string | null;
  updated_at?: string;
  documents?: number;
  checklist_pending?: number;
  approvals_pending?: number;
}

interface DeskApproval {
  id: string;
  case_id: string;
  tool_name: string;
  summary: string;
  status: string;
  created_at?: string;
}

/** Outcome of POST /api/biz/panfilo/tool for a non-consequential read. */
interface DeskToolOutcome<T> {
  status: string;
  result?: T;
  message?: string;
}

/**
 * Lists go through the Panfilo tool executor (same path as chat), which already
 * calls business_panfilo_list_* with the Business session — not the RPC
 * allowlist. Writes still use /api/biz/rpc once that tip is live on the Worker.
 * The social Supabase client is never used here.
 */
async function deskToolRows<T>(orgId: string, tool: string): Promise<T[]> {
  const outcome = await panfiloPost<DeskToolOutcome<T[]>>('tool', {
    org_id: orgId,
    tool,
    args: {},
  });
  if (outcome?.status === 'ok' && Array.isArray(outcome.result)) return outcome.result;
  throw new BusinessApiError(502, outcome?.message || 'Not found.');
}

/**
 * Advocacia → Sala do Caso: human gate for Panfilo approvals, docs and desk cases.
 * Same DashKit as Visão geral / Casos.
 */
export function PanfiloCaseDesk() {
  const { organization } = useBusiness();
  const { t } = useBusinessT();
  const orgId = organization?.id ?? null;

  const [cases, setCases] = useState<DeskCase[]>([]);
  const [approvals, setApprovals] = useState<DeskApproval[]>([]);
  const [desk, setDesk] = useState<CaseDeskSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!orgId) {
      setCases([]);
      setApprovals([]);
      setDesk(null);
      setLoading(false);
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const [snapshot, caseRows, approvalRows] = await Promise.all([
        panfiloPost<CaseDeskSnapshot>('desk', { org_id: orgId }).catch(() => null),
        deskToolRows<DeskCase>(orgId, 'list_emigration_cases'),
        deskToolRows<DeskApproval>(orgId, 'list_pending_case_approvals'),
      ]);
      setDesk(snapshot?.available ? snapshot : null);
      setCases(caseRows);
      setApprovals(approvalRows);
    } catch (err) {
      setCases([]);
      setApprovals([]);
      setDesk(null);
      setError(err instanceof BusinessApiError || err instanceof Error ? err.message : t('error.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [orgId, t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onDecide(id: string, decision: 'approved' | 'rejected') {
    if (!orgId) return;
    setBusyId(id);
    setError(null);
    try {
      await rpc('business_panfilo_decide_approval', {
        p_org_id: orgId,
        p_approval_id: id,
        p_decision: decision,
      });
      if (decision === 'approved') {
        const executed = await rpc<{ executed?: boolean; reason?: string }>('business_panfilo_execute_approved', {
          p_org_id: orgId,
          p_approval_id: id,
        });
        if (executed && executed.executed === false && executed.reason === 'external_channel_blocked') {
          setError(t('panfilo.desk.externalBlocked'));
        }
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusyId(null);
    }
  }

  if (!orgId) return <ErrorNote message={t('error.generic')} />;
  if (loading && !desk && cases.length === 0 && approvals.length === 0) {
    return <DashSkeleton blocks={[{ span: 12, height: 72 }, { span: 4, height: 180 }, { span: 4, height: 180 }, { span: 4, height: 180 }, { span: 12, height: 240 }] as const} />;
  }

  const documentIssues = desk?.documentIssues ?? [];
  const openCases = desk?.openCases ?? cases.length;
  const pendingDocs = desk?.pendingDocuments ?? documentIssues.length;
  const pendingApprovals = desk?.pendingApprovals ?? approvals.length;
  const openTasks = desk?.openTasks ?? 0;
  const uploads = desk?.uploads ?? 0;
  const forms = desk?.forms ?? 0;

  let order = 0;
  const next = () => order++;

  return (
    <DashPage testId="business-panfilo-desk">
      <DashGreeting
        text={t('advocacia.sala.panelTitle')}
        subtitle={(
          <>
            {t('panfilo.desk.lead')}{' '}
            <Link to="/advocacia/panfilo" className="font-semibold text-biz-accent-text no-underline hover:opacity-80">
              {t('advocacia.tab.panfilo')}
            </Link>
            .
          </>
        )}
        actions={(
          <div className="dash-actions">
            <Link to="/advocacia/panfilo" className="dash-btn dash-btn--accent">
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
              {t('advocacia.sala.openChat')}
            </Link>
            <Link to="/advocacia/casos" className="dash-btn">
              <ClipboardList className="h-4 w-4" aria-hidden="true" />
              {t('advocacia.tab.casos')}
            </Link>
          </div>
        )}
      />

      {error ? <ErrorNote message={error} onRetry={() => { void refresh(); }} /> : null}

      <DashGrid>
        <DashCluster span={4}>
          <DashCard index={next()} lift tone={pendingApprovals > 0 ? 'accent' : 'default'} title={t('advocacia.sala.statApprovals')}
            action={<span className="dash-icon-btn" aria-hidden="true"><Inbox className="h-4 w-4" /></span>}>
            <DashFigure value={pendingApprovals} format={formatCount} small />
            <p className="dash-card-desc">{t('advocacia.sala.statApprovalsHint')}</p>
          </DashCard>
          <DashCard index={next()} lift tone={pendingDocs > 0 ? 'accent' : 'default'} title={t('advocacia.sala.statDocuments')}
            action={<span className="dash-icon-btn" aria-hidden="true"><FileWarning className="h-4 w-4" /></span>}>
            <DashFigure value={pendingDocs} format={formatCount} small />
            <p className="dash-card-desc">{t('advocacia.sala.statDocumentsHint', { uploads, forms })}</p>
          </DashCard>
          <DashCard index={next()} lift title={t('advocacia.sala.statOpenCases')}
            action={<span className="dash-icon-btn" aria-hidden="true"><ClipboardList className="h-4 w-4" /></span>}>
            <DashFigure value={openCases} format={formatCount} small />
            <p className="dash-card-desc">{t('advocacia.sala.statOpenCasesHint', { tasks: openTasks })}</p>
          </DashCard>
          <DashCard index={next()} lift title={t('advocacia.sala.statCycle')}>
            {desk?.cycleTimeDays != null
              ? <DashFigure value={desk.cycleTimeDays} format={(n) => t('advocacia.sala.cycleDaysValue', { n: Math.round(n) })} small />
              : <p className="dash-figure dash-figure--text">—</p>}
            <p className="dash-card-desc">{t('advocacia.sala.statCycleHint')}</p>
          </DashCard>
        </DashCluster>

        <DashCard span={4} index={next()} title={t('panfilo.desk.approvals')} description={t('advocacia.sala.approvalsBody')}>
          {approvals.length === 0 ? (
            <p className="dash-empty">{t('panfilo.desk.noApprovals')}</p>
          ) : (
            <ul className="dash-rows">
              {approvals.map((row) => (
                <li key={row.id} className="dash-row !items-start">
                  <span className="dash-row-main min-w-0">
                    <span className="dash-row-title">{row.tool_name}</span>
                    <span className="dash-row-desc">{row.summary}</span>
                    <span className="dash-actions mt-2">
                      <button
                        type="button"
                        disabled={busyId === row.id}
                        className="dash-btn dash-btn--accent disabled:opacity-60"
                        onClick={() => void onDecide(row.id, 'approved')}
                      >
                        <Check className="h-4 w-4" aria-hidden="true" />{t('panfilo.desk.approve')}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === row.id}
                        className="dash-btn disabled:opacity-60"
                        onClick={() => void onDecide(row.id, 'rejected')}
                      >
                        <X className="h-4 w-4" aria-hidden="true" />{t('panfilo.desk.reject')}
                      </button>
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </DashCard>

        <DashCard span={4} index={next()} title={t('panfilo.desk.documents')} description={t('advocacia.sala.documentsBody')}>
          {documentIssues.length === 0 ? (
            <p className="dash-empty">{t('panfilo.desk.noDocuments')}</p>
          ) : (
            <ul className="dash-rows">
              {documentIssues.map((doc, index) => (
                <li key={`${doc.documentType}-${doc.status}-${index}`} className="dash-row">
                  <span className="dash-row-main">
                    <span className="dash-row-title">{doc.documentType || t('panfilo.desk.document')}</span>
                    <span className="dash-row-desc">{doc.status}{doc.issues.length ? ` · ${doc.issues.join(', ')}` : ''}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </DashCard>

        <DashCard span={4} index={next()} title={t('panfilo.desk.inbox')} description={t('advocacia.sala.inboxBody')}>
          {desk ? (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-biz-text">
                {t('panfilo.desk.inboxLine', {
                  uploads,
                  forms,
                  openCases,
                  openTasks,
                  owned: desk.tasksWithOwner != null ? t('panfilo.desk.ownedTasks', { n: desk.tasksWithOwner }) : '',
                  cycle: desk.cycleTimeDays != null ? t('panfilo.desk.cycleDays', { n: desk.cycleTimeDays }) : '',
                })}
              </p>
              <p className="text-xs text-biz-muted">
                {t('panfilo.desk.limits')}
                {desk.documentGapPercent != null ? ` ${t('panfilo.desk.docGap', { n: desk.documentGapPercent })}` : ''}
                {' '}{t('panfilo.desk.notVisa')}
                {desk.signed === false ? ` ${t('panfilo.desk.notSigned')}` : ''}
              </p>
              {desk.deadlines && desk.deadlines.length > 0 ? (
                <ul className="dash-rows">
                  {desk.deadlines.map((item) => (
                    <li key={`${item.title}-${item.dueAt}`} className="dash-row">
                      <span className="dash-row-main">
                        <span className="dash-row-title">{item.title}</span>
                        <span className={item.overdue ? 'dash-row-desc text-biz-danger' : 'dash-row-desc'}>{item.dueAt}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : loading ? (
            <div className="flex justify-center py-6"><Spinner /></div>
          ) : (
            <p className="dash-empty">{t('advocacia.sala.inboxUnavailable')}</p>
          )}
        </DashCard>

        <DashCard span={12} index={next()} title={t('panfilo.desk.cases')} description={t('advocacia.sala.casesBody')}
          action={<Link to="/advocacia/casos" className="dash-btn">{t('advocacia.sala.seeRelocation')}</Link>}>
          {cases.length === 0 ? (
            <p className="dash-empty">{t('panfilo.desk.noCases')}</p>
          ) : (
            <ul className="dash-rows">
              {cases.map((c) => (
                <li key={c.id} className="dash-row">
                  <span className="dash-row-main">
                    <span className="dash-row-title">{c.title || c.case_type}</span>
                    <span className="dash-row-desc">
                      {c.status}
                      {c.destination_country ? ` · ${c.destination_country}` : ''}
                      {typeof c.checklist_pending === 'number' && c.checklist_pending > 0
                        ? ` · ${t('advocacia.sala.checklistPending', { n: c.checklist_pending })}`
                        : ''}
                    </span>
                  </span>
                  {typeof c.approvals_pending === 'number' && c.approvals_pending > 0 ? (
                    <span className="dash-chip">{t('panfilo.desk.pendingCount', { n: c.approvals_pending })}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </DashCard>
      </DashGrid>
    </DashPage>
  );
}
