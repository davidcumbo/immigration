import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Handshake, Pause, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { rpc } from '../api';
import { Card, EmptyState, ErrorNote, Field, Notice, PageHeader, Spinner, Stat } from '../ui';
import { countryName, formatDate } from '../format';
import { useBusinessT } from '../i18n';
import { formatMoney } from '../adsProduct/adsLink';
import { CountryPicker } from './CountryPicker';
import { COMMERCIAL_MODELS, PARTNER_CATEGORIES, PARTNER_TYPES, type PartnerOffer, type PartnerOverview, type PartnerProfile } from './partners';

/**
 * HIMMIH Partners V1: apply once (verified organizations, short form), HIMMIH reviews, then offers
 * — each reviewed before it is published. Integration details are arranged after approval.
 */
export function PartnersHome() {
  const { organization, can } = useBusiness();
  const { t } = useBusinessT();
  const overview = useRpc<PartnerOverview>('business_partner_overview', organization ? { p_org_id: organization.id } : null);
  const [editing, setEditing] = useState(false);

  if (overview.error) return <ErrorNote message={overview.error} onRetry={overview.reload} />;
  if (!overview.data || !organization) return <Spinner />;
  const { profile, verified, offers } = overview.data;
  const manage = can('partners.manage');
  const canApply = manage && verified && (!profile || profile.status === 'PENDING_REVIEW' || profile.status === 'REJECTED');

  return (
    <div className="flex flex-col gap-5" data-testid="business-partners">
      <PageHeader title={t('product.partners.title')} description={t('product.partners.body')} />

      {!profile && !verified && (
        <Card>
          <EmptyState icon={<Handshake className="h-6 w-6" aria-hidden="true" />} title={t('partners.verifyFirst')} body={t('partners.verifyFirstBody')}
            action={can('verification.manage') ? <Link to="/verification" className="biz-btn-primary">{t('partners.goVerify')}</Link> : undefined} />
        </Card>
      )}

      {profile && <ApplicationStatus profile={profile} onEdit={canApply ? () => setEditing(true) : undefined} />}

      {((!profile && verified) || editing) && (
        manage ? (
          <ApplicationForm initial={profile} onDone={() => { setEditing(false); overview.reload(); }} onCancel={profile ? () => setEditing(false) : undefined} />
        ) : (
          <Notice>{t('partners.askManager')}</Notice>
        )
      )}

      {profile?.status === 'APPROVED' && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label={t('partners.stat.live')} value={offers.live} />
            <Stat label={t('partners.stat.pending')} value={offers.pending} />
            <Stat label={t('partners.stat.total')} value={offers.total} />
          </div>
          <OffersList manage={manage} onChanged={overview.reload} />
        </>
      )}
    </div>
  );
}

function ApplicationStatus({ profile, onEdit }: { profile: PartnerProfile; onEdit?: () => void }) {
  const { t } = useBusinessT();
  return (
    <Card title={profile.offering_name} description={`${t(`partners.category.${profile.category}`)} · ${t(`partners.type.${profile.partner_type}`)}`}
      actions={<span className="inline-flex shrink-0 rounded-full border border-biz-border-strong px-2 py-0.5 text-xs font-semibold text-biz-text-2">{t(`partners.status.${profile.status}`)}</span>}>
      <dl className="biz-dl">
        <dt>{t('partners.field.model')}</dt><dd>{t(`partners.model.${profile.commercial_model}`)}</dd>
        <dt>{t('partners.field.countries')}</dt><dd>{profile.country_codes.map(countryName).join(', ')}</dd>
        {profile.website_url && <><dt>{t('partners.field.website')}</dt><dd className="break-all">{profile.website_url}</dd></>}
        <dt>{t('partners.submittedOn')}</dt><dd>{formatDate(profile.submitted_at)}</dd>
      </dl>
      {profile.status === 'PENDING_REVIEW' && <p className="mt-3 text-sm text-biz-muted">{t('partners.underReview')}</p>}
      {profile.status === 'APPROVED' && <p className="mt-3 text-sm text-biz-muted">{t('partners.approvedBody')}</p>}
      {(profile.status === 'REJECTED' || profile.status === 'SUSPENDED') && profile.review_note && (
        <div className="mt-3"><Notice>{t(profile.status === 'REJECTED' ? 'partners.rejectedNote' : 'partners.suspendedNote', { note: profile.review_note })}</Notice></div>
      )}
      {onEdit && <button type="button" className="biz-btn mt-4" onClick={onEdit}><Pencil className="h-4 w-4" aria-hidden="true" />{t('partners.editApplication')}</button>}
    </Card>
  );
}

