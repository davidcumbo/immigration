import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ImagePlus, Plus, Trash2, Truck, X } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { rpc, uploadMarketImage } from '../api';
import { Card, ErrorNote, Field, FieldError, Notice, PageHeader, Spinner } from '../ui';
import { countryOptions } from '../format';
import { useBusinessT } from '../i18n';
import {
  MARKET_CATEGORIES, MARKET_COIN_ID, MARKET_COIN_NAME, MARKET_CONDITIONS, MARKET_CURRENCIES, MARKET_PRICE_LIMITS,
  MARKET_STOCK_MAX, MARKET_TEXT_LIMITS, SHIPPING_LIMITS, currencyOf, isCoins, parseShippingOptions, shippingOptionsFromDrafts,
  type MarketCondition, type ShippingDraft, type ShippingProblem,
} from '../../market/vocabulary';
import type { Listing } from './types';
import { ProductThumb } from './shared';

interface Form {
  name: string; subcategory: string; brand: string; condition: MarketCondition; is_digital: boolean;
  currency: string; price: string; track_stock: boolean; stock: string;
  is_imported: boolean; imported_from: string; location_country: string; location_city: string;
  pickup_available: boolean; local_contact: boolean; shipping: ShippingDraft[];
  description: string; image: string;
}

const EMPTY: Form = {
  name: '', subcategory: MARKET_CATEGORIES[0].id, brand: '', condition: 'new', is_digital: false,
  currency: MARKET_COIN_ID, price: '', track_stock: true, stock: '1',
  is_imported: false, imported_from: '', location_country: '', location_city: '',
  pickup_available: false, local_contact: false, shipping: [],
  description: '', image: '',
};

const SHIPPING_PROBLEM_KEY: Record<ShippingProblem | 'incomplete', string> = {
  count: 'market.shipping.tooMany',
  country: 'market.shipping.invalid',
  duplicate: 'market.shipping.duplicate',
  price: 'market.shipping.invalid',
  days: 'market.shipping.invalid',
  incomplete: 'market.shipping.invalid',
};

function fromListing(listing: Listing): Form {
  const rate = currencyOf(listing.currency).rate;
  return {
    name: listing.name, subcategory: listing.subcategory, brand: listing.brand ?? '', condition: listing.condition, is_digital: listing.is_digital,
    currency: listing.currency, price: String(Math.round((Number(listing.price) / rate) * 100) / 100),
    track_stock: listing.stock !== null, stock: listing.stock === null ? '1' : String(listing.stock),
    is_imported: listing.is_imported, imported_from: listing.imported_from ?? '', location_country: listing.location_country ?? '',
    location_city: listing.location_city ?? '', pickup_available: listing.pickup_available, local_contact: listing.local_contact,
    shipping: parseShippingOptions(listing.shipping_options).map((o) => ({ to: o.to, price: String(Math.round((o.price / rate) * 100) / 100), days: String(o.days) })),
    description: listing.description ?? '', image: listing.image ?? '',
  };
}

/**
 * Create or edit a product. A new product is saved as a draft and published from its page, so a
 * shop can prepare its catalogue before it opens. Everything the database checks is checked here
 * first (business_market_save_listing decides); prices are typed in the product's currency and
 * sold in PanfiloCoins, like every product on immitrip.com.
 */
