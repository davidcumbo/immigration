import { useState } from 'react';
import { useRpc } from '../BusinessContext';
import { rpc } from '../api';
import { Card, Dialog, DialogCancelButton, DialogPrimaryButton, EmptyState, ErrorNote, Field, Spinner } from '../ui';
import { countryName, formatDateTime, verificationLabel } from '../format';
import { useBusinessT } from '../i18n';
import { formatMoney } from '../adsProduct/adsLink';
import type { PartnerOffer } from './partners';

interface PartnerQueue {
  partners: Array<{
    organization_id: string; organization: string; verification_status: string; partner_type: string; offering_name: string;
    category: string; country_codes: string[]; website_url: string | null; commercial_model: string; submitted_at: string;
  }>;
  offers: Array<PartnerOffer & { organization_id: string; organization: string }>;
}

type Pending = { kind: 'partner'; id: string; title: string } | { kind: 'offer'; id: string; title: string };

/** HIMMIH staff: partner applications and offers waiting for review. Text shown as text only. */
export function PartnerReview() {
  const { t } = useBusinessT();
  const queue = useRpc<PartnerQueue>('business_admin_partner_queue', {});
  const [pending, setPending] = useState<Pending | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: 'APPROVED' | 'REJECTED') {
    if (!pending) return;
    setBusy(true);
    setError(null);
    try {
      if (pending.kind === 'partner') await rpc('business_admin_review_partner', { p_org_id: pending.id, p_decision: decision, p_note: note.trim() || null });
      else await rpc('business_admin_review_offer', { p_offer_id: pending.id, p_decision: decision, p_note: note.trim() || null });
      setPending(null);
      setNote('');
      queue.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  if (queue.error) return <ErrorNote message={queue.error} onRetry={queue.reload} />;
  if (!queue.data) return <Spinner />;
  const { partners, offers } = queue.data;
  return (
    <>
      <Card title={t('admin.partnerQueue', { count: partners.length })} flush>
        {partners.length === 0 ? <EmptyState title={t('admin.queueEmpty')} /> : (
          <ul className="divide-y divide-biz-border">
            {partners.map((p) => (
              <li key={p.organization_id} className="biz-action-row">
                <div className="biz-action-row-main min-w-0">
                  <p className="text-sm font-bold text-biz-text">{p.organization} — {p.offering_name}</p>
                  <p className="text-xs text-biz-muted">
                    {t(`partners.category.${p.category}`)} · {t(`partners.type.${p.partner_type}`)} · {t(`partners.model.${p.commercial_model}`)} · {verificationLabel(p.verification_status)}
                  </p>
                  <p className="text-xs text-biz-muted">{p.country_codes.map(countryName).join(', ')}{p.website_url ? ` · ${p.website_url}` : ''} · {formatDateTime(p.submitted_at)}</p>
                </div>
                <div className="biz-action-row-actions">
                  <button type="button" className="biz-btn" onClick={() => setPending({ kind: 'partner', id: p.organization_id, title: p.organization })}>{t('admin.review')}</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title={t('admin.offerQueue', { count: offers.length })} flush>
        {offers.length === 0 ? <EmptyState title={t('admin.queueEmpty')} /> : (
          <ul className="divide-y divide-biz-border">
            {offers.map((o) => (
              <li key={o.id} className="biz-action-row">
                <div className="biz-action-row-main min-w-0">
                  <p className="text-sm font-bold text-biz-text">{o.organization} — {o.name}</p>
                  <p className="whitespace-pre-line text-xs text-biz-text-2">{o.description}</p>
                  <p className="text-xs text-biz-muted">
                    {t(`partners.category.${o.category}`)}
                    {o.price_cents != null && o.currency ? ` · ${formatMoney(o.price_cents, o.currency)}` : ''}
                    {o.discount_text ? ` · ${o.discount_text}` : ''}
                    {o.destination_url ? ` · ${o.destination_url}` : ''}
                  </p>
                  {o.image_url && <img src={o.image_url} alt="" className="mt-2 h-16 w-28 rounded border border-biz-border object-cover" decoding="async" />}
                </div>
                <div className="biz-action-row-actions">
                  <button type="button" className="biz-btn" onClick={() => setPending({ kind: 'offer', id: o.id, title: o.name })}>{t('admin.review')}</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Dialog open={pending !== null} title={pending?.title ?? ''} onClose={() => { setPending(null); setError(null); }}
        footer={<>
          <DialogCancelButton
            onClick={() => void decide('REJECTED')}
            disabled={busy || note.trim().length < 3}
            label={t('admin.reject')}
          />
          <DialogPrimaryButton
            label={t('admin.approve')}
            disabled={busy}
            busy={busy}
            onClick={() => void decide('APPROVED')}
            icon="check"
          />
        </>}>
        <Field label={t('admin.note')} htmlFor="pr-note" hint={t('admin.noteHint')}>
          <textarea id="pr-note" className="biz-textarea" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="mt-3"><ErrorNote message={error} /></div>
      </Dialog>
    </>
  );
}