function ApplicationForm({ initial, onDone, onCancel }: { initial: PartnerProfile | null; onDone(): void; onCancel?: () => void }) {
  const { organization } = useBusiness();
  const { t } = useBusinessT();
  const [form, setForm] = useState({
    partner_type: initial?.partner_type ?? '', offering_name: initial?.offering_name ?? '', category: initial?.category ?? '',
    country_codes: initial?.country_codes ?? [] as string[], website_url: initial?.website_url ?? '', commercial_model: initial?.commercial_model ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await rpc('business_partner_apply', { p_org_id: organization!.id, p_profile: { ...form, website_url: form.website_url.trim() || null } });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={t('partners.applyTitle')} description={t('partners.applyDescription')}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('partners.field.type')} htmlFor="pt-type" required>
            <select id="pt-type" className="biz-select" value={form.partner_type} onChange={(e) => set({ partner_type: e.target.value })} required>
              <option value="">{t('partners.choose')}</option>
              {PARTNER_TYPES.map((v) => <option key={v} value={v}>{t(`partners.type.${v}`)}</option>)}
            </select>
          </Field>
          <Field label={t('partners.field.category')} htmlFor="pt-category" required>
            <select id="pt-category" className="biz-select" value={form.category} onChange={(e) => set({ category: e.target.value })} required>
              <option value="">{t('partners.choose')}</option>
              {PARTNER_CATEGORIES.map((v) => <option key={v} value={v}>{t(`partners.category.${v}`)}</option>)}
            </select>
          </Field>
        </div>
        <Field label={t('partners.field.offering')} htmlFor="pt-name" required hint={t('partners.field.offeringHint')}>
          <input id="pt-name" className="biz-input" value={form.offering_name} maxLength={120} required onChange={(e) => set({ offering_name: e.target.value })} />
        </Field>
        <Field label={t('partners.field.countries')} htmlFor="pt-countries" required>
          <CountryPicker id="pt-countries" value={form.country_codes} onChange={(country_codes) => set({ country_codes })} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('partners.field.website')} htmlFor="pt-site" hint={t('partners.field.websiteHint')}>
            <input id="pt-site" className="biz-input" type="url" inputMode="url" placeholder="https://" value={form.website_url} maxLength={300}
              onChange={(e) => set({ website_url: e.target.value })} />
          </Field>
          <Field label={t('partners.field.model')} htmlFor="pt-model" required>
            <select id="pt-model" className="biz-select" value={form.commercial_model} onChange={(e) => set({ commercial_model: e.target.value })} required>
              <option value="">{t('partners.choose')}</option>
              {COMMERCIAL_MODELS.map((v) => <option key={v} value={v}>{t(`partners.model.${v}`)}</option>)}
            </select>
          </Field>
        </div>
        <p className="text-xs text-biz-muted">{t('partners.integrationLater')}</p>
        <ErrorNote message={error} />
        <div className="flex justify-end gap-2">
          {onCancel && <button type="button" className="biz-btn" onClick={onCancel}>{t('common.cancel')}</button>}
          <button type="submit" className="biz-btn-primary" disabled={busy || form.country_codes.length === 0}>
            {busy ? t('common.sending') : t('partners.submitForReview')}
          </button>
        </div>
      </form>
    </Card>
  );
}

function OffersList({ manage, onChanged }: { manage: boolean; onChanged(): void }) {
  const { organization } = useBusiness();
  const { t } = useBusinessT();
  const offers = useRpc<PartnerOffer[]>('business_partner_list_offers', organization ? { p_org_id: organization.id } : null);
  const [error, setError] = useState<string | null>(null);

  async function act(offer: PartnerOffer, action: 'pause' | 'resume' | 'delete') {
    if (action === 'delete' && !window.confirm(t('partners.deleteConfirm', { name: offer.name }))) return;
    setError(null);
    try {
      await rpc('business_partner_offer_action', { p_org_id: organization!.id, p_offer_id: offer.id, p_action: action });
      offers.reload();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    }
  }

  return (
    <Card title={t('partners.offers')} flush
      actions={manage && <Link to="/partners/offers/new" className="biz-btn-primary h-8"><Plus className="h-4 w-4" aria-hidden="true" />{t('partners.newOffer')}</Link>}>
      <div className="px-4 pt-3"><ErrorNote message={error ?? offers.error} /></div>
      {!offers.data ? <Spinner /> : offers.data.length === 0 ? (
        <EmptyState title={t('partners.noOffers')} body={t('partners.noOffersBody')} />
      ) : (
        <ul className="divide-y divide-biz-border">
          {offers.data.map((offer) => (
            <li key={offer.id} className="biz-action-row">
              <div className="biz-action-row-main min-w-0">
                <p className="font-bold text-biz-text">{offer.name}</p>
                <p className="text-xs text-biz-muted">
                  {t(`partners.category.${offer.category}`)}
                  {offer.price_cents != null && offer.currency ? ` · ${formatMoney(offer.price_cents, offer.currency)}` : ''}
                  {offer.discount_text ? ` · ${offer.discount_text}` : ''}
                  {offer.expires_at ? ` · ${t('partners.expiresOn', { date: formatDate(offer.expires_at) })}` : ''}
                </p>
                {offer.status === 'REJECTED' && offer.review_note && <p className="mt-1 text-xs text-biz-text-2">{t('partners.rejectedNote', { note: offer.review_note })}</p>}
              </div>
              <div className="biz-action-row-actions items-center">
                <span className="inline-flex shrink-0 rounded-full border border-biz-border-strong px-2 py-0.5 text-xs font-semibold text-biz-text-2">{offer.expired ? t('partners.offerStatus.EXPIRED') : t(`partners.offerStatus.${offer.status}`)}</span>
                {manage && (
                  <span className="flex gap-1">
                    <Link to={`/partners/offers/${offer.id}`} className="biz-icon-btn" aria-label={t('partners.editOffer', { name: offer.name })}><Pencil className="h-4 w-4" aria-hidden="true" /></Link>
                    {offer.status === 'APPROVED' && (
                      <button type="button" className="biz-icon-btn" onClick={() => void act(offer, 'pause')} aria-label={t('partners.pause', { name: offer.name })}><Pause className="h-4 w-4" aria-hidden="true" /></button>
                    )}
                    {offer.status === 'PAUSED' && offer.approved && (
                      <button type="button" className="biz-icon-btn" onClick={() => void act(offer, 'resume')} aria-label={t('partners.resume', { name: offer.name })}><Play className="h-4 w-4" aria-hidden="true" /></button>
                    )}
                    <button type="button" className="biz-icon-btn" onClick={() => void act(offer, 'delete')} aria-label={t('partners.delete', { name: offer.name })}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
