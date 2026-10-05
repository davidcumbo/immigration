import { useState } from 'react';
import { useBusiness, useRpc } from '../BusinessContext';
import { PartnerReview } from '../partners/PartnerReview';
import { rpc } from '../api';
import { Card, Dialog, EmptyState, ErrorNote, Field, Notice, PageHeader, Spinner } from '../ui';
import { countryName, formatDateTime, orgTypeLabel } from '../format';
import { useBusinessT } from '../i18n';

interface QueueItem {
  id: string;
  organization_id: string;
  organization_name: string;
  org_type: string;
  legal_name: string;
  registration_number: string | null;
  website_url: string | null;
  country_code: string;
  tax_id: string | null;
  created_at: string;
  submitted_by: string | null;
}

interface Queue {
  verifications: QueueItem[];
  settings: Array<{ key: string; value: unknown; description: string | null }>;
}

function ReviewDialog({ item, onClose, onDone }: { item: QueueItem | null; onClose(): void; onDone(): void }) {
  const { t } = useBusinessT();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function decide(approve: boolean) {
    if (!item) return;
    setBusy(true);
    setError(null);
    try {
      await rpc('business_admin_review_verification', { p_verification_id: item.id, p_approve: approve, p_note: note.trim() || null });
      setNote('');
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={Boolean(item)} title={t('admin.review')} onClose={onClose}
      footer={<>
        <button type="button" className="biz-btn" disabled={busy} onClick={() => decide(false)}>{t('admin.reject')}</button>
        <button type="button" className="biz-btn-primary" disabled={busy} onClick={() => decide(true)}>{t('admin.approve')}</button>
      </>}>
      {item && (
        <div className="flex flex-col gap-4">
          <dl className="biz-dl">
            <dt>{t('form.name')}</dt><dd>{item.organization_name}</dd>
            <dt>{t('form.legalName')}</dt><dd>{item.legal_name}</dd>
            <dt>{t('form.type')}</dt><dd>{orgTypeLabel(item.org_type)}</dd>
            <dt>{t('form.country')}</dt><dd>{countryName(item.country_code)}</dd>
            <dt>{t('form.taxId')}</dt><dd className="font-mono">{item.tax_id ?? '—'}</dd>
            <dt>{t('verify.registration')}</dt><dd>{item.registration_number ?? '—'}</dd>
            {/* Shown as text, never as a link: a reviewer opens it deliberately, by copying it. */}
            <dt>{t('form.website')}</dt><dd>{item.website_url ?? '—'}</dd>
            <dt>{t('admin.submitted')}</dt><dd>{formatDateTime(item.created_at)}{item.submitted_by ? ` · ${item.submitted_by}` : ''}</dd>
          </dl>
          <Field label={t('admin.note')} htmlFor="biz-review-note" hint={t('admin.noteHint')}>
            <textarea id="biz-review-note" className="biz-textarea" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
          </Field>
          <ErrorNote message={error} />
        </div>
      )}
    </Dialog>
  );
}

export function Admin() {
  const { bootstrap } = useBusiness();
  const { t } = useBusinessT();
  const queue = useRpc<Queue>('business_admin_queue', {});
  const [reviewing, setReviewing] = useState<QueueItem | null>(null);
  const isAdmin = Boolean(bootstrap?.access.is_business_admin);

  return (
    <div className="flex flex-col gap-5" data-testid="business-admin">
      <PageHeader eyebrow={t('nav.section.staff')} title={t('admin.title')} description={t('admin.description')} />
      <ErrorNote message={queue.error} onRetry={queue.reload} />
      {!queue.data && !queue.error ? <Spinner /> : queue.data && (
        <>
          <Card title={t('admin.queue', { count: queue.data.verifications.length })} flush>
            {queue.data.verifications.length === 0 ? <EmptyState title={t('admin.queueEmpty')} /> : (
              <ul className="divide-y divide-biz-border">
                {queue.data.verifications.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-biz-text">{item.organization_name}</p>
                      <p className="text-xs text-biz-muted">{orgTypeLabel(item.org_type)} · {countryName(item.country_code)} · {formatDateTime(item.created_at)}</p>
                    </div>
                    <button type="button" className="biz-btn" onClick={() => setReviewing(item)}>{t('admin.review')}</button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <PartnerReview />
          <Card title={t('admin.flags')} description={t('admin.flagsDescription')}>
            <ul className="flex flex-col gap-2">
              {queue.data.settings.map((setting) => (
                <li key={setting.key} className="flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0">
                    <span className="block font-mono text-biz-text">{setting.key}</span>
                    {setting.description && <span className="block text-xs text-biz-muted">{setting.description}</span>}
                  </span>
                  <span className="shrink-0 rounded-full border border-biz-border px-2 py-0.5 text-xs font-semibold text-biz-text-2">
                    {setting.value === true ? t('admin.on') : setting.value === false ? t('admin.off') : JSON.stringify(setting.value)}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-3">
              <Notice>{isAdmin ? t('admin.flagsChangeAdmin') : t('admin.flagsChangeReviewer')}</Notice>
            </div>
          </Card>
        </>
      )}
      <ReviewDialog item={reviewing} onClose={() => setReviewing(null)} onDone={() => { setReviewing(null); queue.reload(); }} />
    </div>
  );
}