export function ListingEditor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { organization } = useBusiness();
  const { t, language } = useBusinessT();
  const existing = useRpc<Listing>('business_market_get_listing', organization && id ? { p_org_id: organization.id, p_item_id: id } : null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [busy, setBusy] = useState<'save' | 'image' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<ShippingDraft>({ to: '', price: '', days: '' });
  const [shippingProblem, setShippingProblem] = useState<ShippingProblem | 'incomplete' | null>(null);
  const countries = useMemo(() => countryOptions(), [language]); // eslint-disable-line react-hooks/exhaustive-deps
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => { if (existing.data) setForm(fromListing(existing.data)); }, [existing.data]);
  // /market/new and /market/:id/edit share this element: "new" always starts clean.
  useEffect(() => { if (!id) setForm(EMPTY); }, [id]);
  /** Enter inside the destination editor adds the destination; it never submits the product. */
  const addOnEnter = (event: { key: string; preventDefault(): void }) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addDestination();
    }
  };

  if (!organization) return null;
  if (id && existing.error) return <ErrorNote message={existing.error} onRetry={existing.reload} />;
  if (id && !existing.data) return <Spinner />;
  const archived = existing.data?.status === 'archived';

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));
  const currency = currencyOf(form.currency);
  const priceNumber = Number(form.price.replace(',', '.'));
  const priceInCoins = form.price.trim() !== '' && Number.isFinite(priceNumber) ? Math.round(priceNumber * currency.rate * 100) / 100 : Number.NaN;
  const priceOk = Number.isFinite(priceInCoins) && priceInCoins >= MARKET_PRICE_LIMITS.min && priceInCoins <= MARKET_PRICE_LIMITS.max;
  const stockNumber = Number(form.stock);
  const stockOk = !form.track_stock || (form.stock.trim() !== '' && Number.isInteger(stockNumber) && stockNumber >= 0 && stockNumber <= MARKET_STOCK_MAX);
  const currencies = MARKET_CURRENCIES.some((c) => c.id === form.currency) ? MARKET_CURRENCIES : [currencyOf(form.currency), ...MARKET_CURRENCIES];

  function addDestination() {
    if (!draft.to || !draft.days.trim()) {
      setShippingProblem('incomplete');
      return;
    }
    const next = [...form.shipping, { ...draft, price: draft.price.trim() === '' ? '0' : draft.price }];
    const { problem } = shippingOptionsFromDrafts(next, currency.rate);
    if (problem) {
      setShippingProblem(problem);
      return;
    }
    set('shipping', next);
    setDraft({ to: '', price: '', days: '' });
    setShippingProblem(null);
  }

  async function pickImage(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError(t('market.photo.notAnImage'));
      return;
    }
    setBusy('image');
    setError(null);
    try {
      set('image', await uploadMarketImage(organization!.id, file));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(null);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!priceOk) {
      setError(t('market.form.priceInvalid', { min: MARKET_PRICE_LIMITS.min, name: MARKET_COIN_NAME }));
      return;
    }
    if (!stockOk) {
      setError(t('market.form.stockInvalid'));
      return;
    }
    let shipping: Array<{ to: string; price: number; days: number }> = [];
    if (!form.is_digital) {
      if (!form.location_country) {
        setError(t('server.say_where_the_product_is'));
        return;
      }
      const result = shippingOptionsFromDrafts(form.shipping, currency.rate);
      if (result.problem) {
        setShippingProblem(result.problem);
        setError(t(SHIPPING_PROBLEM_KEY[result.problem]));
        return;
      }
      shipping = result.options;
      if (shipping.length === 0 && !form.pickup_available && !form.local_contact) {
        setError(t('server.choose_at_least_one_way_to_deliver_the_product'));
        return;
      }
    }
    setBusy('save');
    try {
      const saved = await rpc<{ id: string }>('business_market_save_listing', {
        p_org_id: organization!.id,
        p_item_id: id ?? null,
        p_listing: {
          name: form.name.trim(), description: form.description.trim(), subcategory: form.subcategory, condition: form.condition,
          brand: form.brand.trim() || null, price: priceInCoins, currency: form.currency,
          stock: form.is_digital || !form.track_stock ? null : stockNumber, is_digital: form.is_digital,
          is_imported: !form.is_digital && form.is_imported, imported_from: !form.is_digital && form.is_imported && form.imported_from ? form.imported_from : null,
          location_country: form.is_digital ? null : form.location_country || null, location_city: form.is_digital ? null : form.location_city.trim() || null,
          pickup_available: !form.is_digital && form.pickup_available, local_contact: !form.is_digital && form.local_contact,
          shipping_options: shipping, image: form.image || null,
          // The stock this editor loaded: a sale in the meantime makes the database refuse, never overwrite.
          ...(existing.data ? { expected_stock: existing.data.stock } : {}),
        },
      });
      navigate(`/market/${saved.id}`, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(null);
    }
  }

  const countryName = (code: string) => countries.find((c) => c.code === code)?.name ?? code;
  const countrySelect = (inputId: string, value: string, onChange: (code: string) => void, required = false) => (
    <select id={inputId} className="biz-select" value={value} onChange={(e) => onChange(e.target.value)} required={required}>
      <option value="">{t('form.choose')}</option>
      {countries.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
    </select>
  );

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5" data-testid="business-market-editor">
      <PageHeader eyebrow={<Link to="/market" className="hover:underline">{t('product.market.title')}</Link>}
        title={id ? t('market.editProduct') : t('market.newProduct')} description={t('market.editorDescription')} />
      {archived && <Notice tone="warning">{t('market.archivedNotice')}</Notice>}

      <Card title={t('market.section.product')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label={t('market.field.name')} htmlFor="mk-name" required>
              <input id="mk-name" className="biz-input" value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={MARKET_TEXT_LIMITS.name} required />
            </Field>
          </div>
          <Field label={t('market.field.category')} htmlFor="mk-category" required>
            <select id="mk-category" className="biz-select" value={form.subcategory} onChange={(e) => set('subcategory', e.target.value)}>
              {MARKET_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{t(`market.category.${c.id}`)}</option>)}
            </select>
          </Field>
          <Field label={t('market.field.condition')} htmlFor="mk-condition" required>
            <select id="mk-condition" className="biz-select" value={form.condition} onChange={(e) => set('condition', e.target.value as MarketCondition)}>
              {MARKET_CONDITIONS.map((v) => <option key={v} value={v}>{t(`market.condition.${v}`)}</option>)}
            </select>
          </Field>
          <Field label={t('market.field.brand')} htmlFor="mk-brand" hint={t('market.field.brandHint')}>
            <input id="mk-brand" className="biz-input" value={form.brand} onChange={(e) => set('brand', e.target.value)} maxLength={MARKET_TEXT_LIMITS.brand} />
          </Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm text-biz-text">
            <input type="checkbox" className="biz-checkbox" checked={form.is_digital} onChange={(e) => set('is_digital', e.target.checked)} />
            <span>
              <span className="block font-semibold">{t('market.field.digital')}</span>
              <span className="block text-xs text-biz-muted">{t('market.field.digitalHint')}</span>
            </span>
          </label>
        </div>
      </Card>

      <Card title={t('market.section.price')} description={t('market.section.priceDescription', { name: MARKET_COIN_NAME })}>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={t('market.field.currency')} htmlFor="mk-currency" required>
            <select id="mk-currency" className="biz-select" value={form.currency} onChange={(e) => set('currency', e.target.value)}>
              {currencies.map((c) => <option key={c.id} value={c.id}>{isCoins(c.id) ? `${MARKET_COIN_NAME} (${c.symbol})` : `${c.id} · ${c.symbol}`}</option>)}
            </select>
          </Field>
          <Field label={`${t('market.field.price')} (${currency.symbol})`} htmlFor="mk-price" required
            hint={!isCoins(form.currency) && Number.isFinite(priceInCoins) && priceInCoins > 0 ? t('market.field.priceInCoins', { coins: priceInCoins.toFixed(1), name: MARKET_COIN_NAME }) : undefined}>
            <input id="mk-price" className="biz-input" inputMode="decimal" value={form.price} maxLength={14} onChange={(e) => set('price', e.target.value)}
              aria-invalid={form.price.trim() !== '' && !priceOk ? true : undefined} aria-describedby={form.price.trim() !== '' && !priceOk ? 'mk-price-error' : undefined} />
            {form.price.trim() !== '' && !priceOk && <FieldError id="mk-price-error">{t('market.form.priceInvalid', { min: MARKET_PRICE_LIMITS.min, name: MARKET_COIN_NAME })}</FieldError>}
          </Field>
          {!form.is_digital && (
            <Field label={t('market.field.stock')} htmlFor="mk-stock" hint={t('market.field.stockHint')}>
              <div className="flex items-center gap-2">
                <input id="mk-stock" className="biz-input" type="number" inputMode="numeric" min={0} max={MARKET_STOCK_MAX} step={1} value={form.stock}
                  disabled={!form.track_stock} onChange={(e) => set('stock', e.target.value)} aria-invalid={!stockOk ? true : undefined} />
                <label className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-biz-text-2">
                  <input type="checkbox" className="biz-checkbox" checked={form.track_stock} onChange={(e) => set('track_stock', e.target.checked)} />{t('market.field.trackStock')}
                </label>
              </div>
              {!stockOk && <FieldError>{t('market.form.stockInvalid')}</FieldError>}
            </Field>
          )}
        </div>
      </Card>

      {!form.is_digital && (
        <>
          <Card title={t('market.section.origin')} description={t('market.section.originDescription')}>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex items-center gap-2 text-sm text-biz-text sm:col-span-2">
                <input type="checkbox" className="biz-checkbox" checked={form.is_imported} onChange={(e) => set('is_imported', e.target.checked)} />
                <span>
                  <span className="block font-semibold">{t('market.field.imported')}</span>
                  <span className="block text-xs text-biz-muted">{t('market.field.importedHint')}</span>
                </span>
              </label>
              {form.is_imported && (
                <Field label={t('market.field.importedFrom')} htmlFor="mk-imported-from">
                  {countrySelect('mk-imported-from', form.imported_from, (code) => set('imported_from', code))}
                </Field>
              )}
              <Field label={t('market.field.location')} htmlFor="mk-location" required hint={t('market.field.locationHint')}>
                {countrySelect('mk-location', form.location_country, (code) => set('location_country', code), true)}
              </Field>
              <Field label={t('form.city')} htmlFor="mk-city">
                <input id="mk-city" className="biz-input" value={form.location_city} onChange={(e) => set('location_city', e.target.value)} maxLength={MARKET_TEXT_LIMITS.city} />
              </Field>
            </div>
          </Card>

          <Card title={t('market.section.delivery')} description={t('market.section.deliveryDescription')}>
            <div className="flex flex-col gap-4">
              <label className="flex items-center gap-2 text-sm text-biz-text">
                <input type="checkbox" className="biz-checkbox" checked={form.pickup_available} onChange={(e) => set('pickup_available', e.target.checked)} />
                <span>
                  <span className="block font-semibold">{t('market.field.pickup')}</span>
                  <span className="block text-xs text-biz-muted">{t('market.field.pickupHint')}</span>
                </span>
              </label>
              <label className="flex items-center gap-2 text-sm text-biz-text">
                <input type="checkbox" className="biz-checkbox" checked={form.local_contact} onChange={(e) => set('local_contact', e.target.checked)} />
                <span>
                  <span className="block font-semibold">{t('market.field.localContact')}</span>
                  <span className="block text-xs text-biz-muted">{t('market.field.localContactHint')}</span>
                </span>
              </label>
              <Field label={t('market.field.shipping')} htmlFor="mk-ship-to" hint={t('market.field.shippingHint', { count: SHIPPING_LIMITS.options, days: SHIPPING_LIMITS.maxDays })}>
                <div className="flex flex-col gap-2">
                  {form.shipping.map((row) => {
                    const price = Number(row.price.replace(',', '.')) || 0;
                    return (
                      <div key={row.to} className="flex items-center gap-3 rounded-lg border border-biz-border px-3 py-2">
                        <Truck className="h-4 w-4 shrink-0 text-biz-accent-text" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-bold text-biz-text">{countryName(row.to)}</span>
                          <span className="block text-xs text-biz-muted">
                            {price === 0 ? t('market.shipping.free') : `${currency.symbol} ${price.toFixed(2)}`} · {t('market.shipping.days', { count: Number(row.days) })}
                          </span>
                        </span>
                        <button type="button" className="biz-icon-btn" aria-label={t('common.removeItem', { item: countryName(row.to) })}
                          onClick={() => { set('shipping', form.shipping.filter((r) => r.to !== row.to)); setShippingProblem(null); }}>
                          <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                  {form.shipping.length < SHIPPING_LIMITS.options && (
                    <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto_auto]">
                      <select id="mk-ship-to" className="biz-select" value={draft.to} onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))} onKeyDown={addOnEnter}>
                        <option value="">{t('form.choose')}</option>
                        {countries.filter((c) => !form.shipping.some((r) => r.to === c.code)).map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
                      </select>
                      <input className="biz-input sm:w-32" inputMode="decimal" value={draft.price} maxLength={10} placeholder={`${t('market.shipping.price')} (${currency.symbol})`}
                        aria-label={t('market.shipping.price')} onKeyDown={addOnEnter} onChange={(e) => setDraft((d) => ({ ...d, price: e.target.value }))} />
                      <input className="biz-input sm:w-28" inputMode="numeric" value={draft.days} maxLength={3} placeholder={t('market.shipping.daysLabel')}
                        aria-label={t('market.shipping.daysLabel')} onKeyDown={addOnEnter} onChange={(e) => setDraft((d) => ({ ...d, days: e.target.value }))} />
                      <button type="button" className="biz-btn" onClick={addDestination}><Plus className="h-4 w-4" aria-hidden="true" />{t('common.add')}</button>
                    </div>
                  )}
                  {shippingProblem && <FieldError>{t(SHIPPING_PROBLEM_KEY[shippingProblem])}</FieldError>}
                </div>
              </Field>
            </div>
          </Card>
        </>
      )}

      <Card title={t('market.section.description')}>
        <Field label={t('market.field.description')} htmlFor="mk-desc" required hint={`${form.description.length}/${MARKET_TEXT_LIMITS.description}`}>
          <textarea id="mk-desc" className="biz-textarea" rows={8} value={form.description} maxLength={MARKET_TEXT_LIMITS.description} required onChange={(e) => set('description', e.target.value)} />
        </Field>
      </Card>

      <Card title={t('market.section.photo')} description={t('market.section.photoDescription')}>
        <div className="flex flex-wrap items-center gap-3">
          <ProductThumb url={form.image} size={96} />
          <button type="button" className="biz-btn" disabled={busy !== null || archived} onClick={() => fileInput.current?.click()}>
            <ImagePlus className="h-4 w-4" aria-hidden="true" />{busy === 'image' ? t('common.sending') : form.image ? t('market.photo.replace') : t('market.photo.add')}
          </button>
          {form.image && (
            <button type="button" className="biz-btn" disabled={busy !== null || archived} onClick={() => set('image', '')}><Trash2 className="h-4 w-4" aria-hidden="true" />{t('market.photo.remove')}</button>
          )}
          <input ref={fileInput} type="file" accept="image/*" className="sr-only" onChange={(e) => { void pickImage(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      </Card>

      <ErrorNote message={error} />
      <div className="flex flex-wrap justify-end gap-2">
        <Link to={id ? `/market/${id}` : '/market'} className="biz-btn">{t('common.cancel')}</Link>
        <button type="submit" className="biz-btn-primary" disabled={busy !== null || archived}>{busy === 'save' ? t('common.saving') : id ? t('common.save') : t('market.saveDraft')}</button>
      </div>
    </form>
  );
}
