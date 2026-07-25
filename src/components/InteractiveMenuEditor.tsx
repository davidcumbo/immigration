import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { X, Plus, Trash2, CheckCircle, Save, Settings, Info, DollarSign, Clock, Layers, Globe, ShieldCheck, Zap, Briefcase, Package, HelpCircle, ChevronRight, AlertCircle } from 'lucide-react';
import { cn } from '../lib/utils';
import { InteractiveMenuData } from './InteractiveMenu';
import { useLanguage } from '../lib/LanguageContext';

const FIELD_EXAMPLES = (t: (key: string) => string) => ({
  paleta: t('helpPaleta'),
  identidade: t('helpIdentidade'),
  descricao_geral: t('helpDescricaoGeral'),
  service_name: t('helpServiceName'),
  service_description: t('helpServiceDescription'),
  urgencia: t('helpUrgencia'),
  includes: t('helpIncludes'),
  moeda: t('helpMoeda'),
  preco: t('helpPreco'),
  steps: t('helpSteps'),
  time: t('helpTime'),
  requirements: t('helpRequirements'),
  plano_nome: t('helpPlanoNome'),
  benefits: t('helpBenefits'),
  checklist_geral: t('helpChecklistGeral'),
  links_externos: t('helpLinksExternos')
});

function HelpTooltip({ content }: { content: string }) {
  const { t } = useLanguage();
  const [show, setShow] = useState(false);
  return (
    <span className="relative inline-block ml-1">
      <span 
        role="button"
        tabIndex={0}
        onClick={(e) => { 
          e.preventDefault(); 
          e.stopPropagation(); 
          setShow(true); 
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            setShow(true);
          }
        }}
        className="p-1 rounded-sm hover:bg-accent/10 text-accent transition-all active:scale-95 cursor-pointer inline-flex items-center justify-center"
      >
        <AlertCircle size={12} className="fill-current bg-surface rounded-sm" />
      </span>
      
      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {show && (
            <div className="fixed inset-0 z-[300] flex items-center justify-center p-6 text-left">
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={(e) => {
                  e.stopPropagation();
                  setShow(false);
                }}
                className="absolute inset-0 bg-black/80 backdrop-blur-sm"
              />
              <motion.div 
                initial={{ scale: 0.9, opacity: 0, y: 20 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.9, opacity: 0, y: 20 }}
                className="relative w-full max-w-sm bg-surface border border-border p-8 rounded-sm shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center gap-3 mb-6">
                  <div className="p-3 bg-accent/10 text-accent rounded-sm">
                    <AlertCircle size={24} />
                  </div>
                  <h3 className="text-sm font-semibold text-foreground">{t('strategicHelp')}</h3>
                </div>
                
                <div className="bg-surface-2 p-6 rounded-sm border border-border">
                  <p className="text-sm text-foreground font-semibold leading-relaxed opacity-90 whitespace-pre-line">
                    {content}
                  </p>
                </div>

                <button 
                  onClick={(e) => {
                    e.stopPropagation();
                    setShow(false);
                  }}
                  className="mt-8 w-full py-4 bg-milk text-slate-900 font-semibold text-[10px] rounded-sm hover:opacity-90 transition-all shadow-lg"
                >
                  {t('done')}
                </button>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </span>
  );
}

interface InteractiveMenuEditorProps {
  initialData: InteractiveMenuData;
  onSave: (data: InteractiveMenuData) => void;
  onClose: () => void;
  isSaving?: boolean;
}

const MENU_COLORS = [
  '#10b981', '#e11d48', '#2563eb', '#f59e0b', '#8b5cf6', 
  '#f43f5e', '#06b6d4', '#f97316', '#6366f1', '#d946ef',
  '#84cc16', '#eab308', '#ef4444', '#0ea5e9', '#14b8a6',
  '#475569', '#78350f', '#a855f7', '#22c55e', '#312e81'
];

const CURRENCIES = [
  { value: 'USD', label: 'USD ($)' },
  { value: 'EUR', label: 'EUR (€)' },
  { value: 'AOA', label: 'AOA (Kz)' },
  { value: 'MZN', label: 'MZN (MT)' },
  { value: 'ZAR', label: 'ZAR (R)' },
  { value: 'XOF', label: 'XOF (FCFA)' },
  { value: 'XAF', label: 'XAF (FCFA)' },
  { value: 'BRL', label: 'BRL (R$)' }
];

const FIX_PACKAGES_DATA = [
  {
    name: 'Consultoria',
    description: 'consultoriaDesc',
    focus: 'intelligenceFocus',
    price: 250,
    type: 'basic' as const,
    benefits: [
      'profileAnalysis',
      'visaViabilityTest',
      'financialPlanning',
      'destinationSelection',
      'laborMarketAnalysis',
      'idealVisaIndication',
      'docsChecklist',
      'languageEvaluation',
      'educationResearch',
      'diplomaEquivalence',
      'fundsStrategy',
      'backgroundRiskAnalysis',
      'actionTimeline12Months',
      'culturalShockGuide',
      'travelTicketsTips',
      'partnersIndication',
      'healthVaccinesReport',
      'dependentVisaAnalysis',
      'taxExitPlan',
      'rejectionPreventionManual',
      'firstStepsWorkshop',
      'individualStrategicSession'
    ]
  },
  {
    name: 'Mentoria',
    description: 'mentoriaDesc',
    focus: 'adaptationFocus',
    price: 800,
    type: 'standard' as const,
    benefits: [
      'localCV',
      'linkedinOptimization',
      'recruiterApproachStrategy',
      'jobInterviewSimulation',
      'temporaryHousingPlan',
      'permanentRentalGuide',
      'bankAccountOpening',
      'telephonyInternetActivation',
      'localIDIssuance',
      'supermarketEconomyGuide',
      'publicTransportTraining',
      'schoolEnrollmentHelp',
      'networkingCommunity',
      'socialEtiquetteWorkshop',
      'climateClothingConsultancy',
      'freeLanguageCoursesMapping',
      'exclusiveJobGroups',
      'resilienceTraining',
      'leisureIntegrationRoute',
      'healthSystemGuide',
      'whatsappSupport90Days',
      'welcomeCall'
    ]
  },
  {
    name: 'Assessoria',
    description: 'assessoriaDesc',
    focus: 'operationFocus',
    price: 1500,
    type: 'premium' as const,
    benefits: [
      'officialFormsFilling',
      'secureDigitalFolder',
      'originalDocsReview',
      'swornTranslationsManagement',
      'hagueApostilleCoordination',
      'govPortalsAccounts',
      'biometricsScheduling',
      'consularInterviewScheduling',
      'sopWriting',
      'mandatoryTravelInsurance',
      'consularFeesManagement',
      'diplomaValidationProtocol',
      'officialProcessSubmission',
      'dailyStatusMonitoring',
      'rfeResponse',
      'consularInterviewMock',
      'physicalFolderAssembly',
      'officialMedicalExams',
      'dependentInclusion',
      'issuedVisaDataCheck',
      'immigrationResponseGuide',
      'finalDecisionSupport'
    ]
  }
];

export function InteractiveMenuEditor({ initialData, onSave, onClose, isSaving }: InteractiveMenuEditorProps) {
  const { t } = useLanguage();
  const examples = FIELD_EXAMPLES(t);
  const [data, setData] = useState<InteractiveMenuData>(() => {
    // Merge fixed packages with price data if already exists
    const existingPackages = initialData.packages || [];
    const mergedPackages = FIX_PACKAGES_DATA.map(fixed => {
      const existing = existingPackages.find(p => p.name === fixed.name);
      return {
        id: existing?.id || Math.random().toString(36).substr(2, 9),
        name: fixed.name,
        description: fixed.description,
        focus: fixed.focus,
        price: existing?.price ?? fixed.price,
        currency: existing?.currency || 'USD',
        benefits: fixed.benefits,
        type: fixed.type
      };
    });

    return {
      ...initialData,
      packages: mergedPackages,
      immigrationFeatures: initialData.immigrationFeatures || {
          showTimeline: true,
          requiredDocumentsHelper: true,
          embassyLinks: []
      }
    };
  });
  const [activeTab, setActiveTab] = useState<'general' | 'services' | 'packages' | 'additional'>('general');
  const [editingDetail, setEditingDetail] = useState<{id: string, field: 'steps' | 'time' | 'requirements' | 'includes'} | null>(null);

  const handleServiceChange = (id: string, field: string, value: any) => {
    setData(prev => ({
      ...prev,
      services: prev.services.map(s => s.id === id ? { ...s, [field]: value } : s)
    }));
  };

  const addService = () => {
    const newId = Math.random().toString(36).substr(2, 9);
    setData(prev => ({
      ...prev,
      services: [...prev.services, {
        id: newId,
        name: '',
        price: 0,
        currency: 'USD',
        description: '',
        includes: [],
        steps: [],
        time: '',
        urgencyLevel: 'standard',
        requirements: []
      }]
    }));
  };

  const removeService = (id: string) => {
    setData(prev => ({ ...prev, services: prev.services.filter(s => s.id !== id) }));
  };

  const handlePackageChange = (id: string, field: string, value: any) => {
    setData(prev => ({
      ...prev,
      packages: prev.packages.map(p => p.id === id ? { ...p, [field]: value } : p)
    }));
  };

  const addPackage = () => {
    const newId = Math.random().toString(36).substr(2, 9);
    setData(prev => ({
      ...prev,
      packages: [...prev.packages, {
        id: newId,
        name: 'Plano de Assessoria',
        price: 0,
        currency: 'USD',
        benefits: [],
        type: 'basic'
      }]
    }));
  };

  const removePackage = (id: string) => {
    setData(prev => ({ ...prev, packages: prev.packages.filter(p => p.id !== id) }));
  };

  const addEmbassyLink = () => {
    setData(prev => ({
      ...prev,
      immigrationFeatures: {
        ...prev.immigrationFeatures,
        embassyLinks: [...prev.immigrationFeatures.embassyLinks, { label: '', url: '' }]
      }
    }));
  };

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
      <motion.div 
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/90 backdrop-blur-xl"
      />
      
      <motion.div 
        initial={{ scale: 0.95, opacity: 0, y: 30 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        className="relative bg-surface border border-border rounded-sm w-full max-w-5xl max-h-[90vh] overflow-hidden flex flex-col shadow-2xl"
      >
        {/* Header */}
        <div className="p-8 border-b border-border flex items-center justify-between bg-surface shadow-sm">
          <div className="flex items-center gap-4">
            <div className="p-3 rounded-sm bg-accent/10 text-accent border border-accent/20">
              <Zap size={24} className="fill-current" />
            </div>
            <div>
              <h2 className="text-2xl font-semibold text-foreground">{t('menuConfigurator')}</h2>
              <p className="text-[10px] text-muted-foreground font-semibold">{t('menuStrategyDesc')}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-3 hover:bg-surface-2 rounded-sm transition-all text-muted-foreground hover:text-foreground">
            <X size={28} />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-8 border-b border-border flex gap-8 bg-surface overflow-x-auto scrollbar-hide">
          {[
            { id: 'general', label: t('flyerStyle'), icon: Settings },
            { id: 'services', label: t('services'), icon: Globe },
            { id: 'packages', label: t('plans'), icon: Layers },
            { id: 'additional', label: t('migrationExtras'), icon: ShieldCheck },
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={cn(
                "flex items-center gap-2 py-5 text-[10px] font-semibold border-b-2 transition-all whitespace-nowrap",
                activeTab === tab.id ? "border-accent text-accent" : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              <tab.icon size={16} />
              {tab.label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-10 scrollbar-hide bg-surface">
          {activeTab === 'general' && (
            <div className="space-y-12 animate-in fade-in slide-in-from-bottom-4 duration-500">
               <div className="grid grid-cols-1 md:grid-cols-2 gap-12">
                 <div className="space-y-6">
                    <label className="text-[10px] font-semibold text-muted-foreground flex items-center gap-2">
                      <div className="w-1.5 h-1.5 bg-accent rounded-full" />
                      {t('profileColorPalette')}
                      <HelpTooltip content={examples.paleta} />
                    </label>
                    <div className="grid grid-cols-5 gap-4">
                       {MENU_COLORS.map(color => (
                         <button
                           key={color}
                           onClick={() => setData(prev => ({ ...prev, color }))}
                           className={cn(
                             "w-12 h-12 rounded-sm border-2 transition-all transform hover:scale-110 active:scale-95",
                             data.color === color ? "border-white scale-110 shadow-lg" : "border-transparent opacity-60 hover:opacity-100"
                           )}
                           style={{ backgroundColor: color }}
                         />
                       ))}
                    </div>
                 </div>

                 <div className="space-y-8">
                    <div className="space-y-4">
                      <label className="text-[10px] font-semibold text-muted-foreground flex items-center gap-2">
                        {t('menuIdentity')}
                        <HelpTooltip content={examples.identidade} />
                      </label>
                      <div className="p-6 bg-surface-2 border border-border rounded-sm text-center">
                         <span className="text-lg font-semibold opacity-40 text-foreground">{t('ourServiceMenu')}</span>
                         <p className="text-[10px] text-accent/60 font-semibold mt-2">{t('exclusiveTitle')}</p>
                      </div>
                    </div>
                    <div className="p-6 bg-surface-2 border border-border rounded-sm text-left">
                       <h4 className="text-[10px] font-semibold text-accent">{t('strategicHelp')}</h4>
                       <p className="text-xs text-muted-foreground font-semibold mt-2">{t('priceConfigHelp')}</p>
                    </div>
                 </div>
               </div>

               <div className="space-y-4">
                <label className="text-[10px] font-semibold text-muted-foreground flex items-center gap-2">
                  {t('mainDescription')}
                  <HelpTooltip content={examples.descricao_geral} />
                </label>
                <textarea 
                  value={data.description}
                  onChange={e => setData(prev => ({ ...prev, description: e.target.value }))}
                  className="w-full bg-surface-2 border border-border rounded-sm px-6 py-4 focus:border-accent/50 outline-none transition-all h-32 resize-none text-[10px] font-semibold text-foreground"
                  placeholder={t('mainDescriptionPlaceholder')}
                />
              </div>
            </div>
          )}

          {activeTab === 'services' && (
            <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
              {data.services.map((service, index) => (
                <div key={service.id} className="bg-surface border border-border rounded-md overflow-hidden flex group transition-all hover:border-muted-foreground">
                  {/* Reddit-style Side Bar */}
                  <div className="w-10 bg-[#151516] flex flex-col items-center py-3 gap-2 border-r border-border">
                    <div className="text-[10px] font-semibold text-foreground opacity-50">#{index + 1}</div>
                    <Briefcase size={14} className="text-blue-500 opacity-60" />
                  </div>
                  
                  {/* Card Main Content */}
                  <div className="flex-1 p-4 space-y-4">
                    {/* Card Header */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-[10px] font-bold text-muted-foreground">
                        <span>{t('postedByExpert')}</span>
                        <span>•</span>
                        <span>{service.urgencyLevel === 'standard' ? t('normalFlow') : t('highPriority')}</span>
                      </div>
                      <button 
                        onClick={() => removeService(service.id)}
                        className="text-muted-foreground hover:text-accent transition-colors"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>

                    {/* Card Body */}
                    <div className="space-y-4">
                      <div className="flex items-center gap-2">
                        <input 
                          value={service.name}
                          onChange={e => handleServiceChange(service.id, 'name', e.target.value)}
                          placeholder={t('serviceNamePlaceholder')}
                          className="flex-1 bg-transparent text-lg font-bold text-foreground border-none focus:ring-0 placeholder:opacity-20 p-0 leading-tight"
                        />
                        <HelpTooltip content={examples.service_name} />
                      </div>
                      <div className="flex items-start gap-2">
                        <textarea 
                          value={service.description}
                          onChange={e => handleServiceChange(service.id, 'description', e.target.value)}
                          placeholder={t('serviceDescriptionPlaceholder')}
                          className="flex-1 bg-transparent text-sm text-foreground opacity-80 border-none focus:ring-0 placeholder:opacity-20 p-0 min-h-[60px] resize-none"
                        />
                        <HelpTooltip content={examples.service_description} />
                      </div>
                    </div>

                    {/* Card Meta Inputs */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border-y border-border py-4">
                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-muted-foreground flex items-center gap-1">
                          {t('urgency')}
                          <HelpTooltip content={examples.urgencia} />
                        </label>
                        <select 
                          value={service.urgencyLevel}
                          onChange={e => handleServiceChange(service.id, 'urgencyLevel', e.target.value)}
                          className="w-full bg-surface-2 text-foreground border border-border rounded px-3 py-1.5 text-xs font-bold outline-none"
                        >
                          <option value="standard">{t('standard')}</option>
                          <option value="urgent">{t('urgent')}</option>
                          <option value="emergency">{t('emergency')}</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-muted-foreground flex items-center gap-1">
                          {t('currency')}
                          <HelpTooltip content={examples.moeda} />
                        </label>
                        <select 
                          value={service.currency || 'USD'}
                          onChange={e => handleServiceChange(service.id, 'currency', e.target.value)}
                          className="w-full bg-surface-2 text-foreground border border-border rounded px-3 py-1.5 text-xs font-bold outline-none"
                        >
                          {CURRENCIES.map(c => <option key={c.value} value={c.value}>{c.value}</option>)}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-muted-foreground flex items-center gap-1">
                          {t('price')}
                          <HelpTooltip content={examples.preco} />
                        </label>
                        <input 
                          type="number"
                          value={service.price}
                          onChange={e => handleServiceChange(service.id, 'price', parseInt(e.target.value) || 0)}
                          className="w-full bg-surface-2 text-foreground border border-border rounded px-3 py-1.5 text-xs font-bold outline-none"
                        />
                      </div>
                    </div>

                    {/* Card Footer Style Actions */}
                    <div className="flex flex-wrap items-center gap-4 text-xs font-bold text-muted-foreground">
                       <div 
                        role="button"
                        tabIndex={0}
                        onClick={() => setEditingDetail(editingDetail?.id === service.id && editingDetail.field === 'includes' ? null : { id: service.id, field: 'includes' })}
                        className={cn(
                          "flex items-center gap-1 hover:bg-foreground/5 p-1 px-2 rounded transition-colors border border-transparent cursor-pointer",
                          editingDetail?.id === service.id && editingDetail.field === 'includes' ? "text-blue-500 border-blue-500/30 bg-blue-500/10" : ""
                        )}
                       >
                         <CheckCircle size={14} />
                         <span>{service.includes.length} {t('included')}</span>
                         <HelpTooltip content={examples.includes} />
                       </div>
                       <div 
                        role="button"
                        tabIndex={0}
                        onClick={() => setEditingDetail(editingDetail?.id === service.id && editingDetail.field === 'steps' ? null : { id: service.id, field: 'steps' })}
                        onKeyDown={(e: any) => { if (e.key === 'Enter' || e.key === ' ') setEditingDetail(editingDetail?.id === service.id && editingDetail.field === 'steps' ? null : { id: service.id, field: 'steps' }); }}
                        className={cn(
                          "flex items-center gap-1 hover:bg-foreground/5 p-1 px-2 rounded transition-colors border border-transparent cursor-pointer",
                          editingDetail?.id === service.id && editingDetail.field === 'steps' ? "text-blue-500 border-blue-500/30 bg-blue-500/10" : ""
                        )}
                       >
                         <Layers size={14} />
                         <span>{service.steps.length} {t('steps')}</span>
                         <HelpTooltip content={examples.steps} />
                       </div>
                       <div 
                        role="button"
                        tabIndex={0}
                        onClick={() => setEditingDetail(editingDetail?.id === service.id && editingDetail.field === 'time' ? null : { id: service.id, field: 'time' })}
                        onKeyDown={(e: any) => { if (e.key === 'Enter' || e.key === ' ') setEditingDetail(editingDetail?.id === service.id && editingDetail.field === 'time' ? null : { id: service.id, field: 'time' }); }}
                        className={cn(
                          "flex items-center gap-1 hover:bg-foreground/5 p-1 px-2 rounded transition-colors border border-transparent cursor-pointer",
                          editingDetail?.id === service.id && editingDetail.field === 'time' ? "text-accent border-accent/30 bg-accent/10" : ""
                        )}
                       >
                         <Clock size={14} />
                         <span>{service.time || t('deadline')}</span>
                         <HelpTooltip content={examples.time} />
                       </div>
                       <div 
                        role="button"
                        tabIndex={0}
                        onClick={() => setEditingDetail(editingDetail?.id === service.id && editingDetail.field === 'requirements' ? null : { id: service.id, field: 'requirements' })}
                        onKeyDown={(e: any) => { if (e.key === 'Enter' || e.key === ' ') setEditingDetail(editingDetail?.id === service.id && editingDetail.field === 'requirements' ? null : { id: service.id, field: 'requirements' }); }}
                        className={cn(
                          "flex items-center gap-1 hover:bg-foreground/5 p-1 px-2 rounded transition-colors border border-transparent cursor-pointer",
                          editingDetail?.id === service.id && editingDetail.field === 'requirements' ? "text-amber-500 border-amber-500/30 bg-amber-500/10" : ""
                        )}
                       >
                         <ShieldCheck size={14} />
                         <span>{service.requirements.length} {t('requirements')}</span>
                         <HelpTooltip content={examples.requirements} />
                       </div>
                    </div>

                    {/* Expanded Detail Editor */}
                    <AnimatePresence>
                       {editingDetail?.id === service.id && (
                         <motion.div 
                           initial={{ height: 0, opacity: 0 }}
                           animate={{ height: 'auto', opacity: 1 }}
                           exit={{ height: 0, opacity: 0 }}
                           className="overflow-hidden"
                         >
                           <div className="mt-4 p-4 bg-black/40 border border-border rounded-xl space-y-4">
                              {editingDetail.field === 'includes' && (
                                <div className="space-y-4">
                                  <div className="flex items-center justify-between">
                                     <h4 className="text-[10px] font-semibold text-blue-500">{t('serviceIncludes')}</h4>
                                     <button onClick={() => setEditingDetail(null)} className="text-muted-foreground"><X size={14} /></button>
                                  </div>
                                  <div className="flex gap-2">
                                     <input 
                                       className="flex-1 bg-[#151516] border border-border rounded px-4 py-2 text-xs font-bold text-foreground"
                                       placeholder="Ex: Consultoria inicial de 45 min..."
                                       onKeyDown={(e: any) => {
                                         if (e.key === 'Enter' && e.target.value) {
                                           handleServiceChange(service.id, 'includes', [...service.includes, e.target.value]);
                                           e.target.value = '';
                                         }
                                       }}
                                     />
                                  </div>
                                  <div className="flex flex-wrap gap-2">
                                     {service.includes.map((item, ii) => (
                                       <div key={ii} className="flex items-center gap-2 bg-blue-500/10 text-blue-500 border border-blue-500/30 px-3 py-1.5 rounded-lg text-[10px] font-semibold">
                                         {item}
                                         <X size={12} className="cursor-pointer" onClick={() => handleServiceChange(service.id, 'includes', service.includes.filter((_, idx) => idx !== ii))} />
                                       </div>
                                     ))}
                                  </div>
                                </div>
                              )}

                              {editingDetail.field === 'steps' && (
                                <div className="space-y-4">
                                  <div className="flex items-center justify-between">
                                     <h4 className="text-[10px] font-semibold text-blue-500">{t('manageProcessSteps')}</h4>
                                     <button onClick={() => setEditingDetail(null)} className="text-muted-foreground"><X size={14} /></button>
                                  </div>
                                  <div className="flex gap-2">
                                     <input 
                                       className="flex-1 bg-[#151516] border border-border rounded px-4 py-2 text-xs font-bold text-foreground"
                                       placeholder="Ex: 1. Triagem Documental..."
                                       onKeyDown={(e: any) => {
                                         if (e.key === 'Enter') {
                                           handleServiceChange(service.id, 'steps', [...service.steps, e.target.value]);
                                           e.target.value = '';
                                         }
                                       }}
                                     />
                                  </div>
                                  <div className="flex flex-wrap gap-2">
                                     {service.steps.map((step, si) => (
                                       <div key={si} className="flex items-center gap-2 bg-blue-500/10 text-blue-500 border border-blue-500/30 px-3 py-1.5 rounded-lg text-[10px] font-semibold">
                                         {si + 1}. {step}
                                         <X size={12} className="cursor-pointer" onClick={() => handleServiceChange(service.id, 'steps', service.steps.filter((_, idx) => idx !== si))} />
                                       </div>
                                     ))}
                                     {service.steps.length === 0 && <span className="text-[10px] text-muted-foreground">{t('noneAddedPressEnter')}</span>}
                                  </div>
                                </div>
                              )}

                              {editingDetail.field === 'time' && (
                                <div className="space-y-4">
                                   <div className="flex items-center justify-between">
                                     <h4 className="text-[10px] font-semibold text-blue-500">{t('deadline')}</h4>
                                     <button onClick={() => setEditingDetail(null)} className="text-muted-foreground"><X size={14} /></button>
                                  </div>
                                  <input 
                                     value={service.time}
                                     onChange={e => handleServiceChange(service.id, 'time', e.target.value)}
                                     className="w-full bg-[#151516] border border-border rounded px-4 py-3 text-xs font-bold text-foreground"
                                     placeholder={t('deadlineExample')}
                                  />
                                  <p className="text-[9px] text-muted-foreground">{t('deadlineExpectationDesc')}</p>
                                </div>
                              )}

                              {editingDetail.field === 'requirements' && (
                                <div className="space-y-4">
                                   <div className="flex items-center justify-between">
                                     <h4 className="text-[10px] font-semibold text-amber-500">{t('requirements')}</h4>
                                     <button onClick={() => setEditingDetail(null)} className="text-muted-foreground"><X size={14} /></button>
                                  </div>
                                  <div className="flex gap-2">
                                     <input 
                                       className="flex-1 bg-[#151516] border border-border rounded px-4 py-2 text-xs font-bold text-foreground"
                                       placeholder={t('requirementsPlaceholder')}
                                       onKeyDown={(e: any) => {
                                         if (e.key === 'Enter') {
                                           handleServiceChange(service.id, 'requirements', [...service.requirements, e.target.value]);
                                           e.target.value = '';
                                         }
                                       }}
                                     />
                                  </div>
                                  <div className="flex flex-wrap gap-2">
                                     {service.requirements.map((req, ri) => (
                                       <div key={ri} className="flex items-center gap-2 bg-amber-500/10 text-amber-500 border border-amber-500/30 px-3 py-1.5 rounded-lg text-[10px] font-semibold">
                                         {req}
                                         <X size={12} className="cursor-pointer" onClick={() => handleServiceChange(service.id, 'requirements', service.requirements.filter((_, idx) => idx !== ri))} />
                                       </div>
                                     ))}
                                  </div>
                                </div>
                              )}
                           </div>
                         </motion.div>
                       )}
                    </AnimatePresence>
                  </div>
                </div>
              ))}
              <button 
                onClick={addService}
                className="w-full py-6 border-2 border-dashed border-border rounded-md text-muted-foreground hover:text-foreground hover:border-blue-500/50 transition-all flex flex-col items-center justify-center gap-2 group"
              >
                <Plus size={20} />
                <span className="font-bold text-xs">{t('addNewServiceToFeed')}</span>
              </button>
            </div>
          )}

          {activeTab === 'packages' && (
            <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
              <div className="p-6 bg-accent/10 border border-accent/20 rounded-sm mb-8">
                <div className="flex items-center gap-3 mb-2">
                  <ShieldCheck className="text-accent" size={20} />
                  <h3 className="text-[10px] font-semibold text-accent">{t('immutableStructuralPackages')}</h3>
                </div>
                <p className="text-[10px] text-muted-foreground font-semibold leading-relaxed">{t('packageQualityHelp')}</p>
              </div>

              {data.packages.map((pkg, index) => (
                <div key={pkg.id} className="bg-surface border border-border rounded-sm overflow-hidden flex group transition-all hover:border-muted-foreground">
                  {/* Reddit-style Side Bar */}
                  <div className="w-10 bg-[#151516] flex flex-col items-center py-3 gap-2 border-r border-border">
                    <div className="text-[10px] font-semibold text-muted-foreground opacity-50">#{index + 1}</div>
                    <Package size={14} className="text-accent opacity-60" />
                  </div>
                  
                  {/* Card Main Content */}
                  <div className="flex-1 p-6 space-y-4">
                    {/* Card Header */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-[10px] font-semibold text-muted-foreground">
                        <span>{t('officialImmigrationPlan')}</span>
                        <span>•</span>
                        <span>{pkg.type.toUpperCase()}</span>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="text-sm font-semibold text-foreground leading-tight flex items-center gap-2">
                        {pkg.name}
                        <span className="text-[9px] font-semibold px-2 py-0.5 bg-accent/10 text-accent rounded-sm border border-accent/20">{t('active')}</span>
                      </div>
                      <p className="text-[10px] text-muted-foreground font-semibold">"{pkg.description}" • {t('focus')}: {pkg.focus}</p>
                    </div>

                    {/* Card Meta Inputs */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border-y border-border py-6">
                      <div className="space-y-2">
                        <label className="text-[10px] font-semibold text-muted-foreground flex items-center gap-2">
                          {t('configureCurrency')}
                          <HelpTooltip content={examples.moeda} />
                        </label>
                        <select 
                          value={pkg.currency || 'USD'}
                          onChange={e => handlePackageChange(pkg.id, 'currency', e.target.value)}
                          className="w-full bg-surface-2 text-foreground border border-border rounded-sm px-4 py-3 text-[10px] font-semibold outline-none focus:border-accent/50"
                        >
                          {CURRENCIES.map(c => <option key={c.value} value={c.value}>{c.value}</option>)}
                        </select>
                      </div>
                      <div className="space-y-2">
                        <label className="text-[10px] font-semibold text-muted-foreground flex items-center gap-2">
                          {t('adjustPriceFees')}
                          <HelpTooltip content={examples.preco} />
                        </label>
                        <div className="relative">
                          <input 
                            type="number"
                            value={pkg.price}
                            onChange={e => handlePackageChange(pkg.id, 'price', parseInt(e.target.value) || 0)}
                            className="w-full bg-surface-2 text-foreground border border-border rounded-sm px-4 py-3 text-[10px] font-semibold outline-none focus:border-accent/50"
                          />
                          <div className="absolute right-4 top-1/2 -translate-y-1/2 text-[9px] font-semibold text-accent/40">{t('finalPrice')}</div>
                        </div>
                      </div>
                    </div>

                    {/* Benefits Section (Read Only) */}
                    <div className="space-y-3">
                      <label className="text-[10px] font-semibold text-muted-foreground flex items-center gap-2">
                        {t('packageContent')} ({pkg.benefits.length} {t('itemsIncluded')})
                        <Info size={12} className="text-accent/50" />
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 p-6 bg-surface-2 rounded-sm border border-border">
                        {pkg.benefits.map((benefit, bi) => (
                          <div key={bi} className="flex items-start gap-2 text-[10px] text-muted-foreground font-semibold">
                            <div className="w-1 h-1 bg-accent/40 rounded-full mt-1.5 flex-shrink-0" />
                            {benefit}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'additional' && (
            <div className="space-y-12 animate-in fade-in slide-in-from-bottom-4 duration-500">
               <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div className="p-8 bg-surface-2 border border-border rounded-sm space-y-6 shadow-sm">
                     <h3 className="text-[10px] font-semibold text-accent">{t('processTimeline')}</h3>
                     <div className="flex items-center justify-between">
                        <span className="text-[10px] font-semibold text-muted-foreground">{t('showTimelineHelp')}</span>
                        <button
                          onClick={() => setData(prev => ({ ...prev, immigrationFeatures: { ...prev.immigrationFeatures, showTimeline: !prev.immigrationFeatures.showTimeline } }))}
                          className={cn(
                            "w-12 h-6 rounded-sm transition-all relative border border-border",
                            data.immigrationFeatures.showTimeline ? "bg-accent" : "bg-black/20"
                          )}
                        >
                          <motion.div animate={{ x: data.immigrationFeatures.showTimeline ? 26 : 4 }} className="absolute top-1 left-0 w-3.5 h-3.5 bg-white rounded-sm shadow-md" />
                        </button>
                     </div>
                  </div>
                  <div className="p-8 bg-surface-2 border border-border rounded-sm space-y-6 shadow-sm">
                     <h3 className="text-[10px] font-semibold text-accent">{t('documentaryHelp')}</h3>
                     <div className="flex items-center justify-between">
                        <span className="text-[10px] font-semibold text-muted-foreground">{t('showDocumentHelp')}</span>
                        <button
                          onClick={() => setData(prev => ({ ...prev, immigrationFeatures: { ...prev.immigrationFeatures, requiredDocumentsHelper: !prev.immigrationFeatures.requiredDocumentsHelper } }))}
                          className={cn(
                            "w-12 h-6 rounded-sm transition-all relative border border-border",
                            data.immigrationFeatures.requiredDocumentsHelper ? "bg-accent" : "bg-black/20"
                          )}
                        >
                          <motion.div animate={{ x: data.immigrationFeatures.requiredDocumentsHelper ? 26 : 4 }} className="absolute top-1 left-0 w-3.5 h-3.5 bg-white rounded-sm shadow-md" />
                        </button>
                     </div>
                  </div>
               </div>

                <div className="space-y-8 bg-surface-2 border border-border rounded-sm p-10 shadow-sm relative overflow-hidden">
                   <h3 className="text-sm font-semibold text-accent flex items-center gap-2">
                    {t('generalChecklist')}
                    <HelpTooltip content={examples.checklist_geral} />
                   </h3>
                   <div className="flex gap-4">
                     <input 
                       className="flex-1 bg-surface border border-border rounded-sm px-6 py-4 outline-none focus:border-accent/50 transition-all font-semibold text-[10px] text-foreground"
                       placeholder={t('generalChecklistPlaceholder')}
                       onKeyDown={(e: any) => {
                         if (e.key === 'Enter' && e.target.value) {
                           setData(prev => ({ ...prev, checklist: [...prev.checklist, e.target.value] }));
                           e.target.value = '';
                         }
                       }}
                     />
                     <button 
                        onClick={(e: any) => {
                          const input = e.currentTarget.parentElement.querySelector('input');
                          if (input.value) {
                            setData(prev => ({ ...prev, checklist: [...prev.checklist, input.value] }));
                            input.value = '';
                          }
                        }}
                        className="bg-milk text-slate-900 px-8 rounded-sm font-semibold shadow-lg active:scale-95 transition-all text-[10px]"
                     >
                      <Plus size={20} />
                     </button>
                   </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                     {data.checklist.map((item, i) => (
                       <div key={i} className="flex items-center justify-between p-5 bg-surface rounded-sm border border-border hover:border-accent/30 transition-all shadow-sm">
                          <div className="flex items-center gap-4">
                             <CheckCircle size={18} className="text-accent" />
                             <span className="font-semibold text-[10px] text-foreground">{item}</span>
                          </div>
                          <button onClick={() => setData(prev => ({ ...prev, checklist: prev.checklist.filter((_, idx) => idx !== i) }))} className="text-muted-foreground hover:text-accent transition-colors">
                            <Trash2 size={18} />
                          </button>
                       </div>
                     ))}
                  </div>
               </div>

               <div className="space-y-8">
                  <div className="flex items-center justify-between">
                     <h3 className="text-sm font-semibold text-accent flex items-center gap-2">
                        {t('officialPortalsEmbassies')}
                        <HelpTooltip content={examples.links_externos} />
                     </h3>
                     <button onClick={addEmbassyLink} className="flex items-center gap-2 px-6 py-2.5 bg-accent/10 text-accent rounded-sm text-[10px] font-semibold hover:bg-accent hover:text-foreground transition-all border border-accent/20">
                        <Plus size={16} /> {t('addLink')}
                     </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                     {data.immigrationFeatures.embassyLinks.map((link, i) => (
                       <div key={i} className="p-8 bg-surface-2 border border-border rounded-sm space-y-4 shadow-sm">
                          <input 
                            value={link.label}
                            onChange={e => {
                               const links = [...data.immigrationFeatures.embassyLinks];
                               links[i].label = e.target.value;
                               setData(prev => ({ ...prev, immigrationFeatures: { ...prev.immigrationFeatures, embassyLinks: links } }));
                            }}
                            className="w-full bg-surface border border-border rounded-sm px-4 py-3 text-[10px] font-semibold text-foreground focus:border-accent/30 outline-none"
                            placeholder={t('linkNamePlaceholder')}
                          />
                          <input 
                            value={link.url}
                            onChange={e => {
                               const links = [...data.immigrationFeatures.embassyLinks];
                               links[i].url = e.target.value;
                               setData(prev => ({ ...prev, immigrationFeatures: { ...prev.immigrationFeatures, embassyLinks: links } }));
                            }}
                            className="w-full bg-surface border border-border rounded-sm px-4 py-3 text-[10px] font-semibold text-muted-foreground focus:text-foreground transition-all outline-none"
                            placeholder="https://..."
                          />
                          <button onClick={() => setData(prev => ({ ...prev, immigrationFeatures: { ...prev.immigrationFeatures, embassyLinks: prev.immigrationFeatures.embassyLinks.filter((_, idx) => idx !== i) } }))} className="text-[10px] font-semibold text-accent/60 hover:text-accent">{t('delete')}</button>
                       </div>
                     ))}
                  </div>
               </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-8 border-t border-border flex gap-6 bg-surface">
          <button 
            onClick={onClose}
            className="flex-1 py-5 text-[10px] font-semibold text-muted-foreground hover:bg-surface-2 rounded-sm transition-all border border-transparent hover:border-border"
          >
            {t('exitWithoutSaving')}
          </button>
          <button 
            onClick={() => onSave(data)}
            disabled={isSaving}
            className="flex-[2] py-5 bg-milk text-slate-900 text-[10px] font-semibold rounded-sm hover:opacity-90 transition-all flex items-center justify-center gap-3 shadow-lg active:scale-95"
          >
            {isSaving ? <Loader2 size={24} className="animate-spin" /> : <Save size={24} />}
            {t('publishServiceMenu')}
          </button>
        </div>
      </motion.div>
    </div>
  );
}

function Loader2({ size, className }: { size?: number, className?: string }) {
  return (
    <svg 
      width={size} 
      height={size} 
      viewBox="0 0 24 24" 
      fill="none" 
      stroke="currentColor" 
      strokeWidth="2" 
      strokeLinecap="round" 
      strokeLinejoin="round" 
      className={cn("animate-spin", className)}
    >
      <path d="M21 12a9 9 0 1 1-6.219-8.56" />
    </svg>
  );
}
