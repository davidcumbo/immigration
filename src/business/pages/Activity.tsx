import { useEffect, useState } from 'react';
import { useBusiness } from '../BusinessContext';
import { rpc } from '../api';
import { Card, EmptyState, ErrorNote, PageHeader, Spinner } from '../ui';
import { auditActionLabel, formatDateTime, roleLabel } from '../format';
import type { AuditEntry } from '../types';
import { useBusinessT } from '../i18n';

const PAGE = 50;

/** Role names in audit metadata are shown translated; nothing else from metadata is rendered. */
function detail(entry: AuditEntry): string | null {
  const meta = entry.metadata ?? {};
  const role = typeof meta.role === 'string' ? meta.role : null;
  const to = typeof meta.to === 'string' ? meta.to : null;
  const from = typeof meta.from === 'string' ? meta.from : null;
  if (from && to) return `${roleLabel(from)} → ${roleLabel(to)}`;
  if (role) return roleLabel(role);
  return null;
}

export function Activity() {
  const { organization } = useBusiness();
  const { t } = useBusinessT();
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);

  async function load(before: number | null, reset: boolean) {
    if (!organization) return;
    setLoading(true);
    setError(null);
    try {
      const page = await rpc<AuditEntry[]>('business_list_audit', { p_org_id: organization.id, p_before: before, p_limit: PAGE });
      setEntries((current) => (reset ? page : [...(current ?? []), ...page]));
      setMore(page.length === PAGE);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.loadFailed'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setEntries(null);
    void load(null, true);
  }, [organization?.id]);

  return (
    <div className="flex flex-col gap-5" data-testid="business-activity">
      <PageHeader title={t('activity.title')} description={t('activity.description')} />
      <ErrorNote message={error} onRetry={() => load(null, true)} />
      {!entries && !error ? <Spinner /> : entries && (
        <Card flush>
          {entries.length === 0 ? <EmptyState title={t('activity.empty')} /> : (
            <ul className="divide-y divide-biz-border">
              {entries.map((entry) => {
                const extra = detail(entry);
                return (
                  <li key={entry.id} className="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-biz-text">{auditActionLabel(entry.action)}{extra ? <span className="font-normal text-biz-text-2"> · {extra}</span> : null}</p>
                      <p className="text-xs text-biz-muted">
                        {entry.actor_kind === 'staff' ? t('activity.byStaff') : entry.actor_kind === 'system' ? t('activity.bySystem') : (entry.actor_name ?? t('members.unnamed'))}
                      </p>
                    </div>
                    <time className="shrink-0 text-xs text-biz-muted" dateTime={entry.created_at}>{formatDateTime(entry.created_at)}</time>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}
      {more && entries && (
        <div>
          <button type="button" className="biz-btn" disabled={loading} onClick={() => load(entries[entries.length - 1]?.id ?? null, false)}>
            {loading ? t('common.loading') : t('activity.more')}
          </button>
        </div>
      )}
    </div>
  );
}
