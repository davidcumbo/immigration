import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Clock, Globe, Plus, Tag } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { uploadToR2 } from '../../lib/storage';
import { useImageCropper } from '../useImageCropper';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { fetchContinents, fetchCountriesByContinent, type GeoRow } from '../../lib/referenceGeo';
import { formatAdPrice, type AdPlan } from '../../lib/adPlans';
import { cn } from '../../lib/utils';

type Placement = 'cover' | 'feed' | 'shorts';
type AdType = 'image' | 'text';

interface AdComposerModalProps {
  /**
   * 'admin' publishes a live campaign immediately and picks its own duration in days.
   * 'business' submits for review: the row lands as `pending`, and its duration and price
   * come from the chosen plan, not from the form.
   */
  mode: 'admin' | 'business';
  /** Required in 'business' mode — the page the campaign belongs to. */
  businessPageId?: string;
  onClose: () => void;
  onCreated?: () => void;
}

/**
 * The one advertisement form.
 *
 * Both the admin dashboard and a business page's professional panel render THIS component —
 * the fields, validation and upload path are shared rather than reimplemented, so a change
 * to what an ad contains cannot drift between the two places that create one.
 *
 * What differs between the two modes is only what the platform allows, never the shape of
 * the form: an admin sets a campaign length directly and publishes live; a business picks a
 * priced plan and submits for approval. The database enforces that difference independently
 * (see the enforce_ad_submission_review trigger) — this component's `mode` is a UI
 * affordance, not the security boundary.
 */
