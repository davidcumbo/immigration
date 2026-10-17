import React, { useState, useEffect, useMemo } from 'react';
import { openSafeExternalUrl, safeExternalHref } from '../lib/safeUrl';
import { Shield, Users, UserCheck, FileText, MessageSquare, BarChart3, CheckCircle2, XCircle, Eye, Search, Filter, AlertCircle, MapPin, Image as ImageIcon, Plus, Globe, User, Loader2, Send, X, Trash2, Building2, Home, DollarSign, Bed, Bath, Clock, Quote, AlertTriangle, ShieldCheck, Ban, ExternalLink, Zap, Edit, BookOpen, LogOut, Sparkles, TrendingUp, ThumbsDown, ThumbsUp, Briefcase, Crown, Landmark, Wallet, Package, ShoppingCart, Activity, Users2, Clapperboard, Compass, Brain, RefreshCw, BadgeCheck } from 'lucide-react';
import { AdminDashboardSkeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { Avatar } from '../components/Avatar';
import { AdminUserDetail } from '../components/AdminUserDetail';
import { ShortsAdminPanel } from '../components/shorts/ShortsAdminPanel';
import { PathsAdminPanel } from '../components/paths/PathsAdminPanel';
import { AdminSpecialistVerifications } from '../components/AdminSpecialistVerifications';
import { AdminBusinessDetail } from '../components/AdminBusinessDetail';
import { AdminPostApprovals } from '../components/AdminPostApprovals';
import { AdminBusinessApprovals } from '../components/AdminBusinessApprovals';
import { AdminServiceApprovals } from '../components/AdminServiceApprovals';
import { AdminMenuApprovals } from '../components/AdminMenuApprovals';
import { AdminAccommodationApprovals } from '../components/AdminAccommodationApprovals';
import { AdminLeadershipTab } from '../components/AdminLeadershipTab';
import { AdminFinancialDashboard } from '../components/AdminFinancialDashboard';
import { WorkerHomeTab } from '../components/WorkerHomeTab';
import { motion, AnimatePresence } from 'motion/react';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { AiModelPricesAdmin } from '../components/ai/AiModelPricesAdmin';
import { useAuth } from '../lib/AuthContext';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { Stories } from '../components/Stories';
import { supabase } from '../lib/supabase';
import { messageApi } from '../lib/socialApi';
import { uploadToR2 } from '../lib/storage';
import { useImageCropper } from '../components/useImageCropper';
import { AdComposerModal } from '../components/ads/AdComposerModal';
import { AD_PLAN_COLUMNS, formatAdPrice, parseAdPriceToCents, type AdPlan } from '../lib/adPlans';
import { manageUser as workerManageUser, type WorkerPermission } from '../lib/financeClient';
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
  type CreditPurchaseRequest,
} from '../lib/creditsClient';
import { reportReasonLabel } from '../lib/reportReasons';
import { BRAIN_MAX_CHARS, brainInstructionChars, selectBrainInstructions, type BrainFeature, type BrainInstruction } from '../lib/panfiloBrain';
import { Link, useSearchParams } from 'react-router-dom';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, 
  LineChart, Line, AreaChart, Area, PieChart, Pie, Cell 
} from 'recharts';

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

function CreateCoverAdModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: () => void }) {
  const [loading, setLoading] = useState(false);
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [formData, setFormData] = useState({
    public_id: '',
    image_url: '',
    duration_days: 30,
    status: 'active'
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setLoading(true);
      const { error } = await supabase
        .from('cover_ads')
        .insert(formData);

      if (error) throw error;
      addToast(t('coverAdCreatedSuccess'), 'success');
      onSuccess();
    } catch (err) {
      console.error('Error creating cover ad:', err);
      addToast(t('coverAdCreateError'), 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
      <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="ui-liquid-dialog relative w-full max-w-md p-8">
        <h3 className="text-2xl font-bold mb-6 text-foreground">{t('createCoverAd')}</h3>
        <form onSubmit={handleSubmit} className="space-y-6">
          <div>
            <label className="text-sm font-semibold text-slate-500 mb-2 block">{t('adPublicIdLabel')}</label>
            <input 
              required
              type="text"
              value={formData.public_id}
              onChange={(e) => setFormData({ ...formData, public_id: e.target.value })}
              className="w-full px-4 py-3 bg-border border border-transparent rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all"
              placeholder={t('publicIdPlaceholder')}
            />
          </div>
          <div>
            <label className="text-sm font-semibold text-slate-500 mb-2 block">{t('imageUrlLabel')}</label>
            <input 
              required
              type="url"
              value={formData.image_url}
              onChange={(e) => setFormData({ ...formData, image_url: e.target.value })}
              className="w-full px-4 py-3 bg-border border border-transparent rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all"
              placeholder="https://images.unsplash.com/..."
            />
          </div>
          <div>
            <label className="text-sm font-semibold text-slate-500 mb-2 block">{t('adDurationDaysLabel')}</label>
            <input 
              required
              type="number"
              value={formData.duration_days}
              onChange={(e) => setFormData({ ...formData, duration_days: parseInt(e.target.value) })}
              className="w-full px-4 py-3 bg-border border border-transparent rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all"
              min="1"
            />
          </div>
          <div className="flex gap-4 pt-4">
            <button type="button" onClick={onClose} className="flex-1 py-3 bg-foreground/5 hover:bg-foreground/10 rounded-xl font-bold transition-all">{t('cancel')}</button>
            <button type="submit" disabled={loading} className="flex-1 py-3 bg-accent hover:bg-accent-hover text-black font-bold rounded-xl transition-all flex items-center justify-center gap-2 active:scale-95">
              {loading ? <Loader2 className="animate-spin" size={18} /> : <Plus size={18} />} {t('create')}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}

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
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-6">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
      <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="ui-liquid-dialog relative w-full max-w-2xl overflow-hidden">
        <div className="p-6 border-b border-border flex items-center justify-between">
          <h3 className="ui-section-label">{t('postNewScholarship')}</h3>
          <button onClick={onClose} className="p-2 hover:bg-surface-2 rounded-sm transition-colors text-muted-foreground">
            <X size={20} />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-sm font-semibold text-muted-foreground">{t('scholarshipTitleLabel')}</label>
              <input
                required
                type="text"
                value={formData.title}
                onChange={(e) => setFormData({...formData, title: e.target.value})}
                className="w-full px-4 py-2.5 bg-surface-2 border border-border rounded-sm text-sm font-semibold text-foreground outline-none focus:border-accent/50 transition-colors"
                placeholder={t('scholarshipTitlePlaceholder')}
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-semibold text-muted-foreground">{t('offeringEntityLabel')}</label>
              <input
                required
                type="text"
                value={formData.provider}
                onChange={(e) => setFormData({...formData, provider: e.target.value})}
                className="w-full px-4 py-2.5 bg-surface-2 border border-border rounded-sm text-sm font-semibold text-foreground outline-none focus:border-accent/50 transition-colors"
                placeholder={t('scholarshipProviderPlaceholder')}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-sm font-semibold text-muted-foreground">{t('countryLabel')}</label>
              <input
                required
                type="text"
                value={formData.country}
                onChange={(e) => setFormData({...formData, country: e.target.value})}
                className="w-full px-4 py-2.5 bg-surface-2 border border-border rounded-sm text-sm font-semibold text-foreground outline-none focus:border-accent/50 transition-colors"
                placeholder={t('countryExamplePlaceholder')}
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-semibold text-muted-foreground">{t('educationLevelLabel')}</label>
              <input
                required
                type="text"
                value={formData.education_level}
                onChange={(e) => setFormData({...formData, education_level: e.target.value})}
                className="w-full px-4 py-2.5 bg-surface-2 border border-border rounded-sm text-sm font-semibold text-foreground outline-none focus:border-accent/50 transition-colors"
                placeholder={t('levelExamplePlaceholder')}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-sm font-semibold text-muted-foreground">{t('deadlineLabel')}</label>
              <input
                required
                type="date"
                value={formData.deadline}
                onChange={(e) => setFormData({...formData, deadline: e.target.value})}
                className="w-full px-4 py-2.5 bg-surface-2 border border-border rounded-sm text-sm font-semibold text-foreground outline-none focus:border-accent/50 transition-colors"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-semibold text-muted-foreground">{t('fundingTypeLabel')}</label>
              <select
                required
                value={formData.funding_type}
                onChange={(e) => setFormData({...formData, funding_type: e.target.value})}
                className="w-full px-4 py-2.5 bg-surface-2 border border-border rounded-sm text-sm font-semibold text-foreground outline-none focus:border-accent/50 transition-colors appearance-none"
              >
                <option value="total">{t('totalFunded')}</option>
                <option value="partial">{t('partiallyFunded')}</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-sm font-semibold text-muted-foreground">{t('scholarshipRequirementsLabel')}</label>
            <textarea
              required
              value={formData.requirements}
              onChange={(e) => setFormData({...formData, requirements: e.target.value})}
              className="w-full px-4 py-2.5 bg-surface-2 border border-border rounded-sm text-sm font-semibold text-foreground outline-none min-h-[100px] resize-none focus:border-accent/50 transition-colors"
              placeholder={t('jobDescPlaceholder')}
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-semibold text-muted-foreground">{t('scholarshipLinkLabel')}</label>
            <input
              required
              type="url"
              value={formData.link}
              onChange={(e) => setFormData({...formData, link: e.target.value})}
              className="w-full px-4 py-2.5 bg-surface-2 border border-border rounded-sm text-sm font-semibold text-foreground outline-none focus:border-accent/50 transition-colors"
              placeholder="https://exemplo.com/bolsa"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-cta text-cta-foreground border border-cta font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90 disabled:opacity-50"
          >
            {loading ? <Loader2 className="animate-spin" size={16} /> : <Plus size={16} />}
            {t('postScholarshipBtn')}
          </button>
        </form>
      </motion.div>
    </div>
  );
}

// Every admin tab except 'financial' (its own financial_role system) and
// 'home' (the worker's own landing tab, not something to grant) maps to a
// permission a worker can be granted — see
// supabase/migrations/20260814100000_workers_all_admin_tabs.sql for the RLS
// grants each key unlocks server-side. 'publicity_cover_chat' shares
// 'publicity' — same underlying data, just a second view of it.
const WORKER_TAB_PERMISSION: Record<string, WorkerPermission> = {
  geral: 'geral',
  users: 'users',
  businesses: 'businesses',
  postapprovals: 'approvals',
  leadership: 'leadership',
  activations: 'activations',
  deactivated: 'deactivated',
  publicity: 'publicity',
  publicity_cover_chat: 'publicity',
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
};

/** Unique channel names: a re-subscribe must never be handed the channel still closing. */
let adminChatChannelSerial = 0;

export function AdminPage() {
  const { t, translateValue, language } = useLanguage();
  const { addToast } = useToast();
  const { worker, session } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = (searchParams.get('tab') || 'geral') as 'home' | 'geral' | 'users' | 'businesses' | 'leadership' | 'activations' | 'publicity' | 'publicity_cover_chat' | 'deactivated' | 'messages' | 'reports' | 'postapprovals' | 'scholarships' | 'panfiloai' | 'blog' | 'credits' | 'badreviews' | 'financial' | 'shorts' | 'paths' | 'verifications';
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
  const [continents, setContinents] = useState<any[]>(() => cachedAdminPage?.continents || []);
  const [countries, setCountries] = useState<any[]>(() => cachedAdminPage?.countries || []);
  const [groups, setGroups] = useState<any[]>(() => cachedAdminPage?.groups || []);
  const [publicities, setPublicities] = useState<any[]>(() => cachedAdminPage?.publicities || []);
  // Pricing plans the administration sells to business pages, and the blank-slate form for
  // adding one. Editing an existing plan is deliberately not offered: a plan a page already
  // submitted against is a quoted price, so it is deactivated and replaced, never rewritten.
  const [adPlans, setAdPlans] = useState<AdPlan[]>(() => cachedAdminPage?.adPlans || []);
  const [adPlanForm, setAdPlanForm] = useState({ name: '', placement: 'feed', duration_days: 7, price: '', display_seconds: 8 });
  const [approvalSection, setApprovalSection] = useState<'posts' | 'business' | 'services' | 'menus' | 'accommodations'>('posts');
  const [approvalPendingCounts, setApprovalPendingCounts] = useState<Record<string, number>>(() => cachedAdminPage?.approvalPendingCounts || {});
  const [users, setUsers] = useState<any[]>(() => cachedAdminPage?.users || []);
  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<'all' | 'active' | 'deactivated' | 'banned'>('all');
  const [businesses, setBusinesses] = useState<any[]>(() => cachedAdminPage?.businesses || []);
  const [oldUsers, setOldUsers] = useState<any[]>(() => cachedAdminPage?.oldUsers || []);
  const [oldBusinesses, setOldBusinesses] = useState<any[]>(() => cachedAdminPage?.oldBusinesses || []);
  const [activationRequests, setActivationRequests] = useState<any[]>(() => cachedAdminPage?.activationRequests || []);
  const [chatUsers, setChatUsers] = useState<any[]>(() => cachedAdminPage?.chatUsers || []);
  const [coverAds, setCoverAds] = useState<any[]>(() => cachedAdminPage?.coverAds || []);
  const [scholarships, setScholarships] = useState<any[]>(() => cachedAdminPage?.scholarships || []);
  const [reports, setReports] = useState<any[]>(() => cachedAdminPage?.reports || []);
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

  // How many times each reported user/page has been reported across ALL their
  // reports (post + message), so the admin can spot repeat offenders at a glance.
  const { reportCountsByUser, maxReportCount } = useMemo(() => {
    const counts = new Map<string, number>();
    for (const report of reports) {
      if (!report.reported_user_id) continue;
      counts.set(report.reported_user_id, (counts.get(report.reported_user_id) || 0) + 1);
    }
    const max = counts.size > 0 ? Math.max(...counts.values()) : 0;
    return { reportCountsByUser: counts, maxReportCount: max };
  }, [reports]);

  // Client-side filter for the Users tab — the full roster is already loaded
  // (small user base), so a round trip per keystroke would be wasted work.
  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (userStatusFilter !== 'all' && u.status !== userStatusFilter) return false;
      if (!q) return true;
      return (
        u.full_name?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q) ||
        u.username?.toLowerCase().includes(q)
      );
    });
  }, [users, userSearch, userStatusFilter]);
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
  const [analyticsData, setAnalyticsData] = useState<any>(() => cachedAdminPage?.analyticsData || null);
  const [showCreatePublicityModal, setShowCreatePublicityModal] = useState(false);

  // --- AI credits management ---
  const [creditWallets, setCreditWallets] = useState<any[]>(() => cachedAdminPage?.creditWallets || []);
  const [creditPackages, setCreditPackages] = useState<any[]>(() => cachedAdminPage?.creditPackages || []);
  const [creditCosts, setCreditCosts] = useState<any[]>(() => cachedAdminPage?.creditCosts || []);
  const [creditStats, setCreditStats] = useState<{ revenueCents: number; creditsSold: number; creditsUsed: number }>({
    revenueCents: 0,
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
  // fulfill here" flow as AI plan subscriptions, just for one-off credit packs (no Stripe).
  const [creditPurchaseRequests, setCreditPurchaseRequests] = useState<CreditPurchaseRequest[]>(() => cachedAdminPage?.creditPurchaseRequests || []);
  const [fulfillingRequest, setFulfillingRequest] = useState<CreditPurchaseRequest | null>(null);
  const [fulfillNote, setFulfillNote] = useState('');
  const [packageForm, setPackageForm] = useState({
    name: '',
    credits_amount: 100,
    price_cents: 500,
    currency: 'usd',
    stripe_price_id: '',
    is_active: true,
    sort_order: 0,
  });

  // Horizontal sub-tabs for the Credits admin tab — one screen per concern
  // instead of one long scroll (balances / plans / requests / costs / packages).
  type CreditsSection = 'balances' | 'ai_plans' | 'pending_subs' | 'active_subs' | 'costs' | 'metering' | 'packages' | 'pending_purchases';
  const [creditsSection, setCreditsSection] = useState<CreditsSection>('balances');

  // Same sub-tab treatment for Desativados (users vs. businesses) and Geral
  // (charts grouped by concern instead of one long scroll).
  type DeactivatedSection = 'users' | 'businesses';
  const [deactivatedSection, setDeactivatedSection] = useState<DeactivatedSection>('users');
  type GeralSection = 'charts' | 'insights' | 'activity';
  const [geralSection, setGeralSection] = useState<GeralSection>('charts');

  // --- AI plans (Claude-Code-style session/week allowances) + manual subscriptions ---
  const [aiPlans, setAiPlans] = useState<AiPlan[]>(() => cachedAdminPage?.aiPlans || []);
  const [aiPendingRequests, setAiPendingRequests] = useState<AiSubscriptionRequestRow[]>(() => cachedAdminPage?.aiPendingRequests || []);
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
    author_name: 'Equipe HIMMIH',
    read_time: 5,
    is_published: true
  });

  const handleCreateAdPlan = async () => {
    const cents = parseAdPriceToCents(adPlanForm.price);
    if (!adPlanForm.name.trim() || cents === null) {
      addToast(t('invalidPrice'), 'error');
      return;
    }
    try {
      setLoading(true);
      const { error } = await supabase.from('ad_plans').insert({
        name: adPlanForm.name.trim(),
        placement: adPlanForm.placement,
        duration_days: Number(adPlanForm.duration_days) || 7,
        price_cents: cents,
        // Only carried for the Shorts placement — a feed or cover plan has no on-screen timer.
        display_seconds: adPlanForm.placement === 'shorts' ? Number(adPlanForm.display_seconds) || 8 : null,
      });
      if (error) throw error;
      addToast(t('planSaved'), 'success');
      setAdPlanForm({ name: '', placement: 'feed', duration_days: 7, price: '', display_seconds: 8 });
      fetchData();
    } catch (error: any) {
      addToast(error.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteAdPlan = async (id: string) => {
    if (!confirm(t('confirmDelete') || 'Eliminar?')) return;
    try {
      const { error } = await supabase.from('ad_plans').delete().eq('id', id);
      if (error) throw error;
      addToast(t('planDeleted'), 'success');
      fetchData();
    } catch (error: any) {
      addToast(error.message, 'error');
    }
  };

  /**
   * Approving is what sponsors a business's submission and puts it live.
   *
   * Routed through the `review_advertisement` RPC rather than a direct UPDATE so the expiry
   * is computed in Postgres from the plan the page actually chose — a duration the browser
   * cannot influence — and so the status flip and the expiry land in one statement.
   */
  const handleReviewAd = async (adId: string, approve: boolean) => {
    const note = approve ? null : (prompt(t('rejectAd') + ':') ?? null);
    try {
      setActionLoading(true);
      const { error } = await supabase.rpc('review_advertisement', {
        p_ad_id: adId,
        p_approve: approve,
        p_note: note,
      });
      if (error) throw error;
      addToast(approve ? t('adApproved') : t('adRejected'), 'success');
      fetchData();
    } catch (error: any) {
      addToast(error.message, 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeletePublicity = async (id: string) => {
    if (!confirm(t('confirmDeleteAd'))) return;
    try {
      const { error } = await supabase.from('advertisements').delete().eq('id', id);
      if (error) throw error;
      addToast(t('toastAdDeleted'), 'success');
      fetchData();
    } catch (error: any) {
      addToast(error.message, 'error');
    }
  };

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
        stripe_price_id: (packageForm.stripe_price_id || '').trim() || null,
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
      setPackageForm({ name: '', credits_amount: 100, price_cents: 500, currency: 'usd', stripe_price_id: '', is_active: true, sort_order: 0 });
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

  const handleCancelAiSubscription = async (userId: string) => {
    try {
      setActionLoading(true);
      await cancelAiSubscription(userId, 'Cancelled by admin');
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
  const [showCreateCoverAdModal, setShowCreateCoverAdModal] = useState(false);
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

  // Which tab the 28 state variables below currently hold data for. The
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
        setContinents(warm.continents || []);
        setCountries(warm.countries || []);
        setGroups(warm.groups || []);
        setPublicities(warm.publicities || []);
        setAdPlans(warm.adPlans || []);
        setApprovalPendingCounts(warm.approvalPendingCounts || {});
        setUsers(warm.users || []);
        setBusinesses(warm.businesses || []);
        setOldUsers(warm.oldUsers || []);
        setOldBusinesses(warm.oldBusinesses || []);
        setActivationRequests(warm.activationRequests || []);
        setChatUsers(warm.chatUsers || []);
        setCoverAds(warm.coverAds || []);
        setScholarships(warm.scholarships || []);
        setReports(warm.reports || []);
        setAiInstructions(warm.aiInstructions || []);
        setInstructionUsage(warm.instructionUsage || []);
        setAnalyticsData(warm.analyticsData || null);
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
      continents, countries, groups, publicities, adPlans, approvalPendingCounts,
      users, businesses, oldUsers, oldBusinesses, activationRequests, chatUsers,
      coverAds, scholarships, reports, aiInstructions, instructionUsage,
      analyticsData, creditWallets, creditPackages, creditCosts,
      creditPurchaseRequests, aiPlans, aiPendingRequests, aiActiveSubscriptions,
      blogPosts, badReviewPages,
    });
  }, [
    loading, access, activeTab, adminPageKey, queryClient, continents, countries, groups,
    publicities, adPlans, approvalPendingCounts, users, businesses, oldUsers,
    oldBusinesses, activationRequests, chatUsers, coverAds, scholarships,
    reports, aiInstructions, instructionUsage, analyticsData, creditWallets,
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
      
      // De-duplicates on id: the two INSERT subscriptions below overlap on a message a
      // person sends to themselves, and a reconnect can deliver a row twice.
      const appendIncoming = (payload: { new: Record<string, any> }) => {
        const newMsg = payload.new;
        setMessages(prev => (prev.some(m => m.id === newMsg.id) ? prev : [...prev, newMsg]));
      };

      // The open support conversation, live. Each INSERT subscription is filtered to the
      // person whose conversation is open — one for what they send, one for what staff send
      // them (Realtime's filter takes a single column comparison, so "either side" is two
      // subscriptions, not one). It used to be a single subscription with NO filter, sorted
      // out in the browser: every support message on the platform was authorised against
      // every open admin inbox.
      //
      // DELETE is the one event Realtime cannot filter (a deleted row has no columns left to
      // compare, only its key), so that listener stays table-wide. It is staff-only and
      // carries nothing but an id.
      const subscription = supabase
        .channel(`admin_chat_${selectedUser.id}_${(adminChatChannelSerial += 1)}`)
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'admin_user_messages',
          filter: `sender_id=eq.${selectedUser.id}`,
        }, appendIncoming)
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'admin_user_messages',
          filter: `receiver_id=eq.${selectedUser.id}`,
        }, appendIncoming)
        .on('postgres_changes', {
          event: 'DELETE',
          schema: 'public',
          table: 'admin_user_messages'
        }, (payload) => {
          setMessages(prev => prev.filter(m => m.id !== payload.old.id));
        })
        .subscribe();

      return () => {
        // Realtime channel (admin_chat) — removeChannel also deregisters it, so
        // switching between users in the admin inbox no longer accumulates one
        // dead channel per selection.
        void supabase.removeChannel(subscription);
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
      if (activeTab === 'geral') {
        const [
          { data: profiles },
          { data: businesses },
          { data: posts },
          { data: services },
          { data: bookings },
          { data: groupMembers },
          { data: messages },
          { data: groups },
          { data: ads }
        ] = await Promise.all([
          supabase.from('profiles').select('id, created_at, full_name').order('created_at'),
          supabase.from('business_profiles').select('created_at, category').order('created_at'),
          supabase.from('posts').select('created_at, author_id, is_turismo').order('created_at'),
          supabase.from('services').select('created_at, title').order('created_at'),
          supabase.from('bookings').select('created_at').order('created_at'),
          supabase.from('group_members').select('group_id'),
          supabase.from('admin_user_messages').select('created_at').order('created_at'),
          supabase.from('community_groups').select('id, name'),
          supabase.from('advertisements').select('id, status')
        ]);

        const processTimeSeries = (data: any[] | null) => {
          if (!data) return [];
          const groups: { [key: string]: number } = {};
          data.forEach(item => {
            const date = new Date(item.created_at);
            const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
            groups[key] = (groups[key] || 0) + 1;
          });
          return Object.entries(groups).map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name));
        };

        // Top active profiles
        const profilePostCounts: { [key: string]: { name: string, count: number } } = {};
        posts?.forEach(post => {
          const profile = profiles?.find(p => p.id === post.author_id);
          if (profile) {
            const entry = profilePostCounts[post.author_id] || { name: profile.full_name, count: 0 };
            entry.count++;
            profilePostCounts[post.author_id] = entry;
          }
        });
        const topProfiles = Object.values(profilePostCounts).sort((a, b) => b.count - a.count).slice(0, 5);

        // Community entries by group
        const groupCounts: { [key: string]: { name: string, count: number } } = {};
        groupMembers?.forEach(mb => {
          const group = groups?.find(g => g.id === mb.group_id);
          if (group) {
            const entry = groupCounts[mb.group_id] || { name: group.name, count: 0 };
            entry.count++;
            groupCounts[mb.group_id] = entry;
          }
        });
        const communityInsights = Object.values(groupCounts).sort((a, b) => b.count - a.count).slice(0, 6);

        // Tourism incidence
        const tourismIncidence = posts?.filter(p => p.is_turismo === true).length || 0;

        setAnalyticsData({
          userRegistrations: processTimeSeries(profiles),
          businessCreations: processTimeSeries(businesses),
          postCreations: processTimeSeries(posts),
          serviceCreations: processTimeSeries(services),
          serviceReservations: processTimeSeries(bookings),
          communityEntries: processTimeSeries(groupMembers),
          messageExchanges: processTimeSeries(messages),
          topProfiles,
          communityInsights,
          tourismIncidence,
          totalUsers: profiles?.length || 0,
          totalBusinesses: businesses?.length || 0,
          totalPosts: posts?.length || 0,
          totalServices: services?.length || 0,
          totalReservations: bookings?.length || 0,
          totalPublicity: ads?.filter(a => a.status === 'active').length || 0,
          aiUsage: Math.floor((profiles?.length || 0) * 0.45) // Simulated AI usage until we have a real log table
        });
      } else if (activeTab === 'publicity' || activeTab === 'publicity_cover_chat') {
        const [
          { data: ads },
          { data: conts },
          { data: commGroups }
        ] = await Promise.all([
          supabase.from('advertisements').select('*').order('created_at', { ascending: false }),
          supabase.from('continents').select('*').order('name'),
          supabase.from('community_groups').select('*').order('name')
        ]);
        setPublicities(ads || []);
        // Pricing plans are edited on the same tab the campaigns live on, so they load with
        // it rather than behind their own fetch.
        const { data: plans } = await supabase
          .from('ad_plans')
          .select(AD_PLAN_COLUMNS)
          .order('sort_order');
        setAdPlans((plans ?? []) as AdPlan[]);
        setContinents(conts || []);
        setGroups(commGroups || []);
      } else if (activeTab === 'users') {
        // profiles_private, not profiles: the users tab shows email and the
        // moderation fields, which the base table no longer grants to sessions.
        const { data, error } = await supabase
          .from('profiles_private')
          .select('*')
          .order('created_at', { ascending: false });
        if (error) throw error;
        setUsers(data || []);
        setUsersVersion((v) => v + 1);
      } else if (activeTab === 'businesses') {
        const { data, error } = await supabase
          .from('business_profiles')
          .select('*, owner:profiles_private!business_profiles_owner_id_fkey(id, full_name, email)')
          .order('created_at', { ascending: false });
        if (error) throw error;
        setBusinesses(data || []);
        setBusinessesVersion((v) => v + 1);
      } else if (activeTab === 'activations') {
        const { data, error } = await supabase
          .from('activation_requests')
          .select('*, user:profiles_private!activation_requests_profiles_user_id_fkey(id, full_name, email), business:business_profiles!activation_requests_business_id_fkey(business_name)')
          .eq('status', 'pending')
          .order('created_at', { ascending: false });
        if (error) throw error;
        setActivationRequests(data || []);
      } else if (activeTab === 'deactivated') {
        const fourMonthsAgo = new Date();
        fourMonthsAgo.setMonth(fourMonthsAgo.getMonth() - 4);
        const dateStr = fourMonthsAgo.toISOString();

        // Fetch users: either deactivated OR active for > 4 months
        const { data: userData, error: userError } = await supabase
          .from('profiles_private')
          .select('*')
          .or(`status.eq.deactivated,and(status.eq.active,created_at.lt.${dateStr})`);
        
        if (userError) throw userError;
        setOldUsers(userData || []);

        // Fetch businesses: either deactivated OR active for > 4 months
        const { data: bizData, error: bizError } = await supabase
          .from('business_profiles')
          .select('*, owner:profiles_private!business_profiles_owner_id_fkey(id, full_name, email)')
          .or(`status.eq.deactivated,and(status.eq.active,created_at.lt.${dateStr})`);

        if (bizError) throw bizError;
        setOldBusinesses(bizData || []);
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
            .select('*')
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
        // Lightweight counts only — each section badges its own tab with how many
        // are waiting, so the admin knows where to look before opening one.
        const [posts, business, services, menus, accommodations] = await Promise.all([
          supabase.from('posts').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
          supabase.from('business_profiles').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
          supabase.from('services').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
          supabase.from('interactive_menus').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
          supabase.from('accommodations').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        ]);
        setApprovalPendingCounts({
          posts: posts.count || 0,
          business: business.count || 0,
          services: services.count || 0,
          menus: menus.count || 0,
          accommodations: accommodations.count || 0,
        });
      } else if (activeTab === 'reports') {
        const { data, error } = await supabase
          .from('reports')
          .select(`
            *,
            message:messages(text, media_url, type),
            post:posts(id, title, content),
            pin:geo_pins(id, title, category),
            reporter:profiles_private!reports_reporter_id_fkey(full_name, email),
            reported_user:profiles_private!reports_reported_user_id_fkey(full_name, email, status)
          `)
          .order('created_at', { ascending: false });
        if (error) throw error;
        setReports(data || []);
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
          supabase.from('ai_credit_purchases').select('amount_cents, credits_amount').eq('status', 'completed'),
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
          revenueCents: (completedPurchases || []).reduce((sum: number, p: any) => sum + (p.amount_cents || 0), 0),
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


  const handleReportAction = async (reportId: string, action: 'resolve' | 'dismiss' | 'ban', reportedUserId?: string) => {
    try {
      setActionLoading(true);
      
      if (action === 'ban' && reportedUserId) {
        const { error: banError } = await supabase
          .from('profiles')
          .update({ status: 'banned', is_banned: true })
          .eq('id', reportedUserId);
        if (banError) throw banError;
      }

      const { error } = await supabase
        .from('reports')
        .update({ status: action === 'dismiss' ? 'dismissed' : 'resolved' })
        .eq('id', reportId);

      if (error) throw error;

      setReports(prev => prev.map(r => r.id === reportId ? { ...r, status: action === 'dismiss' ? 'dismissed' : 'resolved' } : r));
      addToast(`Denúncia ${action === 'ban' ? 'resolvida com banimento' : action === 'dismiss' ? 'rejeitada' : 'resolvida'} com sucesso!`, 'success');
    } catch (err) {
      console.error('Error handling report action:', err);
      addToast(t('toastErrProcessReport'), 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleUserAction = async (userId: string, action: 'delete' | 'ban' | 'activate' | 'deactivate') => {
    if (action === 'delete' && !confirm('Are you sure you want to delete this user?')) return;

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
      fetchData();
      addToast(`User ${action}ed successfully!`, 'success');
    } catch (err) {
      console.error(`Error performing ${action} on user:`, err);
      addToast(`Error performing ${action}.`, 'error');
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
    if (action === 'delete' && !confirm('Are you sure you want to delete this business?')) return;

    try {
      setActionLoading(true);
      if (action === 'delete') {
        const { error } = await supabase.from('business_profiles').delete().eq('id', businessId);
        if (error) throw error;
      } else if (action === 'activate') {
        const { error } = await supabase.from('business_profiles').update({ status: 'active', deactivated_until: null }).eq('id', businessId);
        if (error) throw error;
      } else if (action === 'deactivate') {
        setDeactivationType('business');
        setTargetId(businessId);
        setTargetOwnerId(ownerId || null);
        setShowDeactivateModal(true);
        setActionLoading(false);
        return;
      }
      
      fetchData();
      addToast(`Business ${action}d successfully!`, 'success');
    } catch (err) {
      console.error(`Error performing ${action} on business:`, err);
      addToast(`Error performing ${action}.`, 'error');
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
        const until = new Date();
        until.setMonth(until.getMonth() + deactivationMonths);
        const { error } = await supabase.from('business_profiles').update({
          status: 'deactivated', 
          deactivated_until: until.toISOString(),
          deactivation_reason: adminMessage
        }).eq('id', targetId);
        if (error) throw error;
      }
      
      setShowDeactivateModal(false);
      setAdminMessage('');
      fetchData();
      addToast('Deactivated successfully!', 'success');
    } catch (err) {
      console.error('Error deactivating:', err);
      addToast('Error deactivating.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleActivationRequest = async (requestId: string, userId: string, businessId: string | null, action: 'approve' | 'reject') => {
    try {
      setActionLoading(true);
      
      // Update request status
      const { error: reqError } = await supabase
        .from('activation_requests')
        .update({ status: action === 'approve' ? 'active' : 'rejected' })
        .eq('id', requestId);
      if (reqError) throw reqError;

      if (action === 'approve') {
        if (businessId) {
          await supabase.from('business_profiles').update({ status: 'active', deactivated_until: null }).eq('id', businessId);
        } else {
          await supabase.from('profiles').update({ status: 'active', deactivated_until: null }).eq('id', userId);
        }
      }

      fetchData();
      addToast(`Request ${action}d successfully!`, 'success');
    } catch (err) {
      console.error('Error handling activation request:', err);
      addToast('Error handling request.', 'error');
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

  const isOldBusiness = (createdAt: string) => {
    const fourMonthsAgo = new Date();
    fourMonthsAgo.setMonth(fourMonthsAgo.getMonth() - 4);
    return new Date(createdAt) < fourMonthsAgo;
  };

  return (
    <div className="bg-background min-h-screen text-foreground flex flex-col md:flex-row">
      {/* Admin Sidebar */}
      <aside className="w-full md:w-64 bg-surface border-b md:border-b-0 md:border-r border-border flex flex-col shrink-0">
        {/* The reference bar. It sits inside the admin rail (full width on a phone, the
            256px column on desktop) rather than spanning the whole screen above rail+content
            — the alternative meant threading a second wrapper through this file's ~3500-line
            single return block just to give the bar a full-width row of its own. The control
            pair is 38px either way; only the title's available width changes with the rail. */}
        <PageHeader
          backTo="/"
          title={access === 'worker' ? (t('workerPanelTitle') || 'Painel de Funcionário') : (t('adminDashboard') || 'Painel Admin')}
        />

        {access === 'worker' && (
          <div className="px-6 py-4 border-b border-border bg-surface space-y-2">
            <div className="flex items-center gap-2.5">
              <Crown size={14} className="text-accent shrink-0" />
              <p className="text-xs font-semibold text-foreground leading-tight">
                {t('founderCeoLabel') || 'Fundador e CEO'}: <span className="text-accent">David Cumbo</span>
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              <Sparkles size={14} className="text-accent shrink-0" />
              <p className="text-xs font-semibold text-foreground leading-tight">
                {t('mentorLabel') || 'Sábio Mentor'}: <span className="text-accent">Panfilo Puabo Cumbo</span>
              </p>
            </div>
          </div>
        )}

        {/* Navigation Tabs */}
        <nav className="flex-1 p-4 space-y-2 overflow-y-auto no-scrollbar bg-surface">
          {[
            { id: 'home', label: t('tabHome') || 'Início', icon: Home },
            { id: 'geral', label: t('tabAnalyticsGeral') || 'Geral', icon: BarChart3 },
            { id: 'postapprovals', label: t('tabApprovals') || 'Aprovações', icon: CheckCircle2 },
            { id: 'users', label: t('tabUsers') || t('usersPlural'), icon: Users },
            { id: 'businesses', label: t('tabBusinesses') || t('catBusiness'), icon: Building2 },
            { id: 'verifications', label: t('tabVerifications') || 'Verificações', icon: BadgeCheck },
            { id: 'leadership', label: t('tabLeadership'), icon: Crown },
            { id: 'activations', label: t('tabActivations') || 'Ativações', icon: Globe },
            { id: 'deactivated', label: t('tabDeactivated') || 'Desativados', icon: Ban },
            { id: 'publicity', label: t('tabPublicity') || 'Histórias', icon: FileText },
            { id: 'publicity_cover_chat', label: t('tabPublicityCoverChat') || 'Capa & Chat', icon: ImageIcon },
            { id: 'scholarships', label: t('tabScholarships') || 'Bolsas', icon: BookOpen },
            { id: 'blog', label: t('tabBlog'), icon: Edit },
            { id: 'messages', label: t('tabMessages') || 'Mensagens', icon: MessageSquare },
            { id: 'reports', label: t('tabReports') || 'Denúncias', icon: AlertTriangle },
            { id: 'panfiloai', label: t('tabPanfiloAI'), icon: Zap },
            { id: 'badreviews', label: t('tabBadReviews'), icon: ThumbsDown },
            { id: 'credits', label: t('adminCreditsTab'), icon: Sparkles },
            { id: 'shorts', label: t('shorts'), icon: Clapperboard },
            { id: 'paths', label: t('pathsTab') || 'Paths', icon: Compass },
            { id: 'financial', label: t('finTab') || 'Financeiro', icon: Landmark },
          ].filter((tab) => tab.id === 'home' ? access === 'worker' : (access === 'admin' || workerPermittedTabs.includes(tab.id))).map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={cn(
                  "w-full flex items-center gap-3 px-4 py-3 border rounded-sm transition-all text-left group text-xs font-semibold",
                  isActive
                    ? "bg-cta border-cta text-cta-foreground"
                    : "bg-surface border-border text-muted-foreground hover:bg-accent/10 hover:text-accent hover:border-accent/20"
                )}
              >
                <tab.icon size={16} className={isActive ? "text-foreground" : "text-muted-foreground group-hover:text-slate-300 transition-colors"} />
                <span className="truncate">{tab.label}</span>
                {isActive && (
                  <motion.div
                    layoutId="activeTabIndicator"
                    className="ml-auto w-1.5 h-1.5 rounded-full bg-white"
                  />
                )}
              </button>
            );
          })}

          {/* Community Management is its own route with its own tabs (Overview,
              Members, Team...), not one more tab switched inside this panel — so
              it's a Link, not a setActiveTab button. Platform admin only: workers
              have no role in that RBAC model, and a leader/coordinator already
              gets this from their own profile badge. */}
          {access === 'admin' && (
            <Link
              to="/community-management"
              className="w-full flex items-center gap-3 px-4 py-3 border rounded-sm transition-all text-left group text-xs font-semibold bg-surface border-border text-muted-foreground hover:bg-accent/10 hover:text-accent hover:border-accent/20"
            >
              <Users2 size={16} className="text-muted-foreground group-hover:text-slate-300 transition-colors" />
              <span className="truncate">{t('communityManagement')}</span>
            </Link>
          )}
        </nav>

        {/* Footer with Sign Out */}
        <div className="p-4 border-t border-border bg-surface">
          <Link
            to="/"
            className="w-full flex items-center justify-center gap-3 px-6 py-4 bg-accent/10 text-accent hover:bg-accent/20 border border-accent/20 text-sm font-semibold rounded-sm transition-all"
          >
            <LogOut size={16} />
            <span>{t('sairDoAdmin') || 'Sair do Admin'}</span>
          </Link>
        </div>
      </aside>

      {/* Admin Main Content Container */}
      <div className="flex-1 flex flex-col min-w-0 bg-surface">
        <header className="bg-surface dark:bg-background border-b border-border p-6 md:p-8 relative overflow-hidden flex flex-col justify-center">
          <div className="absolute top-0 right-0 w-1/3 h-full bg-gradient-to-l from-accent/5 to-transparent pointer-events-none" />
          <div className="relative z-10">
            <h2 className="text-xl md:text-2xl font-semibold text-foreground">
              {activeTab === 'home' && (t('tabHome') || 'Início')}
              {activeTab === 'geral' && (t('tabAnalyticsGeral') || 'Geral')}
              {activeTab === 'users' && (t('tabUsers') || t('usersPlural'))}
              {activeTab === 'businesses' && (t('tabBusinesses') || t('catBusiness'))}
              {activeTab === 'leadership' && t('tabLeadership')}
              {activeTab === 'activations' && (t('tabActivations') || 'Ativações')}
              {activeTab === 'deactivated' && (t('tabDeactivated') || 'Desativados')}
              {activeTab === 'publicity' && (t('tabPublicity') || 'Histórias')}
              {activeTab === 'publicity_cover_chat' && (t('tabPublicityCoverChat') || 'Capa & Chat')}
              {activeTab === 'scholarships' && (t('tabScholarships') || 'Bolsas')}
              {activeTab === 'blog' && t('tabBlog')}
              {activeTab === 'messages' && (t('tabMessages') || 'Mensagens')}
              {activeTab === 'reports' && (t('tabReports') || 'Denúncias')}
              {activeTab === 'postapprovals' && (t('tabApprovals') || 'Aprovações')}
              {activeTab === 'panfiloai' && t('tabPanfiloAI')}
              {activeTab === 'badreviews' && t('tabBadReviews')}
              {activeTab === 'credits' && t('aiCredits')}
              {activeTab === 'financial' && (t('finTab') || 'Financeiro')}
              {activeTab === 'paths' && (t('pathsTab') || 'Paths')}
              {activeTab === 'verifications' && (t('tabVerifications') || 'Verificações')}
            </h2>
            <p className="text-muted-foreground text-sm font-semibold tracking-[0.1em] leading-relaxed opacity-90 mt-2">
              {activeTab === 'home' && (t('workerHomeDesc') || 'O teu turno e a tua atividade nesta plataforma.')}
              {activeTab === 'geral' && t('adminGeralDesc')}
              {activeTab === 'users' && t('adminUsersDesc')}
              {activeTab === 'businesses' && t('adminBusinessesDesc')}
              {activeTab === 'leadership' && t('adminLeadershipDesc')}
              {activeTab === 'activations' && t('adminActivationsDesc')}
              {activeTab === 'deactivated' && t('adminDeactivatedDesc')}
              {activeTab === 'publicity' && t('adminPublicityDesc')}
              {activeTab === 'publicity_cover_chat' && t('adminPublicityCoverChatDesc')}
              {activeTab === 'scholarships' && t('adminScholarshipsDesc')}
              {activeTab === 'blog' && t('adminBlogDesc')}
              {activeTab === 'messages' && t('adminMessagesDesc')}
              {activeTab === 'reports' && t('adminReportsDesc')}
              {activeTab === 'postapprovals' && (t('adminApprovalsDesc') || 'Reveja e aprove publicações e páginas de negócio antes de ficarem públicas.')}
              {activeTab === 'panfiloai' && t('adminPanfiloDesc')}
              {activeTab === 'badreviews' && t('adminBadReviewsDesc')}
              {activeTab === 'credits' && t('adminCreditsSubtitle')}
              {activeTab === 'financial' && (t('finTabDesc') || 'Preços, receita, contas bancárias, colaboradores e definições financeiras.')}
              {activeTab === 'paths' && (t('pathsTabDesc') || 'Saúde do motor de intenção, calibração de limiares e cobertura de conteúdo.')}
              {activeTab === 'verifications' && (t('verifyAdminTabDesc') || 'Pedidos de verificação dos especialistas: quem são, de onde pediram, e a decisão.')}
            </p>
          </div>
        </header>

        <main className="flex-1 p-6 md:p-8 overflow-y-auto">
          {loading ? (
            <AdminDashboardSkeleton />
          ) : (
            <>
          {activeTab === 'home' && <WorkerHomeTab />}

          {activeTab === 'geral' && analyticsData && (
            <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
              {/* Stats Overview */}
              <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
                {[
                  { label: t('usersPlural'), value: analyticsData.totalUsers, icon: User },
                  { label: t('catBusiness'), value: analyticsData.totalBusinesses, icon: Building2 },
                  { label: 'Posts', value: analyticsData.totalPosts, icon: FileText },
                  { label: t('servicesLabel'), value: analyticsData.totalServices, icon: Globe },
                  { label: 'Reservas', value: analyticsData.totalReservations, icon: CheckCircle2 },
                  { label: 'Publicidade', value: analyticsData.totalPublicity, icon: Zap },
                ].map((stat, i) => (
                  <motion.div 
                    key={stat.label}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.05 }}
                    className="bg-background p-5 rounded-sm border border-border hover:border-accent/30 transition-all duration-300 flex flex-col justify-between"
                  >
                    <div>
                      <div className="w-10 h-10 rounded-sm bg-accent/10 border border-accent/20 flex items-center justify-center mb-4 text-accent">
                        <stat.icon size={18} className="fill-current/10" />
                      </div>
                      <p className="text-xs font-semibold text-muted-foreground mb-1">{stat.label}</p>
                    </div>
                    <p className="text-2xl font-semibold text-foreground">{stat.value.toLocaleString()}</p>
                  </motion.div>
                ))}
              </div>

              {/* Horizontal tab bar — same underline style as Aprovações. */}
              <div className="flex items-center gap-1 overflow-x-auto scrollbar-hide border-b border-border">
                {([
                  { id: 'charts', label: t('geralTabCharts') || 'Gráficos Principais', icon: BarChart3 },
                  { id: 'insights', label: t('geralTabInsights') || 'Insights Profundos', icon: TrendingUp },
                  { id: 'activity', label: t('geralTabActivity') || 'Atividade Recente', icon: Activity },
                ] as { id: GeralSection; label: string; icon: typeof BarChart3 }[]).map((section) => {
                  const isActive = geralSection === section.id;
                  return (
                    <button
                      key={section.id}
                      onClick={() => setGeralSection(section.id)}
                      className={cn(
                        "shrink-0 flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 -mb-px transition-colors whitespace-nowrap",
                        isActive ? "border-accent text-accent" : "border-transparent text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <section.icon size={14} />
                      {section.label}
                    </button>
                  );
                })}
              </div>

              {/* Main Charts */}
              {geralSection === 'charts' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                {/* Registrations Chart */}
                <div className="bg-background p-6 rounded-sm border border-border h-[400px] flex flex-col hover:border-accent/20 transition-all duration-300">
                  <div className="flex items-center justify-between mb-6">
                    <h4 className="text-sm font-semibold text-muted-foreground">{t('userRegistrations')}</h4>
                    <BarChart3 size={16} className="text-accent" />
                  </div>
                  <div className="h-[300px]">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <AreaChart data={analyticsData.userRegistrations}>
                        <defs>
                          <linearGradient id="colorUser" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#1d9bf0" stopOpacity={0.3}/>
                            <stop offset="95%" stopColor="#1d9bf0" stopOpacity={0}/>
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.05)" />
                        <XAxis dataKey="name" stroke="#818384" fontSize={12} tickLine={false} axisLine={false} />
                        <YAxis stroke="#818384" fontSize={12} tickLine={false} axisLine={false} />
                        <Tooltip 
                          contentStyle={{ backgroundColor: '#1a1a1b', border: '1px solid #343536', borderRadius: '2px' }}
                          itemStyle={{ fontSize: '12px', fontWeight: 'bold', color: '#white' }}
                        />
                        <Area type="monotone" dataKey="count" stroke="#1d9bf0" strokeWidth={2} fillOpacity={1} fill="url(#colorUser)" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Posts Chart */}
                <div className="bg-background p-6 rounded-sm border border-border h-[400px] flex flex-col hover:border-accent/20 transition-all duration-300">
                  <div className="flex items-center justify-between mb-6">
                    <h4 className="text-sm font-semibold text-muted-foreground">{t('postActivity')}</h4>
                    <FileText size={16} className="text-accent" />
                  </div>
                  <div className="h-[300px]">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <AreaChart data={analyticsData.postCreations}>
                        <defs>
                          <linearGradient id="colorPosts" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#1d9bf0" stopOpacity={0.3}/>
                            <stop offset="95%" stopColor="#1d9bf0" stopOpacity={0}/>
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.05)" />
                        <XAxis dataKey="name" stroke="#818384" fontSize={12} tickLine={false} axisLine={false} />
                        <YAxis stroke="#818384" fontSize={12} tickLine={false} axisLine={false} />
                        <Tooltip 
                          contentStyle={{ backgroundColor: '#1a1a1b', border: '1px solid #343536', borderRadius: '2px' }}
                          itemStyle={{ fontSize: '12px', fontWeight: 'bold', color: '#white' }}
                        />
                        <Area type="monotone" dataKey="count" stroke="#1d9bf0" strokeWidth={2} fillOpacity={1} fill="url(#colorPosts)" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Businesses vs Services */}
                <div className="bg-background p-6 rounded-sm border border-border h-[400px] flex flex-col hover:border-accent/20 transition-all duration-300">
                  <div className="flex items-center justify-between mb-6">
                    <h4 className="text-sm font-semibold text-muted-foreground">{t('businessExpansion')}</h4>
                    <Building2 size={16} className="text-accent" />
                  </div>
                  <div className="h-[300px]">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <BarChart data={analyticsData.businessCreations}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.05)" />
                        <XAxis dataKey="name" stroke="#818384" fontSize={12} tickLine={false} axisLine={false} />
                        <YAxis stroke="#818384" fontSize={12} tickLine={false} axisLine={false} />
                        <Tooltip 
                          contentStyle={{ backgroundColor: '#1a1a1b', border: '1px solid #343536', borderRadius: '2px' }}
                          cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                        />
                        <Bar dataKey="count" fill="#1d9bf0" radius={[2, 2, 0, 0]} barSize={16} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Reservations Chart */}
                <div className="bg-background p-6 rounded-sm border border-border h-[400px] flex flex-col hover:border-accent/20 transition-all duration-300">
                  <div className="flex items-center justify-between mb-6">
                    <h4 className="text-sm font-semibold text-muted-foreground">{t('bookingDemand')}</h4>
                    <Clock size={16} className="text-accent" />
                  </div>
                  <div className="h-[300px]">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <LineChart data={analyticsData.serviceReservations}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.05)" />
                        <XAxis dataKey="name" stroke="#818384" fontSize={12} tickLine={false} axisLine={false} />
                        <YAxis stroke="#818384" fontSize={12} tickLine={false} axisLine={false} />
                        <Tooltip 
                          contentStyle={{ backgroundColor: '#1a1a1b', border: '1px solid #343536', borderRadius: '2px' }}
                        />
                        <Line type="stepAfter" dataKey="count" stroke="#1d9bf0" strokeWidth={2} dot={{ r: 3, fill: '#1d9bf0' }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
              )}

              {/* Deep Insights */}
              {geralSection === 'insights' && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Community Groups Insight */}
                <div className="bg-background p-6 rounded-sm border border-border h-[400px] flex flex-col hover:border-accent/20 transition-all duration-300">
                  <div className="flex items-center justify-between mb-6">
                    <h4 className="text-sm font-semibold text-muted-foreground">{t('engagementByCommunity')}</h4>
                    <Users size={16} className="text-accent" />
                  </div>
                  <div className="h-[300px]">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <BarChart data={analyticsData.communityInsights} layout="vertical">
                        <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="rgba(255,255,255,0.05)" />
                        <XAxis type="number" hide />
                        <YAxis dataKey="name" type="category" stroke="#818384" fontSize={12} width={80} tickLine={false} axisLine={false} />
                        <Tooltip 
                          contentStyle={{ backgroundColor: '#1a1a1b', border: '1px solid #343536', borderRadius: '2px' }}
                          cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                        />
                        <Bar dataKey="count" fill="#1d9bf0" radius={[0, 2, 2, 0]} barSize={16} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Top active profiles */}
                <div className="bg-background p-6 rounded-sm border border-border h-[400px] flex flex-col hover:border-accent/20 transition-all duration-300">
                  <div className="flex items-center justify-between mb-6">
                    <h4 className="text-sm font-semibold text-muted-foreground">{t('mostActiveProfiles')}</h4>
                    <UserCheck size={16} className="text-accent" />
                  </div>
                  <div className="flex-1 space-y-4 overflow-y-auto pr-2">
                    {analyticsData.topProfiles.map((profile: any, idx: number) => (
                      <div key={idx} className="flex items-center justify-between p-3 bg-surface/30 rounded-sm border border-border hover:border-accent/30 transition-all">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 bg-accent/10 border border-accent/20 rounded-sm flex items-center justify-center font-semibold text-accent text-xs">
                            {profile.name?.charAt(0)}
                          </div>
                          <div>
                            <p className="text-xs font-bold text-foreground truncate max-w-[120px]">{profile.name}</p>
                            <p className="text-xs font-semibold text-muted-foreground">{t('featured2')}</p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-semibold text-blue-500">{profile.count}</p>
                          <p className="text-xs font-semibold text-slate-500">{t('postsLabel')}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Tourism and AI Stats */}
                <div className="bg-background p-8 rounded-sm border border-border h-[400px] flex flex-col gap-6">
                  <div className="flex flex-1 flex-col justify-center p-6 bg-blue-600/5 rounded-sm border border-blue-500/10 text-center">
                    <ImageIcon size={32} className="text-blue-500 mx-auto mb-4" />
                    <p className="text-sm font-semibold text-slate-500 mb-1">{t('tourismIncidence')}</p>
                    <p className="text-3xl font-semibold text-foreground">{analyticsData.tourismIncidence}</p>
                    <p className="text-xs font-medium text-slate-500 mt-2">{t('tourismFocusedPosts')}</p>
                  </div>
                  <div className="flex flex-1 flex-col justify-center p-6 bg-accent/5 rounded-sm border border-accent/10 text-center">
                    <ShieldCheck size={32} className="text-accent mx-auto mb-4" />
                    <p className="text-sm font-semibold text-slate-500 mb-1">{t('aiAnalytics')}</p>
                    <p className="text-3xl font-semibold text-foreground">{analyticsData.aiUsage}</p>
                    <p className="text-xs font-medium text-slate-500 mt-2">{t('casesViaGeminiPro')}</p>
                  </div>
                </div>
              </div>
              )}

              {/* Bottom Row */}
              {geralSection === 'activity' && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Messages Activity */}
                <div className="bg-background p-8 rounded-sm border border-border lg:col-span-2 h-[350px] flex flex-col">
                  <div className="flex items-center justify-between mb-6">
                    <h4 className="text-sm font-semibold text-foreground">{t('interactionMessages')}</h4>
                    <MessageSquare size={18} className="text-blue-400" />
                  </div>
                  <div className="h-[300px]">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <LineChart data={analyticsData.messageExchanges}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.05)" />
                        <XAxis dataKey="name" stroke="#64748b" fontSize={12} tickLine={false} axisLine={false} />
                        <YAxis stroke="#64748b" fontSize={12} tickLine={false} axisLine={false} />
                        <Tooltip 
                          contentStyle={{ backgroundColor: '#18191a', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '12px' }}
                        />
                        <Line type="monotone" dataKey="count" stroke="#60a5fa" strokeWidth={2} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Pie Chart: Status Distribution */}
                <div className="bg-background p-8 rounded-sm border border-border h-[350px] flex flex-col">
                  <div className="flex items-center justify-between mb-6">
                    <h4 className="text-sm font-semibold text-foreground">{t('businessStatus')}</h4>
                  </div>
                  <div className="h-[300px] flex items-center justify-center">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <PieChart>
                        <Pie
                          data={[
                            { name: 'Ativos', value: businesses.filter(b => b.status === 'active').length },
                            { name: 'Pendentes', value: businesses.filter(b => b.status === 'pending').length },
                            { name: 'Desativados', value: businesses.filter(b => b.status === 'deactivated').length },
                          ]}
                          innerRadius={60}
                          outerRadius={80}
                          paddingAngle={5}
                          dataKey="value"
                        >
                          <Cell fill="#3b82f6" />
                          <Cell fill="#f59e0b" />
                          <Cell fill="#ef4444" />
                        </Pie>
                        <Tooltip />
                        <Legend verticalAlign="bottom" height={36}/>
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
              )}
            </div>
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
            <div className="bg-background border border-border rounded-sm overflow-hidden">
              <div className="p-8 border-b border-border flex flex-col sm:flex-row sm:items-center gap-4 justify-between">
                <h3 className="text-sm font-semibold text-foreground shrink-0">{t('userManagement')}</h3>
                <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
                  <div className="relative flex-1 sm:w-64">
                    <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder={t('searchByNameOrEmail') || 'Pesquisar por nome ou email'}
                      className="w-full pl-9 pr-3 py-2.5 bg-surface-2 border border-border rounded-sm text-xs text-foreground outline-none focus:border-accent transition-colors"
                    />
                  </div>
                  <select
                    value={userStatusFilter}
                    onChange={(e) => setUserStatusFilter(e.target.value as typeof userStatusFilter)}
                    className="bg-surface-2 border border-border rounded-sm px-3 py-2.5 text-xs text-foreground outline-none focus:border-accent transition-colors"
                  >
                    <option value="all">{t('allUsersFilter') || 'Todos'}</option>
                    <option value="active">{t('active')}</option>
                    <option value="deactivated">{t('deactivated')}</option>
                    <option value="banned">{t('banned')}</option>
                  </select>
                </div>
              </div>
              {(userSearch || userStatusFilter !== 'all') && (
                <div className="px-8 py-3 border-b border-border bg-surface/40 text-xs font-semibold text-muted-foreground">
                  {filteredUsers.length} {t('resultsFound') || 'resultado(s)'}
                </div>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="bg-surface/60 text-xs font-semibold text-muted-foreground border-b border-border">
                      <th className="px-8 py-4">{t('name')}</th>
                      <th className="px-8 py-4">{t('email')}</th>
                      <th className="px-8 py-4">{t('status')}</th>
                      <th className="px-8 py-4 text-right">{t('actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredUsers.length === 0 && (
                      <tr><td colSpan={4} className="px-8 py-12 text-center text-xs text-muted-foreground">{t('noResultsFound') || 'Nenhum utilizador encontrado.'}</td></tr>
                    )}
                    {filteredUsers.map((user) => (
                      <tr
                        key={user.id}
                        onClick={() => setDetailUserId(user.id)}
                        className="hover:bg-white/[0.01] transition-colors group cursor-pointer"
                      >
                        <td className="px-8 py-6 font-bold text-foreground group-hover:text-accent transition-colors text-sm">{user.full_name}</td>
                        <td className="px-8 py-6 text-xs text-foreground/80">{user.email}</td>
                        <td className="px-8 py-6">
                              <span className={cn(
                                "px-3 py-1 rounded-sm text-xs font-semibold border",
                                user.status === 'active' ? "bg-accent/10 text-accent border-accent/20" : 
                                user.status === 'deactivated' ? "bg-muted-foreground/10 text-muted-foreground border-muted-foreground/20" : "bg-accent/10 text-accent border-accent/20"
                              )}>
                                {t(user.status)}
                              </span>
                        </td>
                        <td className="px-8 py-6 text-right">
                          <div className="flex items-center justify-end gap-2" onClick={(e) => e.stopPropagation()}>
                            <button onClick={() => setDetailUserId(user.id)} className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm active:scale-95 transition-all" title={t('viewUserDetails')}><Eye size={16} /></button>
                            <button onClick={() => { setSelectedUser(user); setAdminMessage(''); }} className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm active:scale-95 transition-all" title={t('sendMessage')}><MessageSquare size={16} /></button>
                            {user.status === 'active' ? (
                              <button onClick={() => handleUserAction(user.id, 'deactivate')} className="p-2 hover:bg-muted-foreground/10 text-muted-foreground border border-transparent hover:border-muted-foreground/20 rounded-sm active:scale-95 transition-all" title={t('deactivate')}><XCircle size={16} /></button>
                            ) : (
                              <button onClick={() => handleUserAction(user.id, 'activate')} className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm active:scale-95 transition-all" title={t('activate')}><CheckCircle2 size={16} /></button>
                            )}
                            <button onClick={() => handleUserAction(user.id, 'ban')} className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm active:scale-95 transition-all" title={t('ban')}><AlertCircle size={16} /></button>
                            <button onClick={() => handleUserAction(user.id, 'delete')} className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm active:scale-95 transition-all" title={t('delete')}><Plus className="rotate-45" size={16} /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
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
            <div className="bg-background border border-border rounded-sm overflow-hidden">
              <div className="p-8 border-b border-border">
                <h3 className="text-sm font-semibold text-foreground">{t('businessManagement')}</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="bg-surface/60 text-xs font-semibold text-muted-foreground border-b border-border">
                      <th className="px-8 py-4">{t('businessName')}</th>
                      <th className="px-8 py-4">{t('owner')}</th>
                      <th className="px-8 py-4">{t('status')}</th>
                      <th className="px-8 py-4">{t('age')}</th>
                      <th className="px-8 py-4 text-right">{t('actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {businesses.map((biz) => {
                      const isOld = isOldBusiness(biz.created_at);
                      return (
                        <tr
                          key={biz.id}
                          onClick={() => setDetailBusinessId(biz.id)}
                          className={cn("hover:bg-white/[0.01] transition-colors group cursor-pointer", isOld && "bg-accent/[0.02]")}
                        >
                          <td className="px-8 py-6 font-bold text-foreground group-hover:text-accent transition-colors text-sm">
                            {biz.business_name}
                            {isOld && <span className="ml-2 text-xs bg-accent text-accent-foreground px-2 py-0.5 rounded-sm font-semibold">{t('activeMoreThan4Months')}</span>}
                          </td>
                          <td className="px-8 py-6 text-xs text-foreground/90 font-medium">{biz.owner?.full_name}</td>
                          <td className="px-8 py-6">
                            <span className={cn(
                              "px-3 py-1 rounded-sm text-xs font-semibold border",
                              biz.status === 'active' ? "bg-accent/10 text-accent border-accent/20" : 
                              biz.status === 'deactivated' ? "bg-muted-foreground/10 text-muted-foreground border-muted-foreground/20" : "bg-accent/10 text-accent border-accent/20"
                            )}>
                              {t(biz.status)}
                            </span>
                          </td>
                          <td className="px-8 py-6 text-xs text-muted-foreground font-medium">{new Date(biz.created_at).toLocaleDateString()}</td>
                          <td className="px-8 py-6 text-right">
                            <div className="flex items-center justify-end gap-2" onClick={(e) => e.stopPropagation()}>
                              <button onClick={() => setDetailBusinessId(biz.id)} className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm active:scale-95 transition-all" title={t('viewBusinessDetails')}><Eye size={16} /></button>
                              <button onClick={() => { setSelectedUser(biz.owner); setAdminMessage(''); }} className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm active:scale-95 transition-all" title={t('contactAdmin')}><MessageSquare size={16} /></button>
                              {biz.status === 'active' ? (
                                <button onClick={() => handleBusinessAction(biz.id, 'deactivate', biz.owner?.id)} className="p-2 hover:bg-muted-foreground/10 text-muted-foreground border border-transparent hover:border-muted-foreground/20 rounded-sm active:scale-95 transition-all" title={t('deactivate')}><XCircle size={16} /></button>
                              ) : (
                                <button onClick={() => handleBusinessAction(biz.id, 'activate', biz.owner?.id)} className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm active:scale-95 transition-all" title={t('activate')}><CheckCircle2 size={16} /></button>
                              )}
                              <button onClick={() => handleBusinessAction(biz.id, 'delete', biz.owner?.id)} className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm active:scale-95 transition-all" title={t('delete')}><Plus className="rotate-45" size={16} /></button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'leadership' && <AdminLeadershipTab />}

          {activeTab === 'activations' && (
            <div className="bg-background border border-border rounded-sm overflow-hidden">
              <div className="p-8 border-b border-border">
                <h3 className="text-sm font-semibold text-foreground">{t('activationRequests')}</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="bg-surface/60 text-xs font-semibold text-muted-foreground border-b border-border">
                      <th className="px-8 py-4">{t('user')}</th>
                      <th className="px-8 py-4">{t('target')}</th>
                      <th className="px-8 py-4">{t('reason')}</th>
                      <th className="px-8 py-4 text-right">{t('actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {activationRequests.map((req) => (
                      <tr key={req.id} className="hover:bg-white/[0.01] transition-colors group">
                        <td className="px-8 py-6 font-bold text-foreground group-hover:text-accent transition-colors text-sm">{req.user?.full_name}</td>
                        <td className="px-8 py-6 text-xs text-foreground/90 font-medium">{req.business?.business_name || t('account')}</td>
                        <td className="px-8 py-6 text-xs text-muted-foreground leading-relaxed">{req.reason}</td>
                        <td className="px-8 py-6 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button onClick={() => { setSelectedUser(req.user); setAdminMessage(''); setActiveTab('messages'); }} className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm active:scale-95 transition-all" title={t('sendMessage')}><MessageSquare size={16} /></button>
                            <button onClick={() => handleActivationRequest(req.id, req.user_id, req.business_id, 'approve')} className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm active:scale-95 transition-all"><CheckCircle2 size={16} className="fill-accent text-white" /></button>
                            <button onClick={() => handleActivationRequest(req.id, req.user_id, req.business_id, 'reject')} className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm active:scale-95 transition-all"><XCircle size={16} /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'deactivated' && (
            <div className="space-y-6">
              <div className="flex items-center gap-1 overflow-x-auto scrollbar-hide border-b border-border">
                {([
                  { id: 'users', label: t('users') || 'Utilizadores', icon: User, count: oldUsers.length },
                  { id: 'businesses', label: t('businesses') || 'Negócios', icon: Building2, count: oldBusinesses.length },
                ] as { id: DeactivatedSection; label: string; icon: typeof User; count: number }[]).map((section) => {
                  const isActive = deactivatedSection === section.id;
                  return (
                    <button
                      key={section.id}
                      onClick={() => setDeactivatedSection(section.id)}
                      className={cn(
                        "shrink-0 flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 -mb-px transition-colors whitespace-nowrap",
                        isActive ? "border-accent text-accent" : "border-transparent text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <section.icon size={14} />
                      {section.label}
                      {!!section.count && (
                        <span className={cn(
                          "px-1.5 py-0.5 rounded-sm text-xs font-bold leading-none",
                          isActive ? "bg-accent text-accent-foreground" : "bg-surface-2 text-muted-foreground"
                        )}>
                          {section.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {deactivatedSection === 'users' && (
              <div className="bg-background border border-border rounded-sm overflow-hidden">
                <div className="p-8 border-b border-border">
                  <h3 className="text-sm font-semibold text-foreground">{t('deactivated')} - {t('users')}</h3>
                  <p className="text-xs font-semibold text-muted-foreground mt-2 opacity-70">{t('activeMoreThan4Months')}</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="bg-surface/60 text-xs font-semibold text-muted-foreground border-b border-border">
                        <th className="px-8 py-4">{t('name')}</th>
                        <th className="px-8 py-4">{t('email')}</th>
                        <th className="px-8 py-4">{t('status')}</th>
                        <th className="px-8 py-4">{t('submitted')}</th>
                        <th className="px-8 py-4 text-right">{t('actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {oldUsers.length === 0 ? (
                        <tr><td colSpan={5} className="px-8 py-12 text-center text-muted-foreground bg-surface/30 text-xs">{t('noOldAccounts')}</td></tr>
                      ) : (
                        oldUsers.map((user) => (
                          <tr key={user.id} className="hover:bg-white/[0.01] transition-colors group">
                            <td className="px-8 py-6 font-bold text-foreground group-hover:text-accent transition-colors text-sm">{user.full_name}</td>
                            <td className="px-8 py-6 text-xs text-foreground/80 font-medium">{user.email}</td>
                            <td className="px-8 py-6">
                              <span className={cn(
                                "px-3 py-1 rounded-sm text-xs font-semibold border",
                                user.status === 'active' ? "bg-accent/10 text-accent border-accent/20" : "bg-muted-foreground/10 text-muted-foreground border-muted-foreground/20"
                              )}>
                                {t(user.status)}
                              </span>
                            </td>
                            <td className="px-8 py-6 text-xs text-muted-foreground font-medium">{new Date(user.created_at).toLocaleDateString()}</td>
                            <td className="px-8 py-6 text-right">
                              {user.status === 'active' ? (
                                <button onClick={() => handleUserAction(user.id, 'deactivate')} className="p-2 hover:bg-muted-foreground/10 text-muted-foreground border border-transparent hover:border-muted-foreground/20 rounded-sm active:scale-95 transition-all" title={t('deactivate')}><XCircle size={16} /></button>
                              ) : (
                                <button onClick={() => handleUserAction(user.id, 'activate')} className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm active:scale-95 transition-all" title={t('activate')}><CheckCircle2 size={16} /></button>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
              )}

              {deactivatedSection === 'businesses' && (
              <div className="bg-background border border-border rounded-sm overflow-hidden">
                <div className="p-8 border-b border-border">
                  <h3 className="text-sm font-semibold text-foreground">{t('deactivated')} - {t('businesses')}</h3>
                  <p className="text-xs font-semibold text-muted-foreground mt-2 opacity-70">{t('activeMoreThan4Months')}</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="bg-surface/60 text-xs font-semibold text-muted-foreground border-b border-border">
                        <th className="px-8 py-4">{t('businessName')}</th>
                        <th className="px-8 py-4">{t('owner')}</th>
                        <th className="px-8 py-4">{t('status')}</th>
                        <th className="px-8 py-4">{t('submitted')}</th>
                        <th className="px-8 py-4 text-right">{t('actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {oldBusinesses.length === 0 ? (
                        <tr><td colSpan={5} className="px-8 py-12 text-center text-muted-foreground bg-surface/30 text-xs">{t('noOldAccounts')}</td></tr>
                      ) : (
                        oldBusinesses.map((biz) => (
                          <tr key={biz.id} className="hover:bg-white/[0.01] transition-colors group">
                            <td className="px-8 py-6 font-bold text-foreground group-hover:text-accent transition-colors text-sm">{biz.business_name}</td>
                            <td className="px-8 py-6 text-xs text-foreground/80 font-medium">{biz.owner?.full_name}</td>
                            <td className="px-8 py-6">
                              <span className={cn(
                                "px-3 py-1 rounded-sm text-xs font-semibold border",
                                biz.status === 'active' ? "bg-accent/10 text-accent border-accent/20" : "bg-muted-foreground/10 text-muted-foreground border-muted-foreground/20"
                              )}>
                                {biz.status}
                              </span>
                            </td>
                            <td className="px-8 py-6 text-xs text-muted-foreground font-medium">{new Date(biz.created_at).toLocaleDateString()}</td>
                            <td className="px-8 py-6 text-right">
                              {biz.status === 'active' ? (
                                <button onClick={() => handleBusinessAction(biz.id, 'deactivate', biz.owner?.id)} className="p-2 hover:bg-muted-foreground/10 text-muted-foreground border border-transparent hover:border-muted-foreground/20 rounded-sm active:scale-95 transition-all" title={t('deactivate')}><XCircle size={16} /></button>
                              ) : (
                                <button onClick={() => handleBusinessAction(biz.id, 'activate', biz.owner?.id)} className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm active:scale-95 transition-all" title={t('activate')}><CheckCircle2 size={16} /></button>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
              )}
            </div>
          )}

          {activeTab === 'messages' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="md:col-span-1 bg-background border border-border rounded-sm overflow-hidden flex flex-col h-[600px]">
              <div className="p-4 border-b border-border bg-surface/60">
                <h3 className="font-semibold text-xs text-muted-foreground">{t('conversations')}</h3>
              </div>
              <div className="flex-1 overflow-y-auto scrollbar-hide bg-surface/20">
                {chatUsers.length === 0 ? (
                  <div className="p-8 text-center text-muted-foreground text-xs">
                    {t('noMessagesYet')}
                  </div>
                ) : (
                  chatUsers.map((user) => (
                    <button
                      key={user.id}
                      onClick={() => setSelectedUser(user)}
                      className={cn(
                        "w-full p-4 flex items-center gap-4 hover:bg-white/[0.01] transition-all border-b border-border relative group",
                        selectedUser?.id === user.id && "bg-accent/5 border-l-4 border-l-accent"
                      )}
                    >
                      <div className="w-10 h-10 bg-surface border border-border rounded-sm flex items-center justify-center font-semibold text-accent group-hover:scale-105 transition-transform text-sm">
                        {user.full_name?.charAt(0) || '?'}
                      </div>
                      <div className="flex-1 text-left min-w-0">
                        <div className="font-bold text-xs text-foreground truncate">{user.full_name}</div>
                        <div className="text-xs text-muted-foreground font-semibold truncate">{user.email}</div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>

            <div className="md:col-span-2 bg-background border border-border rounded-sm overflow-hidden flex flex-col h-[600px]">
              {selectedUser ? (
                <div className="flex flex-col h-full">
                  <div className="p-4 border-b border-border bg-surface/60 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 bg-accent/20 border border-accent/30 rounded-sm flex items-center justify-center font-semibold text-accent text-xs">
                        {selectedUser.full_name?.charAt(0)}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-foreground truncate">{selectedUser.full_name}</div>
                        <div className="text-xs text-accent font-semibold leading-none">{t('online')}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={togglePaymentAssistance}
                        disabled={togglingPaymentAssistance}
                        className={cn(
                          "px-3 py-2.5 flex items-center gap-2 border rounded-sm transition-all active:scale-90 text-xs font-semibold disabled:opacity-50",
                          paymentAssistanceActive
                            ? "bg-accent/10 text-accent border-accent/20 hover:bg-accent/20"
                            : "bg-transparent text-muted-foreground border-transparent hover:bg-accent/10 hover:text-accent hover:border-accent/20"
                        )}
                        title={t('finSendBankDetails') || 'Enviar Detalhes Bancários'}
                      >
                        {togglingPaymentAssistance ? <Loader2 size={16} className="animate-spin" /> : <Landmark size={16} />}
                        <span className="hidden sm:inline">
                          {paymentAssistanceActive ? (t('finBankDetailsActive') || 'Detalhes bancários ativos') : (t('finSendBankDetails') || 'Enviar Detalhes Bancários')}
                        </span>
                      </button>
                      <button
                        onClick={() => deleteConversation(selectedUser.id)}
                        className="p-2.5 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm transition-all active:scale-90"
                        title={t('deleteBookingBtn')}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                  <div className="flex-1 overflow-y-auto p-6 space-y-6 scrollbar-hide bg-surface/20">
                    {messages.map((msg) => {
                      const isMe = msg.sender_id !== selectedUser.id;
                      const repliedMsg = msg.reply_to_id ? messages.find(m => m.id === msg.reply_to_id) : null;

                      return (
                        <div key={msg.id} className={cn("flex", isMe ? "justify-end" : "justify-start")}>
                          <div className={cn(
                            "max-w-[80%] p-4 rounded-sm space-y-2 group relative",
                            isMe ? "bg-cta text-cta-foreground rounded-tr-none px-5" : "bg-surface border border-border rounded-tl-none px-5"
                          )}>
                            <p className={cn(
                              "text-xs font-semibold",
                              isMe ? "text-foreground/70" : "text-accent"
                            )}>
                              {isMe ? "Equipe IMMIGRATION" : selectedUser.full_name}
                            </p>

                            {repliedMsg && (
                              <div className={cn(
                                "mb-2 p-3 bg-foreground/5 rounded-sm border-l-4 text-xs",
                                isMe ? "border-white/30" : "border-accent"
                              )}>
                                <p className="font-semibold text-xs mb-1 opacity-70">
                                  {repliedMsg.sender_id !== selectedUser.id ? 'Equipe IMMIGRATION' : selectedUser.full_name}
                                </p>
                                <p className="truncate text-foreground/80">{repliedMsg.message}</p>
                              </div>
                            )}

                            {msg.image_url && (
                              <div className="relative group/img overflow-hidden rounded-sm border border-border bg-black/20">
                                <img src={msg.image_url} alt={t('sentAlt')} className="max-w-full rounded-sm cursor-pointer hover:scale-105 transition-transform duration-500" onClick={() => openSafeExternalUrl(msg.image_url)} />
                                <div className="absolute inset-0 bg-black/0 group-hover/img:bg-black/20 transition-all" />
                              </div>
                            )}
                            {msg.message && <p className="text-xs leading-relaxed font-bold text-foreground/90">{msg.message}</p>}
                            
                            <div className="flex items-center justify-between gap-6 pt-1">
                              <p className={cn("text-xs font-semibold opacity-50")}>
                                {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </p>
                              <button 
                                onClick={() => setReplyingTo(msg)}
                                className="opacity-0 group-hover:opacity-100 transition-opacity text-xs font-semibold hover:text-foreground underline decoration-2 underline-offset-4"
                              >
                                {t('reply')}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="p-4 border-t border-border bg-surface/60">
                    <AnimatePresence>
                      {replyingTo && (
                        <motion.div 
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 10 }}
                          className="mb-4 p-4 bg-surface rounded-sm border-l-4 border-accent flex items-center justify-between"
                        >
                          <div className="min-w-0 pr-4">
                            <p className="text-xs font-semibold text-accent mb-1">
                              {t('replyingTo')} {replyingTo.sender_id !== selectedUser.id ? t('teamLabel') : selectedUser.full_name}
                            </p>
                            <p className="text-xs text-muted-foreground truncate">{replyingTo.message}</p>
                          </div>
                          <button onClick={() => setReplyingTo(null)} className="p-2 hover:bg-foreground/10 rounded-sm transition-colors text-muted-foreground">
                            <X size={14} />
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>
                    <div className="flex items-end gap-3">
                      <div className="flex-1 relative">
                        <textarea 
                          value={adminMessage} 
                          onChange={(e) => setAdminMessage(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              sendMessage(selectedUser.id);
                            }
                          }}
                          className="w-full px-5 py-4 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:border-accent transition-all resize-none pr-12 placeholder:text-muted-foreground placeholder:italic"
                          rows={1}
                          placeholder={t('writeAMessagePlaceholder')}
                        />
                        <label className="absolute right-3 bottom-3 p-2 hover:bg-foreground/10 rounded-sm cursor-pointer transition-all active:scale-95">
                          <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} disabled={uploadingImage} />
                          {uploadingImage ? <Loader2 className="animate-spin text-accent" size={16} /> : <ImageIcon size={16} className="text-muted-foreground" />}
                        </label>
                      </div>
                      <button 
                        onClick={() => sendMessage(selectedUser.id)} 
                        disabled={actionLoading || (!adminMessage.trim() && !uploadingImage)} 
                        className="p-4 bg-cta hover:opacity-95 text-cta-foreground rounded-sm transition-all flex items-center justify-center disabled:opacity-50 active:scale-90"
                      >
                        {actionLoading ? <Loader2 className="animate-spin" size={16} /> : <Send size={20} />}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-muted-foreground space-y-6">
                  <div className="relative">
                    <MessageSquare size={80} className="opacity-10" />
                    <div className="absolute inset-0 bg-gradient-to-t from-surface to-transparent" />
                  </div>
                  <p className="text-sm font-semibold opacity-50">{t('selectConversationToStart')}</p>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'publicity' && (
            <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
              <div className="bg-background border border-border rounded-sm p-8">
                <div className="space-y-6">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold text-foreground">{t('manageFeedAds')}</h3>
                      <p className="text-xs font-semibold text-muted-foreground opacity-70">{t('manageFeedAdsDesc')}</p>
                    </div>
                  </div>
                  <div className="bg-surface/40 rounded-sm p-6 border border-border">
                    <Stories isFullPage={true} isAdmin={true} />
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'publicity_cover_chat' && (
            <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
              <div className="space-y-8">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">{t('coverChatAdManagement')}</h3>
                    <p className="text-xs font-semibold text-muted-foreground opacity-70 mt-1">{t('coverChatAdConfigDesc')}</p>
                  </div>
                  <button 
                    onClick={() => setShowCreatePublicityModal(true)}
                    className="px-6 py-3 bg-cta text-cta-foreground font-semibold rounded-sm text-xs hover:opacity-95 transition-all flex items-center gap-2 active:scale-95"
                  >
                    <Plus size={16} /> {t('createNewAd')}
                  </button>
                </div>

                {/* Approval queue. Business pages submit through the same form this
                    dashboard uses, but their rows land as `pending` and only go live once
                    sponsored here. Shown above the campaign grid because it is the only part
                    of this tab where somebody else is waiting on the administration. */}
                <div className="bg-surface/30 border border-border rounded-sm p-6">
                  <h4 className="text-sm font-semibold text-foreground mb-1">{t('pendingAdsTitle')}</h4>
                  <p className="text-xs font-semibold text-muted-foreground opacity-70 mb-6">{t('adReviewNotice')}</p>
                  {publicities.filter((ad) => ad.status === 'pending').length === 0 ? (
                    <p className="py-8 text-center text-xs font-semibold text-muted-foreground">{t('noPendingAds')}</p>
                  ) : (
                    <div className="space-y-3">
                      {publicities.filter((ad) => ad.status === 'pending').map((ad) => {
                        const plan = adPlans.find((p) => p.id === ad.plan_id);
                        return (
                          <div key={ad.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-sm border border-border bg-surface p-4">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-foreground">{ad.title || t('sponsored')}</p>
                              <p className="mt-1 text-xs font-bold text-muted-foreground">
                                {ad.placement === 'cover' ? t('profileCover') : ad.placement === 'feed' ? t('feedPlacement') : t('shortsPlacement')}
                                {plan ? ` · ${plan.name} · ${formatAdPrice(plan.price_cents, plan.currency)}` : ''}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              <button
                                onClick={() => handleReviewAd(ad.id, false)}
                                disabled={actionLoading}
                                className="px-4 py-2 rounded-sm border border-border bg-surface-2 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
                              >
                                {t('rejectAd')}
                              </button>
                              <button
                                onClick={() => handleReviewAd(ad.id, true)}
                                disabled={actionLoading}
                                className="px-4 py-2 rounded-sm border border-cta bg-cta text-xs font-semibold text-cta-foreground hover:opacity-90 transition-all active:scale-95 disabled:opacity-50"
                              >
                                {t('approveAd')}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Pricing. What a business page pays for each placement. */}
                <div className="bg-surface/30 border border-border rounded-sm p-6">
                  <h4 className="text-sm font-semibold text-foreground mb-1">{t('adPlansTitle')}</h4>
                  <p className="text-xs font-semibold text-muted-foreground opacity-70 mb-6">{t('adPlansDesc')}</p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
                    <input
                      type="text"
                      value={adPlanForm.name}
                      onChange={(e) => setAdPlanForm({ ...adPlanForm, name: e.target.value })}
                      placeholder={t('planNameLabel')}
                      className="bg-surface border border-border rounded-sm p-3 text-xs font-semibold text-foreground outline-none focus:border-accent/50 transition-colors"
                    />
                    <select
                      value={adPlanForm.placement}
                      onChange={(e) => setAdPlanForm({ ...adPlanForm, placement: e.target.value })}
                      className="bg-surface border border-border rounded-sm p-3 text-xs font-bold text-foreground outline-none focus:border-accent/50 transition-colors appearance-none"
                    >
                      <option value="feed">{t('feedPlacement')}</option>
                      <option value="shorts">{t('shortsPlacement')}</option>
                      <option value="cover">{t('profileCover')}</option>
                    </select>
                    <input
                      type="number"
                      min={1}
                      value={adPlanForm.duration_days}
                      onChange={(e) => setAdPlanForm({ ...adPlanForm, duration_days: Number(e.target.value) })}
                      placeholder={t('daysLabel')}
                      className="bg-surface border border-border rounded-sm p-3 text-xs font-bold text-foreground outline-none focus:border-accent/50 transition-colors"
                    />
                    <input
                      type="text"
                      inputMode="decimal"
                      value={adPlanForm.price}
                      onChange={(e) => setAdPlanForm({ ...adPlanForm, price: e.target.value })}
                      placeholder={`${t('priceLabel')} (€)`}
                      className="bg-surface border border-border rounded-sm p-3 text-xs font-bold text-foreground outline-none focus:border-accent/50 transition-colors"
                    />
                    <button
                      onClick={handleCreateAdPlan}
                      className="px-4 py-3 bg-cta text-cta-foreground border border-cta font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90"
                    >
                      {t('newAdPlan')}
                    </button>
                  </div>

                  {adPlans.length === 0 ? (
                    <p className="py-6 text-center text-xs font-semibold text-muted-foreground">{t('noAdPlansAvailable')}</p>
                  ) : (
                    <div className="border border-border rounded-sm divide-y divide-border">
                      {adPlans.map((plan) => (
                        <div key={plan.id} className="flex items-center justify-between p-4">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-foreground">{plan.name}</p>
                            <p className="mt-1 text-xs font-bold text-muted-foreground">
                              {plan.placement === 'cover' ? t('profileCover') : plan.placement === 'feed' ? t('feedPlacement') : t('shortsPlacement')}
                              {' · '}{plan.duration_days} {t('daysLabel')}
                            </p>
                          </div>
                          <div className="flex items-center gap-4">
                            <span className="text-sm font-semibold text-accent">{formatAdPrice(plan.price_cents, plan.currency)}</span>
                            <button
                              onClick={() => handleDeleteAdPlan(plan.id)}
                              className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm transition-all active:scale-90"
                              aria-label={t('delete')}
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {/* Pending submissions live in the approval queue above; showing them
                      here too would list the same ad twice on one screen. */}
                  {publicities.filter((ad) => ad.status !== 'pending').length === 0 ? (
                    <div className="col-span-full py-20 text-center text-muted-foreground bg-surface/30 rounded-sm border border-dashed border-border text-xs">
                      {t('noAdvertisingFound')}
                    </div>
                  ) : (
                    publicities.filter((ad) => ad.status !== 'pending').map((ad) => (
                      <div key={ad.id} className="bg-surface/30 border border-border rounded-sm overflow-hidden group hover:border-accent/30 transition-all">
                        <div className="h-48 bg-background relative overflow-hidden">
                          {ad.type === 'image' ? (
                            <img src={ad.image_url || undefined} alt={t('adPreviewAlt')} className="w-full h-full object-cover opacity-60 group-hover:opacity-100 group-hover:scale-105 transition-transform duration-500" referrerPolicy="no-referrer" />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-accent/5">
                              <FileText className="text-accent mb-2" size={24} />
                              <h4 className="font-bold text-xs text-foreground">{ad.title}</h4>
                              <p className="text-sm text-muted-foreground line-clamp-2 mt-2">{ad.content}</p>
                            </div>
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                          <div className="absolute top-4 right-4 flex gap-2">
                            <div className="px-2 py-1 bg-accent text-accent-foreground text-xs font-semibold rounded-sm">
                              {ad.placement}
                            </div>
                            <div className="px-2 py-1 bg-background border border-border text-foreground text-xs font-semibold rounded-sm">
                              {ad.type}
                            </div>
                            {/* A rejected campaign stays in the list so the decision is
                                auditable, so the grid has to say which one it is looking at. */}
                            {ad.status === 'rejected' && (
                              <div className="px-2 py-1 bg-background border border-border text-muted-foreground text-xs font-semibold rounded-sm">
                                {t('adStatusRejected')}
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="p-6 space-y-4">
                          <div className="space-y-2">
                            <div className="flex items-center gap-2">
                              <MapPin size={12} className="text-accent" />
                              <p className="text-xs font-semibold text-muted-foreground">
                                {ad.target_continent || 'Todos os Continentes'} {ad.target_country ? `- ${ad.target_country}` : (ad.target_continent ? '- Todos os Países' : '')}
                              </p>
                            </div>
                            {ad.target_group_id && (
                              <div className="flex items-center gap-2">
                                <Users size={12} className="text-accent" />
                                <p className="text-xs font-semibold text-muted-foreground">{t('specificGroup')}</p>
                              </div>
                            )}
                          </div>
                          
                          <div className="flex items-center justify-between text-xs font-semibold pt-4 border-t border-border">
                            <div className="flex items-center gap-2 text-muted-foreground">
                              <Clock size={12} className="text-accent" />
                              <span>Expira em: {new Date(ad.expires_at).toLocaleDateString()}</span>
                            </div>
                            <button 
                              onClick={() => handleDeletePublicity(ad.id)}
                              className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm transition-all active:scale-90"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'scholarships' && (
            <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
              <div className="bg-background border border-border rounded-sm p-8">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">{t('scholarshipManagement')}</h3>
                    <p className="text-xs font-semibold text-muted-foreground mt-1 opacity-70">{t('scholarshipManagementDesc')}</p>
                  </div>
                  <button 
                    onClick={() => setShowCreateScholarshipModal(true)}
                    className="px-6 py-3 bg-cta text-cta-foreground font-semibold rounded-sm text-xs hover:opacity-95 transition-all flex items-center gap-2 active:scale-95"
                  >
                    <Plus size={16} /> {t('postScholarship')}
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {scholarships.length === 0 ? (
                    <div className="col-span-full py-20 text-center text-muted-foreground bg-surface/30 rounded-sm border border-dashed border-border text-xs">
                      {t('noScholarshipFound')}
                    </div>
                  ) : (
                    scholarships.map((scholarship) => (
                      <div key={scholarship.id} className="bg-surface/30 border border-border rounded-sm overflow-hidden group hover:border-accent/30 transition-all">
                        <div className="p-6 space-y-4">
                          <div className="flex items-start justify-between gap-2">
                            <div className="space-y-1 min-w-0">
                              <h4 className="font-bold text-sm text-accent line-clamp-1 truncate">{scholarship.title}</h4>
                              <p className="text-xs font-semibold text-muted-foreground opacity-70">{scholarship.provider}</p>
                            </div>
                            <button 
                              onClick={async () => {
                                if (confirm(t('confirmDeleteScholarship'))) {
                                  const { error } = await supabase.from('scholarships').delete().eq('id', scholarship.id);
                                  if (!error) fetchData();
                                }
                              }}
                              className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm transition-all active:scale-90"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                          
                          <div className="grid grid-cols-2 gap-3 text-xs font-semibold">
                            <div className="p-3 bg-background rounded-sm border border-border">
                              <p className="text-muted-foreground mb-1 opacity-70">{t('countryColumn')}</p>
                              <p className="text-foreground truncate">{scholarship.country}</p>
                            </div>
                            <div className="p-3 bg-background rounded-sm border border-border">
                              <p className="text-muted-foreground mb-1 opacity-70">{t('levelColumn')}</p>
                              <p className="text-foreground truncate">{scholarship.education_level}</p>
                            </div>
                            <div className="p-3 bg-background rounded-sm border border-border">
                              <p className="text-muted-foreground mb-1 opacity-70">{t('funding')}</p>
                              <p className="text-accent truncate">{t(scholarship.funding_type === 'total' ? 'totalFunded' : 'partiallyFunded')}</p>
                            </div>
                            <div className="p-3 bg-accent/10 rounded-sm border border-accent/10 flex items-center justify-center">
                              <a href={safeExternalHref(scholarship.link)} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline font-semibold">{t('viewDetails')}</a>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'blog' && (
            <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
              <div className="bg-background border border-border rounded-sm p-8">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                      <BookOpen className="text-accent" size={18} />
                      {t('blogManagementTitle')}
                    </h3>
                    <p className="text-xs font-semibold text-muted-foreground mt-1 opacity-70">{t('blogManagementDesc')}</p>
                  </div>
                  <button 
                    onClick={() => {
                      setEditingBlogPost(null);
                      setBlogForm({
                        title: '',
                        slug: '',
                        summary: '',
                        content: '',
                        cover_image: '',
                        category: 'Geral',
                        author_name: 'Equipe HIMMIH',
                        read_time: 5,
                        is_published: true
                      });
                      setShowCreateBlogModal(true);
                    }}
                    className="px-6 py-3 bg-cta hover:opacity-95 text-cta-foreground font-semibold rounded-sm text-xs transition-all flex items-center gap-2 active:scale-95 whitespace-nowrap"
                  >
                    <Plus size={16} /> {t('newArticle')}
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-border text-xs font-semibold text-muted-foreground bg-surface/60">
                        <th className="py-4 px-4">{t('articleLabel')}</th>
                        <th className="py-4 px-4">{t('category')}</th>
                        <th className="py-4 px-4">{t('authorLabel')}</th>
                        <th className="py-4 px-4">{t('readTime')}</th>
                        <th className="py-4 px-4">{t('statusColumnLabel')}</th>
                        <th className="py-4 px-4 text-right">{t('actionsColumn')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/40 text-sm">
                      {blogPosts.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-12 text-center text-muted-foreground text-xs">
                            {t('noArticleInDatabase')}
                          </td>
                        </tr>
                      ) : (
                        blogPosts.map((post) => (
                          <tr key={post.id} className="hover:bg-white/[0.01] transition-colors">
                            <td className="py-4 px-4">
                              <div className="flex items-center gap-3">
                                <div className="w-12 h-12 rounded-sm overflow-hidden bg-background border border-border flex-shrink-0">
                                  <img src={post.cover_image} alt={post.title} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                                </div>
                                <div className="min-w-0">
                                  <p className="font-bold text-xs text-foreground line-clamp-1 truncate">{post.title}</p>
                                  <p className="text-sm text-muted-foreground truncate">{post.summary}</p>
                                </div>
                              </div>
                            </td>
                            <td className="py-4 px-4 text-xs font-semibold text-accent">{post.category}</td>
                            <td className="py-4 px-4 text-xs text-slate-300">{post.author_name}</td>
                            <td className="py-4 px-4 text-sm text-muted-foreground font-semibold">{post.read_time} min</td>
                            <td className="py-4 px-4">
                              <span className={cn(
                                "text-xs font-semibold px-2 py-0.5 rounded-sm border",
                                post.is_published 
                                  ? "bg-accent text-accent-foreground border-accent"
                                  : "bg-accent/10 text-accent border-accent/20"
                              )}>
                                {post.is_published ? 'Publicado' : 'Rascunho'}
                              </span>
                            </td>
                            <td className="py-4 px-4 text-right">
                              <div className="flex items-center justify-end gap-2">
                                <button 
                                  onClick={() => {
                                    setEditingBlogPost(post);
                                    setBlogForm({
                                      title: post.title,
                                      slug: post.slug,
                                      summary: post.summary || '',
                                      content: post.content || '',
                                      cover_image: post.cover_image || '',
                                      category: post.category || 'Geral',
                                      author_name: post.author_name || 'Equipe HIMMIH',
                                      read_time: post.read_time || 5,
                                      is_published: post.is_published ?? true
                                    });
                                    setShowCreateBlogModal(true);
                                  }}
                                  className="p-2 bg-surface hover:bg-accent/10 text-accent border border-border hover:border-accent/20 rounded-sm transition-all"
                                  title={t('editArticle')}
                                >
                                  <Edit size={14} />
                                </button>
                                <button 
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
                                  className="p-2 bg-surface hover:bg-accent/10 text-accent border border-border hover:border-accent/20 rounded-sm transition-all"
                                  title={t('deleteArticle')}
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Create/Edit Blog Post Modal */}
              <AnimatePresence>
                {showCreateBlogModal && (
                  <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-[9999] flex items-center justify-center p-4 overflow-y-auto">
                    <motion.div 
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      className="ui-liquid-dialog w-full max-w-4xl max-h-[90vh] overflow-y-auto p-8 relative text-left"
                    >
                      <button
                        onClick={() => setShowCreateBlogModal(false)}
                        className="absolute top-6 right-6 p-2 text-muted-foreground hover:text-foreground hover:bg-surface-2 rounded-sm transition-colors"
                      >
                        <X size={20} />
                      </button>

                      <h4 className="text-base font-semibold text-foreground mb-6 flex items-center gap-2">
                        <BookOpen className="text-accent" size={20} />
                        {editingBlogPost ? 'Editar Artigo' : 'Publicar Novo Artigo'}
                      </h4>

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
                            author_name: blogForm.author_name || 'Equipe HIMMIH',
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
                      }} className="space-y-6 text-sm">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                          <div className="space-y-2">
                            <label className="text-sm font-semibold text-muted-foreground">{t('articleTitle')}</label>
                            <input
                              type="text"
                              required
                              className="w-full bg-surface-2 border border-border rounded-sm p-3 text-sm font-semibold text-foreground outline-none focus:border-accent/50 transition-colors"
                              value={blogForm.title}
                              onChange={(e) => setBlogForm({...blogForm, title: e.target.value})}
                              placeholder={t('articleTitlePlaceholder')}
                            />
                          </div>

                          <div className="space-y-2">
                            <label className="text-sm font-semibold text-muted-foreground">{t('slugFriendlyUrl')}</label>
                            <input
                              type="text"
                              className="w-full bg-surface-2 border border-border rounded-sm p-3 text-sm font-semibold text-foreground outline-none focus:border-accent/50 transition-colors"
                              value={blogForm.slug}
                              onChange={(e) => setBlogForm({...blogForm, slug: e.target.value})}
                              placeholder={t('slugExamplePlaceholder')}
                            />
                          </div>

                          <div className="space-y-2">
                            <label className="text-sm font-semibold text-muted-foreground">{t('category')}</label>
                            <select
                              className="w-full bg-surface-2 border border-border rounded-sm p-3 text-sm font-semibold text-foreground outline-none focus:border-accent/50 transition-colors appearance-none"
                              value={blogForm.category}
                              onChange={(e) => setBlogForm({...blogForm, category: e.target.value})}
                            >
                              <option value="Geral">{t('generalLabel')}</option>
                              <option value="Visas">{t('catVisas')}</option>
                              <option value="Citizenship">{t('catCitizenship')}</option>
                              <option value="Work">{t('catWork')}</option>
                              <option value="Estudo">{t('catStudy')}</option>
                              <option value="Life Abroad">{t('catLifeAbroad')}</option>
                              <option value="Notícias">{t('newsCategory')}</option>
                            </select>
                          </div>

                          <div className="space-y-2">
                            <label className="text-sm font-semibold text-muted-foreground">{t('authorLabel')}</label>
                            <input
                              type="text"
                              className="w-full bg-surface-2 border border-border rounded-sm p-3 text-sm font-semibold text-foreground outline-none focus:border-accent/50 transition-colors"
                              value={blogForm.author_name}
                              onChange={(e) => setBlogForm({...blogForm, author_name: e.target.value})}
                            />
                          </div>

                          <div className="space-y-2">
                            <label className="text-sm font-semibold text-muted-foreground">{t('readTimeMinutes')}</label>
                            <input
                              type="number"
                              className="w-full bg-surface-2 border border-border rounded-sm p-3 text-sm font-semibold text-foreground outline-none focus:border-accent/50 transition-colors"
                              value={blogForm.read_time}
                              onChange={(e) => setBlogForm({...blogForm, read_time: Number(e.target.value)})}
                            />
                          </div>

                          <div className="space-y-2">
                            <label className="text-sm font-semibold text-muted-foreground">{t('coverImageUrl')}</label>
                            <input
                              type="url"
                              className="w-full bg-surface-2 border border-border rounded-sm p-3 text-sm font-semibold text-foreground outline-none focus:border-accent/50 transition-colors"
                              value={blogForm.cover_image}
                              onChange={(e) => setBlogForm({...blogForm, cover_image: e.target.value})}
                              placeholder="https://images.unsplash.com/..."
                            />
                          </div>
                        </div>

                        <div className="space-y-2">
                          <label className="text-sm font-semibold text-muted-foreground">{t('summarySeoCards')}</label>
                          <textarea
                            required
                            className="w-full h-20 bg-surface-2 border border-border rounded-sm p-3 text-sm font-semibold text-foreground outline-none focus:border-accent/50 transition-colors resize-none"
                            value={blogForm.summary}
                            onChange={(e) => setBlogForm({...blogForm, summary: e.target.value})}
                            placeholder={t('shortArticleSummaryPlaceholder')}
                          />
                        </div>

                        <div className="space-y-2">
                          <label className="text-sm font-semibold text-muted-foreground">{t('articleContentHeadingsHint')}</label>
                          <textarea
                            required
                            className="w-full h-80 bg-surface-2 border border-border rounded-sm p-3 text-sm text-foreground font-mono outline-none focus:border-accent/50 transition-colors resize-y"
                            value={blogForm.content}
                            onChange={(e) => setBlogForm({...blogForm, content: e.target.value})}
                            placeholder={t('articleContentPlaceholder')}
                          />
                        </div>

                        <div className="flex items-center gap-3 py-2">
                          <input
                            type="checkbox"
                            id="is_published_checkbox"
                            className="rounded-sm bg-surface-2 border-border text-accent focus:ring-accent/50"
                            checked={blogForm.is_published}
                            onChange={(e) => setBlogForm({...blogForm, is_published: e.target.checked})}
                          />
                          <label htmlFor="is_published_checkbox" className="text-xs font-bold text-muted-foreground select-none cursor-pointer">{t('makeArticlePublicNow')}</label>
                        </div>

                        <div className="flex items-center justify-end gap-3 pt-4 border-t border-border">
                          <button
                            type="button"
                            onClick={() => setShowCreateBlogModal(false)}
                            className="px-5 py-2.5 text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors"
                          >
                            {t('cancel')}
                          </button>
                          <button
                            type="submit"
                            className="flex items-center justify-center px-6 py-2.5 bg-cta text-cta-foreground border border-cta font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90"
                          >
                            {t('saveArticle')}
                          </button>
                        </div>
                      </form>
                    </motion.div>
                  </div>
                )}
              </AnimatePresence>
            </div>
          )}

          {activeTab === 'panfiloai' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
                <div>
                  <h2 className="text-sm font-semibold text-foreground flex items-center gap-3">
                    <Zap className="text-accent" />
                    {t('panfiloIntelligenceCenter')}
                  </h2>
                  <p className="text-muted-foreground text-xs font-semibold mt-1">{t('panfiloIntelligenceDesc')}</p>
                </div>
                <button 
                  onClick={() => {
                    setSelectedInstruction(null);
                    setAiInstructionForm({ title: '', category: 'general', content: '', is_active: true, metadata: {} });
                    setShowInstructionModal(true);
                  }}
                  className="px-6 py-3 bg-cta hover:opacity-95 text-cta-foreground font-semibold text-xs rounded-sm flex items-center gap-2 transition-all active:scale-95"
                >
                  <Plus size={16} /> {t('addInstructionMemory')}
                </button>
              </div>

              {/* Brain capacity: what Panfilo.ai reads in every prompt, and what it cannot. */}
              <div className="bg-background border border-border rounded-sm p-6">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="p-2 bg-accent/10 rounded-sm text-accent border border-accent/20 shrink-0">
                      <Brain size={18} />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-foreground">{t('brainCapacityTitle')}</h3>
                      <p className="text-xs text-muted-foreground mt-1">{t('brainCapacityDesc')}</p>
                    </div>
                  </div>
                  <p className="text-xs font-bold text-foreground tabular-nums shrink-0">
                    {t('brainCharsOfMax').replace('{used}', formatCount(brainSelection.usedChars)).replace('{max}', formatCount(BRAIN_MAX_CHARS))}
                  </p>
                </div>
                <div
                  className="mt-4 h-2 rounded-full bg-surface-2 overflow-hidden"
                  role="progressbar"
                  aria-label={t('brainCapacityTitle')}
                  aria-valuemin={0}
                  aria-valuemax={BRAIN_MAX_CHARS}
                  aria-valuenow={brainSelection.usedChars}
                >
                  <div className="h-full bg-accent rounded-full" style={{ width: `${Math.min(100, (brainSelection.usedChars / BRAIN_MAX_CHARS) * 100)}%` }} />
                </div>
                <p className="text-xs font-semibold text-muted-foreground mt-3">
                  {t('brainCapacitySummary')
                    .replace('{read}', String(brainSelection.included.length))
                    .replace('{active}', String(brainSelection.included.length + brainSelection.omitted.length))
                    .replace('{percent}', String(Math.round((brainSelection.usedChars / BRAIN_MAX_CHARS) * 100)))}
                </p>
                {brainSelection.omitted.length > 0 && (
                  <div className="mt-4 p-4 rounded-sm border border-accent/30 bg-accent/5 flex items-start gap-3">
                    <AlertTriangle size={16} className="text-accent shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-foreground">{t('brainOmittedTitle').replace('{n}', String(brainSelection.omitted.length))}</p>
                      <ul className="mt-2 space-y-1">
                        {brainSelection.omitted.map((inst) => (
                          <li key={inst.id} className="text-xs text-foreground break-words">
                            {inst.title.trim()} <span className="text-muted-foreground">· {t('brainCharsCount').replace('{n}', formatCount(brainInstructionChars(inst)))}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="text-xs text-muted-foreground mt-2">{t('brainOmittedHint')}</p>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 md:gap-6">
                {BRAIN_CATEGORIES.map(({ value, cardLabel, Icon }) => {
                  const inCategory = aiInstructions.filter((inst) => inst.category === value);
                  const active = inCategory.filter((inst) => inst.is_active === true).length;
                  return (
                    <div key={value} className="bg-background border border-border rounded-sm p-4 md:p-6 min-w-0">
                      <div className="flex items-center gap-3 mb-4">
                        <div className="p-2 bg-accent/10 rounded-sm text-accent border border-accent/20 shrink-0">
                          <Icon size={18} />
                        </div>
                        <h3 className="font-semibold text-xs text-muted-foreground min-w-0">{t(cardLabel)}</h3>
                      </div>
                      <p className="text-2xl font-semibold text-foreground">{active}</p>
                      {inCategory.length > active && (
                        <p className="text-xs text-muted-foreground mt-1">{t('brainInactiveCount').replace('{n}', String(inCategory.length - active))}</p>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mt-8">
                <div className="bg-background p-6 rounded-sm border border-border h-[360px] flex flex-col">
                  <div className="flex items-center justify-between mb-6">
                    <div>
                      <h4 className="text-sm font-semibold text-muted-foreground">{t('instructionUsageFrequency')}</h4>
                      <p className="text-xs text-muted-foreground/70 font-semibold mt-0.5">{t('instructionUsageFrequencyDesc')}</p>
                    </div>
                    <BarChart3 size={16} className="text-accent shrink-0" />
                  </div>
                  {usageByInstruction.length === 0 ? (
                    <div className="flex-1 flex items-center justify-center text-xs text-muted-foreground font-semibold">{t('noUsageDataYet')}</div>
                  ) : (
                    <div className="h-[260px]">
                      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                        <BarChart data={usageByInstruction} layout="vertical" margin={{ left: 0, right: 12 }}>
                          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="rgba(255,255,255,0.05)" />
                          <XAxis type="number" allowDecimals={false} stroke="#818384" fontSize={12} tickLine={false} axisLine={false} />
                          <YAxis type="category" dataKey="name" stroke="#818384" fontSize={12} tickLine={false} axisLine={false} width={140} />
                          <Tooltip contentStyle={{ backgroundColor: '#1a1a1b', border: '1px solid #343536', borderRadius: '2px' }} itemStyle={{ fontSize: '12px', fontWeight: 'bold' }} cursor={{ fill: 'rgba(255,255,255,0.05)' }} />
                          <Bar dataKey="count" fill="#1d9bf0" radius={[0, 2, 2, 0]} barSize={14} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
                <div className="bg-background p-6 rounded-sm border border-border h-[360px] flex flex-col">
                  <div className="flex items-center justify-between mb-6">
                    <div>
                      <h4 className="text-sm font-semibold text-muted-foreground">{t('instructionUsageByFeature')}</h4>
                      <p className="text-xs text-muted-foreground/70 font-semibold mt-0.5">{t('instructionUsageByFeatureDesc')}</p>
                    </div>
                    <Sparkles size={16} className="text-accent shrink-0" />
                  </div>
                  {usageByFeature.length === 0 ? (
                    <div className="flex-1 flex items-center justify-center text-xs text-muted-foreground font-semibold">{t('noUsageDataYet')}</div>
                  ) : (
                    <div className="h-[260px]">
                      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                        <BarChart data={usageByFeature}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.05)" />
                          <XAxis dataKey="name" stroke="#818384" fontSize={12} tickLine={false} axisLine={false} />
                          <YAxis allowDecimals={false} stroke="#818384" fontSize={12} tickLine={false} axisLine={false} />
                          <Tooltip contentStyle={{ backgroundColor: '#1a1a1b', border: '1px solid #343536', borderRadius: '2px' }} itemStyle={{ fontSize: '12px', fontWeight: 'bold' }} cursor={{ fill: 'rgba(255,255,255,0.05)' }} />
                          <Bar dataKey="count" fill="#1d9bf0" radius={[2, 2, 0, 0]} barSize={20} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-background border border-border rounded-sm overflow-x-auto mt-8">
                <table className="w-full min-w-[640px] text-left border-collapse">
                  <thead>
                    <tr className="bg-surface/60 border-b border-border">
                      <th className="px-6 py-4 text-xs font-semibold text-muted-foreground">{t('titleColumn')}</th>
                      <th className="px-6 py-4 text-xs font-semibold text-muted-foreground">{t('category')}</th>
                      <th className="px-6 py-4 text-xs font-semibold text-muted-foreground">{t('statusColumnLabel')}</th>
                      <th className="px-6 py-4 text-xs font-semibold text-muted-foreground">{t('dateLabel')}</th>
                      <th className="px-6 py-4 text-xs font-semibold text-muted-foreground text-right">{t('actionsColumn')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {aiInstructions.map((inst) => {
                      const category = BRAIN_CATEGORIES.find((c) => c.value === inst.category);
                      return (
                      <tr key={inst.id} className="border-b border-border/40 hover:bg-white/[0.01] transition-colors">
                        <td className="px-6 py-4">
                          <div className="font-bold text-xs text-foreground">{inst.title}</div>
                          <div className="text-sm text-muted-foreground mt-1 line-clamp-1">{inst.content}</div>
                          <div className="text-xs text-muted-foreground/70 mt-1 tabular-nums">{t('brainCharsCount').replace('{n}', formatCount(brainInstructionChars(inst)))}</div>
                        </td>
                        <td className="px-6 py-4">
                          <span className={cn(
                            "px-2 py-0.5 rounded-sm text-xs font-semibold border",
                            category ? "bg-accent/10 text-accent border-accent/20" : "bg-surface-2 border-border text-muted-foreground"
                          )}>
                            {category ? t(category.label) : inst.category}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          {inst.is_active !== true ? (
                            <span className="flex items-center gap-1.5 text-xs text-muted-foreground font-bold">
                              <Clock size={14} className="shrink-0" /> {t('inactiveStatus')}
                            </span>
                          ) : brainReadIds.has(inst.id) ? (
                            <span className="flex items-center gap-1.5 text-xs text-accent font-bold">
                              <CheckCircle2 size={14} className="shrink-0" /> {t('brainReadByPanfilo')}
                            </span>
                          ) : (
                            <span className="flex items-center gap-1.5 text-xs text-foreground font-bold">
                              <AlertTriangle size={14} className="shrink-0 text-accent" /> {t('brainOutsideLimit')}
                            </span>
                          )}
                        </td>
                        <td className="px-6 py-4 text-xs text-muted-foreground">
                          {new Date(inst.created_at).toLocaleDateString()}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button 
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
                              className="p-2 bg-surface hover:bg-accent/10 text-accent border border-border hover:border-accent/20 rounded-sm transition-all"
                            >
                              <Eye size={14} />
                            </button>
                            <button
                              onClick={() => handleDeleteAiInstruction(inst.id)}
                              className="p-2 bg-surface hover:bg-accent/10 text-accent border border-border hover:border-accent/20 rounded-sm transition-all"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                    {aiInstructions.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-6 py-12 text-center text-muted-foreground text-xs">
                          {t('panfiloBrainEmpty')}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Modal for adding/editing instructions */}
              <AnimatePresence>
                {showInstructionModal && (
                  <div className="fixed inset-0 z-[200] flex items-center justify-center p-6">
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setShowInstructionModal(false)} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
                    <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="ui-liquid-dialog relative w-full max-w-2xl overflow-hidden">
                      <div className="p-6 border-b border-border flex items-center justify-between">
                        <div>
                          <h3 className="ui-section-label">{selectedInstruction ? t('editMemory') : t('newBrainInstruction')}</h3>
                          <p className="text-xs font-semibold text-muted-foreground mt-1">{t('affectsPanfiloImmediately')}</p>
                        </div>
                        <button onClick={() => setShowInstructionModal(false)} className="p-2 hover:bg-foreground/10 rounded-full transition-colors text-muted-foreground">
                          <X size={20} />
                        </button>
                      </div>
                      <form onSubmit={handleSaveAiInstruction} className="p-6 space-y-4 max-h-[calc(100dvh-12rem)] overflow-y-auto">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <label className="text-xs font-semibold text-muted-foreground">{t('identifierTitle')}</label>
                            <input 
                              required
                              type="text" 
                              value={aiInstructionForm.title}
                              onChange={(e) => setAiInstructionForm({...aiInstructionForm, title: e.target.value})}
                              className="w-full px-4 py-2 bg-surface border border-border rounded-sm text-sm text-foreground focus:ring-1 focus:ring-accent/50 outline-none transition-all"
                              placeholder={t('visaRuleExamplePlaceholder')}
                            />
                          </div>
                          <div className="space-y-2">
                            <label className="text-xs font-semibold text-muted-foreground">{t('categoryHub')}</label>
                            <select 
                              required
                              value={aiInstructionForm.category}
                              onChange={(e) => setAiInstructionForm({...aiInstructionForm, category: e.target.value})}
                              className="w-full px-4 py-2 bg-surface border border-border rounded-sm text-sm text-foreground focus:ring-1 focus:ring-accent/50 outline-none transition-all font-bold"
                            >
                              {BRAIN_CATEGORIES.map(({ value, label }) => (
                                <option key={value} value={value}>{t(label)}</option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="space-y-2">
                          <label className="text-xs font-semibold text-muted-foreground">{t('detailedInstructionMemory')}</label>
                          <textarea
                            required
                            value={aiInstructionForm.content}
                            onChange={(e) => setAiInstructionForm({...aiInstructionForm, content: e.target.value})}
                            className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-sm text-foreground focus:ring-1 focus:ring-accent/50 outline-none min-h-[200px] resize-none transition-all"
                            placeholder={t('describePanfiloKnowledge')}
                          />
                          {instructionDraftEffect && (
                            <p className="text-xs font-semibold text-muted-foreground tabular-nums" aria-live="polite">
                              {t('brainDraftSize')
                                .replace('{chars}', formatCount(instructionDraftEffect.chars))
                                .replace('{used}', formatCount(instructionDraftEffect.usedChars))
                                .replace('{max}', formatCount(BRAIN_MAX_CHARS))}
                            </p>
                          )}
                          {instructionDraftEffect && (!instructionDraftEffect.fits || instructionDraftEffect.pushedOut.length > 0) && (
                            <div className="p-3 rounded-sm border border-accent/30 bg-accent/5 flex items-start gap-2" role="status">
                              <AlertTriangle size={14} className="text-accent shrink-0 mt-0.5" />
                              <div className="space-y-1 min-w-0">
                                {!instructionDraftEffect.fits && (
                                  <p className="text-xs text-foreground">{t('brainDraftDoesNotFit')}</p>
                                )}
                                {instructionDraftEffect.pushedOut.length > 0 && (
                                  <p className="text-xs text-foreground break-words">
                                    {t('brainDraftPushesOut').replace('{titles}', instructionDraftEffect.pushedOut.map((inst) => inst.title.trim()).join(', '))}
                                  </p>
                                )}
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-3 py-2">
                          <input
                            type="checkbox"
                            id="is_active_inst"
                            checked={aiInstructionForm.is_active}
                            onChange={(e) => setAiInstructionForm({...aiInstructionForm, is_active: e.target.checked})}
                            className="w-4 h-4 rounded-sm border-border bg-surface text-accent focus:ring-accent/50"
                          />
                          <label htmlFor="is_active_inst" className="text-xs font-semibold text-muted-foreground">{t('knowledgeActiveSynced')}</label>
                        </div>

                        <button
                          type="submit"
                          disabled={actionLoading}
                          className="w-full py-4 bg-cta hover:opacity-95 text-cta-foreground font-semibold rounded-sm transition-all disabled:opacity-50 flex items-center justify-center gap-2 active:scale-95 text-xs"
                        >
                          {actionLoading ? <Loader2 className="animate-spin" /> : <Zap size={16} />}
                          {selectedInstruction ? t('syncUpdate') : t('deployToBrain')}
                        </button>
                      </form>
                    </motion.div>
                  </div>
                )}
              </AnimatePresence>
            </div>
          )}

          {activeTab === 'badreviews' && (
            <div className="bg-background border border-border rounded-sm overflow-hidden">
              <div className="p-8 border-b border-border">
                <h3 className="text-sm font-semibold text-foreground">{t('badReviewsTitle')}</h3>
                <p className="text-xs font-semibold text-muted-foreground mt-2 opacity-70">{t('badReviewsHint')}</p>
              </div>
              {badReviewPages.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="bg-surface/60 text-xs font-semibold text-muted-foreground border-b border-border">
                        <th className="px-8 py-4">{t('page')}</th>
                        <th className="px-8 py-4">{t('owner')}</th>
                        <th className="px-8 py-4">{t('averageRating')}</th>
                        <th className="px-8 py-4">{t('badRatings')}</th>
                        <th className="px-8 py-4">{t('status')}</th>
                        <th className="px-8 py-4 text-right">{t('actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {badReviewPages.map((row) => (
                        <tr
                          key={row.business_id}
                          onClick={() => { setDetailBusinessId(row.business_id); setActiveTab('businesses'); }}
                          className="hover:bg-white/[0.01] transition-colors group cursor-pointer"
                        >
                          <td className="px-8 py-6">
                            <div className="flex items-center gap-3">
                              <Avatar
                                src={row.logo_url}
                                alt={row.business_name || ''}
                                className="w-10 h-10 rounded-sm border border-border shrink-0"
                              />
                              <span className="font-bold text-foreground group-hover:text-accent transition-colors text-sm">
                                {row.business_name || '—'}
                              </span>
                            </div>
                          </td>
                          <td className="px-8 py-6 text-xs text-foreground/90 font-medium">{row.owner_name || '—'}</td>
                          <td className="px-8 py-6">
                            <span className={cn(
                              "px-3 py-1 rounded-sm text-xs font-semibold border",
                              Number(row.avg_rating) < 2.5
                                ? "bg-red-500/10 text-red-500 border-red-500/20"
                                : "bg-amber-500/10 text-amber-500 border-amber-500/20"
                            )}>
                              ★ {row.avg_rating} · {row.reviews_count}
                            </span>
                          </td>
                          <td className="px-8 py-6">
                            <span className={cn(
                              "text-xs font-semibold",
                              row.bad_reviews_count > 0 ? "text-red-500" : "text-muted-foreground"
                            )}>
                              {row.bad_reviews_count}
                            </span>
                          </td>
                          <td className="px-8 py-6">
                            <span className={cn(
                              "px-3 py-1 rounded-sm text-xs font-semibold border",
                              row.status === 'deactivated'
                                ? "bg-muted-foreground/10 text-muted-foreground border-muted-foreground/20"
                                : "bg-accent/10 text-accent border-accent/20"
                            )}>
                              {t(row.status) || row.status}
                            </span>
                          </td>
                          <td className="px-8 py-6 text-right" onClick={(e) => e.stopPropagation()}>
                            <button
                              onClick={() => openBadReviewsModal(row.business_id, row.business_name)}
                              className="p-2 hover:bg-red-500/10 text-red-500 border border-transparent hover:border-red-500/20 rounded-sm active:scale-95 transition-all inline-flex items-center gap-2"
                              title={t('viewBadReviews')}
                            >
                              <ThumbsDown size={16} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="p-12 text-center">
                  <ThumbsUp size={32} className="text-accent mx-auto mb-4" />
                  <p className="text-sm font-semibold text-foreground">{t('noBadReviews')}</p>
                </div>
              )}
            </div>
          )}

          {activeTab === 'shorts' && <ShortsAdminPanel />}
          {activeTab === 'paths' && <PathsAdminPanel />}
          {activeTab === 'verifications' && <AdminSpecialistVerifications />}

          {activeTab === 'credits' && (
            <div className="space-y-8">
              {/* Revenue & usage overview */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="bg-background border border-border rounded-sm p-6">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="p-2 bg-accent/10 rounded-sm text-accent border border-accent/20">
                      <DollarSign size={18} />
                    </div>
                    <h3 className="font-semibold text-xs text-muted-foreground">{t('adminTotalRevenue')}</h3>
                  </div>
                  <p className="text-2xl font-semibold text-foreground">
                    ${(creditStats.revenueCents / 100).toFixed(2)}
                  </p>
                </div>
                <div className="bg-background border border-border rounded-sm p-6">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="p-2 bg-accent/10 rounded-sm text-accent border border-accent/20">
                      <TrendingUp size={18} />
                    </div>
                    <h3 className="font-semibold text-xs text-muted-foreground">{t('adminTotalCreditsSold')}</h3>
                  </div>
                  <p className="text-2xl font-semibold text-foreground">{creditStats.creditsSold}</p>
                </div>
                <div className="bg-background border border-border rounded-sm p-6">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="p-2 bg-amber-500/10 rounded-sm text-amber-500 border border-amber-500/20">
                      <Zap size={18} />
                    </div>
                    <h3 className="font-semibold text-xs text-muted-foreground">{t('adminTotalCreditsUsed')}</h3>
                  </div>
                  <p className="text-2xl font-semibold text-foreground">{creditStats.creditsUsed}</p>
                </div>
              </div>

              {/* Horizontal tab bar — same underline style as Aprovações. */}
              <div className="flex items-center gap-1 overflow-x-auto scrollbar-hide border-b border-border">
                {([
                  { id: 'balances', label: t('adminUserBalances') || 'Saldos dos utilizadores', icon: Wallet },
                  { id: 'ai_plans', label: t('aiPlansAdminTitle') || 'Planos de IA', icon: Sparkles },
                  { id: 'pending_subs', label: t('aiPendingRequestsTitle') || 'Pedidos de subscrição pendentes', icon: Clock, count: aiPendingRequests.length },
                  { id: 'active_subs', label: t('aiActiveSubscriptionsTitle') || 'Subscrições ativas', icon: CheckCircle2 },
                  { id: 'costs', label: t('adminManageCosts') || 'Custo por ação', icon: DollarSign },
                  { id: 'metering', label: t('aiMeteringTab'), icon: Zap },
                  { id: 'packages', label: t('adminManagePackages') || 'Pacotes de créditos', icon: Package },
                  { id: 'pending_purchases', label: t('aiCreditPurchaseRequestsTitle') || 'Pedidos de compra de pacotes pendentes', icon: ShoppingCart, count: creditPurchaseRequests.length },
                ] as { id: CreditsSection; label: string; icon: typeof Wallet; count?: number }[]).map((section) => {
                  const isActive = creditsSection === section.id;
                  return (
                    <button
                      key={section.id}
                      onClick={() => setCreditsSection(section.id)}
                      className={cn(
                        "shrink-0 flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 -mb-px transition-colors whitespace-nowrap",
                        isActive ? "border-accent text-accent" : "border-transparent text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <section.icon size={14} />
                      {section.label}
                      {!!section.count && (
                        <span className={cn(
                          "px-1.5 py-0.5 rounded-sm text-xs font-bold leading-none",
                          isActive ? "bg-accent text-accent-foreground" : "bg-surface-2 text-muted-foreground"
                        )}>
                          {section.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* AI plans (Claude-Code-style session/week allowances). */}
              {creditsSection === 'ai_plans' && (
              <div className="bg-background border border-border rounded-sm overflow-hidden">
                <div className="p-6 border-b border-border flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">{t('aiPlansAdminTitle')}</h3>
                    <p className="text-xs font-semibold text-muted-foreground mt-1 opacity-70">{t('aiPlansAdminHint')}</p>
                  </div>
                  <button
                    onClick={() => {
                      setEditingPlan(null);
                      setPlanForm(emptyPlanForm);
                      setShowPlanModal(true);
                    }}
                    className="px-4 py-2 bg-cta text-cta-foreground text-xs font-semibold rounded-sm flex items-center gap-2 shrink-0"
                  >
                    <Plus size={14} /> {t('aiNewPlan')}
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-surface/60 text-xs font-semibold text-muted-foreground border-b border-border">
                        <th className="px-6 py-4">{t('aiPlanName')}</th>
                        <th className="px-6 py-4">{t('adminPriceCents')}</th>
                        <th className="px-6 py-4">{t('aiSessionUsageLabel')}</th>
                        <th className="px-6 py-4">{t('aiWeekUsageLabel')}</th>
                        <th className="px-6 py-4">{t('aiAdvancedUsageLabel')}</th>
                        <th className="px-6 py-4">{t('status')}</th>
                        <th className="px-6 py-4 text-right">{t('actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/40">
                      {aiPlans.map((plan) => (
                        <tr key={plan.id} className="hover:bg-white/[0.01] transition-colors">
                          <td className="px-6 py-4 text-xs font-bold text-foreground">
                            {plan.name}
                            {plan.is_default && (
                              <span className="ml-2 px-1.5 py-0.5 rounded-sm text-xs font-semibold bg-surface-2 text-muted-foreground border border-border">
                                {t('aiPlanDefaultBadge')}
                              </span>
                            )}
                          </td>
                          <td className="px-6 py-4 text-xs text-muted-foreground">
                            {plan.price_amount > 0 ? `${formatPlanPrice(plan)} / ${plan.billing_interval}` : t('aiPlanFreePrice')}
                          </td>
                          <td className="px-6 py-4 text-xs text-muted-foreground">{plan.session_limit}</td>
                          <td className="px-6 py-4 text-xs text-muted-foreground">{plan.weekly_limit}</td>
                          <td className="px-6 py-4 text-xs text-muted-foreground">{plan.weekly_advanced_limit}</td>
                          <td className="px-6 py-4">
                            <span className={cn(
                              "px-2 py-0.5 rounded-sm text-xs font-semibold border",
                              plan.is_active
                                ? "bg-accent/10 text-accent border-accent/20"
                                : "bg-surface-2 border-border text-muted-foreground"
                            )}>
                              {plan.is_active ? t('adminActive') : t('adminInactive')}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button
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
                                className="p-2 bg-surface hover:bg-accent/10 text-accent border border-border hover:border-accent/20 rounded-sm transition-all"
                              >
                                <Edit size={14} />
                              </button>
                              {!plan.is_default && (
                                <button
                                  onClick={() => handleTogglePlan(plan)}
                                  className="p-2 bg-surface hover:bg-accent/10 text-accent border border-border hover:border-accent/20 rounded-sm transition-all"
                                >
                                  {plan.is_active ? <Ban size={14} /> : <CheckCircle2 size={14} />}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {aiPlans.length === 0 && (
                        <tr>
                          <td colSpan={7} className="px-6 py-12 text-center text-muted-foreground text-xs">
                            {t('aiNoPlansYet')}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
              )}

              {/* Pending subscription requests — approved here only after staff confirm the bank
                  transfer in the support chat; this action itself never touches money. */}
              {creditsSection === 'pending_subs' && (
              <div className="bg-background border border-border rounded-sm overflow-hidden">
                <div className="p-6 border-b border-border">
                  <h3 className="text-sm font-semibold text-foreground">{t('aiPendingRequestsTitle')}</h3>
                  <p className="text-xs font-semibold text-muted-foreground mt-1 opacity-70">{t('aiPendingRequestsHint')}</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-surface/60 text-xs font-semibold text-muted-foreground border-b border-border">
                        <th className="px-6 py-4">{t('tabUsers') || t('userSingular')}</th>
                        <th className="px-6 py-4">{t('aiPlanName')}</th>
                        <th className="px-6 py-4">{t('aiRequestedCycles')}</th>
                        <th className="px-6 py-4">{t('aiRequestedAt')}</th>
                        <th className="px-6 py-4 text-right">{t('actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/40">
                      {aiPendingRequests.map((req) => (
                        <tr key={req.id} className="hover:bg-white/[0.01] transition-colors">
                          <td className="px-6 py-4">
                            <div className="font-bold text-xs text-foreground">{req.user?.full_name || '—'}</div>
                            <div className="text-xs text-muted-foreground">{req.user?.email}</div>
                          </td>
                          <td className="px-6 py-4 text-xs font-bold text-foreground">{req.plan?.name}</td>
                          <td className="px-6 py-4 text-xs text-muted-foreground">{req.cycles}</td>
                          <td className="px-6 py-4 text-xs text-muted-foreground">{new Date(req.created_at).toLocaleString()}</td>
                          <td className="px-6 py-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                onClick={() => {
                                  setSelectedUser({ id: req.user_id, full_name: req.user?.full_name, email: req.user?.email });
                                  setAdminMessage('');
                                  setActiveTab('messages');
                                }}
                                className="p-2 bg-surface hover:bg-accent/10 text-accent border border-border hover:border-accent/20 rounded-sm transition-all"
                                title={t('aiGoToChat')}
                              >
                                <MessageSquare size={14} />
                              </button>
                              <button
                                onClick={() => {
                                  setActivatingRequest(req);
                                  setActivateCycles(String(req.cycles));
                                  setActivateNote('');
                                }}
                                className="px-3 py-2 bg-cta text-cta-foreground border border-cta rounded-sm text-xs font-semibold hover:opacity-90 transition-all"
                              >
                                {t('aiActivate')}
                              </button>
                              <button
                                onClick={() => handleRejectSubscriptionRequest(req.id)}
                                className="p-2 bg-surface hover:bg-accent/10 text-muted-foreground border border-border hover:border-accent/20 rounded-sm transition-all"
                                title={t('aiReject')}
                              >
                                <XCircle size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                      {aiPendingRequests.length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-6 py-12 text-center text-muted-foreground text-xs">
                            {t('aiNoPendingRequests')}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
              )}

              {/* Active subscriptions */}
              {creditsSection === 'active_subs' && (
              <div className="bg-background border border-border rounded-sm overflow-hidden">
                <div className="p-6 border-b border-border">
                  <h3 className="text-sm font-semibold text-foreground">{t('aiActiveSubscriptionsTitle')}</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-surface/60 text-xs font-semibold text-muted-foreground border-b border-border">
                        <th className="px-6 py-4">{t('tabUsers') || t('userSingular')}</th>
                        <th className="px-6 py-4">{t('aiPlanName')}</th>
                        <th className="px-6 py-4">{t('aiRenewsOrEndsAt')}</th>
                        <th className="px-6 py-4 text-right">{t('actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/40">
                      {aiActiveSubscriptions.map((sub) => (
                        <tr key={sub.id} className="hover:bg-white/[0.01] transition-colors">
                          <td className="px-6 py-4">
                            <div className="font-bold text-xs text-foreground">{sub.user?.full_name || '—'}</div>
                            <div className="text-xs text-muted-foreground">{sub.user?.email}</div>
                          </td>
                          <td className="px-6 py-4 text-xs font-bold text-foreground">{sub.plan?.name}</td>
                          <td className="px-6 py-4 text-xs text-muted-foreground">{new Date(sub.current_period_end).toLocaleString()}</td>
                          <td className="px-6 py-4 text-right">
                            <button
                              onClick={() => handleCancelAiSubscription(sub.user_id)}
                              className="px-3 py-2 bg-surface hover:bg-accent/10 text-muted-foreground border border-border hover:border-accent/20 rounded-sm transition-all text-xs font-semibold"
                            >
                              {t('aiCancelSubscription')}
                            </button>
                          </td>
                        </tr>
                      ))}
                      {aiActiveSubscriptions.length === 0 && (
                        <tr>
                          <td colSpan={4} className="px-6 py-12 text-center text-muted-foreground text-xs">
                            {t('aiNoActiveSubscriptions')}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
              )}

              {/* Cost per action */}
              {creditsSection === 'costs' && (
              <div className="bg-background border border-border rounded-sm overflow-hidden">
                <div className="p-6 border-b border-border">
                  <h3 className="text-sm font-semibold text-foreground">{t('adminManageCosts')}</h3>
                </div>
                <div className="divide-y divide-border/40">
                  {creditCosts.map((c) => (
                    <div key={c.feature_key} className="flex items-center justify-between gap-4 p-4">
                      <span className="text-xs font-semibold text-foreground">{c.feature_key}</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          defaultValue={c.credit_cost}
                          onBlur={(e) => {
                            const v = parseInt(e.target.value, 10);
                            if (v !== c.credit_cost) handleUpdateCost(c.feature_key, v);
                          }}
                          className="w-24 px-3 py-2 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
                        />
                        <span className="text-xs text-muted-foreground">{t('creditsUnit')}</span>
                      </div>
                    </div>
                  ))}
                  {creditCosts.length === 0 && (
                    <div className="p-6 text-center text-xs text-muted-foreground">{t('noCostsConfigured')}</div>
                  )}
                </div>
              </div>
              )}

              {/* Token metering for the v2 assistant: credit value + per-model prices. */}
              {creditsSection === 'metering' && <AiModelPricesAdmin />}

              {/* Credit packs */}
              {creditsSection === 'packages' && (
              <div className="bg-background border border-border rounded-sm overflow-hidden">
                <div className="p-6 border-b border-border flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">{t('adminManagePackages')}</h3>
                    <p className="text-xs font-semibold text-muted-foreground mt-1 opacity-70">{t('adminPackagesHint')}</p>
                  </div>
                  <button
                    onClick={() => {
                      setEditingPackage(null);
                      setPackageForm({ name: '', credits_amount: 100, price_cents: 500, currency: 'usd', stripe_price_id: '', is_active: true, sort_order: 0 });
                      setShowPackageModal(true);
                    }}
                    className="px-4 py-2 bg-cta text-cta-foreground text-xs font-semibold rounded-sm flex items-center gap-2 shrink-0"
                  >
                    <Plus size={14} /> {t('adminNewPackage')}
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-surface/60 text-xs font-semibold text-muted-foreground border-b border-border">
                        <th className="px-6 py-4">{t('adminPackageName')}</th>
                        <th className="px-6 py-4">{t('adminCreditsAmount')}</th>
                        <th className="px-6 py-4">{t('adminPriceCents')}</th>
                        <th className="px-6 py-4">{t('adminStripePriceId')}</th>
                        <th className="px-6 py-4">{t('status')}</th>
                        <th className="px-6 py-4 text-right">{t('actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/40">
                      {creditPackages.map((pkg) => (
                        <tr key={pkg.id} className="hover:bg-white/[0.01] transition-colors">
                          <td className="px-6 py-4 text-xs font-bold text-foreground">{pkg.name}</td>
                          <td className="px-6 py-4 text-xs text-muted-foreground">{pkg.credits_amount}</td>
                          <td className="px-6 py-4 text-xs text-muted-foreground">
                            {(pkg.price_cents / 100).toFixed(2)} {String(pkg.currency).toUpperCase()}
                          </td>
                          <td className="px-6 py-4 text-xs text-muted-foreground font-mono truncate max-w-[180px]">
                            {pkg.stripe_price_id}
                          </td>
                          <td className="px-6 py-4">
                            <span className={cn(
                              "px-2 py-0.5 rounded-sm text-xs font-semibold border",
                              pkg.is_active
                                ? "bg-accent/10 text-accent border-accent/20"
                                : "bg-surface-2 border-border text-muted-foreground"
                            )}>
                              {pkg.is_active ? t('adminActive') : t('adminInactive')}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                onClick={() => {
                                  setEditingPackage(pkg);
                                  setPackageForm({
                                    name: pkg.name,
                                    credits_amount: pkg.credits_amount,
                                    price_cents: pkg.price_cents,
                                    currency: pkg.currency,
                                    stripe_price_id: pkg.stripe_price_id || '',
                                    is_active: pkg.is_active,
                                    sort_order: pkg.sort_order,
                                  });
                                  setShowPackageModal(true);
                                }}
                                className="p-2 bg-surface hover:bg-accent/10 text-accent border border-border hover:border-accent/20 rounded-sm transition-all"
                              >
                                <Edit size={14} />
                              </button>
                              <button
                                onClick={() => handleTogglePackage(pkg)}
                                className="p-2 bg-surface hover:bg-accent/10 text-accent border border-border hover:border-accent/20 rounded-sm transition-all"
                              >
                                {pkg.is_active ? <Ban size={14} /> : <CheckCircle2 size={14} />}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                      {creditPackages.length === 0 && (
                        <tr>
                          <td colSpan={6} className="px-6 py-12 text-center text-muted-foreground text-xs">
                            {t('noPacksYetStripeHint')}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
              )}

              {/* Pending pack-purchase requests — same manual "confirm the bank transfer in
                  chat, then fulfill here" flow as AI plan subscriptions above, just for
                  one-off credit packs. This action itself never touches money. */}
              {creditsSection === 'pending_purchases' && (
              <div className="bg-background border border-border rounded-sm overflow-hidden">
                <div className="p-6 border-b border-border">
                  <h3 className="text-sm font-semibold text-foreground">{t('aiCreditPurchaseRequestsTitle')}</h3>
                  <p className="text-xs font-semibold text-muted-foreground mt-1 opacity-70">{t('aiCreditPurchaseRequestsHint')}</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-surface/60 text-xs font-semibold text-muted-foreground border-b border-border">
                        <th className="px-6 py-4">{t('tabUsers') || t('userSingular')}</th>
                        <th className="px-6 py-4">{t('adminPackageName')}</th>
                        <th className="px-6 py-4">{t('adminCreditsAmount')}</th>
                        <th className="px-6 py-4">{t('aiRequestedAt')}</th>
                        <th className="px-6 py-4 text-right">{t('actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/40">
                      {creditPurchaseRequests.map((req) => (
                        <tr key={req.id} className="hover:bg-white/[0.01] transition-colors">
                          <td className="px-6 py-4">
                            <div className="font-bold text-xs text-foreground">{req.user?.full_name || '—'}</div>
                            <div className="text-xs text-muted-foreground">{req.user?.email}</div>
                          </td>
                          <td className="px-6 py-4 text-xs font-bold text-foreground">{req.package?.name}</td>
                          <td className="px-6 py-4 text-xs text-muted-foreground">{req.credits_amount} {t('creditsUnit')}</td>
                          <td className="px-6 py-4 text-xs text-muted-foreground">{new Date(req.created_at).toLocaleString()}</td>
                          <td className="px-6 py-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                onClick={() => {
                                  setSelectedUser({ id: req.user_id, full_name: req.user?.full_name, email: req.user?.email });
                                  setAdminMessage('');
                                  setActiveTab('messages');
                                }}
                                className="p-2 bg-surface hover:bg-accent/10 text-accent border border-border hover:border-accent/20 rounded-sm transition-all"
                                title={t('aiGoToChat')}
                              >
                                <MessageSquare size={14} />
                              </button>
                              <button
                                onClick={() => {
                                  setFulfillingRequest(req);
                                  setFulfillNote('');
                                }}
                                className="px-3 py-2 bg-cta text-cta-foreground border border-cta rounded-sm text-xs font-semibold hover:opacity-90 transition-all"
                              >
                                {t('aiFulfill')}
                              </button>
                              <button
                                onClick={() => handleRejectPurchaseRequest(req.id)}
                                className="p-2 bg-surface hover:bg-accent/10 text-muted-foreground border border-border hover:border-accent/20 rounded-sm transition-all"
                                title={t('aiReject')}
                              >
                                <XCircle size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                      {creditPurchaseRequests.length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-6 py-12 text-center text-muted-foreground text-xs">
                            {t('aiNoCreditPurchaseRequests')}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
              )}

              {/* User balances */}
              {creditsSection === 'balances' && (
              <div className="bg-background border border-border rounded-sm overflow-hidden">
                <div className="p-6 border-b border-border flex items-center justify-between gap-4">
                  <h3 className="text-sm font-semibold text-foreground">{t('adminUserBalances')}</h3>
                  <div className="relative">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <input
                      type="text"
                      value={creditSearch}
                      onChange={(e) => setCreditSearch(e.target.value)}
                      placeholder={t('search')}
                      className="pl-9 pr-3 py-2 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
                    />
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-surface/60 text-xs font-semibold text-muted-foreground border-b border-border">
                        <th className="px-6 py-4">{t('tabUsers') || t('userSingular')}</th>
                        <th className="px-6 py-4">{t('currentBalanceLabel')}</th>
                        <th className="px-6 py-4">{t('totalPurchased')}</th>
                        <th className="px-6 py-4">{t('totalUsed')}</th>
                        <th className="px-6 py-4 text-right">{t('actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/40">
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
                          <tr key={w.id} className="hover:bg-white/[0.01] transition-colors">
                            <td className="px-6 py-4">
                              <div className="font-bold text-xs text-foreground">{w.profile?.full_name || '—'}</div>
                              <div className="text-xs text-muted-foreground">{w.profile?.email}</div>
                            </td>
                            <td className="px-6 py-4 text-xs font-bold text-foreground">{w.balance}</td>
                            <td className="px-6 py-4 text-xs text-muted-foreground">{w.lifetime_purchased}</td>
                            <td className="px-6 py-4 text-xs text-muted-foreground">{w.lifetime_used}</td>
                            <td className="px-6 py-4 text-right">
                              <button
                                onClick={() => {
                                  setCreditAdjustTarget({ id: w.id, name: w.profile?.full_name || w.profile?.email || w.id });
                                  setCreditAdjustAmount('');
                                  setCreditAdjustReason('');
                                }}
                                className="px-3 py-2 bg-surface hover:bg-accent/10 text-accent border border-border hover:border-accent/20 rounded-sm transition-all text-xs font-semibold"
                              >
                                {t('adminAdjustCredits')}
                              </button>
                            </td>
                          </tr>
                        ))}
                      {creditWallets.length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-6 py-12 text-center text-muted-foreground text-xs">
                            {t('noWallets')}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
              )}

              {/* Adjust-credits modal */}
              <AnimatePresence>
                {creditAdjustTarget && (
                  <div className="fixed inset-0 z-[200] flex items-center justify-center p-6">
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setCreditAdjustTarget(null)} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
                    <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="ui-liquid-dialog relative w-full max-w-md overflow-hidden">
                      <div className="p-6 border-b border-border flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-foreground">
                          {t('adminAdjustCreditsFor')} {creditAdjustTarget.name}
                        </h3>
                        <button onClick={() => setCreditAdjustTarget(null)} className="p-2 hover:bg-foreground/10 rounded-full transition-colors text-muted-foreground">
                          <X size={20} />
                        </button>
                      </div>
                      <form onSubmit={handleAdjustCredits} className="p-6 space-y-4">
                        <div className="space-y-2">
                          <label className="text-xs font-semibold text-muted-foreground">{t('adminCreditsAmount')}</label>
                          <input
                            required
                            type="number"
                            value={creditAdjustAmount}
                            onChange={(e) => setCreditAdjustAmount(e.target.value)}
                            className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
                            placeholder="100"
                          />
                          <p className="text-xs text-muted-foreground">{t('adminAmountHint')}</p>
                        </div>
                        <div className="space-y-2">
                          <label className="text-xs font-semibold text-muted-foreground">{t('adminReasonRequired')}</label>
                          <textarea
                            required
                            minLength={3}
                            value={creditAdjustReason}
                            onChange={(e) => setCreditAdjustReason(e.target.value)}
                            className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40 min-h-[80px] resize-none"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={actionLoading}
                          className="w-full py-3 bg-cta text-cta-foreground font-semibold rounded-sm transition-all disabled:opacity-50 flex items-center justify-center gap-2 text-xs"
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
                    <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="ui-liquid-dialog relative w-full max-w-lg overflow-hidden">
                      <div className="p-6 border-b border-border flex items-center justify-between">
                        <div>
                          <h3 className="ui-section-label">
                            {editingPackage ? t('adminManagePackages') : t('adminNewPackage')}
                          </h3>
                          <p className="text-xs font-semibold text-muted-foreground mt-1">{t('adminPackagesHint')}</p>
                        </div>
                        <button onClick={() => setShowPackageModal(false)} className="p-2 hover:bg-foreground/10 rounded-full transition-colors text-muted-foreground">
                          <X size={20} />
                        </button>
                      </div>
                      <form onSubmit={handleSavePackage} className="p-6 space-y-4">
                        <div className="space-y-2">
                          <label className="text-xs font-semibold text-muted-foreground">{t('adminPackageName')}</label>
                          <input
                            required
                            type="text"
                            value={packageForm.name}
                            onChange={(e) => setPackageForm({ ...packageForm, name: e.target.value })}
                            className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
                            placeholder={t('starterPackPlaceholder')}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <label className="text-xs font-semibold text-muted-foreground">{t('adminCreditsAmount')} <span className="opacity-60">({t('adminCreditsMinHint')})</span></label>
                            <input
                              required
                              type="number"
                              min={20}
                              value={packageForm.credits_amount}
                              onChange={(e) => setPackageForm({ ...packageForm, credits_amount: parseInt(e.target.value, 10) })}
                              className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
                            />
                          </div>
                          <div className="space-y-2">
                            <label className="text-xs font-semibold text-muted-foreground">{t('adminPriceCents')}</label>
                            <input
                              required
                              type="number"
                              min={1}
                              value={packageForm.price_cents}
                              onChange={(e) => setPackageForm({ ...packageForm, price_cents: parseInt(e.target.value, 10) })}
                              className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
                            />
                          </div>
                        </div>
                        <div className="space-y-2">
                          <label className="text-xs font-semibold text-muted-foreground">{t('adminStripePriceId')} <span className="opacity-60">({t('optionalLabel') || 'opcional'})</span></label>
                          <input
                            type="text"
                            value={packageForm.stripe_price_id}
                            onChange={(e) => setPackageForm({ ...packageForm, stripe_price_id: e.target.value })}
                            className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground font-mono focus:outline-none focus:ring-2 focus:ring-accent/40"
                            placeholder="price_1AbCdEf... — deixa em branco para venda manual"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <label className="text-xs font-semibold text-muted-foreground">{t('currencyLabel')}</label>
                            <input
                              required
                              type="text"
                              value={packageForm.currency}
                              onChange={(e) => setPackageForm({ ...packageForm, currency: e.target.value })}
                              className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
                            />
                          </div>
                          <div className="space-y-2">
                            <label className="text-xs font-semibold text-muted-foreground">{t('orderLabel')}</label>
                            <input
                              type="number"
                              value={packageForm.sort_order}
                              onChange={(e) => setPackageForm({ ...packageForm, sort_order: parseInt(e.target.value, 10) })}
                              className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
                            />
                          </div>
                        </div>
                        <label className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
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
                          className="w-full py-3 bg-cta text-cta-foreground font-semibold rounded-sm transition-all disabled:opacity-50 flex items-center justify-center gap-2 text-xs"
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
                    <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="ui-liquid-dialog relative w-full max-w-md overflow-hidden">
                      <div className="p-6 border-b border-border flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-foreground">
                          {t('aiFulfillFor')} {fulfillingRequest.user?.full_name || fulfillingRequest.user?.email}
                        </h3>
                        <button onClick={() => setFulfillingRequest(null)} className="p-2 hover:bg-foreground/10 rounded-full transition-colors text-muted-foreground">
                          <X size={20} />
                        </button>
                      </div>
                      <form onSubmit={handleFulfillPurchaseRequest} className="p-6 space-y-4">
                        <p className="text-xs font-semibold text-muted-foreground">
                          {t('adminPackageName')}: <span className="text-foreground">{fulfillingRequest.package?.name}</span>
                        </p>
                        <p className="text-xs font-semibold text-muted-foreground">
                          {t('adminCreditsAmount')}: <span className="text-foreground">{fulfillingRequest.credits_amount} {t('creditsUnit')}</span>
                        </p>
                        <div className="space-y-2">
                          <label className="text-xs font-semibold text-muted-foreground">{t('aiFulfillmentNote')}</label>
                          <textarea
                            value={fulfillNote}
                            onChange={(e) => setFulfillNote(e.target.value)}
                            className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40 min-h-[70px] resize-none"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={actionLoading}
                          className="w-full py-3 bg-cta text-cta-foreground font-semibold rounded-sm transition-all disabled:opacity-50 flex items-center justify-center gap-2 text-xs"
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
                    <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="ui-liquid-dialog relative w-full max-w-lg overflow-hidden max-h-[90vh] overflow-y-auto">
                      <div className="p-6 border-b border-border flex items-center justify-between sticky top-0 backdrop-blur-xl z-10">
                        <div>
                          <h3 className="ui-section-label">
                            {editingPlan ? t('aiEditPlan') : t('aiNewPlan')}
                          </h3>
                          <p className="text-xs font-semibold text-muted-foreground mt-1">{t('aiPlansAdminHint')}</p>
                        </div>
                        <button onClick={() => setShowPlanModal(false)} className="p-2 hover:bg-foreground/10 rounded-full transition-colors text-muted-foreground">
                          <X size={20} />
                        </button>
                      </div>
                      <form onSubmit={handleSavePlan} className="p-6 space-y-4">
                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <label className="text-xs font-semibold text-muted-foreground">{t('aiPlanCode')}</label>
                            <input
                              required
                              type="text"
                              value={planForm.code}
                              onChange={(e) => setPlanForm({ ...planForm, code: e.target.value })}
                              className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground font-mono focus:outline-none focus:ring-2 focus:ring-accent/40"
                              placeholder="visa"
                            />
                          </div>
                          <div className="space-y-2">
                            <label className="text-xs font-semibold text-muted-foreground">{t('aiPlanName')}</label>
                            <input
                              required
                              type="text"
                              value={planForm.name}
                              onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
                              className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
                              placeholder="Visa"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-4">
                          <div className="space-y-2">
                            <label className="text-xs font-semibold text-muted-foreground">{t('aiPlanPrice')}</label>
                            <input
                              required
                              type="number"
                              min={0}
                              step="0.01"
                              value={planForm.price_amount}
                              onChange={(e) => setPlanForm({ ...planForm, price_amount: parseFloat(e.target.value) })}
                              className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
                            />
                          </div>
                          <div className="space-y-2">
                            <label className="text-xs font-semibold text-muted-foreground">{t('currencyLabel')}</label>
                            <input
                              required
                              type="text"
                              value={planForm.currency}
                              onChange={(e) => setPlanForm({ ...planForm, currency: e.target.value })}
                              className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
                            />
                          </div>
                          <div className="space-y-2">
                            <label className="text-xs font-semibold text-muted-foreground">{t('aiBillingIntervalLabel')}</label>
                            <select
                              value={planForm.billing_interval}
                              onChange={(e) => setPlanForm({ ...planForm, billing_interval: e.target.value as AiBillingInterval })}
                              className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
                            >
                              <option value="monthly">{t('aiBillingIntervalMonthly')}</option>
                              <option value="quarterly">{t('aiBillingIntervalQuarterly')}</option>
                              <option value="semiannual">{t('aiBillingIntervalSemiannual')}</option>
                              <option value="annual">{t('aiBillingIntervalAnnual')}</option>
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-4">
                          <div className="space-y-2">
                            <label className="text-xs font-semibold text-muted-foreground">{t('aiPlanSessionLimit')}</label>
                            <input
                              required
                              type="number"
                              min={0}
                              value={planForm.session_limit}
                              onChange={(e) => setPlanForm({ ...planForm, session_limit: parseInt(e.target.value, 10) || 0 })}
                              className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
                            />
                          </div>
                          <div className="space-y-2">
                            <label className="text-xs font-semibold text-muted-foreground">{t('aiPlanWeeklyLimit')}</label>
                            <input
                              required
                              type="number"
                              min={0}
                              value={planForm.weekly_limit}
                              onChange={(e) => setPlanForm({ ...planForm, weekly_limit: parseInt(e.target.value, 10) || 0 })}
                              className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
                            />
                          </div>
                          <div className="space-y-2">
                            <label className="text-xs font-semibold text-muted-foreground">{t('aiPlanAdvancedLimit')}</label>
                            <input
                              required
                              type="number"
                              min={0}
                              value={planForm.weekly_advanced_limit}
                              onChange={(e) => setPlanForm({ ...planForm, weekly_advanced_limit: parseInt(e.target.value, 10) || 0 })}
                              className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <label className="text-xs font-semibold text-muted-foreground">{t('aiPlanSessionWindowHours')}</label>
                            <input
                              required
                              type="number"
                              min={1}
                              max={24}
                              value={planForm.session_window_hours}
                              onChange={(e) => setPlanForm({ ...planForm, session_window_hours: parseInt(e.target.value, 10) || 5 })}
                              className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
                            />
                          </div>
                          <div className="space-y-2">
                            <label className="text-xs font-semibold text-muted-foreground">{t('aiPlanIncludedCredits')}</label>
                            <input
                              type="number"
                              min={0}
                              value={planForm.included_credits}
                              onChange={(e) => setPlanForm({ ...planForm, included_credits: parseInt(e.target.value, 10) || 0 })}
                              className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <label className="text-xs font-semibold text-muted-foreground">{t('aiPlanDescriptionPt')}</label>
                            <textarea
                              value={planForm.description_pt}
                              onChange={(e) => setPlanForm({ ...planForm, description_pt: e.target.value })}
                              className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40 min-h-[70px] resize-none"
                            />
                          </div>
                          <div className="space-y-2">
                            <label className="text-xs font-semibold text-muted-foreground">{t('aiPlanDescriptionEn')}</label>
                            <textarea
                              value={planForm.description_en}
                              onChange={(e) => setPlanForm({ ...planForm, description_en: e.target.value })}
                              className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40 min-h-[70px] resize-none"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <label className="text-xs font-semibold text-muted-foreground">{t('aiPlanPerksPt')}</label>
                            <textarea
                              value={planForm.perks_pt}
                              onChange={(e) => setPlanForm({ ...planForm, perks_pt: e.target.value })}
                              className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40 min-h-[70px] resize-none"
                              placeholder={t('aiPlanPerksPlaceholder')}
                            />
                          </div>
                          <div className="space-y-2">
                            <label className="text-xs font-semibold text-muted-foreground">{t('aiPlanPerksEn')}</label>
                            <textarea
                              value={planForm.perks_en}
                              onChange={(e) => setPlanForm({ ...planForm, perks_en: e.target.value })}
                              className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40 min-h-[70px] resize-none"
                              placeholder={t('aiPlanPerksPlaceholder')}
                            />
                          </div>
                        </div>

                        <div className="space-y-2">
                          <label className="text-xs font-semibold text-muted-foreground">{t('orderLabel')}</label>
                          <input
                            type="number"
                            value={planForm.sort_order}
                            onChange={(e) => setPlanForm({ ...planForm, sort_order: parseInt(e.target.value, 10) || 0 })}
                            className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
                          />
                        </div>

                        <label className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                          <input
                            type="checkbox"
                            checked={planForm.is_active}
                            onChange={(e) => setPlanForm({ ...planForm, is_active: e.target.checked })}
                          />
                          {t('adminActive')}
                        </label>
                        <label className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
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
                          className="w-full py-3 bg-cta text-cta-foreground font-semibold rounded-sm transition-all disabled:opacity-50 flex items-center justify-center gap-2 text-xs"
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
                    <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="ui-liquid-dialog relative w-full max-w-md overflow-hidden">
                      <div className="p-6 border-b border-border flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-foreground">
                          {t('aiActivateFor')} {activatingRequest.user?.full_name || activatingRequest.user?.email}
                        </h3>
                        <button onClick={() => setActivatingRequest(null)} className="p-2 hover:bg-foreground/10 rounded-full transition-colors text-muted-foreground">
                          <X size={20} />
                        </button>
                      </div>
                      <form onSubmit={handleActivateSubscriptionRequest} className="p-6 space-y-4">
                        <p className="text-xs font-semibold text-muted-foreground">
                          {t('aiPlanName')}: <span className="text-foreground">{activatingRequest.plan?.name}</span>
                        </p>
                        <div className="space-y-2">
                          <label className="text-xs font-semibold text-muted-foreground">{t('aiRequestedCycles')}</label>
                          <input
                            required
                            type="number"
                            min={1}
                            max={24}
                            value={activateCycles}
                            onChange={(e) => setActivateCycles(e.target.value)}
                            className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
                          />
                          <p className="text-xs text-muted-foreground">{t('aiCyclesHint')}</p>
                        </div>
                        <div className="space-y-2">
                          <label className="text-xs font-semibold text-muted-foreground">{t('aiActivationNote')}</label>
                          <textarea
                            value={activateNote}
                            onChange={(e) => setActivateNote(e.target.value)}
                            className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40 min-h-[70px] resize-none"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={actionLoading}
                          className="w-full py-3 bg-cta text-cta-foreground font-semibold rounded-sm transition-all disabled:opacity-50 flex items-center justify-center gap-2 text-xs"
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

          {activeTab === 'financial' && <AdminFinancialDashboard />}

          {activeTab === 'postapprovals' && (
            <div className="space-y-6">
              {/* Horizontal tab bar: one approval queue at a time, pending count
                  badged on each tab so the admin knows where to look first. */}
              <div className="flex items-center gap-1 overflow-x-auto scrollbar-hide border-b border-border">
                {([
                  { id: 'posts', label: t('tabPostApprovals') || 'Publicações', icon: FileText },
                  { id: 'business', label: t('tabBusinessApprovals') || 'Negócios', icon: Building2 },
                  { id: 'services', label: t('tabServiceApprovals') || 'Serviços', icon: Briefcase },
                  { id: 'menus', label: t('tabMenuApprovals') || 'Menus de serviços', icon: BookOpen },
                  { id: 'accommodations', label: t('tabAccommodationApprovals') || 'Alojamentos', icon: Home },
                ] as const).map((sec) => {
                  const count = approvalPendingCounts[sec.id] || 0;
                  const isActive = approvalSection === sec.id;
                  return (
                    <button
                      key={sec.id}
                      onClick={() => setApprovalSection(sec.id)}
                      className={cn(
                        "shrink-0 flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 -mb-px transition-colors whitespace-nowrap",
                        isActive ? "border-accent text-accent" : "border-transparent text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <sec.icon size={14} />
                      {sec.label}
                      {count > 0 && (
                        <span className={cn(
                          "px-1.5 py-0.5 rounded-sm text-xs font-bold leading-none",
                          isActive ? "bg-accent text-accent-foreground" : "bg-surface-2 text-muted-foreground"
                        )}>
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {approvalSection === 'posts' && (
                <AdminPostApprovals canModerate={access === 'admin'} onPendingCountChange={(c) => setApprovalPendingCounts((p) => ({ ...p, posts: c }))} />
              )}
              {approvalSection === 'business' && (
                <AdminBusinessApprovals onPendingCountChange={(c) => setApprovalPendingCounts((p) => ({ ...p, business: c }))} />
              )}
              {approvalSection === 'services' && (
                <AdminServiceApprovals onPendingCountChange={(c) => setApprovalPendingCounts((p) => ({ ...p, services: c }))} />
              )}
              {approvalSection === 'menus' && (
                <AdminMenuApprovals onPendingCountChange={(c) => setApprovalPendingCounts((p) => ({ ...p, menus: c }))} />
              )}
              {approvalSection === 'accommodations' && (
                <AdminAccommodationApprovals onPendingCountChange={(c) => setApprovalPendingCounts((p) => ({ ...p, accommodations: c }))} />
              )}
            </div>
          )}

          {activeTab === 'reports' && (
            <div className="bg-background border border-border rounded-sm overflow-hidden">
              <div className="p-8 border-b border-border flex items-center justify-between bg-gradient-to-r from-accent/5 to-transparent">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">{t('reportsManagement')}</h3>
                  <p className="text-xs font-semibold text-muted-foreground mt-1 opacity-70">{t('reportsManagementDesc')}</p>
                </div>
                <div className="w-10 h-10 rounded-sm bg-accent/10 flex items-center justify-center text-accent border border-accent/20">
                  <AlertTriangle size={20} />
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-surface/60 text-xs font-semibold text-muted-foreground border-b border-border">
                      <th className="px-8 py-6">{t('reported')}</th>
                      <th className="px-8 py-6">{t('messageReason')}</th>
                      <th className="px-8 py-6">{t('reporter')}</th>
                      <th className="px-8 py-6">{t('status')}</th>
                      <th className="px-8 py-6 text-right">{t('actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40 bg-surface/10">
                    {reports.length === 0 ? (
                      <tr><td colSpan={5} className="px-8 py-12 text-center text-muted-foreground text-xs">{t('noReportsFound')}</td></tr>
                    ) : (
                      reports.map((report) => (
                        <tr key={report.id} className="hover:bg-white/[0.01] transition-colors group">
                          <td className="px-8 py-6">
                            <div className="font-bold text-xs text-foreground group-hover:text-accent transition-colors">{report.reported_user?.full_name}</div>
                            <div className="text-xs text-muted-foreground font-semibold">{report.reported_user?.email}</div>
                            <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                              {(() => {
                                const count = reportCountsByUser.get(report.reported_user_id) || 0;
                                const isMostReported = maxReportCount > 1 && count === maxReportCount;
                                return (
                                  <span className={cn(
                                    "text-xs font-semibold px-2 py-0.5 rounded-sm border inline-block",
                                    isMostReported
                                      ? "bg-danger/10 text-danger border-danger/30"
                                      : "bg-surface-2 text-muted-foreground border-border"
                                  )}>
                                    {count} {t('reportsCountLabel') || 'denúncias'}{isMostReported ? ` · ${t('mostReportedLabel') || 'Mais denunciado'}` : ''}
                                  </span>
                                );
                              })()}
                              {report.reported_user?.status === 'banned' && (
                                <span className="text-xs bg-accent/20 text-accent px-2 py-0.5 rounded-sm border border-accent/30 font-semibold inline-block">
                                  {t('banned')}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-8 py-6 max-w-xs">
                            <span className="text-xs font-semibold px-1.5 py-0.5 rounded-sm bg-accent/10 text-accent border border-accent/20 inline-block mb-1.5">
                              {report.pin_id
                                ? (t('pinReportLabel') || 'Pin')
                                : report.post_id
                                ? (t('postReportLabel') || 'Publicação')
                                : (t('messageReportLabel') || 'Mensagem')}
                            </span>
                            {report.reason && (
                              <div className="text-xs font-semibold text-foreground mb-1">
                                {reportReasonLabel(report.reason, t)}
                              </div>
                            )}
                            <div className="text-xs line-clamp-2 text-slate-400 font-medium">
                              {report.pin
                                ? report.pin.title
                                : report.post
                                ? (report.post.title || report.post.content || '—')
                                : (report.message?.type === 'text' ? report.message.text : `[${t('mediaLabel')}: ${report.message?.type}]`)}
                            </div>
                            <div className="text-xs font-semibold text-muted-foreground mt-2 opacity-50">
                              {new Date(report.created_at).toLocaleString()}
                            </div>
                          </td>
                          <td className="px-8 py-6">
                            <div className="text-xs text-foreground font-bold">{report.reporter?.full_name}</div>
                            <div className="text-xs text-muted-foreground font-semibold">{report.reporter?.email}</div>
                          </td>
                          <td className="px-8 py-6">
                            <span className={cn(
                              "px-3 py-1 rounded-sm text-xs font-semibold border",
                              report.status === 'pending' ? "bg-accent/10 text-accent border-accent/20" : 
                              report.status === 'resolved' ? "bg-blue-600/10 text-blue-500 border-blue-500/20" : "bg-surface border-border text-muted-foreground"
                            )}>
                              {t(report.status)}
                            </span>
                          </td>
                          <td className="px-8 py-6 text-right">
                            <div className="flex items-center justify-end gap-3">
                              {report.status === 'pending' && (
                                <>
                                  <button 
                                    onClick={() => handleReportAction(report.id, 'resolve')}
                                    className="p-2 bg-surface hover:bg-blue-500/10 text-blue-500 border border-border rounded-sm transition-all active:scale-90"
                                    title={t('markAsResolved')}
                                  >
                                    <CheckCircle2 size={16} />
                                  </button>
                                  <button 
                                    onClick={() => handleReportAction(report.id, 'ban', report.reported_user_id)}
                                    className="p-2 bg-surface hover:bg-accent/10 text-accent border border-border rounded-sm transition-all active:scale-90"
                                    title={t('banUser')}
                                  >
                                    <AlertCircle size={16} />
                                  </button>
                                  <button 
                                    onClick={() => handleReportAction(report.id, 'dismiss')}
                                    className="p-2 bg-surface hover:bg-foreground/5 text-muted-foreground border border-border rounded-sm transition-all active:scale-90"
                                    title={t('ignore')}
                                  >
                                    <XCircle size={16} />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      <AnimatePresence>
        {badReviewsModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setBadReviewsModal(null)}
              className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="ui-liquid-dialog relative w-full max-w-2xl overflow-hidden flex flex-col max-h-[85vh]"
            >
              <div className="p-8 border-b border-border flex items-center justify-between shrink-0">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 bg-surface-2 rounded-2xl flex items-center justify-center border border-border">
                    <ThumbsDown className="text-muted-foreground" size={22} />
                  </div>
                  <div>
                    <h3 className="ui-section-label">{t('badReviewsTitle')}</h3>
                    <p className="text-sm text-muted-foreground font-semibold">{badReviewsModal.businessName}</p>
                  </div>
                </div>
                <button onClick={() => setBadReviewsModal(null)} className="p-3 hover:bg-foreground/5 rounded-full transition-all active:scale-95 text-muted-foreground hover:text-foreground">
                  <XCircle size={24} />
                </button>
              </div>

              <div className="overflow-y-auto custom-scrollbar">
                {loadingBadReviews ? (
                  <div className="p-16 flex items-center justify-center">
                    <Loader2 size={24} className="animate-spin text-accent" />
                  </div>
                ) : badReviewsList.length > 0 ? (
                  <div className="divide-y divide-border/40">
                    {badReviewsList.map((review) => (
                      <div key={review.id} className="p-6 flex items-start gap-4">
                        <button
                          onClick={() => {
                            if (!review.user?.id) return;
                            setBadReviewsModal(null);
                            setDetailUserId(review.user.id);
                            setActiveTab('users');
                          }}
                          className="shrink-0"
                          title={t('viewUserDetails')}
                        >
                          <Avatar
                            src={review.user?.avatar_url}
                            alt={review.user?.full_name || ''}
                            className="w-10 h-10 rounded-sm border border-border hover:border-accent/40 transition-colors"
                          />
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-4">
                            <button
                              onClick={() => {
                                if (!review.user?.id) return;
                                setBadReviewsModal(null);
                                setDetailUserId(review.user.id);
                                setActiveTab('users');
                              }}
                              className="text-xs font-bold text-foreground hover:text-accent transition-colors truncate text-left"
                            >
                              {review.user?.full_name || t('user')}
                            </button>
                            <span className="text-xs font-semibold text-accent shrink-0">
                              {'★'.repeat(Math.max(0, review.rating || 0))}{'☆'.repeat(Math.max(0, 5 - (review.rating || 0)))}
                            </span>
                          </div>
                          <p className="text-xs text-muted-foreground truncate">{review.user?.email}</p>
                          {review.comment && (
                            <p className="text-xs text-foreground leading-relaxed mt-2">{review.comment}</p>
                          )}
                          <p className="text-xs text-muted-foreground mt-2">{new Date(review.created_at).toLocaleString()}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-16 text-center text-xs text-muted-foreground">{t('noBadReviewsForPage')}</div>
                )}
              </div>
            </motion.div>
          </div>
        )}

      </AnimatePresence>

      <AnimatePresence>
        {showCreateCoverAdModal && (
          <CreateCoverAdModal 
            onClose={() => setShowCreateCoverAdModal(false)} 
            onSuccess={() => {
              setShowCreateCoverAdModal(false);
              fetchData();
            }}
          />
        )}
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
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setShowDeactivateModal(false)} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="ui-liquid-dialog relative w-full max-w-md p-8">
              <h3 className="text-2xl font-semibold tracking-tight text-foreground mb-6 leading-tight">{t('deactivate')} {deactivationType}</h3>
              <div className="space-y-8">
                <div className="space-y-3">
                  <label className="text-sm font-semibold text-slate-500 mb-2 block opacity-70">{t('duration')} (Months)</label>
                  <select 
                    value={deactivationMonths} 
                    onChange={(e) => setDeactivationMonths(parseInt(e.target.value))}
                    className="w-full px-5 py-4 bg-border border border-border rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent/50 transition-all appearance-none cursor-pointer"
                  >
                    {[1, 2, 3, 4].map(m => <option key={m} value={m} className="bg-surface-2">{m} {t('month')}{m > 1 ? 's' : ''}</option>)}
                  </select>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-sm font-semibold text-slate-500 block opacity-70">{t('reason')}</label>
                      <button 
                        onClick={() => sendMessage(targetOwnerId || targetId!)}
                        disabled={!adminMessage.trim() || actionLoading}
                        className="text-sm font-semibold text-blue-500 hover:text-blue-400 transition-colors flex items-center gap-2"
                      >
                        <Send size={14} /> {t('sendAsDirectMessage')}
                      </button>
                  </div>
                  <textarea 
                    value={adminMessage} 
                    onChange={(e) => setAdminMessage(e.target.value)}
                    className="w-full px-5 py-4 bg-border border border-border rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent/50 transition-all resize-none h-32 placeholder:text-slate-500 placeholder:italic"
                    placeholder={t('writeReason')}
                  />
                </div>
                <div className="flex gap-4 pt-4">
                  <button onClick={() => setShowDeactivateModal(false)} className="flex-1 py-4 bg-border hover:bg-surface-2 text-foreground rounded-xl font-semibold text-sm transition-all active:scale-95 border border-border">{t('cancel')}</button>
                  <button onClick={confirmDeactivation} disabled={actionLoading} className="flex-1 py-4 bg-cta hover:opacity-90 text-cta-foreground font-semibold text-sm rounded-xl transition-all flex items-center justify-center gap-3 active:scale-95">
                    {actionLoading ? <Loader2 className="animate-spin" size={18} /> : <XCircle size={18} />} {t('deactivate')}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Message Modal (Chat Interface) */}
      <AnimatePresence>
        {selectedUser && activeTab !== 'messages' && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setSelectedUser(null)} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="ui-liquid-dialog relative w-full max-w-2xl flex flex-col h-[80vh] overflow-hidden">
              {/* Header */}
              <div className="p-6 border-b border-border flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 bg-accent rounded-full flex items-center justify-center font-semibold text-black">
                    {selectedUser?.full_name?.charAt(0) || '?'}
                  </div>
                  <div>
                    <h3 className="font-semibold text-foreground">{selectedUser?.full_name || 'User'}</h3>
                    <p className="text-sm text-accent font-semibold">{t('directChat')}</p>
                  </div>
                </div>
                <button onClick={() => setSelectedUser(null)} className="p-2 hover:bg-foreground/5 rounded-full transition-colors text-slate-500 hover:text-foreground">
                  <XCircle size={28} />
                </button>
              </div>

              {/* Chat Area */}
              <div className="flex-1 overflow-y-auto p-6 space-y-6 scrollbar-hide">
                {messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-slate-500 space-y-4">
                    <MessageSquare size={64} className="opacity-10" />
                    <p className="text-sm font-semibold opacity-50">{t('noMessagesYet')}</p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMe = msg.sender_id !== selectedUser.id;
                    return (
                      <div key={msg.id} className={cn("flex", isMe ? "justify-end" : "justify-start")}>
                        <div className={cn(
                          "max-w-[80%] p-4 rounded-2xl space-y-2 relative",
                          isMe ? "bg-accent text-black rounded-tr-none px-5" : "bg-border border border-border rounded-tl-none px-5"
                        )}>
                            <p className={cn("text-xs font-semibold", isMe ? "text-black/70" : "text-accent")}>
                              {isMe ? t('teamLabel') : selectedUser.full_name}
                            </p>
                          {msg.image_url && (
                             <div className="rounded-xl overflow-hidden border border-border mb-2 bg-foreground/5">
                              <img src={msg.image_url} alt={t('sentAlt')} className="max-w-full rounded-xl cursor-pointer hover:scale-105 transition-transform duration-500" onClick={() => openSafeExternalUrl(msg.image_url)} />
                            </div>
                          )}
                          {msg.message && <p className="text-sm leading-relaxed font-medium">{msg.message}</p>}
                          <p className={cn("text-xs font-semibold opacity-50", isMe ? "text-right" : "text-left")}>
                            {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Input Area */}
              <div className="p-6 border-t border-border">
                <div className="flex items-end gap-3">
                  <div className="flex-1 relative">
                    <textarea 
                      value={adminMessage} 
                      onChange={(e) => setAdminMessage(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          sendMessage(selectedUser.id);
                        }
                      }}
                      className="w-full px-5 py-4 bg-border border border-border rounded-2xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all resize-none pr-12 placeholder:text-slate-500 placeholder:italic"
                      rows={1}
                      placeholder={t('writeMessage')}
                    />
                    <label className="absolute right-3 bottom-3 p-2 hover:bg-foreground/10 rounded-xl cursor-pointer transition-all active:scale-95">
                      <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} disabled={uploadingImage} />
                      {uploadingImage ? <Loader2 className="animate-spin text-accent" size={20} /> : <ImageIcon size={20} className="text-slate-500" />}
                    </label>
                  </div>
                  <button 
                    onClick={() => sendMessage(selectedUser.id)} 
                    disabled={actionLoading || (!adminMessage.trim() && !uploadingImage)} 
                    className="p-4 bg-accent hover:bg-accent-hover text-black rounded-2xl transition-all flex items-center justify-center disabled:opacity-50 active:scale-90"
                  >
                    {actionLoading ? <Loader2 className="animate-spin" size={24} /> : <Send size={24} />}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Detail Modal (for verifications) */}
      <AnimatePresence>
      </AnimatePresence>
      {/* The advertisement form lives in one shared component (see AdComposerModal):
          this dashboard and a business page's professional panel render the SAME form, so
          what an ad contains cannot drift between the two places that create one. */}
      <AnimatePresence>
        {showCreatePublicityModal && (
          <AdComposerModal
            mode="admin"
            onClose={() => setShowCreatePublicityModal(false)}
            onCreated={fetchData}
          />
        )}
      </AnimatePresence>
      </main>
      </div>
      {cropper}
    </div>
  );
}
