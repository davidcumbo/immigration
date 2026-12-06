import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ImagePlus, Trash2 } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { rpc, uploadPartnerImage } from '../api';
import { Card, ErrorNote, Field, Notice, PageHeader, Spinner } from '../ui';
import { useBusinessT } from '../i18n';
import { CountryPicker } from './CountryPicker';
import { PARTNER_CATEGORIES, type PartnerOffer } from './partners';

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const PARTNER_IMAGE_RE = /^\/media\/partner-offers\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/;

interface Form {
  name: string; category: string; description: string; price: string; currency: string; discount_text: string;
  country_codes: string[]; destination_url: string; image_url: string; expires_at: string;
}

const EMPTY: Form = {
  name: '', category: '', description: '', price: '', currency: 'USD', discount_text: '', country_codes: [], destination_url: '', image_url: '', expires_at: '',
};

function toCents(value: string): number | null {
  const normalized = value.trim().replace(/\s/g, '').replace(',', '.');
  if (!normalized) return null;
  const amount = Number(normalized);
  return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) : NaN;
}

/** Create or edit an offer. Saving takes it out of publication; "Submit for review" sends it to HIMMIH. */
export function OfferEditor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { organization } = useBusiness();
  const { t } = useBusinessT();
  const offers = useRpc<PartnerOffer[]>('business_partner_list_offers', organization && id ? { p_org_id: organization.id } : null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [busy, setBusy] = useState<'draft' | 'submit' | 'image' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loaded = useRef(!id);
  const fileInput = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));

  useEffect(() => {
    if (loaded.current || !offers.data) return;
    const offer = offers.data.find((o) => o.id === id);
    if (offer) {
      setForm({
        name: offer.name, category: offer.category, description: offer.description,
        price: offer.price_cents == null ? '' : String(offer.price_cents / 100), currency: offer.currency ?? 'USD',
        discount_text: offer.discount_text ?? '', country_codes: offer.country_codes ?? [], destination_url: offer.destination_url ?? '',
        image_url: offer.image_url ?? '', expires_at: offer.expires_at ? offer.expires_at.slice(0, 10) : '',
      });
    }
    loaded.current = true;
  }, [offers.data, id]);

  if (!organization) return <Spinner />;
  if (id && offers.error) return <ErrorNote message={offers.error} onRetry={offers.reload} />;
  if (id && !offers.data) return <Spinner />;
  if (id && offers.data && !offers.data.some((o) => o.id === id)) return <ErrorNote message={t('server.not_found')} />;
  const editingLive = Boolean(id && offers.data?.find((o) => o.id === id)?.status === 'APPROVED');

  async function pickImage(file: File | undefined) {
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type) || file.size > 5 * 1024 * 1024) {
      setError(t('server.choose_a_jpeg_png_or_webp_image_of_5_mb_or_less'));
      return;
    }
    setBusy('image');
    setError(null);
    try {
      set({ image_url: await uploadPartnerImage(organization!.id, file) });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(null);
    }
  }

  async function save(submit: boolean) {
    const cents = toCents(form.price);
    if (Number.isNaN(cents)) {
      setError(t('server.check_the_price_and_currency'));
      return;
    }
    setBusy(submit ? 'submit' : 'draft');
    setError(null);
    try {
      await rpc('business_partner_save_offer', {
        p_org_id: organization!.id,
        p_offer_id: id ?? null,
        p_submit: submit,
        p_offer: {
          name: form.name, category: form.category, description: form.description, price_cents: cents,
          currency: cents == null ? null : form.currency, discount_text: form.discount_text.trim() || null,
          country_codes: form.country_codes, destination_url: form.destination_url.trim() || null,
          image_url: form.image_url || null, expires_at: form.expires_at ? new Date(`${form.expires_at}T23:59:59`).toISOString() : null,
        },
      });
      navigate('/partners');
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(null);
    }
  }

  const image = PARTNER_IMAGE_RE.test(form.image_url) ? form.image_url : '';
  return (
    <div className="flex flex-col gap-5" data-testid="business-partner-offer">
      <PageHeader eyebrow={<Link to="/partners" className="hover:underline">{t('product.partners.title')}</Link>}
        title={id ? t('partners.editOfferTitle') : t('partners.newOffer')} description={t('partners.offerDescription')} />
      {editingLive && <Notice>{t('partners.editUnpublishes')}</Notice>}
      <Card>
        <form className="flex flex-col gap-4" onSubmit={(event) => { event.preventDefault(); void save(true); }}>
          <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={t('partners.offer.name')} htmlFor="of-name" required>
              <input id="of-name" className="biz-input" value={form.name} maxLength={120} required onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field label={t('partners.field.category')} htmlFor="of-category" required>
              <select id="of-category" className="biz-select" value={form.category} required onChange={(e) => set({ category: e.target.value })}>
                <option value="">{t('partners.choose')}</option>
                {PARTNER_CATEGORIES.map((v) => <option key={v} value={v}>{t(`partners.category.${v}`)}</option>)}
              </select>
            </Field>
          </div>
          <Field label={t('partners.offer.description')} htmlFor="of-desc" required hint={`${form.description.length}/500`}>
            <textarea id="of-desc" className="biz-textarea" rows={3} value={form.description} maxLength={500} required onChange={(e) => set({ description: e.target.value })} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t('partners.offer.price')} htmlFor="of-price" hint={t('partners.optional')}>
              <input id="of-price" className="biz-input" inputMode="decimal" value={form.price} maxLength={12} onChange={(e) => set({ price: e.target.value })} />
            </Field>
            <Field label={t('partners.offer.currency')} htmlFor="of-currency">
              <select id="of-currency" className="biz-select" value={form.currency} onChange={(e) => set({ currency: e.target.value })}>
                {['USD', 'EUR', 'GBP', 'BRL', 'AOA', 'MZN', 'CVE', 'XOF', 'CHF', 'CAD'].map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Field>
            <Field label={t('partners.offer.discount')} htmlFor="of-discount" hint={t('partners.offer.discountHint')}>
              <input id="of-discount" className="biz-input" value={form.discount_text} maxLength={60} onChange={(e) => set({ discount_text: e.target.value })} />
            </Field>
          </div>
          <Field label={t('partners.field.countries')} htmlFor="of-countries" hint={t('partners.offer.countriesHint')}>
            <CountryPicker id="of-countries" value={form.country_codes} onChange={(country_codes) => set({ country_codes })} />
          </Field>
          <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={t('partners.offer.link')} htmlFor="of-link" hint={t('partners.offer.linkHint')}>
              <input id="of-link" className="biz-input" type="url" inputMode="url" placeholder="https://" value={form.destination_url} maxLength={500}
                onChange={(e) => set({ destination_url: e.target.value })} />
            </Field>
            <Field label={t('partners.offer.expires')} htmlFor="of-expires" hint={t('partners.optional')}>
              <input id="of-expires" className="biz-input" type="date" value={form.expires_at} onChange={(e) => set({ expires_at: e.target.value })} />
            </Field>
          </div>
          <Field label={t('partners.offer.image')} htmlFor="of-image" hint={t('partners.offer.imageHint')}>
            <div className="flex flex-wrap items-center gap-3">
              {image && <img src={image} alt="" className="h-20 w-32 rounded-lg border border-biz-border object-cover" decoding="async" />}
              <button type="button" className="biz-btn" disabled={busy !== null} onClick={() => fileInput.current?.click()}>
                <ImagePlus className="h-4 w-4" aria-hidden="true" />{busy === 'image' ? t('common.sending') : image ? t('partners.offer.replaceImage') : t('partners.offer.addImage')}
              </button>
              {image && (
                <button type="button" className="biz-btn" onClick={() => set({ image_url: '' })}><Trash2 className="h-4 w-4" aria-hidden="true" />{t('partners.offer.removeImage')}</button>
              )}
              <input ref={fileInput} id="of-image" type="file" accept="image/jpeg,image/png,image/webp" className="sr-only"
                onChange={(e) => { void pickImage(e.target.files?.[0]); e.target.value = ''; }} />
            </div>
          </Field>
          <ErrorNote message={error} />
          <div className="flex flex-wrap justify-end gap-2">
            <Link to="/partners" className="biz-btn">{t('common.cancel')}</Link>
            <button type="button" className="biz-btn" disabled={busy !== null} onClick={() => void save(false)}>{busy === 'draft' ? t('common.saving') : t('partners.saveDraft')}</button>
            <button type="submit" className="biz-btn-primary" disabled={busy !== null}>{busy === 'submit' ? t('common.sending') : t('partners.submitForReview')}</button>
          </div>
        </form>
      </Card>
    </div>
  );
}
