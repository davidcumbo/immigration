import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Check, CheckCircle2, ChevronDown, ChevronUp, Circle, ExternalLink, Loader2, ShoppingBag, X } from 'lucide-react';
import { safeExternalHref } from '../lib/safeUrl';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { useToast } from '../lib/ToastContext';
import { Skeleton } from './ui/Skeleton';
import { UiEmptyState, UiSegmented } from './ui/Surface';
import './ui/listRows.css';

interface ServiceRequest {
  id: string;
  userId: string;
  userName: string;
  serviceName: string;
  packageName: string;
  totalPrice: string;
  date: string;
  status: 'pending' | 'viewed';
}

// Declared as a type alias rather than an interface so it keeps an implicit index
// signature and stays assignable to Supabase's `Json` when written back to jsonb.
export type ImmigrationFeatures = {
  showTimeline: boolean;
  requiredDocumentsHelper: boolean;
  embassyLinks: { label: string; url: string }[];
};

/**
 * `interactive_menus.immigration_features` is a jsonb column, so Supabase types it as the
 * opaque `Json`. Narrow it here with defaults so callers get a fully-typed object even when
 * the stored JSON is null or partial.
 */
export function toImmigrationFeatures(value: unknown): ImmigrationFeatures {
  const v = (value ?? {}) as Partial<ImmigrationFeatures>;
  return {
    showTimeline: v.showTimeline ?? false,
    requiredDocumentsHelper: v.requiredDocumentsHelper ?? false,
    embassyLinks: Array.isArray(v.embassyLinks) ? v.embassyLinks : [],
  };
}

export interface InteractiveMenuData {
  id?: string;
  business_id: string;
  description: string;
  color: string;
  services: {
    id: string;
    name: string;
    price: number;
    currency: string;
    description: string;
    includes: string[];
    steps: string[];
    time: string;
    requirements: string[];
    // Free-text column in the DB; consumers compare against known values.
    urgencyLevel?: string;
  }[];
  packages: {
    id: string;
    name: string;
    price: number;
    currency: string;
    benefits: string[];
    // Free-text column in the DB; consumers compare against known values.
    type: string;
    description?: string;
    focus?: string;
  }[];
  checklist: string[];
  immigrationFeatures: ImmigrationFeatures;
}

interface InteractiveMenuProps {
  data: InteractiveMenuData;
  isOwner?: boolean;
  currentUserName?: string;
  onBookService: (serviceName: string) => void;
  onTalkToExpert: () => void;
  onViewReviews: () => void;
  onContactUser?: (userId: string, userName: string) => void;
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  'EUR': '€',
  'USD': '$',
  'AOA': 'Kz',
  'MZN': 'MT',
  'ZAR': 'R',
  'XOF': 'FCFA',
  'XAF': 'FCFA',
  'BRL': 'R$'
};

const MENU_TABS = ['menu', 'requests'] as const;
type MenuTab = (typeof MENU_TABS)[number];

/** A price: the symbol quiet, the figure after it, and never a line break between the two ("Kz" alone above "1 250 000"). */
function Price({ symbol, amount, quiet = false }: { symbol: string; amount: string; quiet?: boolean }) {
  return (
    <span className={cn('ui-list-value', quiet && 'ui-list-value--quiet')}>
      <span className="whitespace-nowrap">
        {quiet ? symbol : <span className="ui-list-value--quiet">{symbol}</span>} {amount}
      </span>
    </span>
  );
}

/**
 * The public service menu, drawn in the platform's surface language: a stack of sibling cards, each under
 * its own label, with the items as rows. The one thing the specialist chooses is the canvas — the colour of
 * the flyer — and it stays exactly that: cards, text and controls keep the platform's own colours, so every
 * palette colour is as legible as the next. The cards are the platform's glass (`ui-liquid`) because the profile
 * page, where this menu lives, redeclares the surface colours as a translucent tint: a plain `ui-card` over a
 * saturated canvas would leave the ink almost on the canvas itself.
 */
