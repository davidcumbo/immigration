import { WORKER_PERMISSIONS } from '../lib/workerPermissions';
import type { WorkerStats } from '../lib/financeClient';

export interface WorkerActivityRow {
  key: string;
  labelKey: string;
  fallback: string;
  total: number;
  /** Approvals only: what was approved and what was rejected. */
  outcomes?: { approved: number; rejected: number };
}

/**
 * One row per permission the worker has acted under, approvals first with its two outcomes. The
 * one reading of `worker_stats` every view draws from (this card, the worker's own dashboard), so
 * they can never show different numbers.
 */
export function workerActivityRows(stats: WorkerStats | null): WorkerActivityRow[] {
  const counts = stats?.action_counts ?? {};
  const ordered = [...WORKER_PERMISSIONS.filter((p) => p.key === 'approvals'), ...WORKER_PERMISSIONS.filter((p) => p.key !== 'approvals')];
  return ordered.flatMap((p) => {
    const actions = counts[p.key];
    if (!actions) return [];
    const total = Object.values(actions).reduce((sum, n) => sum + n, 0);
    const row: WorkerActivityRow = { key: p.key, labelKey: p.labelKey, fallback: p.fallback, total };
    return [p.key === 'approvals' ? { ...row, outcomes: { approved: actions.approved || 0, rejected: actions.rejected || 0 } } : row];
  });
}
