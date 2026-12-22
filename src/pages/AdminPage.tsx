import React, { useState, useEffect, useMemo } from 'react';
import { matchesPaymentSearch } from '../lib/paymentReferences';
import { openSafeExternalUrl } from '../lib/openSafeExternalUrl';
import { safeExternalHref } from '../lib/safeUrl';
import { Shield, Users, FileText, Menu, MessageSquare, BarChart3, CheckCircle2, XCircle, Eye, Plus, Globe, User, Loader2, Send, X, Trash2, Building2, Home, DollarSign, Clock, AlertTriangle, ShieldCheck, Ban, ExternalLink, Zap, Edit, BookOpen, LogOut, Sparkles, TrendingUp, ThumbsDown, Briefcase, Crown, Landmark, Wallet, CreditCard, Package, ShoppingCart, Users2, Clapperboard, Compass, Brain, RefreshCw, BadgeCheck, UserCog, CalendarCheck, HardDrive } from 'lucide-react';
import AdminBackups from '../components/console/AdminBackups';
import { AdminDashboardSkeleton } from '../components/ui/Skeleton';
import { Modal } from '../components/ui/Modal';
import { Avatar } from '../components/Avatar';
import { AdminUserDetail } from '../components/AdminUserDetail';
import { ShortsAdminPanel } from '../components/shorts/ShortsAdminPanel';
import { PathsAdminPanel } from '../components/paths/PathsAdminPanel';
import { AdminSpecialistVerifications } from '../components/AdminSpecialistVerifications';
import { HimmihBusinessSection } from '../components/console/HimmihBusinessSection';
import { AdminBusinessDetail } from '../components/AdminBusinessDetail';
import { AdminPostApprovals } from '../components/AdminPostApprovals';
import { ModerationQueue } from '../components/console/ModerationQueue';
import { ACCOMMODATION_QUEUE, BUSINESS_QUEUE, MENU_QUEUE, SERVICE_QUEUE } from '../components/console/moderationQueues';
import { AdminMentoringVideoSwitch } from '../components/AdminMentoringVideoSwitch';
import { AdminCardPayments } from '../components/AdminCardPayments';
import { AdminServicePayments } from '../components/AdminServicePayments';
import { AdminLeadershipTab } from '../components/AdminLeadershipTab';
import { AdminWorkersPanel } from '../components/AdminWorkersPanel';
import { AdminFinancialDashboard } from '../components/AdminFinancialDashboard';
import { StaffHome } from '../components/StaffHome';
import { AdminOverview } from '../components/AdminOverview';
import { AdminSellerSection } from '../components/AdminSellerSection';
import { PeopleList } from '../components/console/PeopleList';
import { BusinessList } from '../components/console/BusinessList';
import { ConversationPanel } from '../components/console/ConversationPanel';
import { ReportsList } from '../components/console/ReportsList';
import { TrustStaffPanel } from '../components/console/TrustStaffPanel';
import { DashAvatar, DashCard, DashFigure, DashMeter, DashSearch, DashTabs } from '../dashboard/DashKit';
import { fillCopy } from '../lib/bookingTime';
import { motion, AnimatePresence } from 'motion/react';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { AiModelPricesAdmin } from '../components/ai/AiModelPricesAdmin';
import { SourceRefreshAdmin } from '../components/admin/SourceRefreshAdmin';
import { PanfiloRuntimeAdmin } from '../components/admin/PanfiloRuntimeAdmin';
import { useAuth } from '../lib/AuthContext';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { fetchAdminDashboardOverview } from '../lib/adminDashboard';
import { STAFF_REFUSAL_KEYS, reviewActivation, setBusinessStatus, type StaffActionRefusal } from '../lib/staffActions';
import { queryKeys } from '../lib/queryKeys';
import { Stories } from '../components/Stories';
import { openInsertChannel, supportBroadcastTopic } from '../lib/chatBroadcast';
import { supabase } from '../lib/supabase';
import { messageApi } from '../lib/socialApi';
import { uploadToR2 } from '../lib/storage';
import { useImageCropper } from '../components/useImageCropper';
import { getPendingApprovalModules, HeldAccountError, manageUser as workerManageUser, type WorkerPermission } from '../lib/financeClient';
import {
  getAllPlansForAdmin,
  getPendingSubscriptionRequests,
  getActiveSubscriptions,
  upsertPlan as upsertAiPlan,
  setPlanActive as setAiPlanActive,
  activateSubscription as activateAiSubscription,
  cancelSubscription as cancelAiSubscription,
  rejectSubscriptionRequest as rejectAiSubscriptionRequest,
  formatPlanPrice,
  type AiPlan,
  type AiBillingInterval,
  type AiSubscriptionRequestRow,
  type AiSubscriptionRow,
} from '../lib/aiUsageClient';
import {
  getPendingPurchaseRequests,
  fulfillPurchaseRequest,
  rejectPurchaseRequest,
  formatPrice,
  type CreditPurchaseRequest,
} from '../lib/creditsClient';
import { BRAIN_MAX_CHARS, brainInstructionChars, selectBrainInstructions, type BrainFeature, type BrainInstruction } from '../lib/panfiloBrain';
import { useSearchParams } from 'react-router-dom';
import { publicSiteUrl } from '../lib/publicSite';
import { endConsoleSession } from '../console/consoleSession';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { mediaSrc } from '../lib/platform';
import { AdminTransferEvidenceLegend, AdminTransferEvidenceRow, useAdminTransferEvidence } from '../components/TransferEvidence';

function cn(...inputs: any[]) {
  return inputs.filter(Boolean).join(' ');
}

/** The Panfilo.ai brain's categories, as the instruction form offers them. */
const BRAIN_CATEGORIES = [
  { value: 'general', cardLabel: 'generalInstructions', label: 'generalInstructionBrain', Icon: FileText },
  { value: 'visa_rule', cardLabel: 'visaRules', label: 'legalVisaRule', Icon: ShieldCheck },
  { value: 'memory', cardLabel: 'recentMemories', label: 'memoryHistory', Icon: Clock },
  { value: 'update', cardLabel: 'systemUpdate', label: 'systemUpdate', Icon: RefreshCw },
] as const;

/** Labels for the AI features that record brain usage (journey_ai_instruction_usage.ai_feature). */
const BRAIN_FEATURE_LABELS: Record<string, string> = {
  discovery_chat: 'brainFeatureDiscoveryChat',
  interview_chat: 'brainFeatureInterviewChat',
  document_analysis: 'brainFeatureDocumentAnalysis',
  document_generation: 'brainFeatureDocumentGeneration',
  interview_prep: 'brainFeatureInterviewPrep',
  situation_analysis: 'brainFeatureSituationAnalysis',
  auto_list_documents: 'brainFeatureAutoListDocuments',
} satisfies Record<BrainFeature, string>;

