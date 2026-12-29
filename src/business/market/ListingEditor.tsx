import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Check, CircleAlert, Loader2, Plus, Truck, Upload, X } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { rpc, uploadMarketImage } from '../api';
import { ErrorNote, Notice, PageHeader, Spinner } from '../ui';
import { useBusinessT } from '../i18n';
import { normalizeUserText } from '../../lib/textSecurity';
import {
  MARKET_CATEGORIES, MARKET_COIN_ID, MARKET_COIN_SYMBOL, MARKET_CONDITIONS, MARKET_CURRENCIES, MARKET_PRESET_IMAGES,
  MARKET_PRICE_LIMITS, MARKET_STOCK_MAX, MARKET_TEXT_LIMITS, SHIPPING_LIMITS, countryName, countryOptions, currencyOf,
  isCoins, isMarketPresetImage, parseShippingOptions, shippingOptionsFromDrafts,
  type MarketCondition, type ShippingDraft, type ShippingProblem,
} from '../../market/vocabulary';
import type { Listing } from './types';

type ImageMode = 'upload' | 'preset';

interface Form {
  name: string; subcategory: string; brand: string; condition: MarketCondition; is_digital: boolean;
  currency: string; price: string; track_stock: boolean; stock: string;
  is_imported: boolean; imported_from: string; location_country: string; location_city: string;
  pickup_available: boolean; local_contact: boolean; shipping: ShippingDraft[];
  description: string;
  /** "Fazer Upload" keeps the uploaded photo, "Usar Preset" one of the six covers; the chosen one is sent. */
  image_mode: ImageMode; custom_image: string; preset_image: string;
}

const EMPTY: Form = {
  name: '', subcategory: MARKET_CATEGORIES[0].id, brand: '', condition: 'new', is_digital: false,
  currency: MARKET_COIN_ID, price: '', track_stock: true, stock: '1',
  is_imported: false, imported_from: '', location_country: '', location_city: '',
  pickup_available: false, local_contact: false, shipping: [],
  description: '',
  image_mode: 'upload', custom_image: '', preset_image: MARKET_PRESET_IMAGES[0].url,
};

const SHIPPING_PROBLEM_KEY: Record<ShippingProblem | 'incomplete', string> = {
  count: 'market.sell.shippingMax',
  country: 'market.sell.errShippingInvalid',
  duplicate: 'market.sell.errShippingDuplicate',
  price: 'market.sell.errShippingInvalid',
  days: 'market.sell.errShippingInvalid',
  incomplete: 'market.sell.errShippingInvalid',
};

function fromListing(listing: Listing): Form {
  const rate = currencyOf(listing.currency).rate;
  const image = listing.image ?? '';
  const preset = isMarketPresetImage(image);
  return {
    name: listing.name, subcategory: listing.subcategory, brand: listing.brand ?? '', condition: listing.condition, is_digital: listing.is_digital,
    currency: listing.currency, price: String(Math.round((Number(listing.price) / rate) * 100) / 100),
    track_stock: listing.stock !== null, stock: listing.stock === null ? '1' : String(listing.stock),
    is_imported: listing.is_imported, imported_from: listing.imported_from ?? '', location_country: listing.location_country ?? '',
    location_city: listing.location_city ?? '', pickup_available: listing.pickup_available, local_contact: listing.local_contact,
    shipping: parseShippingOptions(listing.shipping_options).map((o) => ({ to: o.to, price: String(Math.round((o.price / rate) * 100) / 100), days: String(o.days) })),
    description: listing.description ?? '',
    image_mode: preset ? 'preset' : 'upload', custom_image: preset ? '' : image, preset_image: preset ? image : MARKET_PRESET_IMAGES[0].url,
  };
}

/** The toggle switch, as the social Settings draws it. */
function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className="biz-form-switch" onClick={() => onChange(!checked)} />
  );
}

function Required({ children }: { children: ReactNode }) {
  return <>{children} <span className="text-biz-accent-text">*</span></>;
}

