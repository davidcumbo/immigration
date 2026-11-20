import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { panfiloPost, rpc, BusinessApiError } from '../api';
import { useBusiness } from '../BusinessContext';
import { ErrorNote, Spinner } from '../ui';
import { useBusinessT } from '../i18n';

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
 * Business Agent consultant desk — cases, pending docs, HITL approval queue.
 * Same agent as /panfilo chat; this page is the human gate for outbound actions.
 * All reads/writes go through /api/biz (cookie session). The social Supabase client
 * is never used here — Business has no anon key in the bundle.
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
    return <div className="flex justify-center py-16"><Spinner /></div>;
  }

  const documentIssues = desk?.documentIssues ?? [];

  return (
    <div className="space-y-8 text-biz-text">
      <header>
        <h1 className="text-2xl font-black">{t('panfilo.desk.title')}</h1>
        <p className="mt-2 text-sm text-biz-muted">
          {t('panfilo.desk.lead')}{' '}
          <Link to="/advocacia/panfilo" className="font-semibold text-biz-accent-text no-underline hover:opacity-80">
            /advocacia/panfilo
          </Link>
          .
        </p>
      </header>

      {desk ? (
        <section className="rounded-[var(--ui-radius)] border border-biz-border bg-biz-surface p-4">
          <h2 className="font-bold">{t('panfilo.desk.inbox')}</h2>
          <p className="mt-2 text-sm text-biz-text">
            {t('panfilo.desk.inboxLine', {
              uploads: desk.uploads ?? 0,
              forms: desk.forms ?? 0,
              openCases: desk.openCases ?? 0,
              openTasks: desk.openTasks ?? 0,
              owned: desk.tasksWithOwner != null ? t('panfilo.desk.ownedTasks', { n: desk.tasksWithOwner }) : '',
              cycle: desk.cycleTimeDays != null ? t('panfilo.desk.cycleDays', { n: desk.cycleTimeDays }) : '',
            })}
          </p>
          <p className="mt-2 text-sm text-biz-muted">
            {t('panfilo.desk.limits')}
            {desk.documentGapPercent != null ? ` ${t('panfilo.desk.docGap', { n: desk.documentGapPercent })}` : ''}
            {' '}{t('panfilo.desk.notVisa')}
            {desk.signed === false ? ` ${t('panfilo.desk.notSigned')}` : ''}
          </p>
          {desk.deadlines && desk.deadlines.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {desk.deadlines.map((item) => (
                <li key={`${item.title}-${item.dueAt}`} className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-bold">{item.title}</span>
                  <span className={item.overdue ? 'text-biz-danger' : 'text-biz-muted'}>{item.dueAt}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {error ? <ErrorNote message={error} onRetry={() => { void refresh(); }} /> : null}

      <section className="rounded-[var(--ui-radius)] border border-biz-border bg-biz-surface p-4">
        <h2 className="font-bold">{t('panfilo.desk.approvals')}</h2>
        <ul className="mt-3 space-y-3">
          {approvals.map((row) => (
            <li key={row.id} className="border-b border-biz-border pb-3 last:border-0">
              <p className="text-sm font-bold">{row.tool_name}</p>
              <p className="text-sm text-biz-text">{row.summary}</p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  disabled={busyId === row.id}
                  className="biz-btn-primary disabled:opacity-60"
                  onClick={() => void onDecide(row.id, 'approved')}
                >
                  {t('panfilo.desk.approve')}
                </button>
                <button
                  type="button"
                  disabled={busyId === row.id}
                  className="biz-btn disabled:opacity-60"
                  onClick={() => void onDecide(row.id, 'rejected')}
                >
                  {t('panfilo.desk.reject')}
                </button>
              </div>
            </li>
          ))}
          {approvals.length === 0 ? (
            <li className="text-sm text-biz-muted">{t('panfilo.desk.noApprovals')}</li>
          ) : null}
        </ul>
      </section>

      <section className="rounded-[var(--ui-radius)] border border-biz-border bg-biz-surface p-4">
        <h2 className="font-bold">{t('panfilo.desk.documents')}</h2>
        <ul className="mt-3 space-y-2">
          {documentIssues.map((doc, index) => (
            <li
              key={`${doc.documentType}-${doc.status}-${index}`}
              className="flex items-center justify-between gap-3 border-b border-biz-border pb-2 text-sm last:border-0"
            >
              <span>{doc.documentType || t('panfilo.desk.document')}</span>
              <span className="text-biz-muted">{doc.status}{doc.issues.length ? ` · ${doc.issues.join(', ')}` : ''}</span>
            </li>
          ))}
          {documentIssues.length === 0 ? (
            <li className="text-sm text-biz-muted">{t('panfilo.desk.noDocuments')}</li>
          ) : null}
        </ul>
      </section>

      <section className="rounded-[var(--ui-radius)] border border-biz-border bg-biz-surface p-4">
        <h2 className="font-bold">{t('panfilo.desk.cases')}</h2>
        <ul className="mt-3 space-y-2">
          {cases.map((c) => (
            <li
              key={c.id}
              className="flex items-center justify-between gap-3 border-b border-biz-border pb-2 text-sm last:border-0"
            >
              <span className="font-bold">{c.title || c.case_type}</span>
              <span className="text-biz-muted">
                {c.status}
                {typeof c.approvals_pending === 'number' && c.approvals_pending > 0
                  ? ` · ${t('panfilo.desk.pendingCount', { n: c.approvals_pending })}`
                  : ''}
              </span>
            </li>
          ))}
          {cases.length === 0 ? (
            <li className="text-sm text-biz-muted">{t('panfilo.desk.noCases')}</li>
          ) : null}
        </ul>
      </section>
    </div>
  );
}