export function InteractiveMenu({ data, isOwner = false, currentUserName, onBookService, onViewReviews, onContactUser }: InteractiveMenuProps) {
  const [activeTab, setActiveTab] = useState<MenuTab>('menu');
  const [requests, setRequests] = useState<ServiceRequest[]>([]);
  const [expandedServiceId, setExpandedServiceId] = useState<string | null>(null);
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(null);
  const [selectedPackageId, setSelectedPackageId] = useState<string | null>(null);
  const [showSuccess, setShowSuccess] = useState(false);
  const [customPackage, setCustomPackage] = useState<Set<string>>(new Set());
  const packagesRef = useRef<HTMLDivElement>(null);
  const { t, translateValue } = useLanguage();
  const { addToast } = useToast();

  const getSymbol = (curr: string) => CURRENCY_SYMBOLS[curr] || curr;

  const selectedService = useMemo(() =>
    data.services.find(s => s.id === selectedServiceId),
    [selectedServiceId, data.services]
  );

  const selectedPackage = useMemo(() =>
    data.packages.find(p => p.id === selectedPackageId),
    [selectedPackageId, data.packages]
  );

  const handleCancelSelection = () => {
    setSelectedServiceId(null);
    setSelectedPackageId(null);
    setCustomPackage(new Set());
  };

  const totalsByCurrency = useMemo(() => {
    const totals: Record<string, number> = {};
    data.services
      .filter(s => customPackage.has(s.id))
      .forEach(s => {
        const curr = s.currency || 'USD';
        totals[curr] = (totals[curr] || 0) + s.price;
      });
    return totals;
  }, [customPackage, data.services]);

  const totalPrice = useMemo(() => {
    const isCustom = customPackage.size > 0;
    if (isCustom) {
      const entries = Object.entries(totalsByCurrency);
      if (entries.length > 0) {
        return entries[0][1] + (selectedPackage?.price || 0);
      }
      return 0;
    }
    if (!selectedService || !selectedPackage) return 0;
    return selectedService.price + selectedPackage.price;
  }, [selectedService, selectedPackage, customPackage, totalsByCurrency]);

  const handleSelectService = (id: string) => {
    setSelectedServiceId(id);
    setCustomPackage(new Set()); // Clear custom if selecting specific
    packagesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loadingRequests, setLoadingRequests] = useState(false);

  // Fetch real requests if owner
  useEffect(() => {
    if (isOwner && activeTab === 'requests') {
      fetchRequests();
    }
  }, [isOwner, activeTab]);

  const fetchRequests = async () => {
    try {
      setLoadingRequests(true);
      const { data: reqs, error } = await supabase
        .from('menu_requests')
        .select(`
          *,
          user:profiles(full_name, avatar_url)
        `)
        .eq('business_id', data.business_id)
        .order('created_at', { ascending: false });

      if (error) throw error;

      // Transform to local interface if needed, or update interface
      const transformed: ServiceRequest[] = (reqs || []).map(r => {
        const service = data.services.find(s => s.id === r.service_id);
        const pkg = data.packages.find(p => p.id === r.package_id);

        // Handling custom entries name
        const customNames = (r.custom_service_ids || [])
          .map(id => data.services.find(s => s.id === id)?.name)
          .filter(Boolean)
          .join(', ');

        return {
          id: r.id,
          userId: r.user_id,
          userName: r.user?.full_name || t('identifiedUser'),
          serviceName: r.service_id ? service?.name || t('removedService') : (customNames || t('customPackage')),
          packageName: pkg?.name || t('removedPackage'),
          totalPrice: `${getSymbol(r.currency)} ${r.total_price.toLocaleString()}`,
          date: new Date(r.created_at).toLocaleString(),
          status: r.status as 'pending' | 'viewed'
        };
      });

      setRequests(transformed);
    } catch (err) {
      console.error('Error fetching requests:', err);
    } finally {
      setLoadingRequests(false);
    }
  };

  const handleFinalRequest = async () => {
    const isCustom = customPackage.size > 0;

    if ((selectedService || isCustom) && selectedPackage) {
      try {
        setIsSubmitting(true);
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) {
          // Trigger global login modal? For now just log
          console.error("User needs to be logged in to request services");
          return;
        }

        let displayCurrency = 'USD';
        if (isCustom) {
          const entries = Object.entries(totalsByCurrency);
          if (entries.length > 0) displayCurrency = entries[0][0];
        } else if (selectedService) {
          displayCurrency = selectedService.currency;
        }

        const { error } = await supabase
          .from('menu_requests')
          .insert({
            business_id: data.business_id,
            user_id: user.id,
            service_id: isCustom ? null : selectedServiceId,
            package_id: selectedPackageId,
            custom_service_ids: isCustom ? Array.from(customPackage) : [],
            total_price: totalPrice,
            currency: displayCurrency,
            status: 'pending'
          });

        if (error) throw error;

        // Success flow
        fetchRequests(); // Refresh list if owner
        setShowSuccess(true);

        // Cleanup selections
        setSelectedServiceId(null);
        setSelectedPackageId(null);
        setCustomPackage(new Set());

        // Auto-hide success after 8 seconds
        setTimeout(() => setShowSuccess(false), 8000);
      } catch (err) {
        console.error('Error submitting request:', err);
      } finally {
        setIsSubmitting(false);
      }
    } else if ((selectedService || isCustom) && !selectedPackageId) {
        packagesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      onBookService(t('generalRequest'));
    }
  };

  const toggleCustomService = (id: string) => {
    const next = new Set(customPackage);
    if (next.has(id)) next.delete(id);
    else {
      next.add(id);
      setSelectedServiceId(null); // Clear single selection when customizing
    }
    setCustomPackage(next);
  };

  const embassyLinks = data.immigrationFeatures?.embassyLinks ?? [];
  const totalsEntries = Object.entries(totalsByCurrency);

  return (
    <div className="w-full h-full p-4 md:p-8" style={{ backgroundColor: data.color }}>
      <div className="max-w-4xl mx-auto">
        {isOwner && (
          <div className="ui-card ui-liquid ui-card--padded">
            <UiSegmented<MenuTab>
              options={MENU_TABS}
              value={activeTab}
              onChange={setActiveTab}
              label={t('menu')}
              className="ui-segmented--fill"
              renderLabel={(tab) => (tab === 'menu' ? t('menu') : `${t('requests')}${requests.length > 0 ? ` · ${requests.length}` : ''}`)}
            />
          </div>
        )}

        <AnimatePresence mode="wait">
          {activeTab === 'menu' || !isOwner ? (
            <motion.div
              key="menu"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
            >
              {/* Success Notification */}
              {showSuccess && (
                <motion.section
                  role="status"
                  initial={{ opacity: 0, y: -12 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="ui-card ui-liquid ui-card--padded flex items-start gap-3"
                >
                  <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-foreground" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="ui-row-title">{t('serviceRequestSuccess')}</p>
                    <p className="ui-row-desc">{t('serviceRequestSuccessDesc')}</p>
                  </div>
                  <button type="button" className="ui-control" aria-label={t('close')} onClick={() => setShowSuccess(false)}>
                    <X size={18} aria-hidden="true" />
                  </button>
                </motion.section>
              )}

              {/* Header Card */}
              <section className="ui-card ui-liquid ui-card--padded text-center">
                <h2 className="ui-section-label">{t('ourServiceMenu')}</h2>
                <p className="ui-row-title mx-auto max-w-2xl pt-2">{data.description}</p>
              </section>

              {/* Services Section */}
              {data.services.length > 0 && (
                <>
                  <h2 className="ui-section-label">{t('availablePhysicalServices')}</h2>
                  <div className="ui-card ui-liquid">
                    {data.services.map((service) => {
                      const selected = selectedServiceId === service.id;
                      const expanded = expandedServiceId === service.id;
                      return (
                        <article key={service.id} className="ui-row ui-row--actions">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="ui-row-title">{translateValue(service.name) || t('customService')}</p>
                              {selected && (
                                <span className="ui-list-badge mt-1 inline-flex items-center gap-1">
                                  <Check size={14} aria-hidden="true" />{t('selected')}
                                </span>
                              )}
                            </div>
                            <Price symbol={getSymbol(service.currency)} amount={service.price.toLocaleString()} />
                          </div>

                          <p className="ui-list-desc">{translateValue(service.description)}</p>

                          <div className="flex flex-col gap-2 sm:flex-row">
                            <button
                              type="button"
                              aria-expanded={expanded}
                              onClick={() => setExpandedServiceId(expanded ? null : service.id)}
                              className="ui-pill ui-pill--keep-label"
                            >
                              {expanded ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
                              {expanded ? t('closeDetails') : t('viewDetailsBtn')}
                            </button>
                            <button
                              type="button"
                              aria-pressed={selected}
                              onClick={() => handleSelectService(service.id)}
                              className="ui-pill ui-pill--primary ui-pill--keep-label"
                            >
                              {selected && <Check size={16} aria-hidden="true" />}
                              {selected ? t('serviceSelected') : t('nextChoosePlan')}
                            </button>
                          </div>

                          <AnimatePresence initial={false}>
                            {expanded && (
                              <motion.div
                                initial={{ height: 0, opacity: 0 }}
                                animate={{ height: 'auto', opacity: 1 }}
                                exit={{ height: 0, opacity: 0 }}
                                className="overflow-hidden"
                              >
                                <div className="flex flex-col gap-4 border-t border-border pt-3">
                                  <div>
                                    <p className="ui-field-label ui-field-label--inline">{t('estimatedDeadline')}</p>
                                    <p className="ui-row-title">{translateValue(service.time) || t('toDefine')}</p>
                                  </div>
                                  {service.steps.length > 0 && (
                                    <div>
                                      <p className="ui-field-label ui-field-label--inline">{t('steps')}</p>
                                      <ol className="ui-row-title list-decimal pl-5">
                                        {service.steps.map((step, i) => <li key={i}>{translateValue(step)}</li>)}
                                      </ol>
                                    </div>
                                  )}
                                  {service.requirements.length > 0 && (
                                    <div>
                                      <p className="ui-field-label ui-field-label--inline">{t('clientRequirements')}</p>
                                      <ul className="ui-row-title list-disc pl-5">
                                        {service.requirements.map((req, i) => <li key={i}>{translateValue(req)}</li>)}
                                      </ul>
                                    </div>
                                  )}
                                  {service.includes && service.includes.length > 0 && (
                                    <div>
                                      <p className="ui-field-label ui-field-label--inline">{t('serviceIncludes')}</p>
                                      <ul className="ui-row-title list-disc pl-5">
                                        {service.includes.map((item, i) => <li key={i}>{translateValue(item)}</li>)}
                                      </ul>
                                    </div>
                                  )}
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </article>
                      );
                    })}
                  </div>
                </>
              )}

              {/* Packages Section */}
              {data.packages.length > 0 && (
                <div className="scroll-mt-24" ref={packagesRef}>
                  <h2 className="ui-section-label">{t('consultingPackages')}</h2>
                  <div className="ui-card ui-liquid">
                    {data.packages.map((pkg) => {
                      const selected = selectedPackageId === pkg.id;
                      return (
                        <article key={pkg.id} className="ui-row ui-row--actions cursor-pointer" onClick={() => setSelectedPackageId(pkg.id)}>
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="ui-row-title">{translateValue(pkg.name)}</p>
                              {pkg.type === 'standard' && (
                                <span className="ui-list-badge mt-1 inline-block">{t('mostPopular')}</span>
                              )}
                              {pkg.description && <p className="ui-list-desc">"{translateValue(pkg.description)}"</p>}
                              {pkg.focus && <p className="ui-list-desc">{t('focus')}: {translateValue(pkg.focus)}</p>}
                            </div>
                            <Price symbol={getSymbol(pkg.currency)} amount={pkg.price.toLocaleString()} />
                          </div>
                          <ul className="grid grid-cols-1 gap-x-6 gap-y-2 md:grid-cols-2">
                            {pkg.benefits.map((benefit, i) => (
                              <li key={i} className="flex items-start gap-2">
                                <Check size={16} className="mt-0.5 shrink-0 text-foreground" aria-hidden="true" />
                                <span className="ui-row-title">{translateValue(benefit)}</span>
                              </li>
                            ))}
                          </ul>
                          <button
                            type="button"
                            aria-pressed={selected}
                            className={cn('ui-pill ui-pill--keep-label', selected && 'ui-pill--primary')}
                          >
                            {selected && <Check size={16} aria-hidden="true" />}
                            {selected ? t('selected') : t('chooseThisPlan')}
                          </button>
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Dynamic Selection Preview */}
              <AnimatePresence>
                {((selectedServiceId && selectedService) || (customPackage.size > 0)) && selectedPackageId && selectedPackage && (
                  <motion.section
                    initial={{ opacity: 0, y: 30 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 30 }}
                    className="ui-card ui-liquid ui-card--padded sticky bottom-4 z-50"
                  >
                    <h2 className="ui-section-label">{t('selectionDossierConfirmed')}</h2>
                    <div className="grid grid-cols-1 gap-3 pt-3 sm:grid-cols-2">
                      <div>
                        <p className="ui-field-label ui-field-label--inline">
                          {customPackage.size > 0 ? `${customPackage.size} ${t('servicesSelected')}` : t('baseService')}
                        </p>
                        <p className="ui-row-title">
                          {customPackage.size > 0
                            ? Array.from(customPackage).map(id => translateValue(data.services.find(s => s.id === id)?.name || '')).join(', ')
                            : translateValue(selectedService?.name || '')}
                        </p>
                      </div>
                      {selectedPackage.focus && (
                        <div>
                          <p className="ui-field-label ui-field-label--inline">{t('strategicProposal')}</p>
                          <p className="ui-row-title">{translateValue(selectedPackage.focus)}</p>
                        </div>
                      )}
                      <div>
                        <p className="ui-field-label ui-field-label--inline">{t('identifiedApplicant')}</p>
                        <p className="ui-row-title">{currentUserName || t('unidentifiedAccount')}</p>
                      </div>
                      <div>
                        <p className="ui-field-label ui-field-label--inline">{t('plan')}</p>
                        <p className="ui-row-title">{translateValue(selectedPackage.name)}</p>
                      </div>
                      <div>
                        <p className="ui-field-label ui-field-label--inline">{t('finalInvestment')}</p>
                        <p className="ui-row-title">
                          <span className="text-muted-foreground">
                            {getSymbol(customPackage.size > 0 ? Object.keys(totalsByCurrency)[0] : selectedService?.currency || 'USD')}
                          </span> {totalPrice.toLocaleString()}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-col-reverse gap-2 pt-4 sm:flex-row sm:justify-end">
                      <button type="button" onClick={handleCancelSelection} className="ui-pill ui-pill--keep-label">
                        {t('cancelOrder')}
                      </button>
                      <button type="button" onClick={handleFinalRequest} className="ui-pill ui-pill--primary ui-pill--keep-label">
                        {t('confirmAndSendOrder')}
                      </button>
                    </div>
                  </motion.section>
                )}
              </AnimatePresence>

              {/* Checklist Section */}
              {data.checklist.length > 0 && (
                <>
                  <h2 className="ui-section-label">{t('includedInAllServices')}</h2>
                  <ul className="ui-card ui-liquid">
                    {data.checklist.map((item, i) => (
                      <li key={i} className="ui-row">
                        <span className="flex min-w-0 items-center gap-3">
                          <Check size={16} className="shrink-0 text-foreground" aria-hidden="true" />
                          <span className="ui-row-title">{translateValue(item)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}

              {/* Custom Configuration Section */}
              {data.services.length > 0 && (
                <>
                  <h2 className="ui-section-label">{t('buildYourPackage')}</h2>
                  <div className="ui-card ui-liquid" role="group" aria-label={t('buildYourPackage')}>
                    <p className="ui-list-row ui-list-desc">{t('selectServicesDesc')}</p>
                    {data.services.map((service) => {
                      const picked = customPackage.has(service.id);
                      return (
                        <button
                          key={service.id}
                          type="button"
                          role="checkbox"
                          aria-checked={picked}
                          onClick={() => toggleCustomService(service.id)}
                          className="ui-list-row"
                        >
                          {picked ? <CheckCircle2 className="ui-list-icon ui-list-icon--accent" aria-hidden /> : <Circle className="ui-list-icon" aria-hidden />}
                          <span className="ui-list-main ui-list-title">{translateValue(service.name)}</span>
                          <Price quiet symbol={getSymbol(service.currency)} amount={service.price.toLocaleString()} />
                        </button>
                      );
                    })}
                  </div>

                  <h2 className="ui-section-label">{t('estimatedTotalByCurrency')}</h2>
                  <div className="ui-card ui-liquid">
                    {totalsEntries.length > 0 ? (
                      totalsEntries.map(([currency, total]) => (
                        <div key={currency} className="ui-row">
                          <p className="ui-row-title">{getSymbol(currency)} {currency}</p>
                          <span className="ui-list-value">{total.toLocaleString()}</span>
                        </div>
                      ))
                    ) : (
                      <div className="ui-row">
                        <p className="ui-row-desc">{t('selectServicesEstimate')}</p>
                      </div>
                    )}
                    {customPackage.size > 0 && (
                      <div className="ui-row ui-row--actions">
                        <button
                          type="button"
                          onClick={() => packagesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                          className="ui-pill ui-pill--primary ui-pill--keep-label"
                        >
                          {t('chooseFinalPackage')}
                          <ChevronDown size={16} aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* Footer Actions */}
              <section className="ui-card ui-liquid ui-card--padded flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={handleFinalRequest}
                  disabled={isSubmitting}
                  className="ui-pill ui-pill--primary ui-pill--keep-label disabled:opacity-50 sm:flex-1"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                      {t('processing')}
                    </>
                  ) : (
                    selectedService && selectedPackage ? t('finishChoice') : t('requestService')
                  )}
                </button>
                <button type="button" onClick={onViewReviews} className="ui-pill ui-pill--keep-label sm:flex-1">
                  {t('viewReviews')}
                </button>
              </section>

              {/* Embassy Links Section */}
              {embassyLinks.length > 0 && (
                <>
                  <h2 className="ui-section-label">{t('officialPortalsEmbassies')}</h2>
                  <nav className="ui-card ui-liquid" aria-label={t('officialPortalsEmbassies')}>
                    <p className="ui-list-row ui-list-desc">{t('usefulResourcesDesc')}</p>
                    {embassyLinks.map((link, i) => (
                      <a
                        key={i}
                        href={safeExternalHref(link.url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ui-list-row"
                      >
                        <span className="ui-list-main">
                          <span className="ui-list-title">{translateValue(link.label)}</span>
                          <span className="ui-list-desc truncate">{link.url.replace(/^https?:\/\//, '').split('/')[0]}</span>
                        </span>
                        <ExternalLink className="ui-list-chevron" aria-hidden="true" />
                      </a>
                    ))}
                  </nav>
                </>
              )}
            </motion.div>
          ) : (
            <motion.div
              key="requests"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
            >
              <h2 className="ui-section-label">{t('manageRequests')}</h2>

              {loadingRequests ? (
                <div className="ui-card ui-liquid" role="status" aria-busy="true">
                  <span className="sr-only">{t('loadingRequests')}</span>
                  <div className="ui-row"><p className="ui-row-desc">{t('accompanyRequestsDesc')}</p></div>
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="ui-row ui-row--actions" aria-hidden="true">
                      <div className="flex items-start gap-3">
                        <Skeleton className="size-11 shrink-0 rounded-full" />
                        <div className="flex min-w-0 flex-1 flex-col gap-2">
                          <Skeleton className="h-4 w-1/2" />
                          <Skeleton className="h-3 w-2/3" />
                        </div>
                        <Skeleton className="h-4 w-16" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : requests.length > 0 ? (
                <ul className="ui-card ui-liquid">
                  <li className="ui-row"><p className="ui-row-desc">{t('accompanyRequestsDesc')}</p></li>
                  {requests.map((req) => (
                    <li key={req.id} className="ui-row ui-row--actions">
                      <div className="flex items-start gap-3">
                        <span className="ui-row-thumb ui-row-thumb--round shrink-0" aria-hidden="true">
                          {req.userName.charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="ui-row-title">{req.userName}</p>
                          <p className="ui-row-desc">{req.date}</p>
                          <p className="ui-row-desc">{req.serviceName} · {req.packageName}</p>
                        </div>
                        <span className="ui-list-value">{req.totalPrice}</span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onContactUser) {
                            onContactUser(req.userId, req.userName);
                          } else {
                            addToast(`${t('startingContactWith')} ${req.userName}...`, 'info');
                          }
                        }}
                        className="ui-pill ui-pill--keep-label self-start"
                      >
                        {t('contactClient')}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <UiEmptyState
                  className="ui-liquid"
                  icon={<ShoppingBag size={26} />}
                  title={t('noRequestsReceived')}
                  action={(
                    <button type="button" onClick={() => setActiveTab('menu')} className="ui-pill ui-pill--keep-label">
                      {t('backToMainMenu')}
                    </button>
                  )}
                />
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
