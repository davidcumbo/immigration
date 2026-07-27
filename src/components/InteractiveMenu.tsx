import React, { useState, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Check, 
  ChevronDown, 
  ChevronUp, 
  MessageSquare, 
  Star, 
  Clock, 
  ClipboardList, 
  Zap, 
  ShieldCheck,
  CheckCircle2,
  FileText,
  ArrowRight,
  ShoppingBag,
  Users,
  LayoutGrid,
  Send,
  User,
  X,
  Landmark,
  ExternalLink,
  Loader2
} from 'lucide-react';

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

// ... (InteractiveMenuData stays the same)
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { useToast } from '../lib/ToastContext';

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

export function InteractiveMenu({ data, isOwner = false, currentUserName, onBookService, onTalkToExpert, onViewReviews, onContactUser }: InteractiveMenuProps) {
  const [activeTab, setActiveTab] = useState<'menu' | 'requests'>('menu');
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
  React.useEffect(() => {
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

  return (
    <div 
      className="w-full h-full p-4 md:p-8 font-sans transition-colors duration-500"
      style={{ backgroundColor: data.color }}
    >
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Superior Tabs */}
        {isOwner && (
          <div className="flex bg-black/10 backdrop-blur-md p-1 rounded-xl w-full max-w-sm mx-auto mb-8 border border-white/10 overflow-hidden">
            <button
              onClick={() => setActiveTab('menu')}
              className={cn(
                "flex-1 flex items-center justify-center gap-2 py-2.5 text-sm font-semibold transition-all rounded-lg",
                activeTab === 'menu' ? "bg-white text-black shadow-lg" : "text-foreground/60 hover:text-foreground"
              )}
            >
              <LayoutGrid size={14} />
              {t('menu')}
            </button>
            <button
              onClick={() => setActiveTab('requests')}
              className={cn(
                "flex-1 flex items-center justify-center gap-2 py-2.5 text-sm font-semibold transition-all rounded-lg relative",
                activeTab === 'requests' ? "bg-white text-black shadow-lg" : "text-foreground/60 hover:text-foreground"
              )}
            >
              <Users size={14} />
              {t('requests')}
              {requests.length > 0 && (
                <span className="absolute -top-1 -right-1 bg-blue-500 text-black w-4 h-4 rounded-full flex items-center justify-center text-xs">
                  {requests.length}
                </span>
              )}
            </button>
          </div>
        )}

        <AnimatePresence mode="wait">
          {activeTab === 'menu' || !isOwner ? (
            <motion.div
              key="menu"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              className="space-y-6"
            >
              {/* Success Notification */}
              {showSuccess && (
                <motion.div 
                   initial={{ opacity: 0, height: 0, y: -20 }}
                   animate={{ opacity: 1, height: 'auto', y: 0 }}
                   className="bg-blue-500 text-black p-6 rounded-xl shadow-2xl overflow-hidden border border-blue-400"
                >
                  <div className="flex items-start gap-4">
                    <div className="bg-white/20 p-2 rounded-full ring-4 ring-white/10">
                      <Send size={20} />
                    </div>
                    <div className="flex-1">
                      <h4 className="font-semibold text-xs mb-1">{t('serviceRequestSuccess')}</h4>
                      <p className="text-sm font-medium opacity-90 leading-relaxed">
                        {t('serviceRequestSuccessDesc')}
                      </p>
                    </div>
                    <button onClick={() => setShowSuccess(false)} className="text-foreground hover:opacity-50">
                      <LayoutGrid size={20} className="rotate-45" />
                    </button>
                  </div>
                </motion.div>
              )}

              {/* Header Card */}
              <div className="bg-surface border border-white/5 rounded-lg p-8 shadow-sm text-center">
                <h1 className="text-3xl font-extrabold text-foreground tracking-tight mb-4">
                  {t('ourServiceMenu')}
                </h1>
                <p className="text-slate-400 max-w-2xl mx-auto text-lg leading-relaxed font-medium">
                  {data.description}
                </p>
              </div>

              {/* Services Section */}
              <div className="space-y-4">
                <div className="flex items-center gap-2 px-1">
                  <h2 className="text-sm font-bold text-white bg-black/20 px-3 py-1 rounded-full">
                    {t('availablePhysicalServices')}
                  </h2>
                </div>
                
                {data.services.map((service) => (
                  <div 
                    key={service.id} 
                    className={cn(
                      "bg-surface border-2 rounded-lg overflow-hidden shadow-sm transition-all relative",
                      selectedServiceId === service.id ? "ring-2 ring-milk border-milk scale-[1.01]" : "border-white/5 hover:border-white/10"
                    )}
                    style={selectedServiceId === service.id ? { borderColor: '#d1d5db' } : {}}
                  >
                    <div className="p-6">
                      {/* Top Row: Name and Price in parallel */}
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
                        <div className="flex items-center gap-3">
                          <h3 className="text-2xl font-semibold text-foreground tracking-tighter leading-none">{translateValue(service.name) || t('customService')}</h3>
                          {selectedServiceId === service.id && (
                            <span className="bg-milk text-slate-900 text-xs font-semibold px-2 py-0.5 rounded flex items-center gap-1">
                              <Check size={10} /> {t('selected')}
                            </span>
                          )}
                        </div>
                        <div className="text-2xl font-semibold text-foreground">
                          <span className="text-sm font-bold text-slate-500 mr-1">{getSymbol(service.currency)}</span>
                          {service.price.toLocaleString()}
                        </div>
                      </div>

                      <p className="text-slate-400 text-sm leading-relaxed mb-6">{translateValue(service.description)}</p>
                      
                      {/* Bottom Row: Action Buttons in parallel */}
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                        <button 
                          onClick={() => setExpandedServiceId(expandedServiceId === service.id ? null : service.id)}
                          style={expandedServiceId === service.id ? { backgroundColor: '#1a1a1b', color: '#FFFFFF', borderColor: '#d1d5db' } : { color: data.color, borderColor: data.color }}
                          className={cn(
                            "flex-1 sm:flex-none font-semibold text-sm sm:text-xs tracking-[0.15em] flex items-center justify-center gap-2 px-4 sm:px-8 py-3.5 rounded-xl border-2 transition-all duration-300 shadow-sm",
                            expandedServiceId === service.id 
                              ? "shadow-lg scale-[0.98]" 
                              : "bg-surface hover:shadow-md hover:scale-[1.02] active:scale-95"
                          )}
                        >
                          {expandedServiceId === service.id ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                          {expandedServiceId === service.id ? t('closeDetails') : t('viewDetailsBtn')}
                        </button>

                        <button 
                          onClick={() => handleSelectService(service.id)}
                          style={selectedServiceId === service.id ? { backgroundColor: '#000000' } : { backgroundColor: data.color }}
                          className="flex-1 sm:flex-grow px-4 sm:px-8 py-3 text-foreground font-bold text-sm sm:text-xs rounded-md hover:brightness-110 transition-all shadow-md active:scale-95 flex items-center justify-center gap-2"
                        >
                          {selectedServiceId === service.id ? t('serviceSelected') : t('nextChoosePlan')}
                          <ArrowRight size={16} />
                        </button>
                      </div>
                    </div>

                    <AnimatePresence>
                      {expandedServiceId === service.id && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="border-t border-white/5 bg-white/5"
                        >
                          <div className="p-8">
                            <div className="space-y-8">
                              <div>
                                <h4 className="text-sm font-semibold text-slate-400 mb-4 flex items-center gap-2">
                                  <Clock size={14} className="text-blue-400" /> {t('timeAndSteps')}
                                </h4>
                                <div className="bg-black/20 p-4 rounded-lg border border-white/5">
                                  <p className="text-sm font-semibold text-slate-500 mb-2">{t('estimatedDeadline')}</p>
                                  <p className="text-sm font-semibold text-foreground mb-4">{translateValue(service.time) || t('toDefine')}</p>
                                  <div className="space-y-2">
                                    {service.steps.map((step, i) => (
                                      <div key={i} className="flex items-center gap-3 text-xs font-bold text-foreground/90">
                                        <span className="shrink-0 w-6 h-6 flex items-center justify-center rounded-full bg-white/5 font-semibold border border-white/5 text-sm">{i + 1}</span>
                                        {translateValue(step)}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </div>

                              <div>
                                <h4 className="text-sm font-semibold text-slate-400 mb-4 flex items-center gap-2">
                                  <FileText size={14} className="text-orange-400" /> {t('clientRequirements')}
                                </h4>
                                <div className="flex flex-wrap gap-2">
                                  {service.requirements.map((req, i) => (
                                    <span key={i} className="px-3 py-1.5 bg-white/5 border border-white/5 rounded-md text-sm font-semibold text-foreground/90">
                                      {translateValue(req)}
                                    </span>
                                  ))}
                                </div>
                              </div>

                              {service.includes && service.includes.length > 0 && (
                                <div>
                                  <h4 className="text-sm font-semibold text-slate-400 mb-4 flex items-center gap-2">
                                    <CheckCircle2 size={14} className="text-blue-400" /> {t('serviceIncludes')}
                                  </h4>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    {service.includes.map((item, i) => (
                                      <div key={i} className="flex items-center gap-3 p-3 bg-white/5 border border-white/5 rounded-lg shadow-sm">
                                        <div className="w-1.5 h-1.5 rounded-full bg-blue-400 shrink-0" />
                                        <span className="text-xs font-bold text-foreground/90">{translateValue(item)}</span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                ))}
              </div>

              {/* Packages Section */}
              <div className="space-y-4 scroll-mt-24" ref={packagesRef}>
                <div className="flex items-center gap-2 px-1">
                  <h2 className="text-sm font-bold text-white bg-black/20 px-3 py-1 rounded-full">
                    {t('consultingPackages')}
                  </h2>
                </div>
                <div className="grid grid-cols-1 gap-6">
                  {data.packages.map((pkg) => (
                    <div 
                      key={pkg.id}
                      onClick={() => setSelectedPackageId(pkg.id)}
                      className={cn(
                        "bg-surface border-2 rounded-lg p-6 cursor-pointer transition-all hover:shadow-md relative",
                        selectedPackageId === pkg.id ? "" : "border-white/5"
                      )}
                      style={selectedPackageId === pkg.id ? { borderColor: data.color } : {}}
                    >
                      {pkg.type === 'standard' && (
                        <div 
                          style={{ backgroundColor: data.color }}
                          className="absolute -top-3 left-1/2 -translate-x-1/2 px-4 py-1 text-foreground text-sm font-bold rounded-full"
                        >
                          {t('mostPopular')}
                        </div>
                      )}
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 -mx-6 -mt-6 p-6 bg-background text-foreground rounded-t-lg mb-6">
                        <div className="flex-1 text-left">
                          <h3 className="text-xl font-bold text-foreground mb-1">{translateValue(pkg.name)}</h3>
                          {pkg.description && (
                            <p className="text-xs text-gray-400 font-bold tracking-tight">"{translateValue(pkg.description)}"</p>
                          )}
                          {pkg.focus && (
                            <div className="flex items-center gap-1 mt-1">
                              <span className="text-xs font-semibold text-gray-500">{t('focus')}:</span>
                              <span className="text-xs font-semibold" style={{ color: data.color }}>{translateValue(pkg.focus)}</span>
                            </div>
                          )}
                        </div>
                        <div className="text-3xl font-semibold text-foreground flex items-baseline gap-1">
                          <span className="text-sm font-bold text-gray-500">{getSymbol(pkg.currency)}</span>
                          {pkg.price.toLocaleString()}
                        </div>
                      </div>
                      <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3 mb-6">
                        {pkg.benefits.map((benefit, i) => (
                          <li key={i} className="flex items-start gap-3 text-xs text-foreground/90 font-medium">
                            <CheckCircle2 size={14} style={{ color: data.color }} className="shrink-0" />
                            {translateValue(benefit)}
                          </li>
                        ))}
                      </ul>
                      <button 
                        style={selectedPackageId === pkg.id ? { backgroundColor: '#000000' } : { backgroundColor: data.color }}
                        className={cn(
                          "w-full py-4 rounded-xl font-semibold text-xs tracking-[0.2em] transition-all duration-300 flex items-center justify-center gap-2 shadow-lg",
                          selectedPackageId === pkg.id 
                            ? "text-foreground ring-2 ring-offset-2 ring-black scale-[0.98] opacity-90" 
                            : "text-foreground hover:scale-[1.02] hover:shadow-xl active:scale-95"
                        )}
                      >
                        {selectedPackageId === pkg.id ? (
                          <>
                            <CheckCircle2 size={16} />
                            {t('selected')}
                          </>
                        ) : (
                          <>
                            <Zap size={16} />
                            {t('chooseThisPlan')}
                          </>
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Dynamic Selection Preview */}
              <AnimatePresence>
                {((selectedServiceId && selectedService) || (customPackage.size > 0)) && selectedPackageId && selectedPackage && (
                  <motion.div 
                    initial={{ opacity: 0, y: 30 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 30 }}
                    className="bg-background border border-white/10 rounded-xl p-6 shadow-2xl sticky bottom-4 z-50 text-foreground"
                  >
                    <div className="flex flex-col gap-6">
                      {/* Header & Details */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 border-b border-white/5 pb-6">
                        {/* Left side: Services */}
                        <div className="space-y-4 text-center md:text-left">
                          <div className="flex items-center justify-center md:justify-start gap-2 text-xs font-semibold text-blue-500 tracking-[0.2em] mb-1">
                            <ShoppingBag size={10} /> 
                            {t('selectionDossierConfirmed')}
                          </div>
                          <div className="flex flex-col gap-1">
                            <span className="text-sm font-bold text-gray-500">
                              {customPackage.size > 0 ? `${customPackage.size} ${t('servicesSelected')}` : t('baseService')}
                            </span>
                            <h3 className="text-sm md:text-base font-semibold tracking-tight leading-tight">
                              {customPackage.size > 0 
                                ? Array.from(customPackage).map(id => translateValue(data.services.find(s => s.id === id)?.name || '')).join(', ')
                                : translateValue(selectedService?.name || '')}
                            </h3>
                          </div>
                          {selectedPackage.focus && (
                            <div className="flex flex-col gap-1">
                              <span className="text-xs font-bold text-gray-500">{t('strategicProposal')}</span>
                              <span className="text-sm text-gray-400 font-bold">{translateValue(selectedPackage.focus)}</span>
                            </div>
                          )}
                        </div>

                        {/* Right side: User & Financial (Parallel) */}
                        <div className="flex flex-col gap-6">
                          {/* Solicitante Above */}
                          <div className="flex flex-col gap-2">
                            <span className="text-sm font-bold text-gray-500 flex items-center justify-center md:justify-start gap-2">
                              <User size={12} className="text-blue-500" />
                              {t('identifiedApplicant')}
                            </span>
                            <div className="px-4 py-3 bg-white/5 border border-white/10 rounded-lg text-center md:text-left">
                              <span className="text-xs md:text-sm font-semibold text-foreground tracking-wide">{currentUserName || t('unidentifiedAccount')}</span>
                            </div>
                          </div>

                          {/* Parallel: Plano and Investimento */}
                          <div className="grid grid-cols-2 gap-4 pt-4 border-t border-white/10">
                            <div className="flex flex-col gap-1 leading-tight">
                              <span className="text-xs font-bold text-gray-500">{t('plan')}</span>
                              <span className="text-sm font-semibold text-foreground tracking-tighter">
                                {translateValue(selectedPackage.name)}
                              </span>
                            </div>
                            <div className="flex flex-col gap-0.5 text-right leading-tight">
                              <p className="text-xs font-semibold text-gray-500">{t('finalInvestment')}</p>
                              <div className="text-xl md:text-2xl font-semibold flex items-baseline justify-end gap-1">
                                <span className="text-sm font-bold opacity-30">
                                  {getSymbol(customPackage.size > 0 ? Object.keys(totalsByCurrency)[0] : selectedService?.currency || 'USD')}
                                </span>
                                {totalPrice.toLocaleString()}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex flex-col md:flex-row gap-3">
                        <button 
                          onClick={handleCancelSelection}
                          className="flex-1 py-4 bg-white/5 text-foreground/50 border border-white/10 font-semibold text-xs rounded-lg hover:bg-foreground/10 hover:text-foreground transition-all flex items-center justify-center gap-3"
                        >
                          {t('cancelOrder')}
                          <X size={18} />
                        </button>
                        <button 
                          onClick={handleFinalRequest}
                          className="flex-[2] py-4 bg-white text-black font-semibold text-xs rounded-lg hover:bg-blue-500 hover:text-foreground transition-all shadow-lg active:scale-[0.98] flex items-center justify-center gap-3 group"
                        >
                          {t('confirmAndSendOrder')}
                          <Send size={18} className="text-blue-500 group-hover:text-foreground transition-colors" />
                        </button>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Checklist Section */}
              <div className="bg-surface border border-white/5 rounded-lg p-8 shadow-sm">
                <h2 className="text-sm font-semibold text-slate-500 mb-6 flex items-center gap-2">
                  <CheckCircle2 size={16} style={{ color: data.color }} /> {t('includedInAllServices')}
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {data.checklist.map((item, i) => (
                    <div 
                      key={i} 
                      style={{ borderColor: `${data.color}20` }}
                      className="flex items-center gap-4 p-4 bg-white/5 border rounded-lg"
                    >
                      <div 
                        style={{ backgroundColor: data.color }}
                        className="p-1.5 rounded-full opacity-80"
                      >
                        <Check size={16} className="text-foreground" />
                      </div>
                      <span className="text-sm font-bold text-foreground/80">{translateValue(item)}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Custom Configuration Section */}
              <div className="bg-surface border border-white/5 rounded-lg p-8 shadow-sm">
                <div className="flex items-center justify-between mb-8">
                  <div>
                    <h2 className="text-2xl font-semibold text-foreground">{t('buildYourPackage')}</h2>
                    <p className="text-slate-400 text-sm">{t('selectServicesDesc')}</p>
                  </div>
                  <Zap size={32} className="text-foreground/10" />
                </div>

                <div className="space-y-2">
                  {data.services.map((service) => (
                    <div 
                      key={service.id}
                      onClick={() => toggleCustomService(service.id)}
                      className={cn(
                        "p-4 rounded-lg border transition-all cursor-pointer flex items-center justify-between group",
                        "border-transparent"
                      )}
                      style={customPackage.has(service.id) ? { backgroundColor: '#1a1a1b', borderColor: '#d1d5db' } : { backgroundColor: data.color }}
                    >
                      <div className="flex items-center gap-4">
                        <div className={cn(
                          "w-6 h-6 rounded-md flex items-center justify-center border transition-all",
                          "bg-white border-white"
                        )}
                        style={{ color: customPackage.has(service.id) ? '#1a1a1b' : data.color }}
                        >
                          <Check size={14} className={cn(!customPackage.has(service.id) && "opacity-0")} />
                        </div>
                        <span className={cn(
                          "font-bold text-sm text-foreground"
                        )}>
                          {translateValue(service.name)}
                        </span>
                      </div>
                      <div className="flex items-center gap-4">
                        <span className={cn(
                          "font-semibold text-sm text-foreground"
                        )}>
                          <span className="text-sm opacity-70 mr-1">{getSymbol(service.currency)}</span>
                          {service.price.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-8 pt-8 border-t border-white/5 flex flex-col md:flex-row items-center justify-between gap-6">
                  <div className="flex-1 w-full">
                    <p className="text-xs font-semibold text-slate-500 mb-4">{t('estimatedTotalByCurrency')}</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {Object.keys(totalsByCurrency).length > 0 ? (
                        Object.entries(totalsByCurrency).map(([currency, total]) => (
                          <div 
                            key={currency} 
                            style={{ borderColor: data.color, backgroundColor: 'rgba(255,255,255,0.02)' }}
                            className="p-4 rounded-lg border"
                          >
                            <div className="text-sm font-bold text-slate-500 mb-1">{getSymbol(currency)} {currency}</div>
                            <div className="text-2xl font-semibold text-foreground">{total.toLocaleString()}</div>
                          </div>
                        ))
                      ) : (
                        <div className="col-span-full py-4 text-slate-500 text-xs">
                          {t('selectServicesEstimate')}
                        </div>
                      )}
                    </div>
                  </div>

                  {customPackage.size > 0 && (
                    <button 
                      onClick={() => packagesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                      className="w-full md:w-auto px-8 py-4 bg-gray-900 text-white font-semibold text-xs rounded-lg hover:bg-black transition-all shadow-xl flex items-center justify-center gap-3 animate-bounce"
                    >
                      {t('chooseFinalPackage')}
                      <ChevronDown size={18} />
                    </button>
                  )}
                </div>
              </div>

              {/* Footer Actions */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <button 
                  onClick={handleFinalRequest}
                  disabled={isSubmitting}
                  className="flex-1 py-4 bg-gray-900 text-white font-semibold text-sm rounded-lg hover:bg-black transition-all shadow-lg active:scale-95 flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 size={18} className="animate-spin" />
                      {t('processing')}
                    </>
                  ) : (
                    selectedService && selectedPackage ? t('finishChoice') : t('requestService')
                  )}
                </button>
                <button 
                  onClick={onViewReviews}
                  style={{ color: data.color, borderColor: data.color }}
                  className="flex-1 py-4 bg-white/5 border text-foreground font-semibold text-sm rounded-lg hover:bg-foreground/10 transition-all flex items-center justify-center gap-2"
                >
                  {t('viewReviews')}
                </button>
              </div>

              {/* Embassy Links Section */}
              {data.immigrationFeatures?.embassyLinks && data.immigrationFeatures.embassyLinks.length > 0 && (
                <div className="bg-white/50 backdrop-blur-sm border border-gray-200 rounded-lg p-8 shadow-sm mt-8">
                  <div className="flex items-center gap-3 mb-6">
                    <div className="p-2 bg-black/5 rounded-lg">
                      <Landmark size={20} className="text-gray-700" />
                    </div>
                    <div>
                      <h2 className="text-lg font-semibold text-gray-900 leading-tight">{t('officialPortalsEmbassies')}</h2>
                      <p className="text-sm font-bold text-gray-400">{t('usefulResourcesDesc')}</p>
                    </div>
                  </div>
                  
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {data.immigrationFeatures.embassyLinks.map((link, i) => (
                      <a 
                        key={i}
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between p-4 bg-white border border-gray-200 rounded-xl hover:border-black hover:shadow-md transition-all group"
                      >
                        <div className="flex flex-col gap-0.5 max-w-[80%]">
                          <span className="text-xs font-semibold text-gray-900 group-hover:text-foreground truncate">{translateValue(link.label)}</span>
                          <span className="text-xs font-bold text-gray-400 truncate">
                            {link.url.replace(/^https?:\/\//, '').split('/')[0]}
                          </span>
                        </div>
                        <ExternalLink size={14} className="text-gray-300 group-hover:text-foreground transition-colors shrink-0" />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </motion.div>
          ) : (
            <motion.div
              key="requests"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              className="space-y-6"
            >
              <div className="bg-background border border-white/10 rounded-2xl p-8 shadow-sm">
                <div className="flex items-center justify-between mb-8 pb-6 border-b border-white/5">
                  <div>
                    <h2 className="text-2xl font-semibold text-foreground">{t('manageRequests')}</h2>
                    <p className="text-gray-500 text-sm">{t('accompanyRequestsDesc')}</p>
                  </div>
                  <div className="bg-blue-500/10 p-3 rounded-xl border border-blue-500/20">
                    <ClipboardList className="text-blue-500" size={24} />
                  </div>
                </div>

                <div className="space-y-4">
                  {loadingRequests ? (
                    <div className="py-20 flex flex-col items-center justify-center gap-4 text-gray-500">
                      <Loader2 size={40} className="animate-spin text-blue-500" />
                      <p className="text-sm font-bold animate-pulse">{t('loadingRequests')}</p>
                    </div>
                  ) : requests.length > 0 ? (
                    requests.map((req) => (
                      <div 
                        key={req.id}
                        className="bg-white/5 border border-white/10 rounded-xl p-6 hover:border-white/20 transition-all group"
                      >
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                          <div className="space-y-3">
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 rounded-full bg-blue-500/20 flex items-center justify-center text-blue-500 font-semibold border border-blue-500/20">
                                {req.userName.charAt(0).toUpperCase()}
                              </div>
                              <div>
                                <h4 className="font-semibold text-foreground text-base leading-tight">{req.userName}</h4>
                                <span className="text-sm text-gray-400 font-bold flex items-center gap-1.5 mt-0.5">
                                  <Clock size={10} /> {req.date}
                                </span>
                              </div>
                            </div>
                            
                            <div className="flex flex-wrap gap-2 pt-2">
                              <span className="px-3 py-1 bg-white/5 border border-white/10 rounded-lg text-sm font-semibold text-gray-400">
                                {req.serviceName}
                              </span>
                              <span className="px-3 py-1 bg-blue-500/10 border border-blue-500/20 rounded-lg text-sm font-semibold text-blue-500">
                                {req.packageName}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-row md:flex-col items-center md:items-end justify-between md:justify-center gap-2 border-t md:border-t-0 md:border-l border-white/5 pt-4 md:pt-0 md:pl-8">
                            <div className="flex flex-col items-end">
                              <p className="text-sm font-semibold text-gray-500">{t('finalInvestment')}</p>
                              <div className="text-2xl font-semibold text-foreground">{req.totalPrice}</div>
                            </div>
                            
                            <button 
                              onClick={(e) => {
                                e.stopPropagation();
                                if (onContactUser) {
                                  onContactUser(req.userId, req.userName);
                                } else {
                                  console.log(`Contatando usuário ${req.userId}`);
                                  addToast(`${t('startingContactWith')} ${req.userName}...`, 'info');
                                }
                              }}
                              className="mt-2 flex items-center gap-2 px-4 py-2 bg-blue-500/10 border border-blue-500/20 rounded-lg text-blue-500 text-sm font-semibold hover:bg-blue-500 hover:text-foreground transition-all w-full md:w-auto justify-center active:scale-95"
                            >
                              <MessageSquare size={14} />
                              {t('contactClient')}
                            </button>
                          </div>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="py-20 text-center space-y-4">
                      <ShoppingBag className="text-slate-500 mx-auto mb-4" size={40} />
                      <p className="text-gray-500 font-bold">{t('noRequestsReceived')}</p>
                      <button 
                        onClick={() => setActiveTab('menu')}
                        className="text-xs font-semibold text-blue-500 hover:opacity-70 transition-all underline underline-offset-4"
                      >
                        {t('backToMainMenu')}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