/** One field per row: the label at the left, the control at the right. */
function Field({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <label className="biz-form-field">
      <span className="biz-form-field-label">{label}</span>
      {children}
    </label>
  );
}

/** A title and a description with the row's control at the right. */
function Row({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) {
  return (
    <div className="biz-form-row">
      <div className="min-w-0">
        <p className="biz-form-row-title">{title}</p>
        {desc && <p className="biz-form-row-desc">{desc}</p>}
      </div>
      {children}
    </div>
  );
}

/**
 * "Publicar Anúncio": the listing form exactly as a seller filled it on immitrip.com before the
 * shop moved here (owner, 2026-10-08) — the product, its price, where it comes from and where it
 * is, how it is delivered, the description, the picture (an upload or one of six presets).
 *
 * What the shop needs on top is kept in the same rows: the stock (a counted product leaves the
 * catalogue at zero) and the edit of an existing product. Publishing is one step: the product is
 * saved and put on sale; an organization HIMMIH has not verified yet keeps it as a draft until it
 * is. Everything the database checks is checked here first; the database stays the authority
 * (business_market_save_listing, business_market_set_listing_status).
 */
export function ListingEditor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { organization } = useBusiness();
  const { t, language } = useBusinessT();
  const existing = useRpc<Listing>('business_market_get_listing', organization && id ? { p_org_id: organization.id, p_item_id: id } : null);
  const [form, setForm] = useState<Form>(EMPTY);
  // A new product that was saved but could not be put on sale: the next try edits it, never duplicates it.
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'image' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<ShippingDraft>({ to: '', price: '', days: '' });
  const [shippingProblem, setShippingProblem] = useState<ShippingProblem | 'incomplete' | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const countries = useMemo(() => countryOptions(language), [language]);
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => { if (existing.data) setForm(fromListing(existing.data)); }, [existing.data]);
  // /market/new and /market/:id/edit share this element: "new" always starts clean.
  useEffect(() => {
    if (!id) {
      setForm(EMPTY);
      setCreatedId(null);
    }
  }, [id]);

  if (!organization) return null;
  if (id && existing.error) return <ErrorNote message={existing.error} onRetry={existing.reload} />;
  if (id && !existing.data) return <Spinner />;
  const orgId = organization.id;
  const verified = organization.verification_status === 'VERIFIED';
  const archived = existing.data?.status === 'archived';

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));
  const currency = currencyOf(form.currency);
  const priceNumber = Number(form.price.replace(',', '.'));
  const priceInCoins = form.price.trim() !== '' && Number.isFinite(priceNumber) ? Math.round(priceNumber * currency.rate * 100) / 100 : Number.NaN;
  // The table accepts 0.10 to 99,999,999.99 coins: a weak currency's small price is refused here,
  // with the form's own words, instead of by the database after the upload.
  const priceOk = Number.isFinite(priceInCoins) && priceInCoins >= MARKET_PRICE_LIMITS.min && priceInCoins <= MARKET_PRICE_LIMITS.max;
  const stockNumber = Number(form.stock);
  const stockOk = !form.track_stock || (form.stock.trim() !== '' && Number.isInteger(stockNumber) && stockNumber >= 0 && stockNumber <= MARKET_STOCK_MAX);
  // A row saved with a currency outside the list (only possible by calling the RPC directly) keeps
  // its own id at the top of the list, shown as the code, so the edit never silently changes it.
  const knownCurrency = MARKET_CURRENCIES.some((c) => c.id === form.currency);
  const currencies = knownCurrency ? MARKET_CURRENCIES : [{ id: form.currency, symbol: form.currency, labelKey: '', rate: 1 }, ...MARKET_CURRENCIES];
  const currencyLabel = (id: string) => (MARKET_CURRENCIES.some((c) => c.id === id) ? t(`market.currency.${id}`) : id);
  const days = (count: number) => (count === 1 ? t('market.sell.daysOne') : t('market.sell.days', { days: count }));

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
    setEditing(false);
    setShippingProblem(null);
  }

  function removeDestination(code: string) {
    set('shipping', form.shipping.filter((row) => row.to !== code));
    setShippingProblem(null);
  }

  /** Enter inside the destination editor adds the destination; it never submits the product. */
  const addOnEnter = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addDestination();
    }
  };

  async function handleFile(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError(t('market.sell.errImageOnly'));
      return;
    }
    setBusy('image');
    setError(null);
    try {
      // Compressed on this device, then measured and, if need be, re-encoded by the Worker.
      const path = await uploadMarketImage(orgId, file);
      setForm((f) => ({ ...f, image_mode: 'upload', custom_image: path }));
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('market.sell.errUpload'));
    } finally {
      setBusy(null);
    }
  }

  const onDrag = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setDragActive(event.type === 'dragenter' || event.type === 'dragover');
  };

  const onDrop = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setDragActive(false);
    if (busy !== null || archived) return;
    void handleFile(event.dataTransfer.files?.[0]);
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy !== null || archived) return;
    setError(null);
    const name = normalizeUserText(form.name, MARKET_TEXT_LIMITS.name);
    const description = normalizeUserText(form.description, MARKET_TEXT_LIMITS.description);
    const brand = normalizeUserText(form.brand, MARKET_TEXT_LIMITS.brand);
    const city = normalizeUserText(form.location_city, MARKET_TEXT_LIMITS.city);
    if (name.length < 3 || description.length < 10) {
      setError(t('market.sell.errFillRequired'));
      return;
    }
    if (!priceOk) {
      setError(t('market.sell.errPrice'));
      return;
    }
    const image = form.image_mode === 'upload' ? form.custom_image : form.preset_image;
    if (!image) {
      setError(t('market.sell.errImage'));
      return;
    }
    if (!form.is_digital && !stockOk) {
      setError(t('market.form.stockInvalid'));
      return;
    }
    // "Publicar Anúncio" puts the product on sale, which the database refuses without stock: say so
    // before the round trip (business_market_set_listing_status's own words).
    if (!id && verified && !form.is_digital && form.track_stock && stockNumber === 0) {
      setError(t('server.add_stock_before_publishing'));
      return;
    }
    let shipping: Array<{ to: string; price: number; days: number }> = [];
    if (!form.is_digital) {
      if (!form.location_country) {
        setError(t('market.sell.errLocationRequired'));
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
        setError(t('market.sell.errDeliveryRequired'));
        return;
      }
    }
    setBusy('save');
    try {
      const saved = await rpc<{ id: string }>('business_market_save_listing', {
        p_org_id: orgId,
        p_item_id: id ?? createdId,
        p_listing: {
          name, description, subcategory: form.subcategory, condition: form.condition,
          brand: brand || null, price: priceInCoins, currency: form.currency,
          stock: form.is_digital || !form.track_stock ? null : stockNumber, is_digital: form.is_digital,
          is_imported: !form.is_digital && form.is_imported, imported_from: !form.is_digital && form.is_imported && form.imported_from ? form.imported_from : null,
          location_country: form.is_digital ? null : form.location_country || null, location_city: form.is_digital ? null : city || null,
          pickup_available: !form.is_digital && form.pickup_available, local_contact: !form.is_digital && form.local_contact,
          shipping_options: shipping, image,
          // The stock this editor loaded: a sale in the meantime makes the database refuse, never overwrite.
          ...(existing.data ? { expected_stock: existing.data.stock } : {}),
        },
      });
      if (!id) setCreatedId(saved.id);
      // "Publicar Anúncio" puts a new product on sale at once; an unverified organization keeps a draft.
      if (!id && verified) {
        await rpc('business_market_set_listing_status', { p_org_id: orgId, p_item_id: saved.id, p_status: 'active' });
      }
      navigate(`/market/${saved.id}`, { replace: true });
    } catch (err) {
      setError(err instanceof Error && err.message.includes('trust_l2_create') ? t('error.trustL2Create') : err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(null);
    }
  }

  const shippingError = shippingProblem ? t(SHIPPING_PROBLEM_KEY[shippingProblem]) : null;
  const countrySelect = (value: string, onChange: (code: string) => void, extra: { className?: string; ariaLabel?: string; onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void } = {}) => (
    <select value={value} onChange={(event) => onChange(event.target.value)} className={extra.className} aria-label={extra.ariaLabel} onKeyDown={extra.onKeyDown}>
      <option value="">{t('market.sell.chooseCountry')}</option>
      {countries.map((option) => <option key={option.code} value={option.code}>{option.name}</option>)}
    </select>
  );
  const submitLabel = id ? t('common.save') : verified ? t('market.sell.publish') : t('market.saveDraft');

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="biz-form" data-testid="business-market-editor">
      <PageHeader eyebrow={<Link to="/market" className="hover:underline">{t('product.market.title')}</Link>} title={id ? t('market.editProduct') : t('market.newProduct')} />
      {archived && <div className="mb-3"><Notice tone="warning">{t('market.archivedNotice')}</Notice></div>}
      {!id && !verified && <div className="mb-3"><Notice tone="info">{t('market.verifyToPublish')}</Notice></div>}

      <h2 className="biz-form-label">{t('market.sell.product')}</h2>
      <section className="biz-form-card">
        <Field label={<Required>{t('market.sell.itemName')}</Required>}>
          <input type="text" value={form.name} onChange={(event) => set('name', event.target.value)} placeholder={t('market.sell.itemNamePlaceholder')} maxLength={MARKET_TEXT_LIMITS.name} autoComplete="off" />
        </Field>
        <Field label={<Required>{t('market.sell.category')}</Required>}>
          <select value={form.subcategory} onChange={(event) => set('subcategory', event.target.value)}>
            {MARKET_CATEGORIES.map((category) => <option key={category.id} value={category.id}>{t(`market.category.${category.id}`)}</option>)}
          </select>
        </Field>
        <Field label={t('market.sell.brand')}>
          <input type="text" value={form.brand} onChange={(event) => set('brand', event.target.value)} placeholder={t('market.sell.brandPlaceholder')} maxLength={MARKET_TEXT_LIMITS.brand} autoComplete="off" />
        </Field>
        <Field label={<Required>{t('market.sell.condition')}</Required>}>
          <select value={form.condition} onChange={(event) => set('condition', event.target.value as MarketCondition)}>
            {MARKET_CONDITIONS.map((value) => <option key={value} value={value}>{t(`market.condition.${value}`)}</option>)}
          </select>
        </Field>
        <Row title={t('market.sell.digital')} desc={t('market.sell.digitalDesc')}>
          <Switch checked={form.is_digital} onChange={(next) => set('is_digital', next)} label={t('market.sell.digital')} />
        </Row>
      </section>

      <h2 className="biz-form-label">{t('market.sell.price')}</h2>
      <section className="biz-form-card">
        <Field label={<Required>{t('market.sell.currency')}</Required>}>
          <select value={form.currency} onChange={(event) => set('currency', event.target.value)}>
            {currencies.map((option) => <option key={option.id} value={option.id}>{currencyLabel(option.id)}</option>)}
          </select>
        </Field>
        <Field label={<Required>{t('market.sell.price')} ({currency.symbol})</Required>}>
          <input type="text" inputMode="decimal" value={form.price} onChange={(event) => set('price', event.target.value)} placeholder={t('market.sell.pricePlaceholder')} maxLength={14} autoComplete="off" />
        </Field>
        {!isCoins(form.currency) && Number.isFinite(priceInCoins) && priceInCoins > 0 && (
          <p className="biz-form-hint">{t('market.sell.converted')} {MARKET_COIN_SYMBOL} {priceInCoins.toFixed(1)}</p>
        )}
        {!form.is_digital && (
          <>
            <Row title={t('market.field.trackStock')} desc={t('market.field.stockHint')}>
              <Switch checked={form.track_stock} onChange={(next) => set('track_stock', next)} label={t('market.field.trackStock')} />
            </Row>
            {form.track_stock && (
              <Field label={<Required>{t('market.field.stock')}</Required>}>
                <input type="text" inputMode="numeric" value={form.stock} onChange={(event) => set('stock', event.target.value)} maxLength={7} autoComplete="off" aria-invalid={!stockOk ? true : undefined} />
              </Field>
            )}
          </>
        )}
      </section>

      {!form.is_digital && (
        <>
          <h2 className="biz-form-label">{t('market.sell.origin')}</h2>
          <section className="biz-form-card">
            <Row title={t('market.sell.imported')} desc={t('market.sell.importedDesc')}>
              <Switch checked={form.is_imported} onChange={(next) => set('is_imported', next)} label={t('market.sell.imported')} />
            </Row>
            {form.is_imported && (
              <Field label={t('market.sell.importedFrom')}>
                {countrySelect(form.imported_from, (code) => set('imported_from', code))}
              </Field>
            )}
            <Field label={<Required>{t('market.sell.location')}</Required>}>
              {countrySelect(form.location_country, (code) => set('location_country', code))}
            </Field>
            <Field label={t('market.sell.city')}>
              <input type="text" value={form.location_city} onChange={(event) => set('location_city', event.target.value)} placeholder={t('market.sell.cityPlaceholder')} maxLength={MARKET_TEXT_LIMITS.city} autoComplete="off" />
            </Field>
          </section>

          <h2 className="biz-form-label">{t('market.sell.delivery')}</h2>
          <section className="biz-form-card">
            <Row title={t('market.sell.pickup')} desc={t('market.sell.pickupDesc')}>
              <Switch checked={form.pickup_available} onChange={(next) => set('pickup_available', next)} label={t('market.sell.pickup')} />
            </Row>
            <Row title={t('market.sell.localContact')} desc={t('market.sell.localContactDesc')}>
              <Switch checked={form.local_contact} onChange={(next) => set('local_contact', next)} label={t('market.sell.localContact')} />
            </Row>
            <Row title={t('market.sell.shippingDestinations')} desc={t('market.sell.shippingDestinationsDesc')}>
              <button type="button" className="biz-form-chip" disabled={editing || form.shipping.length >= SHIPPING_LIMITS.options}
                onClick={() => { setEditing(true); setShippingProblem(null); }}>
                <Plus size={14} aria-hidden="true" />
                {t('market.sell.addDestination')}
              </button>
            </Row>
            {form.shipping.map((row) => {
              const priceValue = Number(row.price.replace(',', '.')) || 0;
              return (
                <div key={row.to} className="biz-form-row biz-form-row--media">
                  <span className="biz-form-thumb"><Truck size={18} aria-hidden="true" /></span>
                  <div className="min-w-0">
                    <p className="biz-form-row-title">{countryName(language, row.to) || row.to}</p>
                    <p className="biz-form-row-desc">
                      {priceValue === 0 ? t('market.sell.shippingFree') : `${currency.symbol} ${priceValue.toFixed(2)}`} · {days(Number(row.days))}
                    </p>
                  </div>
                  <button type="button" className="biz-form-control" onClick={() => removeDestination(row.to)} aria-label={t('market.sell.removeDestination')} title={t('market.sell.removeDestination')}>
                    <X size={16} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
            {editing && (
              <div className="biz-form-ship-editor">
                {countrySelect(draft.to, (code) => setDraft((current) => ({ ...current, to: code })), { className: 'biz-form-input biz-form-wide', ariaLabel: t('market.sell.country'), onKeyDown: addOnEnter })}
                <input className="biz-form-input" type="text" inputMode="decimal" value={draft.price} maxLength={10}
                  onChange={(event) => setDraft((current) => ({ ...current, price: event.target.value }))} onKeyDown={addOnEnter}
                  placeholder={`${t('market.sell.shippingPrice')} (${currency.symbol})`} aria-label={t('market.sell.shippingPrice')} />
                <input className="biz-form-input" type="text" inputMode="numeric" value={draft.days} maxLength={3}
                  onChange={(event) => setDraft((current) => ({ ...current, days: event.target.value }))} onKeyDown={addOnEnter}
                  placeholder={t('market.sell.shippingDays')} aria-label={t('market.sell.shippingDays')} />
                <button type="button" className="biz-form-pill biz-form-pill--primary biz-form-wide" onClick={addDestination}>
                  {t('market.sell.addDestination')}
                </button>
              </div>
            )}
            {shippingError ? (
              <p className="biz-form-error" role="alert">
                <CircleAlert size={14} aria-hidden="true" />
                {shippingError}
              </p>
            ) : (
              <p className="biz-form-hint">{t('market.sell.shippingMax')}</p>
            )}
          </section>
        </>
      )}

      <h2 className="biz-form-label">{t('market.sell.description')}</h2>
      <section className="biz-form-card">
        <Field label={<Required>{t('market.sell.description')}</Required>}>
          <textarea rows={5} value={form.description} onChange={(event) => set('description', event.target.value)} placeholder={t('market.sell.descriptionPlaceholder')} maxLength={MARKET_TEXT_LIMITS.description} />
        </Field>
      </section>

      <h2 className="biz-form-label">{t('market.sell.image')}</h2>
      <section className="biz-form-card biz-form-card--padded">
        <div className="biz-form-segmented mb-3" role="group" aria-label={t('market.sell.image')}>
          <button type="button" aria-pressed={form.image_mode === 'upload'} onClick={() => set('image_mode', 'upload')}>{t('market.sell.doUpload')}</button>
          <button type="button" aria-pressed={form.image_mode === 'preset'} onClick={() => set('image_mode', 'preset')}>{t('market.sell.usePreset')}</button>
        </div>
        {form.image_mode === 'upload' ? (
          form.custom_image ? (
            <div className="biz-form-cover">
              <img src={form.custom_image} alt={t('market.sell.coverAlt')} decoding="async" referrerPolicy="no-referrer" />
              <button type="button" className="biz-form-control" onClick={() => set('custom_image', '')} disabled={busy !== null || archived} aria-label={t('market.sell.removeImage')} title={t('market.sell.removeImage')}>
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <>
              <button type="button" className="biz-form-dropzone" data-active={dragActive} disabled={busy !== null || archived}
                onDragEnter={onDrag} onDragOver={onDrag} onDragLeave={onDrag} onDrop={onDrop} onClick={() => fileInput.current?.click()}>
                {busy === 'image' ? (
                  <>
                    <Loader2 size={28} className="animate-spin text-biz-accent-text" aria-hidden="true" />
                    <span className="biz-form-dropzone-title">{t('market.sell.sendingImage')}</span>
                  </>
                ) : (
                  <>
                    <Upload size={28} className="text-biz-accent-text" aria-hidden="true" />
                    <span className="biz-form-dropzone-title">{t('market.sell.dragDrop')}</span>
                    <span className="biz-form-dropzone-hint">{t('market.sell.orClick')}</span>
                    <span className="biz-form-dropzone-hint">{t('market.sell.formats')}</span>
                  </>
                )}
              </button>
              <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1}
                onChange={(event) => { void handleFile(event.target.files?.[0]); event.target.value = ''; }} />
            </>
          )
        ) : (
          <div className="biz-form-presets">
            {MARKET_PRESET_IMAGES.map((preset) => (
              <button key={preset.url} type="button" className="biz-form-preset" aria-pressed={form.preset_image === preset.url} onClick={() => set('preset_image', preset.url)} title={t(`market.preset.${preset.category}`)}>
                <img src={preset.url} alt={t(`market.preset.${preset.category}`)} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                {form.preset_image === preset.url && <span className="biz-form-preset-check"><Check size={24} aria-hidden="true" /></span>}
              </button>
            ))}
          </div>
        )}
      </section>

      {error && <div className="mb-3"><ErrorNote message={error} /></div>}
      <div className="flex justify-end gap-2 pt-1">
        <Link to={id ? `/market/${id}` : '/market'} className="biz-form-pill">{t('common.cancel')}</Link>
        <button type="submit" disabled={busy !== null || archived} className="biz-form-pill biz-form-pill--primary">
          {busy === 'save' && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