export function AdComposerModal({ mode, businessPageId, onClose, onCreated }: AdComposerModalProps) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const isBusiness = mode === 'business';

  const [placement, setPlacement] = useState<Placement>(isBusiness ? 'feed' : 'cover');
  const [type, setType] = useState<AdType>('image');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [codeRef, setCodeRef] = useState('');
  const [link, setLink] = useState('');
  const [ctaLabel, setCtaLabel] = useState('');
  const [image, setImage] = useState<string | null>(null);
  const [displaySeconds, setDisplaySeconds] = useState(8);
  const [durationDays, setDurationDays] = useState(4);
  const [planId, setPlanId] = useState<string>('');
  const [targetContinent, setTargetContinent] = useState('');
  const [targetCountry, setTargetCountry] = useState('');
  const [continents, setContinents] = useState<GeoRow[]>([]);
  const [countries, setCountries] = useState<GeoRow[]>([]);
  const [plans, setPlans] = useState<AdPlan[]>([]);
  const [busy, setBusy] = useState(false);
  const { requestCrop, cropper } = useImageCropper();

  useEffect(() => {
    void fetchContinents().then(setContinents).catch(() => setContinents([]));
  }, []);

  // Plans are only meaningful for a business submission — an admin publishes directly and
  // never pays itself.
  useEffect(() => {
    if (!isBusiness) return;
    void supabase
      .from('ad_plans')
      .select('id, name, placement, duration_days, price_cents, currency, display_seconds, sort_order')
      .eq('is_active', true)
      .order('sort_order')
      .then(({ data }) => setPlans((data ?? []) as AdPlan[]));
  }, [isBusiness]);

  const handleContinentChange = async (value: string) => {
    setTargetContinent(value);
    setTargetCountry('');
    if (!value) {
      setCountries([]);
      return;
    }
    const match = continents.find((c) => c.name === value);
    if (!match) return;
    setCountries(await fetchCountriesByContinent(match.id).catch(() => []));
  };

  const plansForPlacement = useMemo(
    () => plans.filter((plan) => plan.placement === placement),
    [plans, placement]
  );

  // A business can only choose a placement the administration actually sells.
  const availablePlacements = useMemo<Placement[]>(() => {
    if (!isBusiness) return ['cover', 'feed', 'shorts'];
    const sold = new Set(plans.map((plan) => plan.placement));
    return (['cover', 'feed', 'shorts'] as const).filter((p) => sold.has(p));
  }, [isBusiness, plans]);

  useEffect(() => {
    // Keep the selected plan consistent with the placement above it.
    if (!plansForPlacement.some((plan) => plan.id === planId)) {
      setPlanId(plansForPlacement[0]?.id ?? '');
    }
  }, [plansForPlacement, planId]);

  const selectedPlan = plansForPlacement.find((plan) => plan.id === planId);

  const handleImageUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    // An image ad is a full-bleed feed card, so it is framed 4:5 — the ratio that survives
    // both the 640x600 desktop card and the taller one on a phone.
    const cropped = await requestCrop(file, 'feedAd');
    if (!cropped) return;

    try {
      setBusy(true);
      const { url } = await uploadToR2('publicity', cropped);
      setImage(url);
      addToast(t('toastImageUploaded'), 'success');
    } catch (error: any) {
      addToast(t('errLoadImagePrefix') + error.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (type === 'image' && !image) {
      addToast(t('toastUploadAnImage'), 'error');
      return;
    }
    if (type === 'text' && (!title || !content)) {
      addToast(t('toastTitleAndContentRequired'), 'error');
      return;
    }
    if (isBusiness && !selectedPlan) {
      addToast(t('adPlanRequired'), 'error');
      return;
    }

    try {
      setBusy(true);
      const days = isBusiness ? (selectedPlan?.duration_days ?? 0) : durationDays;
      const seconds = placement === 'shorts'
        ? (isBusiness ? (selectedPlan?.display_seconds ?? 8) : displaySeconds)
        : null;

      const { error } = await supabase.from('advertisements').insert({
        type,
        placement,
        title,
        content,
        image_url: image,
        code_ref: codeRef,
        link_url: link,
        cta_label: (placement === 'shorts' || placement === 'feed') && ctaLabel.trim() ? ctaLabel.trim() : null,
        display_seconds: seconds,
        target_continent: targetContinent || null,
        target_country: targetCountry || null,
        duration_days: days,
        // A business submission carries neither a live status nor an expiry: the trigger
        // overrides both, and the expiry is set from the plan when an admin approves.
        ...(isBusiness
          ? { business_page_id: businessPageId, plan_id: selectedPlan?.id, status: 'pending' }
          : { status: 'active', expires_at: new Date(Date.now() + days * 86400000).toISOString() }),
      });

      if (error) throw error;

      addToast(isBusiness ? t('adSubmittedForReview') : t('toastAdCreated'), 'success');
      onCreated?.();
      onClose();
    } catch (error: any) {
      addToast(error.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="bg-surface border border-border rounded-sm w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="p-6 border-b border-border flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-foreground">
              {isBusiness ? t('sponsorMyPage') : t('createNewAd')}
            </h3>
            <p className="text-sm font-semibold text-muted-foreground mt-1">
              {isBusiness ? t('sponsorMyPageDesc') : t('configureTargetedAdParams')}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-surface-2 rounded-sm transition-colors text-muted-foreground"
            aria-label={t('close')}
          >
            <Plus size={20} className="rotate-45" />
          </button>
        </div>

        <div className="p-6 space-y-6 overflow-y-auto">
          {isBusiness && availablePlacements.length === 0 && (
            <div className="rounded-sm border border-dashed border-border bg-surface-2/40 p-6 text-center">
              <p className="text-sm font-semibold text-muted-foreground">{t('noAdPlansAvailable')}</p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-sm font-semibold text-muted-foreground">{t('placement')}</label>
              {/* Column count is spelled out rather than interpolated: Tailwind's JIT only
                  emits classes it can see as literal strings, so `grid-cols-${n}` compiles
                  to nothing at all and the buttons would stack. */}
              <div className={cn(
                "grid gap-2 p-1 bg-surface-2 rounded-sm border border-border",
                availablePlacements.length >= 3 ? "grid-cols-3" : availablePlacements.length === 2 ? "grid-cols-2" : "grid-cols-1"
              )}>
                {availablePlacements.map((option) => (
                  <button
                    key={option}
                    onClick={() => setPlacement(option)}
                    className={cn(
                      "py-2 text-xs font-semibold rounded-sm transition-all",
                      placement === option ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {option === 'cover' ? t('profileCover') : option === 'feed' ? t('feedPlacement') : t('shortsPlacement')}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-semibold text-muted-foreground">{t('contentType')}</label>
              <div className="grid grid-cols-2 gap-2 p-1 bg-surface-2 rounded-sm border border-border">
                {(['image', 'text'] as const).map((option) => (
                  <button
                    key={option}
                    onClick={() => setType(option)}
                    className={cn(
                      "py-2 text-xs font-semibold rounded-sm transition-all",
                      type === option ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {option === 'image' ? 'Imagem' : 'Escrita'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-4 bg-surface-2 p-6 rounded-sm border border-border">
            <div className="space-y-2">
              <label className="text-sm font-semibold text-muted-foreground">{t('adTitle')}</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full bg-surface border border-border rounded-sm p-3 text-sm font-semibold text-foreground outline-none focus:border-accent/50 transition-colors"
                placeholder={t('specialTravelOfferPlaceholder')}
              />
            </div>

            {type === 'image' ? (
              <div className="space-y-2">
                <label className="text-sm font-semibold text-muted-foreground">{t('imageUpload2')}</label>
                <div className="relative group cursor-pointer">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleImageUpload}
                    className="absolute inset-0 opacity-0 cursor-pointer z-10"
                  />
                  <div className="h-48 border-2 border-dashed border-border rounded-sm flex flex-col items-center justify-center gap-3 transition-all group-hover:border-accent/50 bg-surface text-center overflow-hidden">
                    {image ? (
                      <img src={image} alt="" className="w-full h-full object-cover rounded-sm" />
                    ) : (
                      <>
                        <div className="w-12 h-12 rounded-sm bg-accent/10 border border-accent/20 flex items-center justify-center text-accent">
                          <Plus size={24} />
                        </div>
                        <p className="text-sm font-semibold text-muted-foreground px-4">{t('clickToSelectImage')}</p>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <label className="text-sm font-semibold text-muted-foreground">{t('contentDescription')}</label>
                <textarea
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  className="w-full bg-surface border border-border rounded-sm p-3 text-sm font-semibold text-foreground outline-none focus:border-accent/50 transition-colors h-32 resize-none"
                  placeholder={t('describeOfferPlaceholder')}
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-semibold text-muted-foreground">{t('buttonIdCode')}</label>
                <input
                  type="text"
                  value={codeRef}
                  onChange={(e) => setCodeRef(e.target.value)}
                  className="w-full bg-surface border border-border rounded-sm p-3 text-xs font-bold text-foreground outline-none focus:border-accent/50 transition-colors"
                  placeholder={t('promoCodePlaceholder')}
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-semibold text-muted-foreground">{t('externalLink')}</label>
                <input
                  type="text"
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  className="w-full bg-surface border border-border rounded-sm p-3 text-xs text-foreground outline-none focus:border-accent/50 transition-colors"
                  placeholder="https://exemplo.com"
                />
              </div>
            </div>

            {(placement === 'shorts' || placement === 'feed') && (
              <div className={cn("grid gap-4 pt-2 border-t border-border", placement === 'shorts' && !isBusiness ? "grid-cols-2" : "grid-cols-1")}>
                {/* An admin tunes the on-screen seconds directly; for a business it is part
                    of the plan they bought, so there is nothing to choose here. */}
                {placement === 'shorts' && !isBusiness && (
                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-muted-foreground">{t('onScreenDuration')}</label>
                    <div className="grid grid-cols-4 gap-2">
                      {[5, 8, 12, 20].map((seconds) => (
                        <button
                          key={seconds}
                          onClick={() => setDisplaySeconds(seconds)}
                          className={cn(
                            "py-2.5 rounded-sm border font-semibold text-xs transition-all",
                            displaySeconds === seconds ? "bg-accent text-accent-foreground border-accent" : "bg-surface text-muted-foreground border-border hover:border-accent/30"
                          )}
                        >
                          {seconds}s
                        </button>
                      ))}
                    </div>
                    <p className="text-xs font-semibold text-muted-foreground opacity-70">{t('onScreenDurationHint')}</p>
                  </div>
                )}
                <div className="space-y-2">
                  <label className="text-sm font-semibold text-muted-foreground">{t('ctaLabelField')}</label>
                  <input
                    type="text"
                    value={ctaLabel}
                    onChange={(e) => setCtaLabel(e.target.value.slice(0, 40))}
                    className="w-full bg-surface border border-border rounded-sm p-3 text-xs font-bold text-foreground outline-none focus:border-accent/50 transition-colors"
                    placeholder={t('visitAdvertiser')}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="space-y-4">
            <h4 className="text-xs font-semibold text-foreground flex items-center gap-2">
              <Globe size={14} className="text-accent" /> {t('geographicTargeting')}
            </h4>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-semibold text-muted-foreground">{t('continentLabel')}</label>
                <select
                  value={targetContinent}
                  onChange={(e) => void handleContinentChange(e.target.value)}
                  className="w-full bg-surface border border-border rounded-sm p-3 text-xs font-bold text-foreground outline-none focus:border-accent/50 transition-colors appearance-none"
                >
                  <option value="">{t('allContinentsOption')}</option>
                  {continents.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-semibold text-muted-foreground">{t('countryFieldLabel')}</label>
                <select
                  value={targetCountry}
                  disabled={!targetContinent}
                  onChange={(e) => setTargetCountry(e.target.value)}
                  className="w-full bg-surface border border-border rounded-sm p-3 text-xs font-bold text-foreground outline-none focus:border-accent/50 transition-colors appearance-none disabled:opacity-50"
                >
                  <option value="">{t('allCountriesOption')}</option>
                  {countries.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
                </select>
              </div>
            </div>
          </div>

          {isBusiness ? (
            <div className="space-y-4">
              <h4 className="text-xs font-semibold text-foreground flex items-center gap-2">
                <Tag size={14} className="text-accent" /> {t('adPlanLabel')}
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {plansForPlacement.map((plan) => (
                  <button
                    key={plan.id}
                    onClick={() => setPlanId(plan.id)}
                    className={cn(
                      "rounded-sm border p-4 text-left transition-all",
                      planId === plan.id ? "border-accent bg-accent/10" : "border-border bg-surface-2 hover:border-accent/30"
                    )}
                  >
                    <span className="block text-sm font-semibold text-foreground">{plan.name}</span>
                    <span className="mt-1 block text-xs font-bold text-muted-foreground">
                      {plan.duration_days} {t('daysLabel')}
                    </span>
                    <span className="mt-2 block text-base font-semibold text-accent">
                      {formatAdPrice(plan.price_cents, plan.currency)}
                    </span>
                  </button>
                ))}
              </div>
              <p className="text-xs font-semibold text-muted-foreground opacity-70">{t('adReviewNotice')}</p>
            </div>
          ) : (
            <div className="space-y-4">
              <h4 className="text-xs font-semibold text-foreground flex items-center gap-2">
                <Clock size={14} className="text-accent" /> {t('campaignDuration')}
              </h4>
              <div className="grid grid-cols-4 gap-3">
                {[4, 10, 20, 30].map((days) => (
                  <button
                    key={days}
                    onClick={() => setDurationDays(days)}
                    className={cn(
                      "py-4 rounded-sm border font-semibold text-sm transition-all",
                      durationDays === days ? "bg-accent text-accent-foreground border-accent" : "bg-surface-2 text-muted-foreground border-border hover:border-accent/30"
                    )}
                  >
                    {days} {t('daysLabel')}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="p-6 bg-surface-2 flex items-center justify-end gap-4 border-t border-border">
          <button
            onClick={onClose}
            className="px-6 py-2.5 text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors"
          >
            {t('cancel')}
          </button>
          <button
            onClick={submit}
            disabled={busy || (isBusiness && !selectedPlan)}
            className="flex items-center justify-center px-8 py-2.5 bg-accent text-accent-foreground border border-accent font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90 disabled:opacity-50"
          >
            {isBusiness ? t('submitForApproval') : t('publishAd')}
          </button>
        </div>
      </motion.div>
      {cropper}
    </div>
  );
}

export default AdComposerModal;
