import React, { useMemo, useState } from 'react';
import { Check, CircleAlert, Loader2, Plus, Truck, Upload, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { supabase } from '../../lib/supabase';
import { uploadToR2 } from '../../lib/storage';
import { normalizeUserText } from '../../lib/textSecurity';
import { queryKeys } from '../../lib/queryKeys';
import { useImageCropper } from '../useImageCropper';
import { UiField, UiRow, UiSectionLabel, UiSegmented } from '../ui/Surface';
import { COIN_CURRENCY_ID, COIN_NAME } from '../../lib/panfiloCoins';
import {
  CONDITION_LABEL_KEY,
  MARKET_CATEGORIES,
  MARKET_CONDITIONS,
  MARKET_CURRENCIES,
  MARKET_TEXT_LIMITS,
  SHIPPING_LIMITS,
  countryOptions,
  currencyOf,
  shippingOptionsFromDrafts,
  stripLeadingEmoji,
  withListingMeta,
  type MarketCondition,
  type ShippingDraft,
  type ShippingProblem,
} from '../../lib/marketListing';
import { useMarketText } from './MarketListingFacts';
import { cn } from '../../lib/utils';
import './market.css';

const PRESET_IMAGES = [
  { url: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?q=80&w=600', nameKey: 'catSneakersPlain' },
  { url: 'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?q=80&w=600', nameKey: 'catPhonesPlain' },
  { url: 'https://images.unsplash.com/photo-1507679799987-c73779587ccf?q=80&w=600', nameKey: 'catMensFashionPlain' },
  { url: 'https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?q=80&w=600', nameKey: 'catWomensFashionPlain' },
  { url: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?q=80&w=600', nameKey: 'catWatchesPlain' },
  { url: 'https://images.unsplash.com/photo-1549298916-b41d501d3772?q=80&w=600', nameKey: 'catOtherProductsPlain' },
];

const SHIPPING_PROBLEM_KEY: Record<ShippingProblem, string> = {
  count: 'marketShippingMax',
  country: 'marketErrShippingInvalid',
  duplicate: 'marketErrShippingDuplicate',
  price: 'marketErrShippingInvalid',
  days: 'marketErrShippingInvalid',
};

/** The toggle switch, as Settings draws it (ContentPreferences). */
function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className="market-switch"
      onClick={() => onChange(!checked)}
    />
  );
}

function CountrySelect({ value, onChange, placeholder, className, ariaLabel }: {
  value: string;
  onChange: (code: string) => void;
  placeholder: string;
  className?: string;
  ariaLabel?: string;
}) {
  const { language } = useLanguage();
  const options = useMemo(() => countryOptions(language), [language]);
  return (
    <select value={value} onChange={(event) => onChange(event.target.value)} className={className} aria-label={ariaLabel}>
      <option value="">{placeholder}</option>
      {options.map((option) => (
        <option key={option.code} value={option.code}>{option.name}</option>
      ))}
    </select>
  );
}

function Required({ children }: { children: React.ReactNode }) {
  return <>{children} <span className="text-accent">*</span></>;
}

/**
 * "Publicar anúncio": the listing form, in the editor's field rows. Grouped as a buyer reads a
 * listing — the product, its price, where it comes from and where it is, how it is delivered,
 * the description, the picture. Loaded only when the tab opens (lazy in MarketPage).
 *
 * Everything the database checks is checked here first (name and description lengths, a
 * price above zero, the shipping rules) so the person is told before a round trip; the
 * database stays the authority (migration 20261007160000).
 */
export function MarketSellForm({ onPublished, onCancel }: { onPublished: () => void; onCancel: () => void }) {
  const { t, language } = useLanguage();
  const { session } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const text = useMarketText();
  const { requestCrop, cropper } = useImageCropper();

  const [name, setName] = useState('');
  const [subcategory, setSubcategory] = useState(MARKET_CATEGORIES[0].id);
  const [brand, setBrand] = useState('');
  const [condition, setCondition] = useState<MarketCondition>('new');
  const [isDigital, setIsDigital] = useState(false);

  const [currency, setCurrency] = useState(COIN_CURRENCY_ID);
  const [price, setPrice] = useState('');

  const [isImported, setIsImported] = useState(false);
  const [importedFrom, setImportedFrom] = useState('');
  const [locationCountry, setLocationCountry] = useState('');
  const [locationCity, setLocationCity] = useState('');

  const [pickupAvailable, setPickupAvailable] = useState(false);
  const [localContact, setLocalContact] = useState(false);
  const [shipping, setShipping] = useState<ShippingDraft[]>([]);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<ShippingDraft>({ to: '', price: '', days: '' });
  const [shippingProblem, setShippingProblem] = useState<ShippingProblem | 'incomplete' | null>(null);

  const [description, setDescription] = useState('');

  const [imageMode, setImageMode] = useState<'upload' | 'preset'>('upload');
  const [customImageUrl, setCustomImageUrl] = useState('');
  const [presetUrl, setPresetUrl] = useState(PRESET_IMAGES[0].url);
  const [isUploading, setIsUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const currencyObj = currencyOf(currency);
  const priceNumber = Number(price.replace(',', '.'));
  const priceInCoins = Number.isFinite(priceNumber) ? priceNumber * currencyObj.rate : Number.NaN;

  const addDestination = () => {
    if (!draft.to || !draft.days.trim()) {
      setShippingProblem('incomplete');
      return;
    }
    const next = [...shipping, { ...draft, price: draft.price.trim() === '' ? '0' : draft.price }];
    const { problem } = shippingOptionsFromDrafts(next, currencyObj.rate);
    if (problem) {
      setShippingProblem(problem);
      return;
    }
    setShipping(next);
    setDraft({ to: '', price: '', days: '' });
    setEditing(false);
    setShippingProblem(null);
  };

  const removeDestination = (code: string) => {
    setShipping((current) => current.filter((row) => row.to !== code));
    setShippingProblem(null);
  };

  const handleFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      addToast(t('toastSelectImageFilesOnly'), 'error');
      return;
    }
    // The cover is shown in a 16:9 frame, so it is framed 16:9 here.
    const cropped = await requestCrop(file, 'cover');
    if (!cropped) return;
    setIsUploading(true);
    try {
      const { url } = await uploadToR2('market', cropped);
      setCustomImageUrl(url);
      setImageMode('upload');
      addToast(t('toastCoverUploaded'), 'success');
    } catch (error) {
      console.error('Exceção no upload:', error);
      addToast(t('toastErrUnexpectedUpload'), 'error');
    } finally {
      setIsUploading(false);
    }
  };

  const onDrag = (event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setDragActive(event.type === 'dragenter' || event.type === 'dragover');
  };

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!session) {
      addToast(t('toastLoginToCreateAds'), 'error');
      return;
    }
    const cleanName = normalizeUserText(name, MARKET_TEXT_LIMITS.name);
    const cleanDescription = normalizeUserText(description, MARKET_TEXT_LIMITS.description);
    const cleanBrand = normalizeUserText(brand, MARKET_TEXT_LIMITS.brand);
    const cleanCity = normalizeUserText(locationCity, MARKET_TEXT_LIMITS.city);
    if (cleanName.length < 3 || cleanDescription.length < 10) {
      addToast(t('toastFillRequiredFields'), 'error');
      return;
    }
    // The table accepts 0.10 to 99,999,999.99 coins: a weak currency's small price is refused
    // here, with the form's own words, instead of by the database after the upload.
    if (!Number.isFinite(priceInCoins) || priceInCoins < 0.1 || priceInCoins > 99_999_999.99) {
      addToast(t('toastEnterValidPrice'), 'error');
      return;
    }
    const image = imageMode === 'upload' ? customImageUrl : presetUrl;
    if (!image) {
      addToast(t('toastUploadCoverOrPreset'), 'error');
      return;
    }

    let shippingOptions: Array<{ to: string; price: number; days: number }> = [];
    if (!isDigital) {
      if (!locationCountry) {
        addToast(t('marketErrLocationRequired'), 'error');
        return;
      }
      const result = shippingOptionsFromDrafts(shipping, currencyObj.rate);
      if (result.problem) {
        setShippingProblem(result.problem);
        addToast(t(SHIPPING_PROBLEM_KEY[result.problem]), 'error');
        return;
      }
      shippingOptions = result.options;
      if (shippingOptions.length === 0 && !pickupAvailable && !localContact) {
        addToast(t('marketErrDeliveryRequired'), 'error');
        return;
      }
    }

    const category = MARKET_CATEGORIES.find((c) => c.id === subcategory) ?? MARKET_CATEGORIES[0];
    setSubmitting(true);
    try {
      const { error } = await supabase.from('market_items').insert({
        name: cleanName,
        price: Math.round(priceInCoins * 100) / 100,
        category: category.dbCategory,
        description: withListingMeta(cleanDescription, category.id, currency),
        image,
        seller_id: session.user.id,
        is_digital: isDigital,
        status: 'active',
        condition,
        brand: cleanBrand || null,
        is_imported: !isDigital && isImported,
        imported_from: !isDigital && isImported && importedFrom ? importedFrom : null,
        location_country: !isDigital && locationCountry ? locationCountry : null,
        location_city: !isDigital && cleanCity ? cleanCity : null,
        pickup_available: !isDigital && pickupAvailable,
        local_contact: !isDigital && localContact,
        shipping_options: shippingOptions,
      });
      if (error) {
        console.error('Erro ao inserir item:', error);
        addToast(t('errCreateAdPrefix') + error.message, 'error');
        return;
      }
      addToast(t('toastProductListed'), 'success');
      void queryClient.invalidateQueries({ queryKey: queryKeys.market.list() });
      onPublished();
    } catch (error) {
      console.error('Exceção ao criar anúncio:', error);
      addToast(t('toastErrUnexpectedAdvertise'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const shippingError = shippingProblem === 'incomplete'
    ? t('marketErrShippingInvalid')
    : shippingProblem
      ? t(SHIPPING_PROBLEM_KEY[shippingProblem])
      : null;

  return (
    <form onSubmit={(event) => void submit(event)} noValidate>
      <UiSectionLabel>{t('marketSellProduct')}</UiSectionLabel>
      <section className="ui-card">
        <UiField label={<Required>{t('itemName')}</Required>}>
          <input
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t('itemNamePlaceholder')}
            maxLength={MARKET_TEXT_LIMITS.name}
            autoComplete="off"
          />
        </UiField>
        <UiField label={<Required>{t('category')}</Required>}>
          <select value={subcategory} onChange={(event) => setSubcategory(event.target.value)}>
            {MARKET_CATEGORIES.map((category) => (
              <option key={category.id} value={category.id}>{stripLeadingEmoji(t(category.labelKey))}</option>
            ))}
          </select>
        </UiField>
        <UiField label={t('marketBrand')}>
          <input
            type="text"
            value={brand}
            onChange={(event) => setBrand(event.target.value)}
            placeholder={t('marketBrandPlaceholder')}
            maxLength={MARKET_TEXT_LIMITS.brand}
            autoComplete="off"
          />
        </UiField>
        <UiField label={<Required>{t('marketConditionLabel')}</Required>}>
          <select value={condition} onChange={(event) => setCondition(event.target.value as MarketCondition)}>
            {MARKET_CONDITIONS.map((value) => (
              <option key={value} value={value}>{t(CONDITION_LABEL_KEY[value])}</option>
            ))}
          </select>
        </UiField>
        <UiRow title={t('marketKindDigital')} desc={t('marketDigitalDesc')}>
          <Switch checked={isDigital} onChange={setIsDigital} label={t('marketKindDigital')} />
        </UiRow>
      </section>

      <UiSectionLabel>{t('priceLabel')}</UiSectionLabel>
      <section className="ui-card">
        <UiField label={<Required>{t('marketCurrency')}</Required>}>
          <select value={currency} onChange={(event) => setCurrency(event.target.value)}>
            {MARKET_CURRENCIES.map((option) => (
              <option key={option.id} value={option.id}>{t(option.labelKey)}</option>
            ))}
          </select>
        </UiField>
        <UiField label={<Required>{t('priceLabel')} ({currencyObj.symbol})</Required>}>
          <input
            type="text"
            inputMode="decimal"
            value={price}
            onChange={(event) => setPrice(event.target.value)}
            placeholder={t('pricePlaceholderExample')}
            autoComplete="off"
          />
        </UiField>
        {currency !== COIN_CURRENCY_ID && Number.isFinite(priceInCoins) && priceInCoins > 0 && (
          <p className="market-hint">{t('convertedToTransaction')} {priceInCoins.toFixed(1)} {COIN_NAME}</p>
        )}
      </section>

      {!isDigital && (
        <>
          <UiSectionLabel>{t('marketSellOrigin')}</UiSectionLabel>
          <section className="ui-card">
            <UiRow title={t('marketImported')} desc={t('marketImportedDesc')}>
              <Switch checked={isImported} onChange={setIsImported} label={t('marketImported')} />
            </UiRow>
            {isImported && (
              <UiField label={t('marketImportedFromLabel')}>
                <CountrySelect value={importedFrom} onChange={setImportedFrom} placeholder={t('marketChooseCountry')} />
              </UiField>
            )}
            <UiField label={<Required>{t('marketLocation')}</Required>}>
              <CountrySelect value={locationCountry} onChange={setLocationCountry} placeholder={t('marketChooseCountry')} />
            </UiField>
            <UiField label={t('marketCityLabel')}>
              <input
                type="text"
                value={locationCity}
                onChange={(event) => setLocationCity(event.target.value)}
                placeholder={t('marketCityPlaceholder')}
                maxLength={MARKET_TEXT_LIMITS.city}
                autoComplete="off"
              />
            </UiField>
          </section>

          <UiSectionLabel>{t('marketDelivery')}</UiSectionLabel>
          <section className="ui-card">
            <UiRow title={t('marketPickup')} desc={t('marketPickupDesc')}>
              <Switch checked={pickupAvailable} onChange={setPickupAvailable} label={t('marketPickup')} />
            </UiRow>
            <UiRow title={t('marketLocalContact')} desc={t('marketLocalContactDesc')}>
              <Switch checked={localContact} onChange={setLocalContact} label={t('marketLocalContact')} />
            </UiRow>
            <UiRow title={t('marketShippingDestinations')} desc={t('marketShippingDestinationsDesc')}>
              <button
                type="button"
                className="ui-chip"
                disabled={editing || shipping.length >= SHIPPING_LIMITS.options}
                onClick={() => { setEditing(true); setShippingProblem(null); }}
              >
                <Plus size={14} aria-hidden="true" />
                {t('marketAddDestination')}
              </button>
            </UiRow>
            {shipping.map((row) => {
              const priceValue = Number(row.price.replace(',', '.')) || 0;
              return (
                <div key={row.to} className="ui-row ui-row--media">
                  <span className="ui-row-thumb"><Truck size={18} /></span>
                  <div className="min-w-0">
                    <p className="ui-row-title">{text.country(row.to)}</p>
                    <p className="ui-row-desc">
                      {priceValue === 0 ? t('marketShippingFree') : `${currencyObj.symbol} ${priceValue.toFixed(2)}`} · {text.days(Number(row.days))}
                    </p>
                  </div>
                  <button type="button" className="ui-control" onClick={() => removeDestination(row.to)} aria-label={t('marketRemoveDestination')} title={t('marketRemoveDestination')}>
                    <X size={16} />
                  </button>
                </div>
              );
            })}
            {editing && (
              <div className="market-ship-editor">
                <CountrySelect
                  value={draft.to}
                  onChange={(code) => setDraft((current) => ({ ...current, to: code }))}
                  placeholder={t('marketChooseCountry')}
                  className="ui-input market-ship-editor-wide"
                  ariaLabel={t('marketCountryLabel')}
                />
                <input
                  className="ui-input"
                  type="text"
                  inputMode="decimal"
                  value={draft.price}
                  onChange={(event) => setDraft((current) => ({ ...current, price: event.target.value }))}
                  placeholder={`${t('marketShippingPrice')} (${currencyObj.symbol})`}
                  aria-label={t('marketShippingPrice')}
                />
                <input
                  className="ui-input"
                  type="text"
                  inputMode="numeric"
                  value={draft.days}
                  onChange={(event) => setDraft((current) => ({ ...current, days: event.target.value }))}
                  placeholder={t('marketShippingDaysLabel')}
                  aria-label={t('marketShippingDaysLabel')}
                />
                <button type="button" className="ui-pill ui-pill--primary ui-pill--keep-label market-ship-editor-wide" onClick={addDestination}>
                  {t('marketAddDestination')}
                </button>
              </div>
            )}
            {shippingError && (
              <p className="market-error" role="alert">
                <CircleAlert size={14} aria-hidden="true" />
                {shippingError}
              </p>
            )}
            {!shippingError && <p className="market-hint">{t('marketShippingMax')}</p>}
          </section>
        </>
      )}

      <UiSectionLabel>{t('description')}</UiSectionLabel>
      <section className="ui-card">
        <UiField label={<Required>{t('description')}</Required>}>
          <textarea
            rows={5}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder={t('describeProductPlaceholder')}
            maxLength={MARKET_TEXT_LIMITS.description}
          />
        </UiField>
      </section>

      <UiSectionLabel>{t('marketImage')}</UiSectionLabel>
      <section className="ui-card ui-card--padded">
        <UiSegmented<'upload' | 'preset'>
          options={['upload', 'preset']}
          value={imageMode}
          onChange={setImageMode}
          renderLabel={(value) => (value === 'upload' ? t('doUpload') : t('usePreset'))}
          className="mb-3"
        />
        {imageMode === 'upload' ? (
          customImageUrl ? (
            <div className="market-cover">
              <img src={customImageUrl} alt={t('coverUploadedAlt')} />
              <button type="button" className="ui-control" onClick={() => setCustomImageUrl('')} aria-label={t('removeImage')} title={t('removeImage')}>
                <X size={16} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="market-dropzone"
              data-active={dragActive}
              onDragEnter={onDrag}
              onDragOver={onDrag}
              onDragLeave={onDrag}
              onDrop={onDrop}
              onClick={() => document.getElementById('market-file-input')?.click()}
              disabled={isUploading}
            >
              <input
                type="file"
                id="market-file-input"
                className="hidden"
                accept="image/*"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void handleFile(file);
                  event.target.value = '';
                }}
              />
              {isUploading ? (
                <>
                  <Loader2 size={28} className="animate-spin text-accent" aria-hidden="true" />
                  <span className="market-dropzone-title">{t('sendingImage')}</span>
                </>
              ) : (
                <>
                  <Upload size={28} className="text-accent" aria-hidden="true" />
                  <span className="market-dropzone-title">{t('dragDropCoverImage')}</span>
                  <span className="market-dropzone-hint">{t('orClickToSelectDevice')}</span>
                  <span className="market-dropzone-hint">{t('imageFormatsMax5mb')}</span>
                </>
              )}
            </button>
          )
        ) : (
          <div className="market-presets">
            {PRESET_IMAGES.map((preset) => (
              <button
                key={preset.url}
                type="button"
                className="market-preset"
                aria-pressed={presetUrl === preset.url}
                onClick={() => setPresetUrl(preset.url)}
                title={t(preset.nameKey)}
              >
                <img src={preset.url} alt={t(preset.nameKey)} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                {presetUrl === preset.url && <span className="market-preset-check"><Check size={24} /></span>}
              </button>
            ))}
          </div>
        )}
      </section>

      <div className={cn('flex justify-end gap-2 pt-1')}>
        <button type="button" onClick={onCancel} className="ui-pill ui-pill--keep-label">{t('cancel')}</button>
        <button type="submit" disabled={submitting || isUploading} className="ui-pill ui-pill--primary ui-pill--keep-label">
          {submitting && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          {t('publishListing')}
        </button>
      </div>
      {cropper}
    </form>
  );
}

export default MarketSellForm;