function CreateScholarshipModal({ isOpen, onClose, onCreated }: { isOpen: boolean, onClose: () => void, onCreated: () => void }) {
  const [loading, setLoading] = useState(false);
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [formData, setFormData] = useState({
    title: '',
    provider: '',
    country: '',
    education_level: '',
    deadline: '',
    funding_type: 'total',
    requirements: '',
    link: ''
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { error } = await supabase
        .from('scholarships')
        .insert([formData]);

      if (error) throw error;
      onCreated();
      onClose();
      addToast(t('scholarshipCreatedSuccess'), 'success');
      setFormData({
        title: '',
        provider: '',
        country: '',
        education_level: '',
        deadline: '',
        funding_type: 'total',
        requirements: '',
        link: ''
      });
    } catch (error: any) {
      addToast(error.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 sm:p-6">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
      <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="dash-dialog ui-liquid-dialog relative max-h-[calc(100dvh-3rem)] w-full max-w-2xl overflow-y-auto">
        <div className="dash-dialog-head">
          <h3 className="dash-dialog-title">{t('postNewScholarship')}</h3>
          <button type="button" onClick={onClose} className="dash-icon-btn" aria-label={t('cancel')}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="dash-form p-6">
          <label className="dash-field">
            <span className="dash-field-label">{t('scholarshipTitleLabel')}</span>
            <input required type="text" className="dash-input" value={formData.title} onChange={(e) => setFormData({...formData, title: e.target.value})} placeholder={t('scholarshipTitlePlaceholder')} />
          </label>
          <label className="dash-field">
            <span className="dash-field-label">{t('offeringEntityLabel')}</span>
            <input required type="text" className="dash-input" value={formData.provider} onChange={(e) => setFormData({...formData, provider: e.target.value})} placeholder={t('scholarshipProviderPlaceholder')} />
          </label>
          <label className="dash-field">
            <span className="dash-field-label">{t('countryLabel')}</span>
            <input required type="text" className="dash-input" value={formData.country} onChange={(e) => setFormData({...formData, country: e.target.value})} placeholder={t('countryExamplePlaceholder')} />
          </label>
          <label className="dash-field">
            <span className="dash-field-label">{t('educationLevelLabel')}</span>
            <input required type="text" className="dash-input" value={formData.education_level} onChange={(e) => setFormData({...formData, education_level: e.target.value})} placeholder={t('levelExamplePlaceholder')} />
          </label>
          <label className="dash-field">
            <span className="dash-field-label">{t('deadlineLabel')}</span>
            <input required type="date" className="dash-input" value={formData.deadline} onChange={(e) => setFormData({...formData, deadline: e.target.value})} />
          </label>
          <label className="dash-field">
            <span className="dash-field-label">{t('fundingTypeLabel')}</span>
            <select required className="dash-input" value={formData.funding_type} onChange={(e) => setFormData({...formData, funding_type: e.target.value})}>
              <option value="total">{t('totalFunded')}</option>
              <option value="partial">{t('partiallyFunded')}</option>
            </select>
          </label>
          <label className="dash-field dash-field--wide">
            <span className="dash-field-label">{t('scholarshipRequirementsLabel')}</span>
            <textarea required rows={4} className="dash-textarea" value={formData.requirements} onChange={(e) => setFormData({...formData, requirements: e.target.value})} placeholder={t('jobDescPlaceholder')} />
          </label>
          <label className="dash-field dash-field--wide">
            <span className="dash-field-label">{t('scholarshipLinkLabel')}</span>
            <input required type="url" className="dash-input" value={formData.link} onChange={(e) => setFormData({...formData, link: e.target.value})} placeholder="https://exemplo.com/bolsa" />
          </label>
          <div className="dash-dialog-actions">
            <button type="button" className="dash-btn" onClick={onClose}>{t('cancel')}</button>
            <button type="submit" disabled={loading} className="dash-btn dash-btn--ink">
              {loading ? <Loader2 className="animate-spin" size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
              {t('postScholarshipBtn')}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}

// Every admin tab except 'financial' (its own financial_role system) and
// 'home' (the worker's own landing tab, not something to grant) maps to a
// permission a worker can be granted — see
// supabase/migrations/20260814100000_workers_all_admin_tabs.sql for the RLS
// grants each key unlocks server-side.
const WORKER_TAB_PERMISSION: Record<string, WorkerPermission> = {
  geral: 'geral',
  users: 'users',
  businesses: 'businesses',
  postapprovals: 'approvals',
  leadership: 'leadership',
  activations: 'activations',
  deactivated: 'deactivated',
  publicity: 'publicity',
  scholarships: 'scholarships',
  blog: 'blog',
  messages: 'messages',
  reports: 'reports',
  panfiloai: 'panfiloai',
  badreviews: 'badreviews',
  credits: 'ai_credits',
  // Its own permission, not folded into 'approvals'/'reports': Shorts moderation is a
  // distinct job and delegating it should not widen anyone's reach beyond it.
  shorts: 'shorts',
  // Its own permission too: whoever reviews identities sees tax IDs and locations, and that
  // should not come with post approvals or the business list.
  verifications: 'verifications',
  // The HIMMIH Business section (the owner, 2026-11-07): every HIMMIH Business and HIMMIH Ads request, and only those.
  // The database lets exactly that section's functions accept it (20261107210000_console_business_requests.sql).
  himmih_business: 'himmih_business',
};

/** The console's sections, in the order the menu shows them (the owner, 2026-10-25). */
const CONSOLE_GROUPS = [
  { key: 'overview', label: 'consoleGroupOverview' },
  { key: 'moderation', label: 'consoleGroupModeration' },
  { key: 'people', label: 'consoleGroupPeople' },
  { key: 'content', label: 'consoleGroupContent' },
  { key: 'platform', label: 'consoleGroupPlatform' },
] as const;

/**
 * Every tab once: its section, icon, menu label and page heading. The menu, the phone's top bar and
 * the heading all read this list, so a tab can never be named differently in two places.
 */
interface ConsoleTab {
  id: string;
  group: typeof CONSOLE_GROUPS[number]['key'];
  icon: typeof Home;
  label: string;
  fallback: string;
  /** The heading when it differs from the menu label. */
  title?: string;
  desc?: string;
  descFallback?: string;
}
const CONSOLE_TABS: readonly ConsoleTab[] = [
  { id: 'home', group: 'overview', icon: Home, label: 'tabHome', fallback: 'Início' },
  { id: 'geral', group: 'overview', icon: BarChart3, label: 'tabAnalyticsGeral', fallback: 'Geral' },
  { id: 'postapprovals', group: 'moderation', icon: CheckCircle2, label: 'tabApprovals', fallback: 'Aprovações', desc: 'adminApprovalsDesc', descFallback: 'Reveja e aprove publicações e páginas de negócio antes de ficarem públicas.' },
  { id: 'reports', group: 'moderation', icon: AlertTriangle, label: 'tabReports', fallback: 'Denúncias', desc: 'adminReportsDesc' },
  { id: 'verifications', group: 'moderation', icon: BadgeCheck, label: 'tabVerifications', fallback: 'Verificações', desc: 'verifyAdminTabDesc', descFallback: 'Pedidos de verificação dos especialistas: quem são, de onde pediram, e a decisão.' },
  { id: 'activations', group: 'moderation', icon: Globe, label: 'tabActivations', fallback: 'Ativações', desc: 'adminActivationsDesc' },
  { id: 'shorts', group: 'moderation', icon: Clapperboard, label: 'shorts', fallback: 'Shorts' },
  { id: 'badreviews', group: 'moderation', icon: ThumbsDown, label: 'tabBadReviews', fallback: 'Más avaliações', desc: 'adminBadReviewsDesc' },
  { id: 'users', group: 'people', icon: Users, label: 'tabUsers', fallback: 'Utilizadores', desc: 'adminUsersDesc' },
  { id: 'businesses', group: 'people', icon: Building2, label: 'tabBusinesses', fallback: 'Negócios', desc: 'adminBusinessesDesc' },
  { id: 'employees', group: 'people', icon: UserCog, label: 'tabEmployees', fallback: 'Funcionários', desc: 'adminEmployeesDesc' },
  { id: 'leadership', group: 'people', icon: Crown, label: 'tabLeadership', fallback: 'Liderança', desc: 'adminLeadershipDesc' },
  { id: 'deactivated', group: 'people', icon: Ban, label: 'tabDeactivated', fallback: 'Desativados', desc: 'adminDeactivatedDesc' },
  { id: 'publicity', group: 'content', icon: FileText, label: 'tabPublicity', fallback: 'Histórias', desc: 'adminPublicityDesc' },
  { id: 'scholarships', group: 'content', icon: BookOpen, label: 'tabScholarships', fallback: 'Bolsas', desc: 'adminScholarshipsDesc' },
  { id: 'blog', group: 'content', icon: Edit, label: 'tabBlog', fallback: 'Blog', desc: 'adminBlogDesc' },
  { id: 'messages', group: 'content', icon: MessageSquare, label: 'tabMessages', fallback: 'Mensagens', desc: 'adminMessagesDesc' },
  { id: 'panfiloai', group: 'platform', icon: Zap, label: 'tabPanfiloAI', fallback: 'Panfilo.ai', desc: 'adminPanfiloDesc' },
  { id: 'credits', group: 'platform', icon: Sparkles, label: 'adminCreditsTab', fallback: 'Créditos', title: 'aiCredits', desc: 'adminCreditsSubtitle' },
  { id: 'service_payment', group: 'platform', icon: CalendarCheck, label: 'adminServicePaymentTab', fallback: 'Service Payment', title: 'Service Payment', desc: 'adminServicePaymentDesc', descFallback: 'Pedidos, confirmados, concluídos e não concluídos de mentorias e serviços.' },
  { id: 'himmih_business', group: 'platform', icon: Briefcase, label: 'tabHimmihBusiness', fallback: 'HIMMIH Business', desc: 'himmihBusinessTabDesc' },
  { id: 'paths', group: 'platform', icon: Compass, label: 'pathsTab', fallback: 'Paths', desc: 'pathsTabDesc', descFallback: 'Saúde do motor de intenção, calibração de limiares e cobertura de conteúdo.' },
  { id: 'backups', group: 'platform', icon: HardDrive, label: 'backupsTab', fallback: 'Backups', desc: 'backupsTabDesc', descFallback: 'Cópias encriptadas no R2 privado, runs e restore test. Só administradores.' },
  { id: 'financial', group: 'platform', icon: Landmark, label: 'finTab', fallback: 'Financeiro', desc: 'finTabDesc', descFallback: 'Preços, receita, contas bancárias, colaboradores e definições financeiras.' },
];

/** Unique channel names: a re-subscribe must never be handed the channel still closing. */
let adminChatChannelSerial = 0;

interface CurrencySales { currency: string; cents: number }
/** What the revenue figure reads of a purchase. `reversed_cents` arrives with the card payments migration and is not in the generated types yet, so the row is stated here. */
interface PurchaseSalesRow { amount_cents: number | null; credits_amount: number | null; currency: string | null; reversed_cents: number | null }

/**
 * Card sales per currency, net of what was refunded. A refunded purchase stays `completed` and carries
 * `reversed_cents`, and after the catalogue moves currencies a plain sum would add dollars to euros, so
 * there is one number per currency and never a total across them.
 */
function netSalesByCurrency(rows: ReadonlyArray<PurchaseSalesRow>): CurrencySales[] {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const currency = (row.currency || 'usd').toLowerCase();
    totals.set(currency, (totals.get(currency) ?? 0) + (row.amount_cents || 0) - (row.reversed_cents || 0));
  }
  return totals.size === 0 ? [{ currency: 'usd', cents: 0 }] : [...totals].map(([currency, cents]) => ({ currency, cents }));
}

export function AdminPage() {
  const { t, translateValue, language } = useLanguage();
  const { addToast } = useToast();
  const { worker, session } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = (searchParams.get('tab') || 'geral') as 'home' | 'geral' | 'users' | 'businesses' | 'employees' | 'leadership' | 'activations' | 'publicity' | 'deactivated' | 'messages' | 'reports' | 'postapprovals' | 'scholarships' | 'panfiloai' | 'blog' | 'credits' | 'service_payment' | 'badreviews' | 'financial' | 'shorts' | 'paths' | 'backups' | 'verifications' | 'himmih_business';
  // Memoised deliberately: queryKeys.admin.page() builds a fresh array on every
  // call, and this key is a dependency of both the warm-restore effect and the
  // snapshot-write effect below. Unmemoised, its identity changed on every
  // render, so those two effects fired on every render and traded snapshots
  // back and forth — a permanent re-render loop that starved the main thread
  // (blank charts, stat cards frozen mid fade-in, the whole panel juddering).
  const adminPageKey = useMemo(
    () => queryKeys.admin.page(session?.user.id, activeTab),
    [session?.user.id, activeTab],
  );
  const cachedAdminPage = queryClient.getQueryData<any>(adminPageKey);
  const setActiveTab = (tab: string) => {
    setSearchParams({ tab });
  };
  const [approvalSection, setApprovalSection] = useState<'posts' | 'business' | 'services' | 'menus' | 'accommodations'>('posts');
  const [approvalPendingCounts, setApprovalPendingCounts] = useState<Record<string, number>>(() => cachedAdminPage?.approvalPendingCounts || {});
  const [activationRequests, setActivationRequests] = useState<any[]>(() => cachedAdminPage?.activationRequests || []);
  const [chatUsers, setChatUsers] = useState<any[]>(() => cachedAdminPage?.chatUsers || []);
  const [scholarships, setScholarships] = useState<any[]>(() => cachedAdminPage?.scholarships || []);
  const [aiInstructions, setAiInstructions] = useState<any[]>(() => cachedAdminPage?.aiInstructions || []);
  const [instructionUsage, setInstructionUsage] = useState<any[]>(() => cachedAdminPage?.instructionUsage || []);

  const usageByInstruction = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of instructionUsage) {
      counts.set(row.instruction_title, (counts.get(row.instruction_title) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name: name.length > 28 ? `${name.slice(0, 28)}…` : name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);
  }, [instructionUsage]);

  const usageByFeature = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of instructionUsage) {
      counts.set(row.ai_feature, (counts.get(row.ai_feature) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([feature, count]) => ({ name: BRAIN_FEATURE_LABELS[feature] ? t(BRAIN_FEATURE_LABELS[feature]) : feature, count }))
      .sort((a, b) => b.count - a.count);
  }, [instructionUsage, t]);

  // What Panfilo.ai really reads: the selection the Worker and the journey page make
  // (src/lib/panfiloBrain.ts), so this screen never shows an instruction as used when it is not.
  const brainSelection = useMemo(
    () => selectBrainInstructions((aiInstructions as BrainInstruction[]).filter((inst: any) => inst.is_active === true)),
    [aiInstructions],
  );
  const brainReadIds = useMemo(() => new Set(brainSelection.included.map((inst) => inst.id)), [brainSelection]);
  const formatCount = (n: number) => n.toLocaleString(language);


  const [selectedInstruction, setSelectedInstruction] = useState<any>(null);
  const [showInstructionModal, setShowInstructionModal] = useState(false);
  const [aiInstructionForm, setAiInstructionForm] = useState({
    title: '',
    category: 'general',
    content: '',
    is_active: true,
    metadata: {}
  });
  // Before saving, what the text being edited does to the brain: its size, whether it fits,
  // and which instructions Panfilo would stop reading because of it.
  const instructionDraftEffect = useMemo(() => {
    if (!showInstructionModal) return null;
    const draft: BrainInstruction = {
      id: selectedInstruction?.id,
      title: aiInstructionForm.title,
      category: aiInstructionForm.category,
      content: aiInstructionForm.content,
      // A new instruction is the newest, so it is read last and can never push another out.
      created_at: selectedInstruction?.created_at ?? null,
    };
    const others = (aiInstructions as BrainInstruction[]).filter(
      (inst: any) => inst.is_active === true && inst.id !== selectedInstruction?.id,
    );
    const after = selectBrainInstructions(aiInstructionForm.is_active ? [...others, draft] : others);
    return {
      chars: brainInstructionChars(draft),
      usedChars: after.usedChars,
      fits: !aiInstructionForm.is_active || after.included.includes(draft),
      pushedOut: after.omitted.filter((inst) => inst !== draft && brainReadIds.has(inst.id)),
    };
  }, [showInstructionModal, selectedInstruction, aiInstructionForm, aiInstructions, brainReadIds]);

  // --- AI credits management ---
  const [creditWallets, setCreditWallets] = useState<any[]>(() => cachedAdminPage?.creditWallets || []);
  const [creditPackages, setCreditPackages] = useState<any[]>(() => cachedAdminPage?.creditPackages || []);
  const [creditCosts, setCreditCosts] = useState<any[]>(() => cachedAdminPage?.creditCosts || []);
  const [creditStats, setCreditStats] = useState<{ salesByCurrency: CurrencySales[]; creditsSold: number; creditsUsed: number }>({
    salesByCurrency: netSalesByCurrency([]),
    creditsSold: 0,
    creditsUsed: 0,
  });
  const [creditAdjustTarget, setCreditAdjustTarget] = useState<any>(null);
  const [creditAdjustAmount, setCreditAdjustAmount] = useState('');
  const [creditAdjustReason, setCreditAdjustReason] = useState('');
  const [creditSearch, setCreditSearch] = useState('');
  const [showPackageModal, setShowPackageModal] = useState(false);
  const [editingPackage, setEditingPackage] = useState<any>(null);
  // Pending manual pack-purchase requests — same "confirm the bank transfer in chat, then
  // fulfill here" flow as AI plan subscriptions, just for one-off credit packs.
  const [creditPurchaseRequests, setCreditPurchaseRequests] = useState<CreditPurchaseRequest[]>(() => cachedAdminPage?.creditPurchaseRequests || []);
  const [fulfillingRequest, setFulfillingRequest] = useState<CreditPurchaseRequest | null>(null);
  const [fulfillNote, setFulfillNote] = useState('');
  const [packageForm, setPackageForm] = useState({
    name: '',
    credits_amount: 100,
    price_cents: 500,
    currency: 'usd',
    is_active: true,
    sort_order: 0,
  });

  // Horizontal sub-tabs for the Credits admin tab — one screen per concern
  // instead of one long scroll (balances / plans / requests / costs / packages).
  type CreditsSection = 'balances' | 'ai_plans' | 'pending_subs' | 'active_subs' | 'costs' | 'metering' | 'packages' | 'pending_purchases' | 'card_payments';
  const [creditsSection, setCreditsSection] = useState<CreditsSection>('balances');
  type PanfiloSection = 'brain' | 'scrapers';
  const [panfiloSection, setPanfiloSection] = useState<PanfiloSection>('brain');

  // Same sub-tab treatment for Desativados (users vs. businesses) and Geral
  // (charts grouped by concern instead of one long scroll).

  // --- AI plans (the allowance layer: session/week allowances) + manual subscriptions ---
  const [aiPlans, setAiPlans] = useState<AiPlan[]>(() => cachedAdminPage?.aiPlans || []);
  const [aiPendingRequests, setAiPendingRequests] = useState<AiSubscriptionRequestRow[]>(() => cachedAdminPage?.aiPendingRequests || []);
  // One search for both request queues: part of a transfer reference (HP-/HK-, as on the bank statement), a name or an e-mail.
  const [requestSearch, setRequestSearch] = useState('');
  const shownPendingRequests = aiPendingRequests.filter((req) => matchesPaymentSearch(requestSearch, req.reference, req.user?.full_name, req.user?.email));
  const shownPurchaseRequests = creditPurchaseRequests.filter((req) => matchesPaymentSearch(requestSearch, req.reference, req.user?.full_name, req.user?.email));
  // The bank-transfer evidence of the requests on screen (date, time, place, selfie): read only while that queue is open,
  // since the database records every staff read of it.
  const transferEvidence = useAdminTransferEvidence(activeTab !== 'credits' ? []
    : creditsSection === 'pending_subs' ? shownPendingRequests.map((req) => req.reference)
    : creditsSection === 'pending_purchases' ? shownPurchaseRequests.map((req) => req.reference) : []);
  const [aiActiveSubscriptions, setAiActiveSubscriptions] = useState<AiSubscriptionRow[]>(() => cachedAdminPage?.aiActiveSubscriptions || []);
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [editingPlan, setEditingPlan] = useState<AiPlan | null>(null);
  const emptyPlanForm = {
    code: '',
    name: '',
    price_amount: 0,
    currency: 'EUR',
    billing_interval: 'monthly' as AiBillingInterval,
    session_window_hours: 5,
    session_limit: 0,
    weekly_limit: 0,
    weekly_advanced_limit: 0,
    included_credits: 0,
    description_pt: '',
    description_en: '',
    perks_pt: '',
    perks_en: '',
    is_active: true,
    is_default: false,
    sort_order: 100,
  };
  const [planForm, setPlanForm] = useState(emptyPlanForm);
  // A pending request being turned into a live subscription — cycles defaults to what the user
  // asked for, but staff can adjust it before confirming (e.g. the user paid for 2 quarters).
  const [activatingRequest, setActivatingRequest] = useState<AiSubscriptionRequestRow | null>(null);
  const [activateCycles, setActivateCycles] = useState('1');
  const [activateNote, setActivateNote] = useState('');

  // Blog Management States
  const [blogPosts, setBlogPosts] = useState<any[]>(() => cachedAdminPage?.blogPosts || []);
  const [showCreateBlogModal, setShowCreateBlogModal] = useState(false);
  const [editingBlogPost, setEditingBlogPost] = useState<any>(null);
  const [blogForm, setBlogForm] = useState({
    title: '',
    slug: '',
    summary: '',
    content: '',
    cover_image: '',
    category: 'Geral',
    author_name: 'Equipe HIMMIH TRIP',
    read_time: 5,
    is_published: true
  });

  const handleSaveAiInstruction = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setActionLoading(true);
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const payload = {
        ...aiInstructionForm,
        updated_at: new Date().toISOString()
      };

      if (selectedInstruction) {
        const { error } = await supabase
          .from('journey_ai_instructions')
          .update(payload)
          .eq('id', selectedInstruction.id);
        if (error) throw error;
        addToast(t('toastInstructionUpdated'), 'success');
      } else {
        const { error } = await supabase
          .from('journey_ai_instructions')
          .insert([payload]);
        if (error) throw error;
        addToast(t('toastNewInstructionAdded'), 'success');
      }

      setShowInstructionModal(false);
      setAiInstructionForm({ title: '', category: 'general', content: '', is_active: true, metadata: {} });
      setSelectedInstruction(null);
      fetchData();
    } catch (err: any) {
      console.error('Error saving AI instruction:', err);
      addToast(t('errSaveInstructionPrefix') + err.message, 'error');
    } finally {
      setActionLoading(false);
    }
  };

  // --- AI credits: adjust a user's balance through the admin-only RPC. The RPC re-checks
  // is_admin() server-side, so this is enforced in the DB, not just hidden in the UI. ---
  const handleAdjustCredits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creditAdjustTarget) return;
    const amount = parseInt(creditAdjustAmount, 10);
    if (!Number.isFinite(amount) || amount === 0) {
      addToast('Indica um valor diferente de zero.', 'error');
      return;
    }
    if (creditAdjustReason.trim().length < 3) {
      addToast(t('toastGiveAdjustmentReason'), 'error');
      return;
    }
    try {
      setActionLoading(true);
      const { error } = await supabase.rpc('admin_grant_credits', {
        p_user_id: creditAdjustTarget.id,
        p_amount: amount,
        p_reason: creditAdjustReason.trim(),
      });
      if (error) throw error;
      addToast(t('adminCreditsAdjusted'), 'success');
      setCreditAdjustTarget(null);
      setCreditAdjustAmount('');
      setCreditAdjustReason('');
      fetchData();
    } catch (err: any) {
      console.error('Error adjusting credits:', err);
      addToast(err.message || 'Erro ao ajustar créditos.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSavePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    // `!(x >= 20)` (rather than `x < 20`) also catches NaN from a cleared/invalid input —
    // every comparison with NaN is false, so `NaN < 20` would otherwise slip past this guard.
    if (!(Number(packageForm.credits_amount) >= 20)) {
      addToast(t('adminCreditsMinError'), 'error');
      return;
    }
    if (!(Number(packageForm.price_cents) > 0)) {
      addToast(t('adminPriceInvalidError'), 'error');
      return;
    }
    try {
      setActionLoading(true);
      const payload = {
        name: packageForm.name.trim(),
        credits_amount: Number(packageForm.credits_amount),
        price_cents: Number(packageForm.price_cents),
        currency: packageForm.currency.trim().toLowerCase() || 'usd',
        is_active: packageForm.is_active,
        sort_order: Number(packageForm.sort_order) || 0,
      };
      if (editingPackage) {
        const { error } = await supabase.from('ai_credit_packages').update(payload).eq('id', editingPackage.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('ai_credit_packages').insert([payload]);
        if (error) throw error;
      }
      addToast(t('toastPackageSaved'), 'success');
      setShowPackageModal(false);
      setEditingPackage(null);
      setPackageForm({ name: '', credits_amount: 100, price_cents: 500, currency: 'usd', is_active: true, sort_order: 0 });
      fetchData();
    } catch (err: any) {
      console.error('Error saving credit package:', err);
      addToast(err.message || 'Erro ao guardar pacote.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleTogglePackage = async (pkg: any) => {
    try {
      const { error } = await supabase
        .from('ai_credit_packages')
        .update({ is_active: !pkg.is_active })
        .eq('id', pkg.id);
      if (error) throw error;
      fetchData();
    } catch (err: any) {
      addToast(err.message || 'Erro ao atualizar pacote.', 'error');
    }
  };

  const handleUpdateCost = async (featureKey: string, newCost: number) => {
    if (!Number.isFinite(newCost) || newCost < 1) {
      addToast(t('toastCostMinOneCredit'), 'error');
      return;
    }
    try {
      const { error } = await supabase
        .from('ai_credit_costs')
        .update({ credit_cost: newCost })
        .eq('feature_key', featureKey);
      if (error) throw error;
      addToast('Custo atualizado.', 'success');
      fetchData();
    } catch (err: any) {
      addToast(err.message || 'Erro ao atualizar custo.', 'error');
    }
  };

  // --- AI plans: create/edit a session+week+advanced allowance tier. Reused for both "new" and
  // "edit" — passing the existing plan's id (or null) is what upsertPlan() branches on. ---
  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setActionLoading(true);
      await upsertAiPlan({
        id: editingPlan?.id ?? null,
        code: planForm.code.trim(),
        name: planForm.name.trim(),
        priceAmount: Number(planForm.price_amount) || 0,
        currency: planForm.currency.trim().toUpperCase() || 'EUR',
        billingInterval: planForm.billing_interval,
        sessionWindowHours: Number(planForm.session_window_hours) || 5,
        sessionLimit: Number(planForm.session_limit) || 0,
        weeklyLimit: Number(planForm.weekly_limit) || 0,
        weeklyAdvancedLimit: Number(planForm.weekly_advanced_limit) || 0,
        includedCredits: Number(planForm.included_credits) || 0,
        descriptionPt: planForm.description_pt.trim() || null,
        descriptionEn: planForm.description_en.trim() || null,
        perksPt: planForm.perks_pt.trim() || null,
        perksEn: planForm.perks_en.trim() || null,
        isActive: planForm.is_active,
        isDefault: planForm.is_default,
        sortOrder: Number(planForm.sort_order) || 100,
      });
      addToast(t('aiPlanSaved'), 'success');
      setShowPlanModal(false);
      setEditingPlan(null);
      setPlanForm(emptyPlanForm);
      fetchData();
    } catch (err: any) {
      console.error('Error saving AI plan:', err);
      addToast(err.message || 'Erro ao guardar plano.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleTogglePlan = async (plan: AiPlan) => {
    try {
      await setAiPlanActive(plan.id, !plan.is_active);
      fetchData();
    } catch (err: any) {
      addToast(err.message || 'Erro ao atualizar plano.', 'error');
    }
  };

  // Turns a pending "I want this plan" request into a live subscription. Only reachable after
  // staff have confirmed the bank transfer in the support chat (§ manual payment flow) — this
  // action itself never touches money, it only grants the plan access.
  const handleActivateSubscriptionRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activatingRequest) return;
    const cycles = parseInt(activateCycles, 10);
    if (!Number.isFinite(cycles) || cycles < 1) {
      addToast(t('aiInvalidCycles'), 'error');
      return;
    }
    try {
      setActionLoading(true);
      await activateAiSubscription({
        userId: activatingRequest.user_id,
        planId: activatingRequest.plan_id,
        cycles,
        requestId: activatingRequest.id,
        note: activateNote.trim() || null,
      });
      addToast(t('aiSubscriptionActivated'), 'success');
      setActivatingRequest(null);
      setActivateCycles('1');
      setActivateNote('');
      fetchData();
    } catch (err: any) {
      console.error('Error activating AI subscription:', err);
      addToast(err.message || 'Erro ao ativar subscrição.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRejectSubscriptionRequest = async (requestId: string) => {
    try {
      setActionLoading(true);
      await rejectAiSubscriptionRequest(requestId);
      addToast(t('aiRequestRejected'), 'info');
      fetchData();
    } catch (err: any) {
      addToast(err.message || 'Erro ao rejeitar pedido.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  // Credits the wallet with the pack's current credits_amount. Only reachable after staff have
  // confirmed the bank transfer in the support chat — mirrors handleActivateSubscriptionRequest.
  const handleFulfillPurchaseRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fulfillingRequest) return;
    try {
      setActionLoading(true);
      await fulfillPurchaseRequest({
        userId: fulfillingRequest.user_id,
        packageId: fulfillingRequest.package_id,
        requestId: fulfillingRequest.id,
        note: fulfillNote.trim() || null,
      });
      addToast(t('aiCreditPurchaseFulfilled'), 'success');
      setFulfillingRequest(null);
      setFulfillNote('');
      fetchData();
    } catch (err: any) {
      console.error('Error fulfilling credit purchase request:', err);
      addToast(err.message || 'Erro ao confirmar compra.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRejectPurchaseRequest = async (requestId: string) => {
    try {
      setActionLoading(true);
      await rejectPurchaseRequest(requestId);
      addToast(t('aiRequestRejected'), 'info');
      fetchData();
    } catch (err: any) {
      addToast(err.message || 'Erro ao rejeitar pedido.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleCancelAiSubscription = async (sub: AiSubscriptionRow) => {
    // A card subscription ends now with no refund; the money goes back from the Card payments tab, so staff are told before it happens.
    if (sub.source === 'card' && !confirm(t('adminSubscriptionCancelCard'))) return;
    try {
      setActionLoading(true);
      await cancelAiSubscription(sub.user_id, 'Cancelled by admin');
      addToast(t('aiSubscriptionCancelled'), 'info');
      fetchData();
    } catch (err: any) {
      addToast(err.message || 'Erro ao cancelar subscrição.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteAiInstruction = async (id: string) => {
    if (!confirm(t('confirmDeleteMemory'))) return;
    try {
      const { error } = await supabase.from('journey_ai_instructions').delete().eq('id', id);
      if (error) throw error;
      addToast(t('toastMemoryRemoved'), 'success');
      fetchData();
    } catch (err: any) {
      addToast(t('errRemovePrefix') + err.message, 'error');
    }
  };

  const [loading, setLoading] = useState(() => !cachedAdminPage);
  const [selectedUser, setSelectedUser] = useState<any>(null);
  // Id of the user whose full profile is open in the users tab (null = show the list).
  const [detailUserId, setDetailUserId] = useState<string | null>(null);
  const [usersVersion, setUsersVersion] = useState(0);
  // Same pattern for the businesses tab.
  const [detailBusinessId, setDetailBusinessId] = useState<string | null>(null);
  const [businessesVersion, setBusinessesVersion] = useState(0);
  const [badReviewPages, setBadReviewPages] = useState<any[]>([]);
  const [badReviewsModal, setBadReviewsModal] = useState<{ businessId: string; businessName: string } | null>(null);
  const [badReviewsList, setBadReviewsList] = useState<any[]>([]);
  const [loadingBadReviews, setLoadingBadReviews] = useState(false);

  // Reviews are publicly readable (reviews_public_select), so this is a plain filtered
  // fetch — no extra RPC needed, unlike the cross-business ranking in admin_business_review_stats.
  const openBadReviewsModal = async (businessId: string, businessName: string) => {
    setBadReviewsModal({ businessId, businessName });
    setLoadingBadReviews(true);
    try {
      const { data, error } = await supabase
        .from('reviews')
        .select('id, rating, comment, created_at, user:profiles_private!reviews_user_id_fkey(id, full_name, email, avatar_url)')
        .eq('business_id', businessId)
        .lte('rating', 2)
        .order('created_at', { ascending: false });
      if (error) throw error;
      setBadReviewsList(data || []);
    } catch (err) {
      console.error('Error fetching bad reviews:', err);
      setBadReviewsList([]);
    } finally {
      setLoadingBadReviews(false);
    }
  };
  const [adminMessage, setAdminMessage] = useState('');
  const [replyingTo, setReplyingTo] = useState<any>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const { requestCrop, cropper } = useImageCropper();
  const [actionLoading, setActionLoading] = useState(false);
  const [deactivationMonths, setDeactivationMonths] = useState(1);

  // "Send Bank Details" (§16-17): server-side payment-assistance flag for the
  // selected support conversation. Gates the user-facing "Pay" button — the
  // frontend toggle here is convenience only, fin_set_payment_assistance
  // re-checks admin/finance authorization on every call.
  const [paymentAssistanceActive, setPaymentAssistanceActive] = useState(false);
  const [togglingPaymentAssistance, setTogglingPaymentAssistance] = useState(false);

  useEffect(() => {
    if (!selectedUser?.id) { setPaymentAssistanceActive(false); return; }
    supabase
      .from('payment_assistance_sessions')
      .select('active')
      .eq('user_id', selectedUser.id)
      .maybeSingle()
      .then(({ data }) => setPaymentAssistanceActive(Boolean((data as { active?: boolean } | null)?.active)));
  }, [selectedUser?.id]);

  const togglePaymentAssistance = async () => {
    if (!selectedUser?.id) return;
    setTogglingPaymentAssistance(true);
    try {
      const { data, error } = await supabase.rpc('fin_set_payment_assistance', {
        p_user_id: selectedUser.id,
        p_active: !paymentAssistanceActive,
      });
      if (error) throw error;
      const result = data as { ok: boolean };
      if (!result?.ok) throw new Error('failed');
      setPaymentAssistanceActive((v) => !v);
      addToast(
        !paymentAssistanceActive
          ? (t('finPaymentAssistanceOn') || 'Detalhes bancários disponibilizados a este utilizador.')
          : (t('finPaymentAssistanceOff') || 'Detalhes bancários já não estão disponíveis nesta conversa.'),
        'success'
      );
    } catch (err: any) {
      addToast(err?.message || t('finGenericError') || 'Erro ao alterar a assistência de pagamento.', 'error');
    } finally {
      setTogglingPaymentAssistance(false);
    }
  };
  const [showDeactivateModal, setShowDeactivateModal] = useState(false);
  const [showCreateScholarshipModal, setShowCreateScholarshipModal] = useState(false);
  const [deactivationType, setDeactivationType] = useState<'user' | 'business'>('user');
  const [targetId, setTargetId] = useState<string | null>(null);
  const [targetOwnerId, setTargetOwnerId] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(() =>
    session ? session.user.email === 'edximmigration7@gmail.com' : null,
  );

  useEffect(() => {
    setIsAdmin(session ? session.user.email === 'edximmigration7@gmail.com' : null);
  }, [session]);

  // Layered on top of isAdmin rather than replacing it: the admin path is
  // unchanged, a worker is anyone (non-admin) with an active row in
  // `workers` (from AuthContext, already resolved by the time this page
  // renders). Every server-side action a worker can reach is independently
  // gated by worker_has_permission() — this only decides what the UI shows.
  const access: 'admin' | 'worker' | 'denied' | null =
    isAdmin === null ? null : isAdmin ? 'admin' : worker ? 'worker' : 'denied';

  // 'home' (shift clock + own activity) is available to every worker
  // unconditionally, not tied to any of the four module permissions — put
  // first so it's also the default landing tab (see the guard effect below).
  const workerPermittedTabs = useMemo(
    () => (worker ? ['home', ...Object.entries(WORKER_TAB_PERMISSION).filter(([, perm]) => worker.permissions.includes(perm)).map(([tab]) => tab)] : []),
    [worker]
  );

  const [menuOpen, setMenuOpen] = useState(false);
  // The menu's queue counts come from the dashboard's own read, under the same key as AdminOverview,
  // so the two never ask twice; only for whoever may read that dashboard.
  const overview = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.admin.overview(session?.user.id),
    queryFn: fetchAdminDashboardOverview,
    enabled: access === 'admin' || workerPermittedTabs.includes('geral'),
  });

  // Which tab the state variables below currently hold data for. The
  // snapshot written to the cache is a union of every tab's data, so writing it
  // under the wrong tab's key is not harmless: switching to a tab for the first
  // time used to write the PREVIOUS tab's data under the new tab's key (the
  // write effect runs in the same commit as the effect that starts the fetch,
  // one beat before `loading` flips), and that snapshot is persisted. A later
  // visit then found a warm entry, restored another tab's data and skipped the
  // fetch entirely — the section opening on stale content with no spinner.
  const loadedTabRef = React.useRef<string | null>(null);

  useEffect(() => {
    if (access === 'admin' || access === 'worker') {
      const warm = queryClient.getQueryData<any>(adminPageKey);
      if (warm) {
        loadedTabRef.current = activeTab;
        setApprovalPendingCounts(warm.approvalPendingCounts || {});
        setActivationRequests(warm.activationRequests || []);
        setChatUsers(warm.chatUsers || []);
        setScholarships(warm.scholarships || []);
        setAiInstructions(warm.aiInstructions || []);
        setInstructionUsage(warm.instructionUsage || []);
        setCreditWallets(warm.creditWallets || []);
        setCreditPackages(warm.creditPackages || []);
        setCreditCosts(warm.creditCosts || []);
        setCreditPurchaseRequests(warm.creditPurchaseRequests || []);
        setAiPlans(warm.aiPlans || []);
        setAiPendingRequests(warm.aiPendingRequests || []);
        setAiActiveSubscriptions(warm.aiActiveSubscriptions || []);
        setBlogPosts(warm.blogPosts || []);
        setBadReviewPages(warm.badReviewPages || []);
        setLoading(false);
        return;
      }
      fetchData();
    }
  }, [activeTab, access, adminPageKey, queryClient]);

  useEffect(() => {
    if (loading || (access !== 'admin' && access !== 'worker')) return;
    // Only snapshot state that actually belongs to the tab this key names —
    // see loadedTabRef above. A fetch still in flight (or one that resolved
    // after the user moved on) leaves this mismatched, and the write is skipped
    // until its own results land.
    if (loadedTabRef.current !== activeTab) return;
    queryClient.setQueryData(adminPageKey, {
      approvalPendingCounts, activationRequests, chatUsers,
      scholarships, aiInstructions, instructionUsage,
      creditWallets, creditPackages, creditCosts,
      creditPurchaseRequests, aiPlans, aiPendingRequests, aiActiveSubscriptions,
      blogPosts, badReviewPages,
    });
  }, [
    loading, access, activeTab, adminPageKey, queryClient,
    approvalPendingCounts, activationRequests, chatUsers, scholarships,
    aiInstructions, instructionUsage, creditWallets,
    creditPackages, creditCosts, creditPurchaseRequests, aiPlans,
    aiPendingRequests, aiActiveSubscriptions, blogPosts, badReviewPages,
  ]);

  // A worker can only ever land on a tab their permissions map to — reachable
  // by the sidebar (which only renders permitted buttons) or a bookmarked/
  // hand-edited `?tab=` query param alike, so this is checked here rather
  // than only at the point the sidebar buttons are drawn.
  useEffect(() => {
    if (access !== 'worker') return;
    if (workerPermittedTabs.length === 0) return;
    if (!workerPermittedTabs.includes(activeTab)) {
      setActiveTab(workerPermittedTabs[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access, activeTab, workerPermittedTabs]);

  // Close a detail view when its own tab is left — but not when another tab opens it
  // (the business page cross-links into a user profile by switching tabs).
  const previousTabRef = React.useRef(activeTab);
  useEffect(() => {
    const previous = previousTabRef.current;
    previousTabRef.current = activeTab;
    if (previous === activeTab) return;
    if (previous === 'users') setDetailUserId(null);
    if (previous === 'businesses') setDetailBusinessId(null);
  }, [activeTab]);

  useEffect(() => {
    if (selectedUser) {
      fetchMessages(selectedUser.id);
      
      // The open support conversation. Inserts arrive on that member's private
      // topic (staff with the messages permission may join it; a member may join
      // only their own). DELETE stays postgres_changes: Realtime cannot filter a
      // deleted row, the listener is staff-only, and it carries nothing but an id.
      // A cleanup of old messages is not broadcast.
      let cancelled = false;
      let inserts: Awaited<ReturnType<typeof openInsertChannel>> | null = null;
      void openInsertChannel(supportBroadcastTopic(selectedUser.id), (row) => {
        setMessages(prev => (prev.some(m => m.id === row.id) ? prev : [...prev, row]));
      }).then((channel) => {
        if (cancelled) {
          void supabase.removeChannel(channel);
          return;
        }
        inserts = channel;
      });
      const deleted = supabase
        .channel(`admin_chat_delete_${selectedUser.id}_${(adminChatChannelSerial += 1)}`)
        .on('postgres_changes', {
          event: 'DELETE',
          schema: 'public',
          table: 'admin_user_messages'
        }, (payload) => {
          setMessages(prev => prev.filter(m => m.id !== payload.old.id));
        })
        .subscribe();

      return () => {
        cancelled = true;
        if (inserts) void supabase.removeChannel(inserts);
        void supabase.removeChannel(deleted);
      };
    }
  }, [selectedUser]);

  if (access === 'denied') {
    return (
      <div className="ui-page min-h-screen bg-background flex items-center justify-center p-6 text-foreground">
        <div className="text-center">
          <Shield size={64} className="text-accent mx-auto mb-6" />
          <h1 className="text-2xl font-bold mb-2">{t('accessDenied')}</h1>
          <p className="text-slate-400">{t('noPermissionViewPage')}</p>
        </div>
      </div>
    );
  }

  if (access === null) {
    return <AdminDashboardSkeleton />;
  }

  const fetchData = async () => {
    try {
      setLoading(!queryClient.getQueryData(adminPageKey));
      if (activeTab === 'activations') {
        const { data, error } = await supabase
          .from('activation_requests')
          .select('*, user:profiles_private!activation_requests_profiles_user_id_fkey(id, full_name, email), business:business_profiles!activation_requests_business_id_fkey(business_name)')
          .eq('status', 'pending')
          .order('created_at', { ascending: false });
        if (error) throw error;
        setActivationRequests(data || []);
      } else if (activeTab === 'messages') {
        // Fetch all unique users who have messages with admin
        const { data: { user: adminUser } } = await supabase.auth.getUser();
        if (!adminUser) return;

        const { data, error } = await supabase
          .from('admin_user_messages')
          .select('sender_id, receiver_id')
          .or(`sender_id.eq.${adminUser.id},receiver_id.eq.${adminUser.id}`);
        
        if (error) throw error;

        const userIds = new Set<string>();
        data?.forEach(msg => {
          if (msg.sender_id !== adminUser.id) userIds.add(msg.sender_id);
          if (msg.receiver_id !== adminUser.id) userIds.add(msg.receiver_id);
        });

        if (userIds.size > 0) {
          const { data: profiles, error: profileError } = await supabase
            .from('profiles_private')
            .select('*')
            .in('id', Array.from(userIds));
          
          if (profileError) throw profileError;
          setChatUsers(profiles || []);
        } else {
          setChatUsers([]);
        }
      } else if (activeTab === 'scholarships') {
        const { data, error } = await supabase
          .from('scholarships')
          .select('*')
          .order('created_at', { ascending: false });
        if (error) throw error;
        setScholarships(data || []);
      } else if (activeTab === 'blog') {
        try {
          const { data, error } = await supabase
            .from('blog_posts')
            // The list never needs an article's whole text: it is read when one is opened to edit.
            .select('id, title, slug, summary, cover_image, category, author_name, read_time, is_published, created_at')
            .order('created_at', { ascending: false });
          if (!error) {
            setBlogPosts(data || []);
          } else {
            console.warn('Could not load blog posts, using fallback defaults.');
            setBlogPosts([]);
          }
        } catch (err) {
          console.error('Error fetching blog posts:', err);
          setBlogPosts([]);
        }
      } else if (activeTab === 'postapprovals') {
        // Counts only — each section badges its own tab with how many are waiting, so the admin
        // knows where to look before opening one. One call: fin_pending_approval_modules counts the
        // five queues the same way the queues themselves filter them.
        const pending = new Map((await getPendingApprovalModules()).map((row) => [row.module, row.pending_count]));
        setApprovalPendingCounts({
          posts: pending.get('posts') ?? 0,
          business: pending.get('businesses') ?? 0,
          services: pending.get('services') ?? 0,
          menus: pending.get('menus') ?? 0,
          accommodations: pending.get('accommodations') ?? 0,
        });
      } else if (activeTab === 'panfiloai') {
        const { data, error } = await supabase
          .from('journey_ai_instructions')
          .select('*')
          .order('created_at', { ascending: false });
        if (error) {
          console.warn('AI Instructions table might not exist yet, creating initial structure if needed.');
        }
        setAiInstructions(data || []);

        const { data: usageData, error: usageError } = await supabase
          .from('journey_ai_instruction_usage')
          .select('instruction_title, ai_feature, created_at')
          .order('created_at', { ascending: false })
          .limit(5000);
        if (usageError) console.error('Error loading instruction usage:', usageError);
        setInstructionUsage(usageData || []);
      } else if (activeTab === 'badreviews') {
        // Aggregated server-side by an admin-only RPC, so the browser never pulls every review.
        const { data, error } = await supabase.rpc('admin_business_review_stats', {});
        if (error) throw error;
        setBadReviewPages(data || []);
      } else if (activeTab === 'credits') {
        // RLS lets admins read every wallet/purchase/transaction; non-admins only see their own.
        const [
          { data: wallets },
          { data: pkgs },
          { data: costRows },
          { data: completedPurchases },
          { data: usageTx },
          plansData,
          pendingRequestsData,
          activeSubsData,
          pendingPurchaseRequestsData,
        ] = await Promise.all([
          supabase
            .from('ai_credit_wallets')
            .select('*, profile:profiles_private!ai_credit_wallets_id_fkey(id, full_name, email, avatar_url)')
            .order('balance', { ascending: false }),
          supabase.from('ai_credit_packages').select('*').order('sort_order', { ascending: true }),
          supabase.from('ai_credit_costs').select('*').order('feature_key', { ascending: true }),
          supabase.from('ai_credit_purchases').select<string, PurchaseSalesRow>('amount_cents, credits_amount, currency, reversed_cents').eq('status', 'completed'),
          supabase.from('ai_credit_transactions').select('amount').eq('type', 'usage'),
          getAllPlansForAdmin(),
          getPendingSubscriptionRequests(),
          getActiveSubscriptions(),
          getPendingPurchaseRequests(),
        ]);

        setCreditWallets(wallets || []);
        setCreditPackages(pkgs || []);
        setCreditCosts(costRows || []);
        setCreditStats({
          salesByCurrency: netSalesByCurrency(completedPurchases || []),
          creditsSold: (completedPurchases || []).reduce((sum: number, p: any) => sum + (p.credits_amount || 0), 0),
          creditsUsed: (usageTx || []).reduce((sum: number, tx: any) => sum + Math.abs(tx.amount || 0), 0),
        });
        setAiPlans(plansData);
        setAiPendingRequests(pendingRequestsData);
        setAiActiveSubscriptions(activeSubsData);
        setCreditPurchaseRequests(pendingPurchaseRequestsData);
      }
    } catch (err) {
      console.error('Error fetching data:', err);
    } finally {
      // `activeTab` here is the tab this call was started for, which is what
      // the state now holds — deliberately not the tab the user may have moved
      // to in the meantime, so a late response cannot be snapshotted under it.
      loadedTabRef.current = activeTab;
      setLoading(false);
    }
  };


  // Decisions go through the staff_* server functions: they check who may decide, refuse a decision
  // someone else already took, and log it. A refusal says why; "already decided" reloads the list.
  const sayRefusal = (refusal: StaffActionRefusal) => {
    addToast(t(STAFF_REFUSAL_KEYS[refusal]), 'error');
    if (refusal === 'already_decided' || refusal === 'not_found') refreshAfterDecision();
  };

  // After a decision: the paged lists of people and pages, the open detail and the menu's counts
  // read again, and so does the tab that still loads through fetchData (activations, reports…).
  const refreshAfterDecision = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.admin.peopleLists(session?.user.id) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.admin.businessLists(session?.user.id) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.admin.overview(session?.user.id) });
    setUsersVersion((v) => v + 1);
    setBusinessesVersion((v) => v + 1);
    fetchData();
  };

  const handleUserAction = async (userId: string, action: 'delete' | 'ban' | 'activate' | 'deactivate') => {
    if (action === 'delete' && !confirm(t('staffConfirmDeleteUser'))) return;

    if (action === 'deactivate') {
      setDeactivationType('user');
      setTargetId(userId);
      setTargetOwnerId(userId);
      setShowDeactivateModal(true);
      return;
    }

    try {
      setActionLoading(true);
      // Routed through worker_manage_user (SECURITY DEFINER) rather than a
      // direct table write: `profiles` has no admin UPDATE/DELETE RLS policy
      // at all (only self-update), so this is also what makes admin ban/
      // activate/delete actually work, not just what lets workers do it.
      await workerManageUser(userId, action);
      refreshAfterDecision();
      addToast(t(action === 'delete' ? 'staffUserDeleted' : action === 'ban' ? 'staffUserBanned' : 'staffUserActivated'), 'success');
    } catch (err) {
      console.error(`Error performing ${action} on user:`, err);
      addToast(err instanceof HeldAccountError ? err.message : t('staffErrFailed'), 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeactivate = async (type: string, id: string, ownerId: string) => {
    setDeactivationType(type as any);
    setTargetId(id);
    setTargetOwnerId(ownerId);
    setShowDeactivateModal(true);
  };

  const handleBusinessAction = async (businessId: string, action: 'delete' | 'activate' | 'deactivate', ownerId?: string) => {
    if (action === 'deactivate') {
      setDeactivationType('business');
      setTargetId(businessId);
      setTargetOwnerId(ownerId || null);
      setShowDeactivateModal(true);
      return;
    }
    if (action === 'delete' && !confirm(t('staffConfirmDeleteBusiness'))) return;
    setActionLoading(true);
    try {
      const result = await setBusinessStatus(businessId, action);
      if ('refusal' in result) {
        sayRefusal(result.refusal);
        return;
      }
      refreshAfterDecision();
      addToast(t(action === 'delete' ? 'staffBusinessDeleted' : 'staffBusinessActivated'), 'success');
    } finally {
      setActionLoading(false);
    }
  };

  const confirmDeactivation = async () => {
    if (!targetId) return;
    try {
      setActionLoading(true);

      if (deactivationType === 'user') {
        await workerManageUser(targetId, 'deactivate', adminMessage, deactivationMonths);
      } else {
        const result = await setBusinessStatus(targetId, 'deactivate', adminMessage, deactivationMonths);
        if ('refusal' in result) {
          sayRefusal(result.refusal);
          return;
        }
      }

      setShowDeactivateModal(false);
      setAdminMessage('');
      refreshAfterDecision();
      addToast(t('staffDeactivated'), 'success');
    } catch (err) {
      console.error('Error deactivating:', err);
      addToast(err instanceof HeldAccountError ? err.message : t('staffErrFailed'), 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleActivationRequest = async (requestId: string, action: 'approve' | 'reject') => {
    setActionLoading(true);
    try {
      const result = await reviewActivation(requestId, action);
      if ('refusal' in result) {
        sayRefusal(result.refusal);
        return;
      }
      refreshAfterDecision();
      addToast(t(action === 'approve' ? 'staffActivationApproved' : 'staffActivationRejected'), 'success');
    } finally {
      setActionLoading(false);
    }
  };

  const fetchMessages = async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from('admin_user_messages')
        .select('*')
        .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
        .order('created_at', { ascending: true });
      
      if (error) throw error;
      setMessages(data || []);
    } catch (err) {
      console.error('Error fetching messages:', err);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedUser) return;

    // Same as the member-facing chats: 'original' mode, so a screenshot sent to a user
    // arrives whole and can still be trimmed to the relevant part first.
    const cropped = await requestCrop(file, 'chatImage');
    if (!cropped) return;

    try {
      setUploadingImage(true);
      const { url: publicUrl } = await uploadToR2('chat_images', cropped);
      await sendMessage(selectedUser.id, publicUrl);
    } catch (err) {
      console.error('Error uploading image:', err);
      addToast('Error uploading image.', 'error');
    } finally {
      setUploadingImage(false);
    }
  };

  const deleteConversation = async (userId: string) => {
    if (!confirm(t('confirmDeleteWholeConversationUser'))) return;

    try {
      const { error } = await supabase
        .from('admin_user_messages')
        .delete()
        .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`);

      if (error) throw error;

      setMessages([]);
      addToast(t('toastConversationDeleted'), 'success');
    } catch (err) {
      console.error('Error deleting conversation:', err);
      addToast(t('toastErrDeleteConversation'), 'error');
    }
  };

  const sendMessage = async (receiverId: string, imageUrl?: string) => {
    if (!receiverId) {
      console.error('Error: receiverId is missing');
      addToast(t('toastErrRecipientUnknown'), 'error');
      return;
    }
    if (!adminMessage.trim() && !imageUrl) return;
    try {
      setActionLoading(true);
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      await messageApi.sendAdmin({
        id: crypto.randomUUID(),
        receiverId,
        text: adminMessage,
        imageUrl,
        replyToId: replyingTo?.id,
      });
      setAdminMessage('');
      setReplyingTo(null);
    } catch (err) {
      console.error('Error sending message:', err);
      addToast('Error sending message.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const openConversation = (person: { id: string; full_name: string | null; email?: string | null; avatar_url?: string | null }) => {
    setSelectedUser(person);
    setAdminMessage('');
  };

  const panelTitle = access === 'worker' ? (t('workerPanelTitle') || 'Painel de Funcionário') : (t('adminDashboard') || 'Painel Admin');
  const navTabs = CONSOLE_TABS.filter((tab) => tab.id === 'home' ? access === 'worker' : (access === 'admin' || workerPermittedTabs.includes(tab.id)));
  const currentTab = CONSOLE_TABS.find((tab) => tab.id === activeTab);
  const tabLabel = (tab: ConsoleTab) => t(tab.label) || tab.fallback;
  // What waits in each queue, from the dashboard's own read (shared cache; null for a queue this
  // person may not open, nothing at all without 'geral').
  const queues = overview.data?.attention;
  const queueCount: Partial<Record<string, number | null>> = queues
    ? { postapprovals: queues.approvals, reports: queues.reports, activations: queues.activations, verifications: queues.verifications }
    : {};
  const openTab = (id: string) => {
    setActiveTab(id as any);
    setMenuOpen(false);
  };

  const consoleNav = (
    <nav aria-label={t('consoleMenu')} className="dash-sidenav">
      {CONSOLE_GROUPS.map((group) => {
        const tabs = navTabs.filter((tab) => tab.group === group.key);
        if (tabs.length === 0) return null;
        return (
          <div key={group.key} className="dash-nav-group">
            <p className="dash-nav-heading">{t(group.label)}</p>
            {tabs.map((tab) => {
              const count = queueCount[tab.id];
              return (
                <button key={tab.id} type="button" className="dash-nav-item" aria-current={activeTab === tab.id ? 'page' : undefined} onClick={() => openTab(tab.id)}>
                  <tab.icon size={16} aria-hidden="true" />
                  <span className="truncate">{tabLabel(tab)}</span>
                  {count ? <span className="dash-nav-count">{count}</span> : null}
                </button>
              );
            })}
          </div>
        );
      })}
      {/* Community Management is its own page with its own tabs (Overview, Members, Team...), not
          one more tab switched inside this panel. It lives on the public site — leaders and
          organizers use it too — so it opens there, in a new tab. Platform admin only: workers have
          no role in that RBAC model, and a leader/coordinator already gets this from their own
          profile badge. */}
      {access === 'admin' && (
        <div className="dash-nav-group">
          <a href={safeExternalHref(publicSiteUrl('/community-management'))} target="_blank" rel="noopener noreferrer" className="dash-nav-item">
            <Users2 size={16} aria-hidden="true" />
            <span className="truncate">{t('communityManagement')}</span>
            <ExternalLink size={12} className="ml-auto shrink-0" aria-hidden="true" />
          </a>
        </div>
      )}
    </nav>
  );
  // Ends the console session (this tab's sign-in and the Cloudflare Access session).
  const signOutButton = (
    <button type="button" onClick={() => void endConsoleSession()} className="dash-btn w-full">
      <LogOut size={16} aria-hidden="true" />
      {t('consoleSignOut') || 'Terminar sessão'}
    </button>
  );
  const workerCredits = access === 'worker' && (
    <div className="space-y-2 px-3 text-xs">
      <p className="flex items-center gap-2 font-semibold">
        <Crown size={14} className="shrink-0" aria-hidden="true" />
        <span>{t('founderCeoLabel') || 'Fundador e CEO'}: David Cumbo</span>
      </p>
      <p className="flex items-center gap-2 font-semibold">
        <Sparkles size={14} className="shrink-0" aria-hidden="true" />
        <span>{t('mentorLabel') || 'Sábio Mentor'}: Panfilo Puabo Cumbo</span>
      </p>
    </div>
  );

  return (
    <div className="dash dash-canvas min-h-screen md:flex">
      <aside className="dash-sidebar hidden md:flex" aria-label={panelTitle}>
        <p className="dash-sidebar-title">{panelTitle}</p>
        {workerCredits}
        {consoleNav}
        <div className="mt-auto">{signOutButton}</div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* A phone gets the menu as a sheet instead of twenty buttons above the page. */}
        <header className="dash-topbar">
          <button type="button" className="dash-icon-btn" onClick={() => setMenuOpen(true)} aria-label={t('consoleOpenMenu')}>
            <Menu size={18} aria-hidden="true" />
          </button>
          <span className="truncate text-sm font-bold">{currentTab ? tabLabel(currentTab) : panelTitle}</span>
        </header>
        {menuOpen && (
          <Modal title={panelTitle} onClose={() => setMenuOpen(false)}>
            <div className="dash space-y-5">
              {workerCredits}
              {consoleNav}
              {signOutButton}
            </div>
          </Modal>
        )}

        {/* The two dashboards open with their own greeting instead of this heading. */}
        {currentTab && activeTab !== 'geral' && activeTab !== 'home' && (
          <header key={`head-${activeTab}`} className="dash-pagehead dash-enter">
            <h1 className="dash-title">{t(currentTab.title ?? currentTab.label) || currentTab.fallback}</h1>
            {currentTab.desc && <p className="dash-subtitle">{t(currentTab.desc) || currentTab.descFallback}</p>}
          </header>
        )}

        <main key={`main-${activeTab}`} className="dash-enter min-w-0 flex-1 p-4 md:p-8">
          {loading ? (
            <AdminDashboardSkeleton />
          ) : (
            <>
          {activeTab === 'home' && <StaffHome approvalsHref="/?tab=postapprovals" />}

          {activeTab === 'geral' && (
            <>
              <AdminOverview onOpenTab={setActiveTab} />
              <AdminSellerSection />
            </>
          )}

          {activeTab === 'users' && detailUserId && (
            <AdminUserDetail
              key={detailUserId}
              userId={detailUserId}
              refreshKey={usersVersion}
              canManageWorkers={access === 'admin'}
              onBack={() => setDetailUserId(null)}
              onMessage={(user) => { setSelectedUser(user); setAdminMessage(''); }}
              onAction={(userId, action) => {
                if (action === 'delete') setDetailUserId(null);
                handleUserAction(userId, action);
              }}
            />
          )}

          {activeTab === 'users' && !detailUserId && (
            <div className="dash-grid">
              <PeopleList
                title={t('userManagement')}
                canDelete={access === 'admin'}
                onOpen={(person) => setDetailUserId(person.id)}
                onMessage={(person) => openConversation({ id: person.id, full_name: person.fullName, email: person.email, avatar_url: person.avatarUrl })}
                onAction={(person, action) => handleUserAction(person.id, action)}
              />
            </div>
          )}

          {activeTab === 'businesses' && detailBusinessId && (
            <AdminBusinessDetail
              key={detailBusinessId}
              businessId={detailBusinessId}
              refreshKey={businessesVersion}
              onBack={() => setDetailBusinessId(null)}
              onMessage={(user) => { setSelectedUser(user); setAdminMessage(''); }}
              onOpenUser={(userId) => {
                setDetailBusinessId(null);
                setDetailUserId(userId);
                setActiveTab('users');
              }}
              onAction={(bizId, action, ownerId) => {
                if (action === 'delete') setDetailBusinessId(null);
                handleBusinessAction(bizId, action, ownerId);
              }}
            />
          )}

          {activeTab === 'businesses' && !detailBusinessId && (
            <div className="dash-grid">
              <BusinessList
                title={t('businessManagement')}
                isAdmin={access === 'admin'}
                onOpen={(business) => setDetailBusinessId(business.id)}
                onMessage={(business) => business.owner && openConversation({ id: business.owner.id, full_name: business.owner.fullName, email: business.owner.email })}
                onAction={(business, action) => handleBusinessAction(business.id, action, business.owner?.id)}
              />
            </div>
          )}

          {activeTab === 'employees' && access === 'admin' && <AdminWorkersPanel />}

          {activeTab === 'leadership' && <AdminLeadershipTab />}

          {activeTab === 'activations' && (
            <div className="dash-grid">
              <DashCard span={12} title={t('activationRequests')}>
                {activationRequests.length === 0 ? <p className="dash-empty">{t('dashNothingPending')}</p> : (
                  <ul className="dash-rows">
                    {activationRequests.map((req) => {
                      const name = req.user?.full_name || req.full_name || '—';
                      return (
                        <li key={req.id} className="dash-row dash-row--wrap">
                          <span className="dash-row-main">
                            <span className="dash-row-title">{name}</span>
                            <span className="dash-row-desc">{req.business?.business_name || t('account')}{req.reason ? ` · ${req.reason}` : ''}</span>
                          </span>
                          <span className="dash-row-actions">
                            <button type="button" className="dash-icon-btn" aria-label={fillCopy(t('consoleActionOn'), { action: t('sendMessage'), name })} title={t('sendMessage')}
                              onClick={() => req.user && openConversation(req.user)}>
                              <MessageSquare size={15} aria-hidden="true" />
                            </button>
                            <button type="button" className="dash-btn dash-btn--ink" disabled={actionLoading} onClick={() => handleActivationRequest(req.id, 'approve')}>{t('approve')}</button>
                            <button type="button" className="dash-btn" disabled={actionLoading} onClick={() => handleActivationRequest(req.id, 'reject')}>{t('reject')}</button>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </DashCard>
            </div>
          )}

          {activeTab === 'deactivated' && (
            <div className="dash-grid">
              <PeopleList
                title={t('users')}
                fixedStatus="deactivated"
                canDelete={access === 'admin'}
                onOpen={(person) => { setDetailUserId(person.id); setActiveTab('users'); }}
                onMessage={(person) => openConversation({ id: person.id, full_name: person.fullName, email: person.email, avatar_url: person.avatarUrl })}
                onAction={(person, action) => handleUserAction(person.id, action)}
              />
              <BusinessList
                title={t('businesses')}
                fixedStatus="deactivated"
                isAdmin={access === 'admin'}
                onOpen={(business) => { setDetailBusinessId(business.id); setActiveTab('businesses'); }}
                onMessage={(business) => business.owner && openConversation({ id: business.owner.id, full_name: business.owner.fullName, email: business.owner.email })}
                onAction={(business, action) => handleBusinessAction(business.id, action, business.owner?.id)}
              />
            </div>
          )}

          {activeTab === 'messages' && (
            <div className="dash-grid">
              <DashCard span={4} title={t('conversations')} className="dash-inbox">
                {chatUsers.length === 0 ? (
                  <p className="dash-empty">{t('noMessagesYet')}</p>
                ) : (
                  <ul className="dash-rows">
                    {chatUsers.map((user) => (
                      <li key={user.id}>
                        <button type="button" className="dash-row" aria-current={selectedUser?.id === user.id ? 'true' : undefined} onClick={() => setSelectedUser(user)}>
                          <DashAvatar name={user.full_name || '?'} />
                          <span className="dash-row-main">
                            <span className="dash-row-title">{user.full_name}</span>
                            <span className="dash-row-desc">{user.email}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </DashCard>

              <DashCard span={8} className="dash-chat">
                {selectedUser ? (
                  <ConversationPanel
                    person={selectedUser}
                    messages={messages}
                    draft={adminMessage}
                    onDraft={setAdminMessage}
                    onSend={() => sendMessage(selectedUser.id)}
                    sending={actionLoading}
                    onUpload={handleImageUpload}
                    uploading={uploadingImage}
                    replyingTo={replyingTo}
                    onReply={setReplyingTo}
                    onCancelReply={() => setReplyingTo(null)}
                    actions={(
                      <>
                        <button type="button" className={paymentAssistanceActive ? 'dash-btn dash-btn--ink' : 'dash-btn'} aria-pressed={paymentAssistanceActive}
                          onClick={togglePaymentAssistance} disabled={togglingPaymentAssistance} title={t('finSendBankDetails') || 'Enviar Detalhes Bancários'}>
                          {togglingPaymentAssistance ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Landmark size={16} aria-hidden="true" />}
                          <span className="hidden sm:inline">
                            {paymentAssistanceActive ? (t('finBankDetailsActive') || 'Detalhes bancários ativos') : (t('finSendBankDetails') || 'Enviar Detalhes Bancários')}
                          </span>
                        </button>
                        <button type="button" className="dash-icon-btn" onClick={() => deleteConversation(selectedUser.id)}
                          title={t('consoleDeleteConversation')} aria-label={t('consoleDeleteConversation')}>
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </>
                    )}
                  />
                ) : (
                  <p className="dash-chat-empty dash-muted-text">{t('selectConversationToStart')}</p>
                )}
              </DashCard>
            </div>
          )}

        {activeTab === 'publicity' && (
          <div className="dash-grid">
            <DashCard span={12} title={t('manageFeedAds')} description={t('manageFeedAdsDesc')}>
              <Stories isFullPage={true} isAdmin={true} />
            </DashCard>
          </div>
        )}

          {activeTab === 'scholarships' && (
            <div className="dash-grid">
              <DashCard
                span={12}
                title={t('scholarshipManagement')}
                description={t('scholarshipManagementDesc')}
                action={(
                  <button type="button" className="dash-btn dash-btn--ink" onClick={() => setShowCreateScholarshipModal(true)}>
                    <Plus size={16} aria-hidden="true" /> {t('postScholarship')}
                  </button>
                )}
              >
                {scholarships.length === 0 ? (
                  <p className="dash-empty">{t('noScholarshipFound')}</p>
                ) : (
                  <ul className="dash-rows">
                    {scholarships.map((scholarship) => (
                      <li key={scholarship.id} className="dash-row dash-row--wrap">
                        <span className="dash-row-main">
                          <span className="dash-row-title">{scholarship.title}</span>
                          <span className="dash-row-desc">{[scholarship.provider, scholarship.country, scholarship.education_level].filter(Boolean).join(' · ')}</span>
                          <span className="flex flex-wrap gap-1.5">
                            <span className={scholarship.funding_type === 'total' ? 'dash-chip dash-chip--good' : 'dash-chip'}>{t(scholarship.funding_type === 'total' ? 'totalFunded' : 'partiallyFunded')}</span>
                          </span>
                        </span>
                        <span className="dash-row-actions">
                          <a href={safeExternalHref(scholarship.link)} target="_blank" rel="noopener noreferrer" className="dash-btn">{t('viewDetails')}</a>
                          <button type="button" className="dash-icon-btn" aria-label={t('confirmDeleteScholarship')} title={t('confirmDeleteScholarship')}
                          onClick={async () => {
                            if (confirm(t('confirmDeleteScholarship'))) {
                              const { error } = await supabase.from('scholarships').delete().eq('id', scholarship.id);
                              if (!error) fetchData();
                            }
                          }}
                          >
                            <Trash2 size={15} aria-hidden="true" />
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </DashCard>
            </div>
          )}

          {activeTab === 'blog' && (
            <div className="dash-grid">
              <DashCard
                span={12}
                title={t('blogManagementTitle')}
                description={t('blogManagementDesc')}
                action={(
                  <button type="button"
                onClick={() => {
                  setEditingBlogPost(null);
                  setBlogForm({
                    title: '',
                    slug: '',
                    summary: '',
                    content: '',
                    cover_image: '',
                    category: 'Geral',
                    author_name: 'Equipe HIMMIH TRIP',
                    read_time: 5,
                    is_published: true
                  });
                  setShowCreateBlogModal(true);
                }}
                    className="dash-btn dash-btn--ink"
                  >
                    <Plus size={16} aria-hidden="true" /> {t('newArticle')}
                  </button>
                )}
              >
                {blogPosts.length === 0 ? (
                  <p className="dash-empty">{t('noArticleInDatabase')}</p>
                ) : (
                  <ul className="dash-rows">
                    {blogPosts.map((post) => (
                      <li key={post.id} className="dash-row dash-row--wrap">
                        {post.cover_image && <img className="dash-thumb" src={mediaSrc(post.cover_image)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />}
                        <span className="dash-row-main">
                          <span className="dash-row-title">{post.title}</span>
                          <span className="dash-row-desc">{post.summary}</span>
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="dash-chip">{post.category}</span>
                            <span className="dash-chip">{post.author_name}</span>
                            <span className="dash-chip">{post.read_time} min</span>
                            <span className={post.is_published ? 'dash-chip dash-chip--good' : 'dash-chip dash-chip--accent'}>{post.is_published ? 'Publicado' : 'Rascunho'}</span>
                          </span>
                        </span>
                        <span className="dash-row-actions">
                          <button type="button" className="dash-icon-btn" title={t('editArticle')} aria-label={t('editArticle')}
                          onClick={async () => {
                            const { data: body, error } = await supabase.from('blog_posts').select('content').eq('id', post.id).maybeSingle();
                            if (error) {
                              addToast(t('errSaveToDbPrefix') + error.message, 'error');
                              return;
                            }
                            setEditingBlogPost(post);
                            setBlogForm({
                              title: post.title,
                              slug: post.slug,
                              summary: post.summary || '',
                              content: body?.content || '',
                              cover_image: post.cover_image || '',
                              category: post.category || 'Geral',
                              author_name: post.author_name || 'Equipe HIMMIH TRIP',
                              read_time: post.read_time || 5,
                              is_published: post.is_published ?? true
                            });
                            setShowCreateBlogModal(true);
                          }}
                          >
                            <Edit size={15} aria-hidden="true" />
                          </button>
                          <button type="button" className="dash-icon-btn" title={t('deleteArticle')} aria-label={t('deleteArticle')}
                          onClick={async () => {
                            if (confirm(t('confirmDeleteBlogArticle'))) {
                              const { error } = await supabase.from('blog_posts').delete().eq('id', post.id);
                              if (error) {
                                addToast(t('errDeleteArticlePrefix') + error.message, 'error');
                              } else {
                                addToast(t('toastArticleDeleted'), 'success');
                                fetchData();
                              }
                            }
                          }}
                          >
                            <Trash2 size={15} aria-hidden="true" />
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </DashCard>

              {/* Create/Edit Blog Post Modal */}
              <AnimatePresence>
                {showCreateBlogModal && (
                  <div className="fixed inset-0 z-[9999] flex items-center justify-center overflow-y-auto bg-black/80 p-4 backdrop-blur-md">
                    <motion.div
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      className="dash-dialog ui-liquid-dialog relative max-h-[90vh] w-full max-w-4xl overflow-y-auto p-6 text-left sm:p-8"
                    >
                      <button type="button" className="dash-icon-btn dash-dialog-close" onClick={() => setShowCreateBlogModal(false)} aria-label={t('cancel')}>
                        <X size={18} aria-hidden="true" />
                      </button>

                      <h4 className="dash-dialog-title">{editingBlogPost ? 'Editar Artigo' : 'Publicar Novo Artigo'}</h4>

                      <form onSubmit={async (e) => {
                        e.preventDefault();
                        try {
                          const postData = {
                            title: blogForm.title,
                            slug: blogForm.slug || blogForm.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''),
                            summary: blogForm.summary,
                            content: blogForm.content,
                            cover_image: blogForm.cover_image || 'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?q=80&w=600',
                            category: blogForm.category,
                            author_name: blogForm.author_name || 'Equipe HIMMIH TRIP',
                            read_time: Number(blogForm.read_time) || 5,
                            is_published: blogForm.is_published
                          };

                          if (editingBlogPost) {
                            const { error } = await supabase
                              .from('blog_posts')
                              .update(postData)
                              .eq('id', editingBlogPost.id);
                            if (error) throw error;
                            addToast('Artigo atualizado!', 'success');
                          } else {
                            const { error } = await supabase
                              .from('blog_posts')
                              .insert([postData]);
                            if (error) throw error;
                            addToast('Artigo publicado!', 'success');
                          }
                          setShowCreateBlogModal(false);
                          fetchData();
                        } catch (err: any) {
                          console.error(err);
                          addToast(t('errSaveToDbPrefix') + (err.message || err), 'error');
                        }
                      }} className="dash-form">
                  <label className="dash-field">
                    <span className="dash-field-label">{t('articleTitle')}</span>
                    <input type="text" required className="dash-input" value={blogForm.title} onChange={(e) => setBlogForm({...blogForm, title: e.target.value})} placeholder={t('articleTitlePlaceholder')} />
                  </label>
                  <label className="dash-field">
                    <span className="dash-field-label">{t('slugFriendlyUrl')}</span>
                    <input type="text" className="dash-input" value={blogForm.slug} onChange={(e) => setBlogForm({...blogForm, slug: e.target.value})} placeholder={t('slugExamplePlaceholder')} />
                  </label>
                  <label className="dash-field">
                    <span className="dash-field-label">{t('category')}</span>
                    <select className="dash-input" value={blogForm.category} onChange={(e) => setBlogForm({...blogForm, category: e.target.value})}>
                      <option value="Geral">{t('generalLabel')}</option>
                      <option value="Visas">{t('catVisas')}</option>
                      <option value="Citizenship">{t('catCitizenship')}</option>
                      <option value="Work">{t('catWork')}</option>
                      <option value="Estudo">{t('catStudy')}</option>
                      <option value="Life Abroad">{t('catLifeAbroad')}</option>
                      <option value="Notícias">{t('newsCategory')}</option>
                    </select>
                  </label>
                  <label className="dash-field">
                    <span className="dash-field-label">{t('authorLabel')}</span>
                    <input type="text" className="dash-input" value={blogForm.author_name} onChange={(e) => setBlogForm({...blogForm, author_name: e.target.value})} />
                  </label>
                  <label className="dash-field">
                    <span className="dash-field-label">{t('readTimeMinutes')}</span>
                    <input type="number" className="dash-input" value={blogForm.read_time} onChange={(e) => setBlogForm({...blogForm, read_time: Number(e.target.value)})} />
                  </label>
                  <label className="dash-field">
                    <span className="dash-field-label">{t('coverImageUrl')}</span>
                    <input type="url" className="dash-input" value={blogForm.cover_image} onChange={(e) => setBlogForm({...blogForm, cover_image: e.target.value})} placeholder="https://images.unsplash.com/..." />
                  </label>
                  <label className="dash-field dash-field--wide">
                    <span className="dash-field-label">{t('summarySeoCards')}</span>
                    <textarea required rows={3} className="dash-textarea" value={blogForm.summary} onChange={(e) => setBlogForm({...blogForm, summary: e.target.value})} placeholder={t('shortArticleSummaryPlaceholder')} />
                  </label>
                  <label className="dash-field dash-field--wide">
                    <span className="dash-field-label">{t('articleContentHeadingsHint')}</span>
                    <textarea required rows={14} className="dash-textarea" style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }} value={blogForm.content} onChange={(e) => setBlogForm({...blogForm, content: e.target.value})} placeholder={t('articleContentPlaceholder')} />
                  </label>
                  <label className="dash-check dash-field--wide" htmlFor="is_published_checkbox">
                    <input type="checkbox" id="is_published_checkbox" checked={blogForm.is_published} onChange={(e) => setBlogForm({...blogForm, is_published: e.target.checked})} />
                    {t('makeArticlePublicNow')}
                  </label>
                  <div className="dash-dialog-actions">
                    <button type="button" className="dash-btn" onClick={() => setShowCreateBlogModal(false)}>{t('cancel')}</button>
                    <button type="submit" className="dash-btn dash-btn--ink">{t('saveArticle')}</button>
                  </div>
                </form>
                    </motion.div>
                  </div>
                )}
              </AnimatePresence>
            </div>
          )}

          {activeTab === 'panfiloai' && (
            <div className="dash-grid">
              <div className="dash-span-12">
                <DashTabs label={t('tabPanfiloAI') || 'Panfilo.ai Intelligence'} role="tablist">
                  {([
                    { id: 'brain' as const, label: t('panfiloBrainTab') || 'Cérebro', icon: Brain },
                    { id: 'scrapers' as const, label: t('panfiloScrapersTab') || 'SCRAPPERS', icon: RefreshCw },
                  ]).map((section) => (
                    <button
                      key={section.id}
                      type="button"
                      role="tab"
                      className="dash-tab"
                      aria-selected={panfiloSection === section.id}
                      onClick={() => setPanfiloSection(section.id)}
                    >
                      <section.icon size={14} aria-hidden="true" />
                      {section.label}
                    </button>
                  ))}
                </DashTabs>
              </div>

              {panfiloSection === 'scrapers' && <SourceRefreshAdmin />}

              {panfiloSection === 'brain' && (
              <>
              <PanfiloRuntimeAdmin />
              {/* Brain capacity: what Panfilo.ai reads in every prompt, and what it cannot. */}
              <DashCard
                span={12}
                title={t('brainCapacityTitle')}
                description={t('brainCapacityDesc')}
                action={(
                  <span className="dash-chip tabular-nums">
                    {t('brainCharsOfMax').replace('{used}', formatCount(brainSelection.usedChars)).replace('{max}', formatCount(BRAIN_MAX_CHARS))}
                  </span>
                )}
              >
                <DashMeter value={brainSelection.usedChars} max={BRAIN_MAX_CHARS} label={t('brainCapacityTitle')} />
                <p className="dash-muted-text text-xs">
                  {t('brainCapacitySummary')
                    .replace('{read}', String(brainSelection.included.length))
                    .replace('{active}', String(brainSelection.included.length + brainSelection.omitted.length))
                    .replace('{percent}', String(Math.round((brainSelection.usedChars / BRAIN_MAX_CHARS) * 100)))}
                </p>
                {brainSelection.omitted.length > 0 && (
                  <div className="flex items-start gap-3 rounded-2xl border border-error p-3 text-error" role="alert">
                    <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold">{t('brainOmittedTitle').replace('{n}', String(brainSelection.omitted.length))}</p>
                      <ul className="mt-2 space-y-1">
                        {brainSelection.omitted.map((inst) => (
                          <li key={inst.id} className="break-words text-xs">
                            {inst.title.trim()} <span className="dash-muted-text">· {t('brainCharsCount').replace('{n}', formatCount(brainInstructionChars(inst)))}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="dash-muted-text mt-2 text-xs">{t('brainOmittedHint')}</p>
                    </div>
                  </div>
                )}
              </DashCard>

              {BRAIN_CATEGORIES.map(({ value, cardLabel, Icon }, index) => {
                const inCategory = aiInstructions.filter((inst) => inst.category === value);
                const active = inCategory.filter((inst) => inst.is_active === true).length;
                return (
                  <DashCard key={value} span={3} pair index={index} title={t(cardLabel)} action={<Icon size={16} className="dash-muted-text" aria-hidden="true" />}>
                    <DashFigure value={active} />
                    {inCategory.length > active && (
                      <p className="dash-muted-text text-xs">{t('brainInactiveCount').replace('{n}', String(inCategory.length - active))}</p>
                    )}
                  </DashCard>
                );
              })}

              <DashCard span={6} title={t('instructionUsageFrequency')} description={t('instructionUsageFrequencyDesc')}>
                {usageByInstruction.length === 0 ? (
                  <p className="dash-empty">{t('noUsageDataYet')}</p>
                ) : (
                  <div style={{ height: 260 }}>
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <BarChart data={usageByInstruction} layout="vertical" margin={{ left: 0, right: 12 }}>
                        <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--dash-border)" />
                        <XAxis type="number" allowDecimals={false} stroke="var(--dash-muted)" fontSize={12} tickLine={false} axisLine={false} />
                        <YAxis type="category" dataKey="name" stroke="var(--dash-muted)" fontSize={12} tickLine={false} axisLine={false} width={140} />
                        <Tooltip contentStyle={{ backgroundColor: 'var(--dash-card)', border: '1px solid var(--dash-border)', borderRadius: '12px', color: 'var(--dash-text)' }} itemStyle={{ fontSize: '12px', fontWeight: 'bold' }} cursor={{ fill: 'var(--dash-tile)' }} />
                        <Bar isAnimationActive={false} dataKey="count" fill="var(--dash-accent)" radius={[0, 6, 6, 0]} barSize={14} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </DashCard>
              <DashCard span={6} title={t('instructionUsageByFeature')} description={t('instructionUsageByFeatureDesc')}>
                {usageByFeature.length === 0 ? (
                  <p className="dash-empty">{t('noUsageDataYet')}</p>
                ) : (
                  <div style={{ height: 260 }}>
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <BarChart data={usageByFeature}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--dash-border)" />
                        <XAxis dataKey="name" stroke="var(--dash-muted)" fontSize={12} tickLine={false} axisLine={false} />
                        <YAxis allowDecimals={false} stroke="var(--dash-muted)" fontSize={12} tickLine={false} axisLine={false} />
                        <Tooltip contentStyle={{ backgroundColor: 'var(--dash-card)', border: '1px solid var(--dash-border)', borderRadius: '12px', color: 'var(--dash-text)' }} itemStyle={{ fontSize: '12px', fontWeight: 'bold' }} cursor={{ fill: 'var(--dash-tile)' }} />
                        <Bar isAnimationActive={false} dataKey="count" fill="var(--dash-accent)" radius={[6, 6, 0, 0]} barSize={20} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </DashCard>

              <DashCard
                span={12}
                title={t('panfiloIntelligenceCenter')}
                description={t('panfiloIntelligenceDesc')}
                action={(
                  <button
                    type="button"
                    className="dash-btn dash-btn--ink"
                    onClick={() => {
                      setSelectedInstruction(null);
                      setAiInstructionForm({ title: '', category: 'general', content: '', is_active: true, metadata: {} });
                      setShowInstructionModal(true);
                    }}
                  >
                    <Plus size={16} aria-hidden="true" /> {t('addInstructionMemory')}
                  </button>
                )}
              >
                {aiInstructions.length === 0 ? (
                  <p className="dash-empty">{t('panfiloBrainEmpty')}</p>
                ) : (
                  <ul className="dash-rows">
                    {aiInstructions.map((inst) => {
                      const category = BRAIN_CATEGORIES.find((c) => c.value === inst.category);
                      return (
                        <li key={inst.id} className="dash-row dash-row--wrap">
                          <span className="dash-row-main">
                            <span className="dash-row-title">{inst.title}</span>
                            <span className="dash-row-desc">{inst.content}</span>
                            <span className="flex flex-wrap items-center gap-1.5">
                              <span className={category ? 'dash-chip dash-chip--accent' : 'dash-chip'}>{category ? t(category.label) : inst.category}</span>
                              {inst.is_active !== true ? (
                                <span className="dash-chip"><Clock size={12} aria-hidden="true" /> {t('inactiveStatus')}</span>
                              ) : brainReadIds.has(inst.id) ? (
                                <span className="dash-chip dash-chip--good"><CheckCircle2 size={12} aria-hidden="true" /> {t('brainReadByPanfilo')}</span>
                              ) : (
                                <span className="dash-chip dash-chip--bad"><AlertTriangle size={12} aria-hidden="true" /> {t('brainOutsideLimit')}</span>
                              )}
                              <span className="dash-chip tabular-nums">{t('brainCharsCount').replace('{n}', formatCount(brainInstructionChars(inst)))}</span>
                              <span className="dash-chip">{new Date(inst.created_at).toLocaleDateString()}</span>
                            </span>
                          </span>
                          <span className="dash-row-actions">
                            <button
                              type="button"
                              className="dash-icon-btn"
                              title={t('editMemory')}
                              aria-label={t('editMemory')}
                              onClick={() => {
                                setSelectedInstruction(inst);
                                setAiInstructionForm({
                                  title: inst.title,
                                  category: inst.category,
                                  content: inst.content,
                                  is_active: inst.is_active,
                                  metadata: inst.metadata || {}
                                });
                                setShowInstructionModal(true);
                              }}
                            >
                              <Eye size={15} aria-hidden="true" />
                            </button>
                            <button type="button" className="dash-icon-btn" title={t('delete')} aria-label={t('delete')} onClick={() => handleDeleteAiInstruction(inst.id)}>
                              <Trash2 size={15} aria-hidden="true" />
                            </button>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </DashCard>

              {/* Modal for adding/editing instructions */}
              <AnimatePresence>
                {showInstructionModal && (
                  <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 sm:p-6">
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setShowInstructionModal(false)} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
                    <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="dash-dialog ui-liquid-dialog relative max-h-[calc(100dvh-3rem)] w-full max-w-2xl overflow-y-auto p-6 sm:p-8">
                      <button type="button" className="dash-icon-btn dash-dialog-close" onClick={() => setShowInstructionModal(false)} aria-label={t('cancel')}>
                        <X size={18} aria-hidden="true" />
                      </button>
                      <h3 className="dash-dialog-title">{selectedInstruction ? t('editMemory') : t('newBrainInstruction')}</h3>
                      <p className="dash-muted-text -mt-3 mb-4 text-xs">{t('affectsPanfiloImmediately')}</p>
                      <form onSubmit={handleSaveAiInstruction} className="dash-form">
                        <label className="dash-field">
                          <span className="dash-field-label">{t('identifierTitle')}</span>
                          <input required type="text" className="dash-input" value={aiInstructionForm.title}
                            onChange={(e) => setAiInstructionForm({...aiInstructionForm, title: e.target.value})} placeholder={t('visaRuleExamplePlaceholder')} />
                        </label>
                        <label className="dash-field">
                          <span className="dash-field-label">{t('categoryHub')}</span>
                          <select required className="dash-input" value={aiInstructionForm.category}
                            onChange={(e) => setAiInstructionForm({...aiInstructionForm, category: e.target.value})}>
                            {BRAIN_CATEGORIES.map(({ value, label }) => (
                              <option key={value} value={value}>{t(label)}</option>
                            ))}
                          </select>
                        </label>

                        <div className="dash-field dash-field--wide">
                          <label className="dash-field">
                            <span className="dash-field-label">{t('detailedInstructionMemory')}</span>
                            <textarea required rows={9} className="dash-textarea" value={aiInstructionForm.content}
                              onChange={(e) => setAiInstructionForm({...aiInstructionForm, content: e.target.value})} placeholder={t('describePanfiloKnowledge')} />
                          </label>
                          {instructionDraftEffect && (
                            <p className="dash-muted-text text-xs font-semibold tabular-nums" aria-live="polite">
                              {t('brainDraftSize')
                                .replace('{chars}', formatCount(instructionDraftEffect.chars))
                                .replace('{used}', formatCount(instructionDraftEffect.usedChars))
                                .replace('{max}', formatCount(BRAIN_MAX_CHARS))}
                            </p>
                          )}
                          {instructionDraftEffect && (!instructionDraftEffect.fits || instructionDraftEffect.pushedOut.length > 0) && (
                            <div className="flex items-start gap-2 rounded-2xl border border-error p-3 text-error" role="alert">
                              <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                              <div className="min-w-0 space-y-1">
                                {!instructionDraftEffect.fits && (
                                  <p className="text-xs">{t('brainDraftDoesNotFit')}</p>
                                )}
                                {instructionDraftEffect.pushedOut.length > 0 && (
                                  <p className="break-words text-xs">
                                    {t('brainDraftPushesOut').replace('{titles}', instructionDraftEffect.pushedOut.map((inst) => inst.title.trim()).join(', '))}
                                  </p>
                                )}
                              </div>
                            </div>
                          )}
                        </div>

                        <label className="dash-check dash-field--wide" htmlFor="is_active_inst">
                          <input type="checkbox" id="is_active_inst" checked={aiInstructionForm.is_active}
                            onChange={(e) => setAiInstructionForm({...aiInstructionForm, is_active: e.target.checked})} />
                          {t('knowledgeActiveSynced')}
                        </label>

                        <div className="dash-dialog-actions">
                          <button type="button" className="dash-btn" onClick={() => setShowInstructionModal(false)}>{t('cancel')}</button>
                          <button type="submit" disabled={actionLoading} className="dash-btn dash-btn--ink">
                            {actionLoading ? <Loader2 className="animate-spin" size={16} aria-hidden="true" /> : <Zap size={16} aria-hidden="true" />}
                            {selectedInstruction ? t('syncUpdate') : t('deployToBrain')}
                          </button>
                        </div>
                      </form>
                    </motion.div>
                  </div>
                )}
              </AnimatePresence>
              </>
              )}
            </div>
          )}

          {activeTab === 'badreviews' && (
            <div className="dash-grid">
              <DashCard span={12} title={t('badReviewsTitle')} description={t('badReviewsHint')}>
                {badReviewPages.length === 0 ? (
                  <p className="dash-empty">{t('noBadReviews')}</p>
                ) : (
                  <ul className="dash-rows">
                    {badReviewPages.map((row) => (
                      <li key={row.business_id} className="dash-row dash-row--wrap">
                        <button
                          type="button"
                          className="dash-row-main"
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, textAlign: 'left' }}
                          onClick={() => { setDetailBusinessId(row.business_id); setActiveTab('businesses'); }}
                        >
                          <Avatar src={row.logo_url} alt={row.business_name || ''} className="dash-photo" />
                          <span className="dash-min0 flex flex-col">
                            <span className="dash-row-title">{row.business_name || '—'}</span>
                            <span className="dash-row-desc">{row.owner_name || '—'}</span>
                          </span>
                        </button>
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className={Number(row.avg_rating) < 2.5 ? 'dash-chip dash-chip--bad' : 'dash-chip dash-chip--accent'}>★ {row.avg_rating} · {row.reviews_count}</span>
                          <span className={row.bad_reviews_count > 0 ? 'dash-chip dash-chip--bad' : 'dash-chip'}>{t('badRatings')}: {row.bad_reviews_count}</span>
                          <span className={row.status === 'deactivated' ? 'dash-chip' : 'dash-chip dash-chip--good'}>{t(row.status) || row.status}</span>
                        </span>
                        <span className="dash-row-actions">
                          <button type="button" className="dash-icon-btn" onClick={() => openBadReviewsModal(row.business_id, row.business_name)} title={t('viewBadReviews')} aria-label={t('viewBadReviews')}>
                            <ThumbsDown size={15} aria-hidden="true" />
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </DashCard>
            </div>
          )}

          {activeTab === 'shorts' && <ShortsAdminPanel />}
          {activeTab === 'paths' && <PathsAdminPanel />}
          {activeTab === 'verifications' && <AdminSpecialistVerifications />}
          {activeTab === 'himmih_business' && <HimmihBusinessSection isAdministrator={access === 'admin'} />}

          {activeTab === 'service_payment' && (
            <div className="dash-grid">
              <AdminServicePayments />
            </div>
          )}

          {activeTab === 'credits' && (
            <div className="dash-grid">
              {/* Revenue & usage overview */}
              <DashCard span={4} pair index={0} title={t('adminTotalRevenue')} action={<DollarSign size={16} className="dash-muted-text" aria-hidden="true" />}>
                {creditStats.salesByCurrency.map(({ currency, cents }) => (
                  <DashFigure key={currency} value={cents} format={(n) => formatPrice(n, currency)} />
                ))}
              </DashCard>
              <DashCard span={4} pair index={1} title={t('adminTotalCreditsSold')} action={<TrendingUp size={16} className="dash-muted-text" aria-hidden="true" />}>
                <DashFigure value={creditStats.creditsSold} />
              </DashCard>
              <DashCard span={4} pair index={2} title={t('adminTotalCreditsUsed')} action={<Zap size={16} className="dash-muted-text" aria-hidden="true" />}>
                <DashFigure value={creditStats.creditsUsed} />
              </DashCard>

              {/* One section at a time, what waits in the two request queues counted on its pill. */}
              <div className="dash-span-12">
                <DashTabs label={t('adminCreditsTab') || 'Créditos'} role="tablist">
                  {([
                    { id: 'balances', label: t('adminUserBalances') || 'Saldos dos utilizadores', icon: Wallet },
                    { id: 'ai_plans', label: t('aiPlansAdminTitle') || 'Planos de IA', icon: Sparkles },
                    { id: 'pending_subs', label: t('aiPendingRequestsTitle') || 'Pedidos de subscrição pendentes', icon: Clock, count: aiPendingRequests.length },
                    { id: 'active_subs', label: t('aiActiveSubscriptionsTitle') || 'Subscrições ativas', icon: CheckCircle2 },
                    { id: 'costs', label: t('adminManageCosts') || 'Custo por ação', icon: DollarSign },
                    { id: 'metering', label: t('aiMeteringTab'), icon: Zap },
                    { id: 'packages', label: t('adminManagePackages') || 'Pacotes de créditos', icon: Package },
                    { id: 'pending_purchases', label: t('aiCreditPurchaseRequestsTitle') || 'Pedidos de compra de pacotes pendentes', icon: ShoppingCart, count: creditPurchaseRequests.length },
                    { id: 'card_payments', label: t('adminCardTab'), icon: CreditCard },
                  ] as { id: CreditsSection; label: string; icon: typeof Wallet; count?: number }[]).map((section) => (
                    <button key={section.id} type="button" role="tab" className="dash-tab" aria-selected={creditsSection === section.id} onClick={() => setCreditsSection(section.id)}>
                      <section.icon size={14} aria-hidden="true" />
                      {section.label}
                      {!!section.count && <span className="dash-nav-count">{section.count}</span>}
                    </button>
                  ))}
                </DashTabs>
              </div>

              {/* AI plans (the allowance layer: session/week allowances). */}
              {creditsSection === 'ai_plans' && (
                <DashCard
                  span={12}
                  title={t('aiPlansAdminTitle')}
                  description={t('aiPlansAdminHint')}
                  action={(
                    <button
                      type="button"
                      className="dash-btn dash-btn--ink"
                      onClick={() => {
                        setEditingPlan(null);
                        setPlanForm(emptyPlanForm);
                        setShowPlanModal(true);
                      }}
                    >
                      <Plus size={14} aria-hidden="true" /> {t('aiNewPlan')}
                    </button>
                  )}
                >
                  {aiPlans.length === 0 ? (
                    <p className="dash-empty">{t('aiNoPlansYet')}</p>
                  ) : (
                    <ul className="dash-rows">
                      {aiPlans.map((plan) => (
                        <li key={plan.id} className="dash-row dash-row--wrap">
                          <span className="dash-row-main">
                            <span className="dash-row-title">
                              {plan.name}
                              {plan.is_default && <span className="dash-chip ml-2">{t('aiPlanDefaultBadge')}</span>}
                            </span>
                            <span className="dash-row-desc">{plan.price_amount > 0 ? `${formatPlanPrice(plan)} / ${plan.billing_interval}` : t('aiPlanFreePrice')}</span>
                            <span className="flex flex-wrap items-center gap-1.5">
                              <span className="dash-chip">{t('aiSessionUsageLabel')}: {plan.session_limit}</span>
                              <span className="dash-chip">{t('aiWeekUsageLabel')}: {plan.weekly_limit}</span>
                              <span className="dash-chip">{t('aiAdvancedUsageLabel')}: {plan.weekly_advanced_limit}</span>
                              <span className={plan.is_active ? 'dash-chip dash-chip--good' : 'dash-chip'}>{plan.is_active ? t('adminActive') : t('adminInactive')}</span>
                            </span>
                          </span>
                          <span className="dash-row-actions">
                            <button
                              type="button"
                              className="dash-icon-btn"
                              aria-label={t('edit')}
                              title={t('edit')}
                              onClick={() => {
                                setEditingPlan(plan);
                                setPlanForm({
                                  code: plan.code,
                                  name: plan.name,
                                  price_amount: plan.price_amount,
                                  currency: plan.currency,
                                  billing_interval: plan.billing_interval,
                                  session_window_hours: plan.session_window_hours,
                                  session_limit: plan.session_limit,
                                  weekly_limit: plan.weekly_limit,
                                  weekly_advanced_limit: plan.weekly_advanced_limit,
                                  included_credits: plan.included_credits,
                                  description_pt: plan.description_pt || '',
                                  description_en: plan.description_en || '',
                                  perks_pt: plan.perks_pt || '',
                                  perks_en: plan.perks_en || '',
                                  is_active: plan.is_active,
                                  is_default: plan.is_default,
                                  sort_order: plan.sort_order,
                                });
                                setShowPlanModal(true);
                              }}
                            >
                              <Edit size={15} aria-hidden="true" />
                            </button>
                            {!plan.is_default && (
                              <button type="button" className="dash-icon-btn" aria-label={plan.is_active ? t('adminInactive') : t('adminActive')} title={plan.is_active ? t('adminInactive') : t('adminActive')} onClick={() => handleTogglePlan(plan)}>
                                {plan.is_active ? <Ban size={15} aria-hidden="true" /> : <CheckCircle2 size={15} aria-hidden="true" />}
                              </button>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </DashCard>
              )}

              {/* Pending subscription requests — approved here only after staff confirm the bank
                  transfer in the support chat; this action itself never touches money. */}
              {creditsSection === 'pending_subs' && (
                <DashCard span={12} title={t('aiPendingRequestsTitle')} description={t('aiPendingRequestsHint')}>
                  {aiPendingRequests.length === 0 ? (
                    <p className="dash-empty">{t('aiNoPendingRequests')}</p>
                  ) : (
                    <>
                    <input
                      type="search"
                      className="dash-input"
                      value={requestSearch}
                      onChange={(e) => setRequestSearch(e.target.value)}
                      placeholder={t('finSearchByReference')}
                      aria-label={t('finSearchByReference')}
                    />
                    {shownPendingRequests.length === 0 ? (
                      <p className="dash-empty">{t('finNoReferenceMatch')}</p>
                    ) : (
                    <>
                    <AdminTransferEvidenceLegend />
                    <ul className="dash-rows">
                      {shownPendingRequests.map((req) => (
                        <AdminTransferEvidenceRow key={req.id} reference={req.reference} state={transferEvidence.stateOf(req.reference)} onChanged={transferEvidence.reload} head={<>
                            <span className="dash-row-title">{req.user?.full_name || '—'}</span>
                            <span className="dash-row-desc">{req.user?.email}</span>
                            <span className="dash-row-desc">{req.plan?.name} · {t('aiRequestedCycles')}: {req.cycles} · {new Date(req.created_at).toLocaleString()}</span>
                          </>} actions={<>
                            <button
                              type="button"
                              className="dash-icon-btn"
                              title={t('aiGoToChat')}
                              aria-label={t('aiGoToChat')}
                              onClick={() => {
                                setSelectedUser({ id: req.user_id, full_name: req.user?.full_name, email: req.user?.email });
                                setAdminMessage('');
                                setActiveTab('messages');
                              }}
                            >
                              <MessageSquare size={15} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="dash-btn dash-btn--ink"
                              onClick={() => {
                                setActivatingRequest(req);
                                setActivateCycles(String(req.cycles));
                                setActivateNote('');
                              }}
                            >
                              {t('aiActivate')}
                            </button>
                            <button type="button" className="dash-btn" onClick={() => handleRejectSubscriptionRequest(req.id)} title={t('aiReject')}>
                              <XCircle size={14} aria-hidden="true" /> {t('aiReject')}
                            </button>
                          </>} />
                      ))}
                    </ul>
                    </>
                    )}
                    </>
                  )}
                </DashCard>
              )}

              {/* Active subscriptions */}
              {creditsSection === 'active_subs' && (
                <DashCard span={12} title={t('aiActiveSubscriptionsTitle')}>
                  {aiActiveSubscriptions.length === 0 ? (
                    <p className="dash-empty">{t('aiNoActiveSubscriptions')}</p>
                  ) : (
                    <ul className="dash-rows">
                      {aiActiveSubscriptions.map((sub) => (
                        <li key={sub.id} className="dash-row dash-row--wrap">
                          <span className="dash-row-main">
                            <span className="dash-row-title">{sub.user?.full_name || '—'}</span>
                            <span className="dash-row-desc">{sub.user?.email}</span>
                            <span className="dash-row-desc">{sub.plan?.name} · {t('aiRenewsOrEndsAt')}: {new Date(sub.current_period_end).toLocaleString()}</span>
                            {sub.source === 'card' && <span className="dash-chip">{t('adminSubscriptionCardBadge')}</span>}
                          </span>
                          <span className="dash-row-actions">
                            <button type="button" className="dash-btn" onClick={() => handleCancelAiSubscription(sub)}>{t('aiCancelSubscription')}</button>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </DashCard>
              )}

              {/* Cost per action */}
              {creditsSection === 'costs' && (
                <DashCard span={12} title={t('adminManageCosts')}>
                  {creditCosts.length === 0 ? (
                    <p className="dash-empty">{t('noCostsConfigured')}</p>
                  ) : (
                    <ul className="dash-rows">
                      {creditCosts.map((c) => (
                        <li key={c.feature_key} className="dash-row dash-row--wrap">
                          <span className="dash-row-main">
                            <span className="dash-row-title">{c.feature_key}</span>
                          </span>
                          <span className="dash-row-actions">
                            <label className="dash-sr-only" htmlFor={`cost-${c.feature_key}`}>{c.feature_key}</label>
                            <input
                              id={`cost-${c.feature_key}`}
                              type="number"
                              min={1}
                              defaultValue={c.credit_cost}
                              onBlur={(e) => {
                                const v = parseInt(e.target.value, 10);
                                if (v !== c.credit_cost) handleUpdateCost(c.feature_key, v);
                              }}
                              className="dash-input"
                              style={{ width: 96 }}
                            />
                            <span className="dash-muted-text text-xs">{t('creditsUnit')}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </DashCard>
              )}

              {/* Card payments (HandyPay): the switch, the payments and the deliveries. It is its own screen with its own security code. */}
              {creditsSection === 'card_payments' && <AdminCardPayments />}

              {/* Token metering for the v2 assistant: credit value + per-model prices. */}
              {creditsSection === 'metering' && <div className="dash-span-12"><AiModelPricesAdmin /></div>}

              {/* Credit packs */}
              {creditsSection === 'packages' && (
                <DashCard
                  span={12}
                  title={t('adminManagePackages')}
                  description={t('adminPackagesHint')}
                  action={(
                    <button
                      type="button"
                      className="dash-btn dash-btn--ink"
                      onClick={() => {
                        setEditingPackage(null);
                        setPackageForm({ name: '', credits_amount: 100, price_cents: 500, currency: 'usd', is_active: true, sort_order: 0 });
                        setShowPackageModal(true);
                      }}
                    >
                      <Plus size={14} aria-hidden="true" /> {t('adminNewPackage')}
                    </button>
                  )}
                >
                  {creditPackages.length === 0 ? (
                    <p className="dash-empty">{t('noPackagesAvailable')}</p>
                  ) : (
                    <ul className="dash-rows">
                      {creditPackages.map((pkg) => (
                        <li key={pkg.id} className="dash-row dash-row--wrap">
                          <span className="dash-row-main">
                            <span className="dash-row-title">{pkg.name}</span>
                            <span className="dash-row-desc">{pkg.credits_amount} {t('creditsUnit')} · {(pkg.price_cents / 100).toFixed(2)} {String(pkg.currency).toUpperCase()}</span>
                            <span className="flex flex-wrap items-center gap-1.5">
                              <span className={pkg.is_active ? 'dash-chip dash-chip--good' : 'dash-chip'}>{pkg.is_active ? t('adminActive') : t('adminInactive')}</span>
                            </span>
                          </span>
                          <span className="dash-row-actions">
                            <button
                              type="button"
                              className="dash-icon-btn"
                              aria-label={t('edit')}
                              title={t('edit')}
                              onClick={() => {
                                setEditingPackage(pkg);
                                setPackageForm({
                                  name: pkg.name,
                                  credits_amount: pkg.credits_amount,
                                  price_cents: pkg.price_cents,
                                  currency: pkg.currency,
                                  is_active: pkg.is_active,
                                  sort_order: pkg.sort_order,
                                });
                                setShowPackageModal(true);
                              }}
                            >
                              <Edit size={15} aria-hidden="true" />
                            </button>
                            <button type="button" className="dash-icon-btn" aria-label={pkg.is_active ? t('adminInactive') : t('adminActive')} title={pkg.is_active ? t('adminInactive') : t('adminActive')} onClick={() => handleTogglePackage(pkg)}>
                              {pkg.is_active ? <Ban size={15} aria-hidden="true" /> : <CheckCircle2 size={15} aria-hidden="true" />}
                            </button>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </DashCard>
              )}

              {/* Pending pack-purchase requests — same manual "confirm the bank transfer in
                  chat, then fulfill here" flow as AI plan subscriptions above, just for
                  one-off credit packs. This action itself never touches money. */}
              {creditsSection === 'pending_purchases' && (
                <DashCard span={12} title={t('aiCreditPurchaseRequestsTitle')} description={t('aiCreditPurchaseRequestsHint')}>
                  {creditPurchaseRequests.length === 0 ? (
                    <p className="dash-empty">{t('aiNoCreditPurchaseRequests')}</p>
                  ) : (
                    <>
                    <input
                      type="search"
                      className="dash-input"
                      value={requestSearch}
                      onChange={(e) => setRequestSearch(e.target.value)}
                      placeholder={t('finSearchByReference')}
                      aria-label={t('finSearchByReference')}
                    />
                    {shownPurchaseRequests.length === 0 ? (
                      <p className="dash-empty">{t('finNoReferenceMatch')}</p>
                    ) : (
                    <>
                    <AdminTransferEvidenceLegend />
                    <ul className="dash-rows">
                      {shownPurchaseRequests.map((req) => (
                        <AdminTransferEvidenceRow key={req.id} reference={req.reference} state={transferEvidence.stateOf(req.reference)} onChanged={transferEvidence.reload} head={<>
                            <span className="dash-row-title">{req.user?.full_name || '—'}</span>
                            <span className="dash-row-desc">{req.user?.email}</span>
                            <span className="dash-row-desc">{req.package?.name} · {req.credits_amount} {t('creditsUnit')} · {new Date(req.created_at).toLocaleString()}</span>
                          </>} actions={<>
                            <button
                              type="button"
                              className="dash-icon-btn"
                              title={t('aiGoToChat')}
                              aria-label={t('aiGoToChat')}
                              onClick={() => {
                                setSelectedUser({ id: req.user_id, full_name: req.user?.full_name, email: req.user?.email });
                                setAdminMessage('');
                                setActiveTab('messages');
                              }}
                            >
                              <MessageSquare size={15} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="dash-btn dash-btn--ink"
                              onClick={() => {
                                setFulfillingRequest(req);
                                setFulfillNote('');
                              }}
                            >
                              {t('aiFulfill')}
                            </button>
                            <button type="button" className="dash-btn" onClick={() => handleRejectPurchaseRequest(req.id)} title={t('aiReject')}>
                              <XCircle size={14} aria-hidden="true" /> {t('aiReject')}
                            </button>
                          </>} />
                      ))}
                    </ul>
                    </>
                    )}
                    </>
                  )}
                </DashCard>
              )}

              {/* User balances */}
              {creditsSection === 'balances' && (
                <DashCard
                  span={12}
                  title={t('adminUserBalances')}
                  action={<DashSearch value={creditSearch} onChange={setCreditSearch} label={t('search')} />}
                >
                  {creditWallets.length === 0 ? (
                    <p className="dash-empty">{t('noWallets')}</p>
                  ) : (
                    <ul className="dash-rows">
                      {creditWallets
                        .filter((w) => {
                          if (!creditSearch.trim()) return true;
                          const q = creditSearch.toLowerCase();
                          return (
                            String(w.profile?.full_name || '').toLowerCase().includes(q) ||
                            String(w.profile?.email || '').toLowerCase().includes(q)
                          );
                        })
                        .map((w) => (
                          <li key={w.id} className="dash-row dash-row--wrap">
                            <span className="dash-row-main">
                              <span className="dash-row-title">{w.profile?.full_name || '—'}</span>
                            <span className="dash-row-desc">{w.profile?.email}</span>
                              <span className="flex flex-wrap items-center gap-1.5">
                                <span className="dash-chip dash-chip--accent">{t('currentBalanceLabel')}: {w.balance}</span>
                                <span className="dash-chip">{t('totalPurchased')}: {w.lifetime_purchased}</span>
                                <span className="dash-chip">{t('totalUsed')}: {w.lifetime_used}</span>
                              </span>
                            </span>
                            <span className="dash-row-actions">
                              <button
                                type="button"
                                className="dash-btn"
                                onClick={() => {
                                  setCreditAdjustTarget({ id: w.id, name: w.profile?.full_name || w.profile?.email || w.id });
                                  setCreditAdjustAmount('');
                                  setCreditAdjustReason('');
                                }}
                              >
                                {t('adminAdjustCredits')}
                              </button>
                            </span>
                          </li>
                        ))}
                    </ul>
                  )}
                </DashCard>
              )}

              {/* Adjust-credits modal */}
              <AnimatePresence>
                {creditAdjustTarget && (
                  <div className="fixed inset-0 z-[200] flex items-center justify-center p-6">
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setCreditAdjustTarget(null)} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
                    <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="dash-dialog ui-liquid-dialog relative w-full max-w-md overflow-hidden">
                      <div className="dash-dialog-head">
                        <h3 className="dash-dialog-title">
                          {t('adminAdjustCreditsFor')} {creditAdjustTarget.name}
                        </h3>
                        <button onClick={() => setCreditAdjustTarget(null)} type="button" className="dash-icon-btn" aria-label={t('cancel')}>
                          <X size={18} aria-hidden="true" />
                        </button>
                      </div>
                      <form onSubmit={handleAdjustCredits} className="dash-form dash-form--one p-6">
                        <div className="dash-field">
                          <label className="dash-field-label">{t('adminCreditsAmount')}</label>
                          <input
                            required
                            type="number"
                            value={creditAdjustAmount}
                            onChange={(e) => setCreditAdjustAmount(e.target.value)}
                            className="dash-input"
                            placeholder="100"
                          />
                          <p className="dash-muted-text text-xs">{t('adminAmountHint')}</p>
                        </div>
                        <div className="dash-field">
                          <label className="dash-field-label">{t('adminReasonRequired')}</label>
                          <textarea
                            required
                            minLength={3}
                            value={creditAdjustReason}
                            onChange={(e) => setCreditAdjustReason(e.target.value)}
                            className="dash-textarea"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={actionLoading}
                          className="dash-btn dash-btn--ink w-full"
                        >
                          {actionLoading ? <Loader2 className="animate-spin" size={16} /> : <Sparkles size={16} />}
                          {t('adminAdjustCredits')}
                        </button>
                      </form>
                    </motion.div>
                  </div>
                )}
              </AnimatePresence>

              {/* Package create/edit modal */}
              <AnimatePresence>
                {showPackageModal && (
                  <div className="fixed inset-0 z-[200] flex items-center justify-center p-6">
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setShowPackageModal(false)} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
                    <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="dash-dialog ui-liquid-dialog relative w-full max-w-lg overflow-hidden">
                      <div className="dash-dialog-head">
                        <div>
                          <h3 className="dash-dialog-title">
                            {editingPackage ? t('adminManagePackages') : t('adminNewPackage')}
                          </h3>
                          <p className="dash-muted-text mt-1 text-xs">{t('adminPackagesHint')}</p>
                        </div>
                        <button onClick={() => setShowPackageModal(false)} type="button" className="dash-icon-btn" aria-label={t('cancel')}>
                          <X size={18} aria-hidden="true" />
                        </button>
                      </div>
                      <form onSubmit={handleSavePackage} className="dash-form dash-form--one p-6">
                        <div className="dash-field">
                          <label className="dash-field-label">{t('adminPackageName')}</label>
                          <input
                            required
                            type="text"
                            value={packageForm.name}
                            onChange={(e) => setPackageForm({ ...packageForm, name: e.target.value })}
                            className="dash-input"
                            placeholder={t('starterPackPlaceholder')}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                          <div className="dash-field">
                            <label className="dash-field-label">{t('adminCreditsAmount')} <span className="opacity-60">({t('adminCreditsMinHint')})</span></label>
                            <input
                              required
                              type="number"
                              min={20}
                              value={packageForm.credits_amount}
                              onChange={(e) => setPackageForm({ ...packageForm, credits_amount: parseInt(e.target.value, 10) })}
                              className="dash-input"
                            />
                          </div>
                          <div className="dash-field">
                            <label className="dash-field-label">{t('adminPriceCents')}</label>
                            <input
                              required
                              type="number"
                              min={1}
                              value={packageForm.price_cents}
                              onChange={(e) => setPackageForm({ ...packageForm, price_cents: parseInt(e.target.value, 10) })}
                              className="dash-input"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                          <div className="dash-field">
                            <label className="dash-field-label">{t('currencyLabel')}</label>
                            <input
                              required
                              type="text"
                              value={packageForm.currency}
                              onChange={(e) => setPackageForm({ ...packageForm, currency: e.target.value })}
                              className="dash-input"
                            />
                          </div>
                          <div className="dash-field">
                            <label className="dash-field-label">{t('orderLabel')}</label>
                            <input
                              type="number"
                              value={packageForm.sort_order}
                              onChange={(e) => setPackageForm({ ...packageForm, sort_order: parseInt(e.target.value, 10) })}
                              className="dash-input"
                            />
                          </div>
                        </div>
                        <label className="dash-check">
                          <input
                            type="checkbox"
                            checked={packageForm.is_active}
                            onChange={(e) => setPackageForm({ ...packageForm, is_active: e.target.checked })}
                          />
                          {t('adminActive')}
                        </label>
                        <button
                          type="submit"
                          disabled={actionLoading}
                          className="dash-btn dash-btn--ink w-full"
                        >
                          {actionLoading ? <Loader2 className="animate-spin" size={16} /> : <Plus size={16} />}
                          {t('create')}
                        </button>
                      </form>
                    </motion.div>
                  </div>
                )}
              </AnimatePresence>

              {/* Fulfill-pack-purchase modal (from a pending request) */}
              <AnimatePresence>
                {fulfillingRequest && (
                  <div className="fixed inset-0 z-[200] flex items-center justify-center p-6">
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setFulfillingRequest(null)} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
                    <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="dash-dialog ui-liquid-dialog relative w-full max-w-md overflow-hidden">
                      <div className="dash-dialog-head">
                        <h3 className="dash-dialog-title">
                          {t('aiFulfillFor')} {fulfillingRequest.user?.full_name || fulfillingRequest.user?.email}
                        </h3>
                        <button onClick={() => setFulfillingRequest(null)} type="button" className="dash-icon-btn" aria-label={t('cancel')}>
                          <X size={18} aria-hidden="true" />
                        </button>
                      </div>
                      <form onSubmit={handleFulfillPurchaseRequest} className="dash-form dash-form--one p-6">
                        <p className="dash-muted-text text-xs">
                          {t('adminPackageName')}: <span className="dash-strong">{fulfillingRequest.package?.name}</span>
                        </p>
                        <p className="dash-muted-text text-xs">
                          {t('adminCreditsAmount')}: <span className="dash-strong">{fulfillingRequest.credits_amount} {t('creditsUnit')}</span>
                        </p>
                        <div className="dash-field">
                          <label className="dash-field-label">{t('aiFulfillmentNote')}</label>
                          <textarea
                            value={fulfillNote}
                            onChange={(e) => setFulfillNote(e.target.value)}
                            className="dash-textarea"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={actionLoading}
                          className="dash-btn dash-btn--ink w-full"
                        >
                          {actionLoading ? <Loader2 className="animate-spin" size={16} /> : <CheckCircle2 size={16} />}
                          {t('aiFulfill')}
                        </button>
                      </form>
                    </motion.div>
                  </div>
                )}
              </AnimatePresence>

              {/* AI plan create/edit modal */}
              <AnimatePresence>
                {showPlanModal && (
                  <div className="fixed inset-0 z-[200] flex items-center justify-center p-6">
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setShowPlanModal(false)} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
                    <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="dash-dialog ui-liquid-dialog relative w-full max-w-lg overflow-hidden max-h-[90vh] overflow-y-auto">
                      <div className="dash-dialog-head sticky top-0 backdrop-blur-xl z-10">
                        <div>
                          <h3 className="dash-dialog-title">
                            {editingPlan ? t('aiEditPlan') : t('aiNewPlan')}
                          </h3>
                          <p className="dash-muted-text mt-1 text-xs">{t('aiPlansAdminHint')}</p>
                        </div>
                        <button onClick={() => setShowPlanModal(false)} type="button" className="dash-icon-btn" aria-label={t('cancel')}>
                          <X size={18} aria-hidden="true" />
                        </button>
                      </div>
                      <form onSubmit={handleSavePlan} className="dash-form dash-form--one p-6">
                        <div className="grid grid-cols-2 gap-4">
                          <div className="dash-field">
                            <label className="dash-field-label">{t('aiPlanCode')}</label>
                            <input
                              required
                              type="text"
                              value={planForm.code}
                              onChange={(e) => setPlanForm({ ...planForm, code: e.target.value })}
                              className="dash-input font-mono"
                              placeholder="visa"
                            />
                          </div>
                          <div className="dash-field">
                            <label className="dash-field-label">{t('aiPlanName')}</label>
                            <input
                              required
                              type="text"
                              value={planForm.name}
                              onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
                              className="dash-input"
                              placeholder="Visa"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-4">
                          <div className="dash-field">
                            <label className="dash-field-label">{t('aiPlanPrice')}</label>
                            <input
                              required
                              type="number"
                              min={0}
                              step="0.01"
                              value={planForm.price_amount}
                              onChange={(e) => setPlanForm({ ...planForm, price_amount: parseFloat(e.target.value) })}
                              className="dash-input"
                            />
                          </div>
                          <div className="dash-field">
                            <label className="dash-field-label">{t('currencyLabel')}</label>
                            <input
                              required
                              type="text"
                              value={planForm.currency}
                              onChange={(e) => setPlanForm({ ...planForm, currency: e.target.value })}
                              className="dash-input"
                            />
                          </div>
                          <div className="dash-field">
                            <label className="dash-field-label">{t('aiBillingIntervalLabel')}</label>
                            <select
                              value={planForm.billing_interval}
                              onChange={(e) => setPlanForm({ ...planForm, billing_interval: e.target.value as AiBillingInterval })}
                              className="dash-input"
                            >
                              <option value="monthly">{t('aiBillingIntervalMonthly')}</option>
                              <option value="quarterly">{t('aiBillingIntervalQuarterly')}</option>
                              <option value="semiannual">{t('aiBillingIntervalSemiannual')}</option>
                              <option value="annual">{t('aiBillingIntervalAnnual')}</option>
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-4">
                          <div className="dash-field">
                            <label className="dash-field-label">{t('aiPlanSessionLimit')}</label>
                            <input
                              required
                              type="number"
                              min={0}
                              value={planForm.session_limit}
                              onChange={(e) => setPlanForm({ ...planForm, session_limit: parseInt(e.target.value, 10) || 0 })}
                              className="dash-input"
                            />
                          </div>
                          <div className="dash-field">
                            <label className="dash-field-label">{t('aiPlanWeeklyLimit')}</label>
                            <input
                              required
                              type="number"
                              min={0}
                              value={planForm.weekly_limit}
                              onChange={(e) => setPlanForm({ ...planForm, weekly_limit: parseInt(e.target.value, 10) || 0 })}
                              className="dash-input"
                            />
                          </div>
                          <div className="dash-field">
                            <label className="dash-field-label">{t('aiPlanAdvancedLimit')}</label>
                            <input
                              required
                              type="number"
                              min={0}
                              value={planForm.weekly_advanced_limit}
                              onChange={(e) => setPlanForm({ ...planForm, weekly_advanced_limit: parseInt(e.target.value, 10) || 0 })}
                              className="dash-input"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div className="dash-field">
                            <label className="dash-field-label">{t('aiPlanSessionWindowHours')}</label>
                            <input
                              required
                              type="number"
                              min={1}
                              max={24}
                              value={planForm.session_window_hours}
                              onChange={(e) => setPlanForm({ ...planForm, session_window_hours: parseInt(e.target.value, 10) || 5 })}
                              className="dash-input"
                            />
                          </div>
                          <div className="dash-field">
                            <label className="dash-field-label">{t('aiPlanIncludedCredits')}</label>
                            <input
                              type="number"
                              min={0}
                              value={planForm.included_credits}
                              onChange={(e) => setPlanForm({ ...planForm, included_credits: parseInt(e.target.value, 10) || 0 })}
                              className="dash-input"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div className="dash-field">
                            <label className="dash-field-label">{t('aiPlanDescriptionPt')}</label>
                            <textarea
                              value={planForm.description_pt}
                              onChange={(e) => setPlanForm({ ...planForm, description_pt: e.target.value })}
                              className="dash-textarea"
                            />
                          </div>
                          <div className="dash-field">
                            <label className="dash-field-label">{t('aiPlanDescriptionEn')}</label>
                            <textarea
                              value={planForm.description_en}
                              onChange={(e) => setPlanForm({ ...planForm, description_en: e.target.value })}
                              className="dash-textarea"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div className="dash-field">
                            <label className="dash-field-label">{t('aiPlanPerksPt')}</label>
                            <textarea
                              value={planForm.perks_pt}
                              onChange={(e) => setPlanForm({ ...planForm, perks_pt: e.target.value })}
                              className="dash-textarea"
                              placeholder={t('aiPlanPerksPlaceholder')}
                            />
                          </div>
                          <div className="dash-field">
                            <label className="dash-field-label">{t('aiPlanPerksEn')}</label>
                            <textarea
                              value={planForm.perks_en}
                              onChange={(e) => setPlanForm({ ...planForm, perks_en: e.target.value })}
                              className="dash-textarea"
                              placeholder={t('aiPlanPerksPlaceholder')}
                            />
                          </div>
                        </div>

                        <div className="dash-field">
                          <label className="dash-field-label">{t('orderLabel')}</label>
                          <input
                            type="number"
                            value={planForm.sort_order}
                            onChange={(e) => setPlanForm({ ...planForm, sort_order: parseInt(e.target.value, 10) || 0 })}
                            className="dash-input"
                          />
                        </div>

                        <label className="dash-check">
                          <input
                            type="checkbox"
                            checked={planForm.is_active}
                            onChange={(e) => setPlanForm({ ...planForm, is_active: e.target.checked })}
                          />
                          {t('adminActive')}
                        </label>
                        <label className="dash-check">
                          <input
                            type="checkbox"
                            checked={planForm.is_default}
                            onChange={(e) => setPlanForm({ ...planForm, is_default: e.target.checked })}
                          />
                          {t('aiPlanMakeDefault')}
                        </label>

                        <button
                          type="submit"
                          disabled={actionLoading}
                          className="dash-btn dash-btn--ink w-full"
                        >
                          {actionLoading ? <Loader2 className="animate-spin" size={16} /> : <Plus size={16} />}
                          {editingPlan ? t('save') : t('create')}
                        </button>
                      </form>
                    </motion.div>
                  </div>
                )}
              </AnimatePresence>

              {/* Activate-subscription modal (from a pending request) */}
              <AnimatePresence>
                {activatingRequest && (
                  <div className="fixed inset-0 z-[200] flex items-center justify-center p-6">
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setActivatingRequest(null)} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
                    <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="dash-dialog ui-liquid-dialog relative w-full max-w-md overflow-hidden">
                      <div className="dash-dialog-head">
                        <h3 className="dash-dialog-title">
                          {t('aiActivateFor')} {activatingRequest.user?.full_name || activatingRequest.user?.email}
                        </h3>
                        <button onClick={() => setActivatingRequest(null)} type="button" className="dash-icon-btn" aria-label={t('cancel')}>
                          <X size={18} aria-hidden="true" />
                        </button>
                      </div>
                      <form onSubmit={handleActivateSubscriptionRequest} className="dash-form dash-form--one p-6">
                        <p className="dash-muted-text text-xs">
                          {t('aiPlanName')}: <span className="dash-strong">{activatingRequest.plan?.name}</span>
                        </p>
                        <div className="dash-field">
                          <label className="dash-field-label">{t('aiRequestedCycles')}</label>
                          <input
                            required
                            type="number"
                            min={1}
                            max={24}
                            value={activateCycles}
                            onChange={(e) => setActivateCycles(e.target.value)}
                            className="dash-input"
                          />
                          <p className="dash-muted-text text-xs">{t('aiCyclesHint')}</p>
                        </div>
                        <div className="dash-field">
                          <label className="dash-field-label">{t('aiActivationNote')}</label>
                          <textarea
                            value={activateNote}
                            onChange={(e) => setActivateNote(e.target.value)}
                            className="dash-textarea"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={actionLoading}
                          className="dash-btn dash-btn--ink w-full"
                        >
                          {actionLoading ? <Loader2 className="animate-spin" size={16} /> : <CheckCircle2 size={16} />}
                          {t('aiActivate')}
                        </button>
                      </form>
                    </motion.div>
                  </div>
                )}
              </AnimatePresence>
            </div>
          )}

          {activeTab === 'backups' && access === 'admin' && <AdminBackups />}
          {activeTab === 'financial' && <AdminFinancialDashboard />}

          {activeTab === 'postapprovals' && (
            <div className="dash-grid">
              {/* One approval queue at a time, what waits in each counted on its pill. */}
              <div className="dash-span-12">
                <DashTabs label={t('tabApprovals') || 'Aprovações'} role="tablist">
                  {([
                    { id: 'posts', label: t('tabPostApprovals') || 'Publicações', icon: FileText },
                    { id: 'business', label: t('tabBusinessApprovals') || 'Negócios', icon: Building2 },
                    { id: 'services', label: t('tabServiceApprovals') || 'Serviços', icon: Briefcase },
                    { id: 'menus', label: t('tabMenuApprovals') || 'Menus de serviços', icon: BookOpen },
                    { id: 'accommodations', label: t('tabAccommodationApprovals') || 'Alojamentos', icon: Home },
                  ] as const).map((sec) => {
                    const count = approvalPendingCounts[sec.id] || 0;
                    return (
                      <button key={sec.id} type="button" role="tab" className="dash-tab" aria-selected={approvalSection === sec.id} onClick={() => setApprovalSection(sec.id)}>
                        <sec.icon size={14} aria-hidden="true" />
                        {sec.label}
                        {count > 0 && <span className="dash-nav-count">{count}</span>}
                      </button>
                    );
                  })}
                </DashTabs>
              </div>

              {approvalSection === 'posts' && (
                <div className="dash-span-12">
                  <AdminPostApprovals canModerate={access === 'admin'} onPendingCountChange={(c) => setApprovalPendingCounts((p) => (p.posts === c ? p : { ...p, posts: c }))} />
                </div>
              )}
              {approvalSection === 'business' && (
                <ModerationQueue definition={BUSINESS_QUEUE} onDecided={refreshAfterDecision} />
              )}
              {approvalSection === 'services' && (
                <ModerationQueue definition={SERVICE_QUEUE} onDecided={refreshAfterDecision} header={access === 'admin' ? <AdminMentoringVideoSwitch /> : undefined} />
              )}
              {approvalSection === 'menus' && (
                <ModerationQueue definition={MENU_QUEUE} onDecided={refreshAfterDecision} />
              )}
              {approvalSection === 'accommodations' && (
                <ModerationQueue definition={ACCOMMODATION_QUEUE} onDecided={refreshAfterDecision} />
              )}
            </div>
          )}

          {activeTab === 'reports' && (
            <div className="dash-grid">
              <ReportsList />
              <TrustStaffPanel />
            </div>
          )}
        </>
      )}

      <AnimatePresence>
        {badReviewsModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6">
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setBadReviewsModal(null)}
              className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="dash-dialog ui-liquid-dialog relative flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden"
            >
              <div className="dash-dialog-head shrink-0">
                <div className="flex min-w-0 items-center gap-3">
                  <ThumbsDown size={18} className="dash-muted-text shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <h3 className="dash-dialog-title">{t('badReviewsTitle')}</h3>
                    <p className="dash-muted-text truncate text-xs">{badReviewsModal.businessName}</p>
                  </div>
                </div>
                <button type="button" onClick={() => setBadReviewsModal(null)} className="dash-icon-btn" aria-label={t('cancel')}>
                  <X size={18} aria-hidden="true" />
                </button>
              </div>

              <div className="overflow-y-auto">
                {loadingBadReviews ? (
                  <div className="flex items-center justify-center p-16">
                    <Loader2 size={24} className="animate-spin" aria-hidden="true" />
                  </div>
                ) : badReviewsList.length > 0 ? (
                  <ul className="dash-rows" style={{ margin: 0, padding: '8px 22px 16px' }}>
                    {badReviewsList.map((review) => {
                      const openUser = () => {
                        if (!review.user?.id) return;
                        setBadReviewsModal(null);
                        setDetailUserId(review.user.id);
                        setActiveTab('users');
                      };
                      return (
                        <li key={review.id} className="dash-row" style={{ alignItems: 'flex-start' }}>
                          <button type="button" onClick={openUser} className="shrink-0" title={t('viewUserDetails')}>
                            <Avatar src={review.user?.avatar_url} alt={review.user?.full_name || ''} className="dash-photo" />
                          </button>
                          <span className="dash-row-main" style={{ gap: 4 }}>
                            <span className="flex items-center justify-between gap-3">
                              <button type="button" onClick={openUser} className="dash-row-title" style={{ textAlign: 'left' }}>
                                {review.user?.full_name || t('user')}
                              </button>
                              <span className="dash-chip dash-chip--accent shrink-0">
                                {'★'.repeat(Math.max(0, review.rating || 0))}{'☆'.repeat(Math.max(0, 5 - (review.rating || 0)))}
                              </span>
                            </span>
                            <span className="dash-row-desc">{review.user?.email}</span>
                            {review.comment && <span className="dash-row-desc dash-strong" style={{ whiteSpace: 'normal', fontWeight: 400 }}>{review.comment}</span>}
                            <span className="dash-row-desc">{new Date(review.created_at).toLocaleString()}</span>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="dash-empty">{t('noBadReviewsForPage')}</p>
                )}
              </div>
            </motion.div>
          </div>
        )}

      </AnimatePresence>

      <AnimatePresence>
        {showCreateScholarshipModal && (
          <CreateScholarshipModal 
            isOpen={showCreateScholarshipModal} 
            onClose={() => setShowCreateScholarshipModal(false)} 
            onCreated={() => {
              setShowCreateScholarshipModal(false);
              fetchData();
            }}
          />
        )}
      </AnimatePresence>

      {/* Deactivate Modal */}
      <AnimatePresence>
        {showDeactivateModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setShowDeactivateModal(false)} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="dash-dialog ui-liquid-dialog relative w-full max-w-md p-6 sm:p-8">
              <h3 className="dash-dialog-title">{t('deactivate')} {deactivationType}</h3>
              <div className="dash-form dash-form--one">
                <label className="dash-field">
                  <span className="dash-field-label">{t('duration')} (Months)</span>
                  <select className="dash-input" value={deactivationMonths} onChange={(e) => setDeactivationMonths(parseInt(e.target.value))}>
                    {[1, 2, 3, 4].map(m => <option key={m} value={m}>{m} {t('month')}{m > 1 ? 's' : ''}</option>)}
                  </select>
                </label>
                <div className="dash-field">
                  <div className="flex items-center justify-between gap-2">
                    <label className="dash-field-label" htmlFor="deactivation-reason">{t('reason')}</label>
                    <button type="button" className="dash-btn" onClick={() => sendMessage(targetOwnerId || targetId!)} disabled={!adminMessage.trim() || actionLoading}>
                      <Send size={14} aria-hidden="true" /> {t('sendAsDirectMessage')}
                    </button>
                  </div>
                  <textarea id="deactivation-reason" rows={5} className="dash-textarea" value={adminMessage} onChange={(e) => setAdminMessage(e.target.value)} placeholder={t('writeReason')} />
                </div>
                <div className="dash-dialog-actions">
                  <button type="button" className="dash-btn" onClick={() => setShowDeactivateModal(false)}>{t('cancel')}</button>
                  <button type="button" className="dash-btn dash-btn--ink" onClick={confirmDeactivation} disabled={actionLoading}>
                    {actionLoading ? <Loader2 className="animate-spin" size={16} aria-hidden="true" /> : <XCircle size={16} aria-hidden="true" />} {t('deactivate')}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* The conversation opened from a list: the same panel as the Messages tab, alone. */}
      <AnimatePresence>
        {selectedUser && activeTab !== 'messages' && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setSelectedUser(null)} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="ui-liquid-dialog relative flex w-full max-w-2xl flex-col overflow-hidden">
              <div className="dash-card dash-chat dash-chat--dialog">
                <ConversationPanel
                  person={selectedUser}
                  messages={messages}
                  draft={adminMessage}
                  onDraft={setAdminMessage}
                  onSend={() => sendMessage(selectedUser.id)}
                  sending={actionLoading}
                  onUpload={handleImageUpload}
                  uploading={uploadingImage}
                  actions={(
                    <button type="button" className="dash-icon-btn" onClick={() => setSelectedUser(null)} aria-label={t('cancel')}>
                      <X size={16} aria-hidden="true" />
                    </button>
                  )}
                />
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Detail Modal (for verifications) */}
      <AnimatePresence>
      </AnimatePresence>
      </main>
      </div>
      {cropper}
    </div>
  );
}
