import React, { useState, useEffect, useMemo } from 'react';
import { Shield, Users, UserCheck, FileText, MessageSquare, BarChart3, CheckCircle2, XCircle, Eye, Search, Filter, AlertCircle, MapPin, Image as ImageIcon, Plus, Globe, User, Loader2, Send, X, Trash2, Building2, Home, DollarSign, Bed, Bath, Clock, Quote, AlertTriangle, ShieldCheck, Ban, ExternalLink, Zap, Edit, BookOpen, LogOut, Sparkles, TrendingUp, ThumbsDown, ThumbsUp } from 'lucide-react';
import { AdminDashboardSkeleton } from '../components/ui/Skeleton';
import { Avatar } from '../components/Avatar';
import { AdminUserDetail } from '../components/AdminUserDetail';
import { AdminBusinessDetail } from '../components/AdminBusinessDetail';
import { motion, AnimatePresence } from 'motion/react';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { Stories } from '../components/Stories';
import { supabase } from '../lib/supabase';
import { uploadToR2 } from '../lib/storage';
import { Link, useSearchParams } from 'react-router-dom';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, 
  LineChart, Line, AreaChart, Area, PieChart, Pie, Cell 
} from 'recharts';

function cn(...inputs: any[]) {
  return inputs.filter(Boolean).join(' ');
}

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
      <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="relative w-full max-w-md bg-surface-2 border border-white/10 rounded-xl p-8">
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
            <button type="button" onClick={onClose} className="flex-1 py-3 bg-white/5 hover:bg-foreground/10 rounded-xl font-bold transition-all">{t('cancel')}</button>
            <button type="submit" disabled={loading} className="flex-1 py-3 bg-blue-600 hover:bg-blue-700 text-black font-bold rounded-xl transition-all flex items-center justify-center gap-2 active:scale-95">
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
      <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="relative w-full max-w-2xl bg-surface border border-border rounded-sm overflow-hidden">
        <div className="p-6 border-b border-border flex items-center justify-between">
          <h3 className="text-base font-semibold text-foreground">{t('postNewScholarship')}</h3>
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
            className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-accent text-accent-foreground border border-accent font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90 disabled:opacity-50"
          >
            {loading ? <Loader2 className="animate-spin" size={16} /> : <Plus size={16} />}
            {t('postScholarshipBtn')}
          </button>
        </form>
      </motion.div>
    </div>
  );
}

export function AdminPage() {
  const { t, translateValue } = useLanguage();
  const { addToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = (searchParams.get('tab') || 'geral') as 'geral' | 'verifications' | 'users' | 'businesses' | 'activations' | 'publicity' | 'publicity_cover_chat' | 'deactivated' | 'messages' | 'accommodations' | 'reports' | 'scholarships' | 'panfiloai' | 'blog' | 'credits' | 'badreviews';
  const setActiveTab = (tab: string) => {
    setSearchParams({ tab });
  };
  const [publicitySubTab, setPublicitySubTab] = useState<'feed' | 'cover' | 'chat'>('feed');
  const [publicityType, setPublicityType] = useState<'image' | 'text'>('image');
  const [publicityPlacement, setPublicityPlacement] = useState<'cover' | 'chat'>('cover');
  const [publicityDuration, setPublicityDuration] = useState<number>(4);
  const [publicityTargetContinent, setPublicityTargetContinent] = useState('');
  const [publicityTargetCountry, setPublicityTargetCountry] = useState('');
  const [publicityTargetGroupId, setPublicityTargetGroupId] = useState('');
  const [publicityTitle, setPublicityTitle] = useState('');
  const [publicityContent, setPublicityContent] = useState('');
  const [publicityCodeRef, setPublicityCodeRef] = useState('');
  const [publicityLink, setPublicityLink] = useState('');
  const [publicityImage, setPublicityImage] = useState<string | null>(null);
  const [continents, setContinents] = useState<any[]>([]);
  const [countries, setCountries] = useState<any[]>([]);
  const [groups, setGroups] = useState<any[]>([]);
  const [publicities, setPublicities] = useState<any[]>([]);
  const [pendingProfiles, setPendingProfiles] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [businesses, setBusinesses] = useState<any[]>([]);
  const [oldUsers, setOldUsers] = useState<any[]>([]);
  const [oldBusinesses, setOldBusinesses] = useState<any[]>([]);
  const [activationRequests, setActivationRequests] = useState<any[]>([]);
  const [chatUsers, setChatUsers] = useState<any[]>([]);
  const [coverAds, setCoverAds] = useState<any[]>([]);
  const [accommodations, setAccommodations] = useState<any[]>([]);
  const [scholarships, setScholarships] = useState<any[]>([]);
  const [reports, setReports] = useState<any[]>([]);
  const [aiInstructions, setAiInstructions] = useState<any[]>([]);
  const [instructionUsage, setInstructionUsage] = useState<any[]>([]);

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
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  }, [instructionUsage]);
  const [selectedInstruction, setSelectedInstruction] = useState<any>(null);
  const [showInstructionModal, setShowInstructionModal] = useState(false);
  const [aiInstructionForm, setAiInstructionForm] = useState({
    title: '',
    category: 'general',
    content: '',
    is_active: true,
    metadata: {}
  });
  const [analyticsData, setAnalyticsData] = useState<any>(null);
  const [selectedAccommodation, setSelectedAccommodation] = useState<any>(null);
  const [showCreatePublicityModal, setShowCreatePublicityModal] = useState(false);

  // --- AI credits management ---
  const [creditWallets, setCreditWallets] = useState<any[]>([]);
  const [creditPackages, setCreditPackages] = useState<any[]>([]);
  const [creditCosts, setCreditCosts] = useState<any[]>([]);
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
  const [packageForm, setPackageForm] = useState({
    name: '',
    credits_amount: 100,
    price_cents: 500,
    currency: 'usd',
    stripe_price_id: '',
    is_active: true,
    sort_order: 0,
  });

  // Blog Management States
  const [blogPosts, setBlogPosts] = useState<any[]>([]);
  const [showCreateBlogModal, setShowCreateBlogModal] = useState(false);
  const [editingBlogPost, setEditingBlogPost] = useState<any>(null);
  const [blogForm, setBlogForm] = useState({
    title: '',
    slug: '',
    summary: '',
    content: '',
    cover_image: '',
    category: 'Geral',
    author_name: 'Equipe IMMIGRATION7',
    read_time: 5,
    is_published: true
  });

  const handleCreatePublicity = async () => {
    try {
      setLoading(true);
      if (publicityType === 'image' && !publicityImage) {
        addToast(t('toastUploadAnImage'), 'error');
        return;
      }
      if (publicityType === 'text' && (!publicityTitle || !publicityContent)) {
        addToast(t('toastTitleAndContentRequired'), 'error');
        return;
      }

      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + publicityDuration);

      const { data, error } = await supabase.from('advertisements').insert({
        type: publicityType,
        placement: publicityPlacement,
        title: publicityTitle,
        content: publicityContent,
        image_url: publicityImage,
        code_ref: publicityCodeRef,
        link_url: publicityLink,
        target_continent: publicityTargetContinent || null,
        target_country: publicityTargetCountry || null,
        target_group_id: (publicityTargetGroupId && publicityTargetGroupId !== "") ? publicityTargetGroupId : null,
        duration_days: publicityDuration,
        expires_at: expiresAt.toISOString(),
        status: 'active'
      });

      if (error) throw error;
      
      addToast(t('toastAdCreated'), 'success');
      setShowCreatePublicityModal(false);
      resetPublicityForm();
      fetchData();
    } catch (error: any) {
      console.error('Error creating ad:', error);
      addToast(error.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const resetPublicityForm = () => {
    setPublicityType('image');
    setPublicityPlacement('cover');
    setPublicityTitle('');
    setPublicityContent('');
    setPublicityCodeRef('');
    setPublicityLink('');
    setPublicityImage(null);
    setPublicityTargetContinent('');
    setPublicityTargetCountry('');
    setPublicityTargetGroupId('');
    setPublicityDuration(4);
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
    try {
      setActionLoading(true);
      const payload = {
        name: packageForm.name.trim(),
        credits_amount: Number(packageForm.credits_amount),
        price_cents: Number(packageForm.price_cents),
        currency: packageForm.currency.trim().toLowerCase() || 'usd',
        stripe_price_id: packageForm.stripe_price_id.trim(),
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

  const [loading, setLoading] = useState(true);
  const [selectedProfile, setSelectedProfile] = useState<any>(null);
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
        .select('id, rating, comment, created_at, user:profiles(id, full_name, email, avatar_url)')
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
  const [actionLoading, setActionLoading] = useState(false);
  const [deactivationMonths, setDeactivationMonths] = useState(1);
  const [showDeactivateModal, setShowDeactivateModal] = useState(false);
  const [showCreateCoverAdModal, setShowCreateCoverAdModal] = useState(false);
  const [showCreateScholarshipModal, setShowCreateScholarshipModal] = useState(false);
  const [deactivationType, setDeactivationType] = useState<'user' | 'business'>('user');
  const [targetId, setTargetId] = useState<string | null>(null);
  const [targetOwnerId, setTargetOwnerId] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user.email === 'edximmigration7@gmail.com') {
        setIsAdmin(true);
      } else if (session) {
        setIsAdmin(false);
      } else {
        setIsAdmin(null); // Still loading or not logged in
      }
    });

    const checkAdmin = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user.email === 'edximmigration7@gmail.com') {
        setIsAdmin(true);
      } else if (session) {
        setIsAdmin(false);
      }
    };
    checkAdmin();

    return () => {
      subscription.unsubscribe();
    };
  }, []);



  useEffect(() => {
    if (isAdmin) {
      fetchData();
    }
  }, [activeTab, isAdmin]);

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
      
      const subscription = supabase
        .channel('admin_chat')
        .on('postgres_changes', { 
          event: 'INSERT', 
          schema: 'public', 
          table: 'admin_user_messages'
        }, (payload) => {
          const newMsg = payload.new;
          // Check if this message belongs to the current conversation
          const isFromSelected = (newMsg.sender_id === selectedUser.id) || (newMsg.receiver_id === selectedUser.id);
          
          if (isFromSelected) {
            setMessages(prev => {
              if (prev.some(m => m.id === newMsg.id)) return prev;
              return [...prev, newMsg];
            });
          }
        })
        .on('postgres_changes', {
          event: 'DELETE',
          schema: 'public',
          table: 'admin_user_messages'
        }, (payload) => {
          setMessages(prev => prev.filter(m => m.id !== payload.old.id));
        })
        .subscribe();

      return () => {
        subscription.unsubscribe();
      };
    }
  }, [selectedUser]);

  if (isAdmin === false) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-6 text-foreground">
        <div className="text-center">
          <Shield size={64} className="text-accent mx-auto mb-6" />
          <h1 className="text-2xl font-bold mb-2">{t('accessDenied')}</h1>
          <p className="text-slate-400">{t('noPermissionViewPage')}</p>
        </div>
      </div>
    );
  }

  if (isAdmin === null) {
    return <AdminDashboardSkeleton />;
  }

  const fetchData = async () => {
    try {
      setLoading(true);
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
        setContinents(conts || []);
        setGroups(commGroups || []);
      } else if (activeTab === 'verifications') {
        const { data, error } = await supabase
          .from('business_profiles')
          .select('*, owner:profiles(id, full_name, email)')
          .eq('status', 'pending');
        if (error) throw error;
        setPendingProfiles(data || []);
      } else if (activeTab === 'users') {
        const { data, error } = await supabase
          .from('profiles')
          .select('*')
          .order('created_at', { ascending: false });
        if (error) throw error;
        setUsers(data || []);
        setUsersVersion((v) => v + 1);
      } else if (activeTab === 'businesses') {
        const { data, error } = await supabase
          .from('business_profiles')
          .select('*, owner:profiles(id, full_name, email)')
          .order('created_at', { ascending: false });
        if (error) throw error;
        setBusinesses(data || []);
        setBusinessesVersion((v) => v + 1);
      } else if (activeTab === 'activations') {
        const { data, error } = await supabase
          .from('activation_requests')
          .select('*, user:profiles(id, full_name, email), business:business_profiles!activation_requests_business_id_fkey(business_name)')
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
          .from('profiles')
          .select('*')
          .or(`status.eq.deactivated,and(status.eq.active,created_at.lt.${dateStr})`);
        
        if (userError) throw userError;
        setOldUsers(userData || []);

        // Fetch businesses: either deactivated OR active for > 4 months
        const { data: bizData, error: bizError } = await supabase
          .from('business_profiles')
          .select('*, owner:profiles(id, full_name, email)')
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
            .from('profiles')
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
      } else if (activeTab === 'reports') {
        const { data, error } = await supabase
          .from('reports')
          .select(`
            *,
            message:messages(text, media_url, type),
            reporter:profiles!reports_reporter_id_fkey(full_name, email),
            reported_user:profiles!reports_reported_user_id_fkey(full_name, email, status)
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
        ] = await Promise.all([
          supabase
            .from('ai_credit_wallets')
            .select('*, profile:profiles(id, full_name, email, avatar_url)')
            .order('balance', { ascending: false }),
          supabase.from('ai_credit_packages').select('*').order('sort_order', { ascending: true }),
          supabase.from('ai_credit_costs').select('*').order('feature_key', { ascending: true }),
          supabase.from('ai_credit_purchases').select('amount_cents, credits_amount').eq('status', 'completed'),
          supabase.from('ai_credit_transactions').select('amount').eq('type', 'usage'),
        ]);

        setCreditWallets(wallets || []);
        setCreditPackages(pkgs || []);
        setCreditCosts(costRows || []);
        setCreditStats({
          revenueCents: (completedPurchases || []).reduce((sum: number, p: any) => sum + (p.amount_cents || 0), 0),
          creditsSold: (completedPurchases || []).reduce((sum: number, p: any) => sum + (p.credits_amount || 0), 0),
          creditsUsed: (usageTx || []).reduce((sum: number, tx: any) => sum + Math.abs(tx.amount || 0), 0),
        });
      }
    } catch (err) {
      console.error('Error fetching data:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleContinentChangeForPublicity = async (continentName: string) => {
    setPublicityTargetContinent(continentName);
    setPublicityTargetCountry('');
    if (!continentName) {
      setCountries([]);
      return;
    }
    const continent = continents.find(c => c.name === continentName);
    if (continent) {
      const { data } = await supabase.from('countries').select('*').eq('continent_id', continent.id).order('name');
      setCountries(data || []);
    }
  };

  const handlePublicityImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setLoading(true);
      const { url: publicUrl } = await uploadToR2('publicity', file);
      setPublicityImage(publicUrl);
      addToast(t('toastImageUploaded'), 'success');
    } catch (error: any) {
      addToast(t('errLoadImagePrefix') + error.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleAction = async (id: string, status: 'active' | 'rejected') => {
    try {
      setActionLoading(true);
      const { error } = await supabase
        .from('business_profiles')
        .update({ 
          status, 
          admin_message: adminMessage,
          is_verified: status === 'active'
        })
        .eq('id', id);

      if (error) throw error;
      
      setPendingProfiles(prev => prev.filter(p => p.id !== id));
      setSelectedProfile(null);
      setAdminMessage('');
      addToast(`Profile ${status} successfully!`, 'success');
    } catch (err) {
      console.error('Error updating profile status:', err);
      addToast('Error updating profile status.', 'error');
    } finally {
      setActionLoading(false);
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
    
    try {
      setActionLoading(true);
      if (action === 'delete') {
        const { error } = await supabase.from('profiles').delete().eq('id', userId);
        if (error) throw error;
      } else if (action === 'ban') {
        const { error } = await supabase.from('profiles').update({ status: 'banned' }).eq('id', userId);
        if (error) throw error;
      } else if (action === 'activate') {
        const { error } = await supabase.from('profiles').update({ status: 'active', deactivated_until: null }).eq('id', userId);
        if (error) throw error;
      } else if (action === 'deactivate') {
        setDeactivationType('user');
        setTargetId(userId);
        setTargetOwnerId(userId);
        setShowDeactivateModal(true);
        setActionLoading(false);
        return;
      }
      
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

  const handleAccommodationAction = async (id: string, action: 'active' | 'rejected') => {
    try {
      setActionLoading(true);
      const { error } = await supabase
        .from('accommodations')
        .update({ status: action })
        .eq('id', id);

      if (error) throw error;

      setAccommodations(prev => prev.filter(acc => acc.id !== id));
      addToast(`Alojamento ${action === 'active' ? 'aprovado' : 'rejeitado'} com sucesso!`, 'success');
    } catch (err) {
      console.error('Error handling accommodation action:', err);
      addToast(t('toastErrAccommodationAction'), 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const confirmDeactivation = async () => {
    if (!targetId) return;
    try {
      setActionLoading(true);
      const until = new Date();
      until.setMonth(until.getMonth() + deactivationMonths);
      
      if (deactivationType === 'user') {
        const { error } = await supabase.from('profiles').update({ 
          status: 'deactivated', 
          deactivated_until: until.toISOString(),
          deactivation_reason: adminMessage
        }).eq('id', targetId);
        if (error) throw error;
      } else {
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
    if (!file || !selectedUser) return;

    try {
      setUploadingImage(true);
      const { url: publicUrl } = await uploadToR2('chat_images', file);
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

      const { error } = await supabase.from('admin_user_messages').insert({
        sender_id: user.id,
        receiver_id: receiverId,
        message: adminMessage,
        image_url: imageUrl,
        reply_to_id: replyingTo?.id
      });

      if (error) throw error;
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
        {/* Header */}
        <div className="p-6 border-b border-border flex items-center justify-between relative overflow-hidden bg-surface">
          <div className="absolute top-0 right-0 w-1/3 h-full bg-gradient-to-l from-accent/5 to-transparent pointer-events-none" />
          <div className="flex items-center gap-3 relative z-10">
            <div className="w-10 h-10 bg-accent/10 border border-accent/20 rounded-sm flex items-center justify-center text-accent">
              <Shield size={20} className="fill-current/10" />
            </div>
            <div>
              <h1 className="text-xs font-semibold text-foreground">{t('adminDashboard') || 'Painel Admin'}</h1>
              <p className="text-xs text-accent font-semibold tracking-[0.2em]">{t('platformManagement') || 'Controle'}</p>
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="flex-1 p-4 space-y-2 overflow-y-auto no-scrollbar bg-surface">
          {[
            { id: 'geral', label: t('tabAnalyticsGeral') || 'Geral', icon: BarChart3 },
            { id: 'verifications', label: t('tabVerifications') || 'Verificações', icon: ShieldCheck },
            { id: 'users', label: t('tabUsers') || t('usersPlural'), icon: Users },
            { id: 'businesses', label: t('tabBusinesses') || t('catBusiness'), icon: Building2 },
            { id: 'activations', label: t('tabActivations') || 'Ativações', icon: Globe },
            { id: 'deactivated', label: t('tabDeactivated') || 'Desativados', icon: Ban },
            { id: 'publicity', label: t('tabPublicity') || 'Histórias', icon: FileText },
            { id: 'publicity_cover_chat', label: t('tabPublicityCoverChat') || 'Capa & Chat', icon: ImageIcon },
            { id: 'scholarships', label: t('tabScholarships') || 'Bolsas', icon: BookOpen },
            { id: 'blog', label: t('tabBlog'), icon: Edit },
            { id: 'messages', label: t('tabMessages') || 'Mensagens', icon: MessageSquare },
            { id: 'accommodations', label: t('tabAccommodations') || 'Alojamentos', icon: Home },
            { id: 'reports', label: t('tabReports') || 'Denúncias', icon: AlertTriangle },
            { id: 'panfiloai', label: t('tabPanfiloAI'), icon: Zap },
            { id: 'badreviews', label: t('tabBadReviews'), icon: ThumbsDown },
            { id: 'credits', label: t('adminCreditsTab'), icon: Sparkles },
          ].map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={cn(
                  "w-full flex items-center gap-3 px-4 py-3 border rounded-sm transition-all text-left group text-xs font-semibold",
                  isActive
                    ? "bg-accent border-accent text-accent-foreground"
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
        <header className="bg-surface border-b border-border p-6 md:p-8 relative overflow-hidden flex flex-col justify-center">
          <div className="absolute top-0 right-0 w-1/3 h-full bg-gradient-to-l from-accent/5 to-transparent pointer-events-none" />
          <div className="relative z-10">
            <h2 className="text-xl md:text-2xl font-semibold text-foreground">
              {activeTab === 'geral' && (t('tabAnalyticsGeral') || 'Geral')}
              {activeTab === 'verifications' && (t('tabVerifications') || 'Verificações')}
              {activeTab === 'users' && (t('tabUsers') || t('usersPlural'))}
              {activeTab === 'businesses' && (t('tabBusinesses') || t('catBusiness'))}
              {activeTab === 'activations' && (t('tabActivations') || 'Ativações')}
              {activeTab === 'deactivated' && (t('tabDeactivated') || 'Desativados')}
              {activeTab === 'publicity' && (t('tabPublicity') || 'Histórias')}
              {activeTab === 'publicity_cover_chat' && (t('tabPublicityCoverChat') || 'Capa & Chat')}
              {activeTab === 'scholarships' && (t('tabScholarships') || 'Bolsas')}
              {activeTab === 'blog' && t('tabBlog')}
              {activeTab === 'messages' && (t('tabMessages') || 'Mensagens')}
              {activeTab === 'accommodations' && (t('tabAccommodations') || 'Alojamentos')}
              {activeTab === 'reports' && (t('tabReports') || 'Denúncias')}
              {activeTab === 'panfiloai' && t('tabPanfiloAI')}
              {activeTab === 'badreviews' && t('tabBadReviews')}
              {activeTab === 'credits' && t('aiCredits')}
            </h2>
            <p className="text-muted-foreground text-sm font-semibold tracking-[0.1em] leading-relaxed opacity-90 mt-2">
              {activeTab === 'geral' && t('adminGeralDesc')}
              {activeTab === 'verifications' && t('adminVerificationsDesc')}
              {activeTab === 'users' && t('adminUsersDesc')}
              {activeTab === 'businesses' && t('adminBusinessesDesc')}
              {activeTab === 'activations' && t('adminActivationsDesc')}
              {activeTab === 'deactivated' && t('adminDeactivatedDesc')}
              {activeTab === 'publicity' && t('adminPublicityDesc')}
              {activeTab === 'publicity_cover_chat' && t('adminPublicityCoverChatDesc')}
              {activeTab === 'scholarships' && t('adminScholarshipsDesc')}
              {activeTab === 'blog' && t('adminBlogDesc')}
              {activeTab === 'messages' && t('adminMessagesDesc')}
              {activeTab === 'accommodations' && t('adminAccommodationsDesc')}
              {activeTab === 'reports' && t('adminReportsDesc')}
              {activeTab === 'panfiloai' && t('adminPanfiloDesc')}
              {activeTab === 'badreviews' && t('adminBadReviewsDesc')}
              {activeTab === 'credits' && t('adminCreditsSubtitle')}
            </p>
          </div>
        </header>

        <main className="flex-1 p-6 md:p-8 overflow-y-auto">
          {loading ? (
            <AdminDashboardSkeleton />
          ) : (
            <>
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

              {/* Main Charts */}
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
                        <XAxis dataKey="name" stroke="#818384" fontSize={9} tickLine={false} axisLine={false} />
                        <YAxis stroke="#818384" fontSize={9} tickLine={false} axisLine={false} />
                        <Tooltip 
                          contentStyle={{ backgroundColor: '#1a1a1b', border: '1px solid #343536', borderRadius: '2px' }}
                          itemStyle={{ fontSize: '11px', fontWeight: 'bold', color: '#white' }}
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
                        <XAxis dataKey="name" stroke="#818384" fontSize={9} tickLine={false} axisLine={false} />
                        <YAxis stroke="#818384" fontSize={9} tickLine={false} axisLine={false} />
                        <Tooltip 
                          contentStyle={{ backgroundColor: '#1a1a1b', border: '1px solid #343536', borderRadius: '2px' }}
                          itemStyle={{ fontSize: '11px', fontWeight: 'bold', color: '#white' }}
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
                        <XAxis dataKey="name" stroke="#818384" fontSize={9} tickLine={false} axisLine={false} />
                        <YAxis stroke="#818384" fontSize={9} tickLine={false} axisLine={false} />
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
                        <XAxis dataKey="name" stroke="#818384" fontSize={9} tickLine={false} axisLine={false} />
                        <YAxis stroke="#818384" fontSize={9} tickLine={false} axisLine={false} />
                        <Tooltip 
                          contentStyle={{ backgroundColor: '#1a1a1b', border: '1px solid #343536', borderRadius: '2px' }}
                        />
                        <Line type="stepAfter" dataKey="count" stroke="#1d9bf0" strokeWidth={2} dot={{ r: 3, fill: '#1d9bf0' }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Deep Insights */}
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
                        <YAxis dataKey="name" type="category" stroke="#818384" fontSize={9} width={80} tickLine={false} axisLine={false} />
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

              {/* Bottom Row */}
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
                        <XAxis dataKey="name" stroke="#64748b" fontSize={10} tickLine={false} axisLine={false} />
                        <YAxis stroke="#64748b" fontSize={10} tickLine={false} axisLine={false} />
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
            </div>
          )}

          {activeTab === 'verifications' && (
            <div className="bg-background border border-border rounded-sm overflow-hidden">
              <div className="p-8 border-b border-border flex flex-col md:flex-row md:items-center justify-between gap-6">
                <h3 className="text-sm font-semibold text-foreground">{t('pendingBusinessVerifications')}</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="bg-surface/60 text-xs font-semibold text-muted-foreground border-b border-border">
                      <th className="px-8 py-4">{t('businessName')}</th>
                      <th className="px-8 py-4">{t('category')}</th>
                      <th className="px-8 py-4">{t('owner')}</th>
                      <th className="px-8 py-4">{t('submitted')}</th>
                      <th className="px-8 py-4 text-right">{t('actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {pendingProfiles.length === 0 ? (
                      <tr><td colSpan={5} className="px-8 py-12 text-center text-muted-foreground bg-surface/30 text-xs">{t('noPendingVerifications')}</td></tr>
                    ) : (
                      pendingProfiles.map((req) => (
                        <tr key={req.id} className="hover:bg-white/[0.01] transition-colors group">
                          <td className="px-8 py-6 font-bold text-foreground group-hover:text-accent transition-colors text-sm">{req.business_name}</td>
                          <td className="px-8 py-6 text-xs text-muted-foreground">
                            <div className="flex flex-wrap gap-1">
                              {req.categories?.map((catKey: string) => (
                                <span key={catKey} className="text-xs font-semibold text-muted-foreground bg-surface-2 border border-border px-2 py-0.5 rounded-sm">
                                  {t(catKey)}
                                </span>
                              )) || translateValue(req.category)}
                            </div>
                          </td>
                          <td className="px-8 py-6 text-xs text-foreground/90">{req.owner?.full_name}</td>
                          <td className="px-8 py-6 text-xs text-muted-foreground font-medium">{new Date(req.created_at).toLocaleDateString()}</td>
                          <td className="px-8 py-6 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button onClick={() => setSelectedProfile(req)} className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm transition-all active:scale-95"><Eye size={16} /></button>
                              <button onClick={() => handleAction(req.id, 'active')} className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm transition-all active:scale-95"><CheckCircle2 size={16} /></button>
                              <button onClick={() => setSelectedProfile(req)} className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm transition-all active:scale-95"><XCircle size={16} /></button>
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

          {activeTab === 'users' && detailUserId && (
            <AdminUserDetail
              key={detailUserId}
              userId={detailUserId}
              refreshKey={usersVersion}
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
              <div className="p-8 border-b border-border">
                <h3 className="text-sm font-semibold text-foreground">{t('userManagement')}</h3>
              </div>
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
                    {users.map((user) => (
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
            <div className="space-y-12">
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
                    <button 
                      onClick={() => deleteConversation(selectedUser.id)}
                      className="p-2.5 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm transition-all active:scale-90"
                      title={t('deleteBookingBtn')}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <div className="flex-1 overflow-y-auto p-6 space-y-6 scrollbar-hide bg-surface/20">
                    {messages.map((msg) => {
                      const isMe = msg.sender_id !== selectedUser.id;
                      const repliedMsg = msg.reply_to_id ? messages.find(m => m.id === msg.reply_to_id) : null;

                      return (
                        <div key={msg.id} className={cn("flex", isMe ? "justify-end" : "justify-start")}>
                          <div className={cn(
                            "max-w-[80%] p-4 rounded-sm space-y-2 group relative",
                            isMe ? "bg-accent text-accent-foreground rounded-tr-none px-5" : "bg-surface border border-border rounded-tl-none px-5"
                          )}>
                            <p className={cn(
                              "text-xs font-semibold",
                              isMe ? "text-foreground/70" : "text-accent"
                            )}>
                              {isMe ? "Equipe IMMIGRATION" : selectedUser.full_name}
                            </p>

                            {repliedMsg && (
                              <div className={cn(
                                "mb-2 p-3 bg-black/25 rounded-sm border-l-4 text-xs",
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
                                <img src={msg.image_url} alt={t('sentAlt')} className="max-w-full rounded-sm cursor-pointer hover:scale-105 transition-transform duration-500" onClick={() => window.open(msg.image_url, '_blank')} />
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
                        className="p-4 bg-accent hover:opacity-95 text-accent-foreground rounded-sm transition-all flex items-center justify-center disabled:opacity-50 active:scale-90"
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
                    onClick={() => { resetPublicityForm(); setShowCreatePublicityModal(true); }}
                    className="px-6 py-3 bg-accent text-accent-foreground font-semibold rounded-sm text-xs hover:opacity-95 transition-all flex items-center gap-2 active:scale-95"
                  >
                    <Plus size={16} /> {t('createNewAd')}
                  </button>
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {publicities.length === 0 ? (
                    <div className="col-span-full py-20 text-center text-muted-foreground bg-surface/30 rounded-sm border border-dashed border-border text-xs">
                      {t('noAdvertisingFound')}
                    </div>
                  ) : (
                    publicities.map((ad) => (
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

          {activeTab === 'accommodations' && (
            <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
              <div className="bg-background border border-border rounded-sm p-8 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-64 h-64 bg-accent/5 blur-3xl rounded-full -mr-32 -mt-32" />
                
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-8 mb-12 relative z-10">
                  <div>
                    <h3 className="text-2xl font-semibold mb-2 text-foreground">{t('pendingAccommodations')}</h3>
                    <p className="text-muted-foreground text-sm font-semibold opacity-80 max-w-xl">{t('reviewEachListingCarefully')}</p>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="px-6 py-3 bg-accent/5 text-accent rounded-sm border border-accent/10 flex flex-col items-center">
                      <span className="text-2xl font-semibold">{accommodations.length}</span>
                      <span className="text-xs font-semibold opacity-70 leading-none">{t('pendingPlural')}</span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {accommodations.length === 0 ? (
                    <div className="col-span-full py-24 text-center bg-surface rounded-sm border border-dashed border-border">
                      <div className="flex flex-col items-center gap-6">
                        <div className="w-16 h-16 rounded-sm bg-background border border-border flex items-center justify-center text-muted-foreground">
                          <Home size={30} className="opacity-40" />
                        </div>
                        <div className="space-y-2">
                          <p className="text-lg font-semibold text-foreground">{t('allUpToDate')}</p>
                          <p className="text-muted-foreground text-xs font-semibold opacity-70">{t('noAccommodationsAwaitingApproval')}</p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    accommodations.map((acc) => (
                      <div key={acc.id} className="bg-surface border border-border rounded-sm overflow-hidden group hover:border-accent/30 transition-all duration-300 flex flex-col h-full">
                        <div className="h-64 bg-background relative overflow-hidden">
                          <img src={acc.image_url || undefined} alt={acc.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" referrerPolicy="no-referrer" />
                          <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/20 to-transparent" />
                          
                          <div className="absolute top-4 left-4 flex gap-2">
                            <div className="px-3 py-1.5 bg-accent text-accent-foreground text-xs font-semibold rounded-sm border border-accent/20">
                              {t(acc.property_type)}
                            </div>
                          </div>

                          <div className="absolute top-4 right-4">
                            <div className="px-3 py-1.5 bg-accent/20 text-accent border border-accent/30 text-xs font-semibold rounded-sm">
                              {t('pending')}
                            </div>
                          </div>

                          <div className="absolute bottom-6 left-6 right-6 space-y-1">
                            <h4 className="font-semibold text-lg text-foreground truncate group-hover:text-accent transition-colors">{acc.title}</h4>
                            <div className="flex items-center gap-2 text-muted-foreground text-xs font-semibold">
                              <MapPin size={12} className="text-accent" />
                              <span className="truncate">{acc.location_city}, {acc.location_country}</span>
                            </div>
                          </div>
                        </div>

                        <div className="p-6 space-y-6 flex-1 flex flex-col">
                          <div className="relative">
                            <Quote size={20} className="absolute -top-3 -left-3 text-accent/15" />
                            <p className="text-xs text-muted-foreground line-clamp-3 leading-relaxed relative z-10 pl-2">
                              {acc.description}
                            </p>
                          </div>
                          
                          <div className="grid grid-cols-2 gap-4">
                            <div className="p-4 bg-background rounded-sm border border-border group-hover:border-accent/10 transition-all">
                              <p className="text-xs text-muted-foreground font-semibold mb-1 opacity-70">{t('price')}</p>
                              <p className="text-lg font-semibold text-accent leading-none">
                                {new Intl.NumberFormat('pt-PT', { style: 'currency', currency: acc.currency || 'EUR' }).format(acc.price)}
                              </p>
                            </div>
                            <div className="p-4 bg-background rounded-sm border border-border group-hover:border-accent/10 transition-all">
                              <p className="text-xs text-muted-foreground font-semibold mb-1 opacity-70">{t('roomsBeds')}</p>
                              <p className="text-lg font-semibold text-foreground leading-none">
                                {acc.bedrooms || 0} / {acc.beds || 0}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-4 p-4 bg-accent/5 rounded-sm border border-accent/10 group-hover:bg-accent/10 transition-all">
                            <div className="w-10 h-10 rounded-sm bg-accent/20 flex items-center justify-center text-accent shrink-0 border border-accent/10">
                              <User size={20} />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs text-muted-foreground font-semibold opacity-70 mb-0.5">{t('owner')}</p>
                              <p className="text-xs font-bold truncate text-foreground leading-none mb-1">{acc.owner?.full_name || 'Desconhecido'}</p>
                              <p className="text-sm text-accent font-semibold truncate">{acc.owner?.email}</p>
                            </div>
                          </div>

                          <div className="mt-auto pt-6 border-t border-border space-y-4">
                            <div className="flex gap-3">
                              <button 
                                onClick={() => setSelectedAccommodation(acc)}
                                className="flex-1 py-3 bg-background border border-border hover:bg-border/40 text-foreground rounded-sm transition-all flex items-center justify-center gap-2 text-xs font-semibold active:scale-95"
                              >
                                <Eye size={14} /> {t('detailsLabel')}
                              </button>
                              <button 
                                onClick={() => { setSelectedUser(acc.owner); setAdminMessage(''); }}
                                className="flex-1 py-3 bg-accent/10 hover:bg-accent/20 border border-accent/20 text-accent rounded-sm transition-all flex items-center justify-center gap-2 text-xs font-semibold active:scale-95"
                              >
                                <MessageSquare size={14} /> {t('contactLabel2')}
                              </button>
                            </div>
                            <div className="flex gap-3">
                              <button 
                                onClick={() => handleAccommodationAction(acc.id, 'rejected')}
                                disabled={actionLoading}
                                className="flex-1 py-4 bg-accent/10 hover:bg-accent/20 text-accent rounded-sm border border-accent/15 text-xs font-semibold transition-all flex items-center justify-center gap-2 active:scale-95 disabled:opacity-50"
                              >
                                <XCircle size={16} /> {t('reject')}
                              </button>
                              <button 
                                onClick={() => handleAccommodationAction(acc.id, 'active')}
                                disabled={actionLoading}
                                className="flex-[2] py-4 bg-accent hover:opacity-95 text-accent-foreground rounded-sm text-xs font-semibold transition-all flex items-center justify-center gap-2 active:scale-95 disabled:opacity-50"
                              >
                                <CheckCircle2 size={16} /> {t('approve')}
                              </button>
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
                    className="px-6 py-3 bg-accent text-accent-foreground font-semibold rounded-sm text-xs hover:opacity-95 transition-all flex items-center gap-2 active:scale-95"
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
                              <a href={scholarship.link} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline font-semibold">{t('viewDetails')}</a>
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
                        author_name: 'Equipe IMMIGRATION7',
                        read_time: 5,
                        is_published: true
                      });
                      setShowCreateBlogModal(true);
                    }}
                    className="px-6 py-3 bg-accent hover:opacity-95 text-accent-foreground font-semibold rounded-sm text-xs transition-all flex items-center gap-2 active:scale-95 whitespace-nowrap"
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
                                  ? "bg-green-500/10 text-green-500 border-green-500/20" 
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
                                      author_name: post.author_name || 'Equipe IMMIGRATION7',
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
                      className="bg-surface border border-border rounded-sm w-full max-w-4xl max-h-[90vh] overflow-y-auto p-8 relative text-left"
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
                            author_name: blogForm.author_name || 'Equipe IMMIGRATION7',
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
                              <option value="Vistos">{t('catVisas')}</option>
                              <option value="Cidadania">{t('catCitizenship')}</option>
                              <option value="Trabalho">{t('catWork')}</option>
                              <option value="Estudo">{t('catStudy')}</option>
                              <option value="Vida Fora">{t('catLifeAbroad')}</option>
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
                            className="flex items-center justify-center px-6 py-2.5 bg-accent text-accent-foreground border border-accent font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90"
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
                  className="px-6 py-3 bg-accent hover:opacity-95 text-accent-foreground font-semibold text-xs rounded-sm flex items-center gap-2 transition-all active:scale-95"
                >
                  <Plus size={16} /> {t('addInstructionMemory')}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="bg-background border border-border rounded-sm p-6">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="p-2 bg-accent/10 rounded-sm text-accent border border-accent/20">
                      <FileText size={18} />
                    </div>
                    <h3 className="font-semibold text-xs text-muted-foreground">{t('generalInstructions')}</h3>
                  </div>
                  <p className="text-2xl font-semibold text-foreground">{aiInstructions.filter(i => i.category === 'general').length}</p>
                </div>
                <div className="bg-background border border-border rounded-sm p-6">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="p-2 bg-accent/10 rounded-sm text-accent border border-accent/20">
                      <ShieldCheck size={18} />
                    </div>
                    <h3 className="font-semibold text-xs text-muted-foreground">{t('visaRules')}</h3>
                  </div>
                  <p className="text-2xl font-semibold text-foreground">{aiInstructions.filter(i => i.category === 'visa_rule').length}</p>
                </div>
                <div className="bg-background border border-border rounded-sm p-6">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="p-2 bg-amber-500/10 rounded-sm text-amber-500 border border-amber-500/20">
                      <Clock size={18} />
                    </div>
                    <h3 className="font-semibold text-xs text-muted-foreground">{t('recentMemories')}</h3>
                  </div>
                  <p className="text-2xl font-semibold text-foreground">{aiInstructions.filter(i => i.category === 'memory').length}</p>
                </div>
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
                          <XAxis type="number" allowDecimals={false} stroke="#818384" fontSize={9} tickLine={false} axisLine={false} />
                          <YAxis type="category" dataKey="name" stroke="#818384" fontSize={9} tickLine={false} axisLine={false} width={140} />
                          <Tooltip contentStyle={{ backgroundColor: '#1a1a1b', border: '1px solid #343536', borderRadius: '2px' }} itemStyle={{ fontSize: '11px', fontWeight: 'bold' }} cursor={{ fill: 'rgba(255,255,255,0.05)' }} />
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
                          <XAxis dataKey="name" stroke="#818384" fontSize={9} tickLine={false} axisLine={false} />
                          <YAxis allowDecimals={false} stroke="#818384" fontSize={9} tickLine={false} axisLine={false} />
                          <Tooltip contentStyle={{ backgroundColor: '#1a1a1b', border: '1px solid #343536', borderRadius: '2px' }} itemStyle={{ fontSize: '11px', fontWeight: 'bold' }} cursor={{ fill: 'rgba(255,255,255,0.05)' }} />
                          <Bar dataKey="count" fill="#1d9bf0" radius={[2, 2, 0, 0]} barSize={20} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-background border border-border rounded-sm overflow-hidden mt-8">
                <table className="w-full text-left border-collapse">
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
                    {aiInstructions.map((inst) => (
                      <tr key={inst.id} className="border-b border-border/40 hover:bg-white/[0.01] transition-colors">
                        <td className="px-6 py-4">
                          <div className="font-bold text-xs text-foreground">{inst.title}</div>
                          <div className="text-sm text-muted-foreground mt-1 line-clamp-1">{inst.content}</div>
                        </td>
                        <td className="px-6 py-4">
                          <span className={cn(
                            "px-2 py-0.5 rounded-sm text-xs font-semibold border",
                            inst.category === 'general' ? "bg-accent/10 text-accent border-accent/20" :
                            inst.category === 'visa_rule' ? "bg-accent/10 text-accent border-accent/20" :
                            inst.category === 'memory' ? "bg-amber-500/10 text-amber-500 border-amber-500/20" :
                            "bg-surface-2 border-border text-muted-foreground"
                          )}>
                            {inst.category}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          {inst.is_active ? (
                            <span className="flex items-center gap-1.5 text-xs text-green-500 font-bold">
                              <CheckCircle2 size={14} /> {t('activeStatus')}
                            </span>
                          ) : (
                            <span className="flex items-center gap-1.5 text-xs text-muted-foreground font-bold">
                              <Clock size={14} /> {t('inactiveStatus')}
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
                    ))}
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
                    <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="relative w-full max-w-2xl bg-background border border-border rounded-sm overflow-hidden">
                      <div className="p-6 border-b border-border flex items-center justify-between">
                        <div>
                          <h3 className="text-sm font-semibold text-foreground">{selectedInstruction ? t('editMemory') : t('newBrainInstruction')}</h3>
                          <p className="text-xs font-semibold text-muted-foreground mt-1">{t('affectsPanfiloImmediately')}</p>
                        </div>
                        <button onClick={() => setShowInstructionModal(false)} className="p-2 hover:bg-foreground/10 rounded-full transition-colors text-muted-foreground">
                          <X size={20} />
                        </button>
                      </div>
                      <form onSubmit={handleSaveAiInstruction} className="p-6 space-y-4">
                        <div className="grid grid-cols-2 gap-4">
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
                              <option value="general">{t('generalInstructionBrain')}</option>
                              <option value="visa_rule">{t('legalVisaRule')}</option>
                              <option value="memory">{t('memoryHistory')}</option>
                              <option value="update">{t('systemUpdate')}</option>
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
                          className="w-full py-4 bg-accent hover:opacity-95 text-accent-foreground font-semibold rounded-sm transition-all disabled:opacity-50 flex items-center justify-center gap-2 active:scale-95 text-xs"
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

          {activeTab === 'credits' && (
            <div className="space-y-8">
              {/* Revenue & usage overview */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="bg-background border border-border rounded-sm p-6">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="p-2 bg-green-500/10 rounded-sm text-green-500 border border-green-500/20">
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

              {/* Cost per action */}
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

              {/* Credit packs */}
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
                    className="px-4 py-2 bg-accent text-accent-foreground text-xs font-semibold rounded-sm flex items-center gap-2 shrink-0"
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
                                ? "bg-green-500/10 text-green-500 border-green-500/20"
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
                                    stripe_price_id: pkg.stripe_price_id,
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

              {/* User balances */}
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

              {/* Adjust-credits modal */}
              <AnimatePresence>
                {creditAdjustTarget && (
                  <div className="fixed inset-0 z-[200] flex items-center justify-center p-6">
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setCreditAdjustTarget(null)} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
                    <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="relative w-full max-w-md bg-background border border-border rounded-sm overflow-hidden">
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
                          className="w-full py-3 bg-accent text-accent-foreground font-semibold rounded-sm transition-all disabled:opacity-50 flex items-center justify-center gap-2 text-xs"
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
                    <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="relative w-full max-w-lg bg-background border border-border rounded-sm overflow-hidden">
                      <div className="p-6 border-b border-border flex items-center justify-between">
                        <div>
                          <h3 className="text-sm font-semibold text-foreground">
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
                            <label className="text-xs font-semibold text-muted-foreground">{t('adminCreditsAmount')}</label>
                            <input
                              required
                              type="number"
                              min={1}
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
                          <label className="text-xs font-semibold text-muted-foreground">{t('adminStripePriceId')}</label>
                          <input
                            required
                            type="text"
                            value={packageForm.stripe_price_id}
                            onChange={(e) => setPackageForm({ ...packageForm, stripe_price_id: e.target.value })}
                            className="w-full px-4 py-3 bg-surface border border-border rounded-sm text-xs text-foreground font-mono focus:outline-none focus:ring-2 focus:ring-accent/40"
                            placeholder="price_1AbCdEf..."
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
                          className="w-full py-3 bg-accent text-accent-foreground font-semibold rounded-sm transition-all disabled:opacity-50 flex items-center justify-center gap-2 text-xs"
                        >
                          {actionLoading ? <Loader2 className="animate-spin" size={16} /> : <Plus size={16} />}
                          {t('create')}
                        </button>
                      </form>
                    </motion.div>
                  </div>
                )}
              </AnimatePresence>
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
                            {report.reported_user?.status === 'banned' && (
                              <span className="text-xs bg-accent/20 text-accent px-2 py-0.5 rounded-sm border border-accent/30 font-semibold mt-2 inline-block">
                                {t('banned')}
                              </span>
                            )}
                          </td>
                          <td className="px-8 py-6 max-w-xs">
                            <div className="text-xs line-clamp-2 text-slate-400 font-medium">
                              {report.message?.type === 'text' ? report.message.text : `[${t('mediaLabel')}: ${report.message?.type}]`}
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
              className="relative w-full max-w-2xl bg-surface-2 border border-white/10 rounded-2xl overflow-hidden flex flex-col max-h-[85vh]"
            >
              <div className="p-8 border-b border-white/10 flex items-center justify-between bg-surface/30 shrink-0">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 bg-red-500/10 rounded-2xl flex items-center justify-center border border-red-500/20">
                    <ThumbsDown className="text-red-500" size={22} />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold tracking-tight text-foreground">{t('badReviewsTitle')}</h3>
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
                            <span className="text-xs font-semibold text-red-500 shrink-0">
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

        {selectedAccommodation && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setSelectedAccommodation(null)} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
            <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="relative w-full max-w-3xl bg-surface-2 border border-white/10 rounded-2xl overflow-hidden flex flex-col max-h-[90vh]">
              <div className="p-8 border-b border-white/10 flex items-center justify-between bg-surface/30">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 bg-blue-600/20 rounded-2xl flex items-center justify-center border border-blue-500/20">
                    <Home className="text-blue-500" size={24} />
                  </div>
                  <div>
                    <h3 className="text-2xl font-semibold tracking-tight text-foreground">{selectedAccommodation.title}</h3>
                    <p className="text-sm text-slate-500 font-semibold">{t(selectedAccommodation.property_type)}</p>
                  </div>
                </div>
                <button onClick={() => setSelectedAccommodation(null)} className="p-3 hover:bg-foreground/5 rounded-full transition-all active:scale-95 text-slate-500 hover:text-foreground">
                  <XCircle size={28} />
                </button>
              </div>

              <div className="p-8 overflow-y-auto space-y-8 custom-scrollbar bg-surface/10">
                {/* Images */}
                <div className="grid grid-cols-2 gap-6">
                  {selectedAccommodation.images?.map((img: string, i: number) => (
                    <div key={i} className="aspect-video bg-border rounded-2xl overflow-hidden border border-white/5 group">
                      <img src={img} alt="" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700" />
                    </div>
                  )) || (
                    <div className="col-span-2 aspect-video bg-border rounded-2xl flex items-center justify-center text-slate-500 text-sm border border-dashed border-white/10">
                      {t('noImagesAvailable')}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div className="space-y-8">
                    <div>
                      <label className="text-sm font-semibold text-slate-500 mb-3 block opacity-70">{t('description')}</label>
                      <p className="text-sm leading-relaxed text-slate-300 font-medium">{selectedAccommodation.description}</p>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="p-4 bg-border/50 rounded-2xl border border-white/5">
                        <label className="text-sm font-semibold text-slate-500 mb-2 block opacity-70">{t('price')}</label>
                        <p className="text-xl font-semibold text-blue-500">
                          {new Intl.NumberFormat('pt-PT', { style: 'currency', currency: selectedAccommodation.currency || 'EUR' }).format(selectedAccommodation.price)}
                        </p>
                      </div>
                      <div className="p-4 bg-border/50 rounded-2xl border border-white/5">
                        <label className="text-sm font-semibold text-slate-500 mb-2 block opacity-70">{t('securityDeposit')}</label>
                        <p className="text-xl font-semibold text-accent">
                          {selectedAccommodation.security_deposit ? new Intl.NumberFormat('pt-PT', { style: 'currency', currency: selectedAccommodation.currency || 'EUR' }).format(selectedAccommodation.security_deposit) : 'N/A'}
                        </p>
                      </div>
                    </div>

                    <div className="flex gap-4">
                      <div className={cn("flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold border", selectedAccommodation.expenses_included ? "bg-blue-600/10 border-blue-500/20 text-blue-500" : "bg-border border-white/10 text-slate-500")}>
                        <CheckCircle2 size={14} /> {t('expensesIncluded')}
                      </div>
                      <div className={cn("flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold border", selectedAccommodation.rental_contract ? "bg-blue-600/10 border-blue-500/20 text-blue-500" : "bg-border border-white/10 text-slate-500")}>
                        <FileText size={14} /> {t('rentalContract')}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-8">
                    <div>
                      <label className="text-sm font-semibold text-slate-500 mb-3 block opacity-70">{t('location')}</label>
                      <div className="flex items-center gap-3 text-sm text-foreground font-bold bg-border/30 p-4 rounded-2xl border border-white/5">
                        <MapPin size={20} className="text-blue-500" />
                        <span>{selectedAccommodation.location_city}, {selectedAccommodation.location_country}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="flex items-center gap-4 p-4 bg-border/30 rounded-2xl border border-white/5">
                        <div className="w-10 h-10 bg-blue-600/10 rounded-xl flex items-center justify-center text-blue-500">
                          <Bed size={20} />
                        </div>
                        <div>
                          <p className="text-sm text-slate-500 font-semibold tracking-tighter opacity-70">{t('rooms')}</p>
                          <p className="font-semibold text-foreground">{selectedAccommodation.rooms}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-4 p-4 bg-border/30 rounded-2xl border border-white/5">
                        <div className="w-10 h-10 bg-blue-600/10 rounded-xl flex items-center justify-center text-blue-500">
                          <Bath size={20} />
                        </div>
                        <div>
                          <p className="text-sm text-slate-500 font-semibold tracking-tighter opacity-70">{t('bathrooms')}</p>
                          <p className="font-semibold text-foreground">{selectedAccommodation.bathrooms}</p>
                        </div>
                      </div>
                    </div>

                    <div className="p-6 bg-blue-600/5 border border-blue-500/20 rounded-2xl space-y-6">
                      <label className="text-sm font-semibold text-blue-500 block">{t('owner')}</label>
                      <div className="flex items-center gap-4">
                        <div className="w-14 h-14 rounded-full bg-border border-2 border-white/10 overflow-hidden">
                          <Avatar src={selectedAccommodation.owner?.avatar_url} className="w-full h-full" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-foreground truncate">{selectedAccommodation.owner?.full_name}</p>
                          <p className="text-sm font-medium text-slate-500 tracking-tight truncate">{selectedAccommodation.owner?.email}</p>
                        </div>
                      </div>
                      <div className="flex gap-3 pt-2">
                        <button 
                          onClick={() => { setSelectedUser(selectedAccommodation.owner); setSelectedAccommodation(null); setAdminMessage(''); }}
                          className="flex-1 py-3 bg-blue-600 hover:bg-blue-700 text-black rounded-xl text-sm font-semibold transition-all flex items-center justify-center gap-2 active:scale-95"
                        >
                          <MessageSquare size={16} /> {t('sendMessage')}
                        </button>
                        <Link 
                          to={`/profile/${selectedAccommodation.owner?.id}`}
                          className="flex-1 py-3 bg-border hover:bg-[#4a4b4c] text-foreground rounded-xl text-sm font-semibold transition-all flex items-center justify-center gap-2 active:scale-95 border border-white/5"
                        >
                          <User size={16} /> {t('viewProfile')}
                        </Link>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-8 bg-surface/40 flex items-center gap-6 border-t border-white/10">
                <button 
                  disabled={actionLoading} 
                  onClick={() => handleAccommodationAction(selectedAccommodation.id, 'rejected')} 
                  className="flex-1 py-5 bg-border hover:bg-accent/10 text-slate-400 hover:text-accent font-semibold rounded-2xl transition-all flex items-center justify-center gap-3 border border-white/10 active:scale-95 text-sm"
                >
                  <XCircle size={20} /> {t('reject')}
                </button>
                <button 
                  disabled={actionLoading} 
                  onClick={() => handleAccommodationAction(selectedAccommodation.id, 'active')} 
                  className="flex-[2] py-5 bg-blue-600 text-black font-semibold rounded-2xl hover:bg-blue-700 transition-all flex items-center justify-center gap-3 active:scale-95 text-sm"
                >
                  <CheckCircle2 size={24} /> {t('approve')}
                </button>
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
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="relative w-full max-w-md bg-surface-2 border border-white/10 rounded-2xl p-8">
              <h3 className="text-2xl font-semibold tracking-tight text-foreground mb-6 leading-tight">{t('deactivate')} {deactivationType}</h3>
              <div className="space-y-8">
                <div className="space-y-3">
                  <label className="text-sm font-semibold text-slate-500 mb-2 block opacity-70">{t('duration')} (Months)</label>
                  <select 
                    value={deactivationMonths} 
                    onChange={(e) => setDeactivationMonths(parseInt(e.target.value))}
                    className="w-full px-5 py-4 bg-border border border-white/10 rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-red-500/50 transition-all appearance-none cursor-pointer"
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
                    className="w-full px-5 py-4 bg-border border border-white/10 rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-red-500/50 transition-all resize-none h-32 placeholder:text-slate-500 placeholder:italic"
                    placeholder={t('writeReason')}
                  />
                </div>
                <div className="flex gap-4 pt-4">
                  <button onClick={() => setShowDeactivateModal(false)} className="flex-1 py-4 bg-border hover:bg-[#4a4b4c] text-foreground rounded-xl font-semibold text-sm transition-all active:scale-95 border border-white/5">{t('cancel')}</button>
                  <button onClick={confirmDeactivation} disabled={actionLoading} className="flex-1 py-4 bg-accent hover:bg-red-700 text-accent-foreground font-semibold text-sm rounded-xl transition-all flex items-center justify-center gap-3 active:scale-95">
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
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="relative w-full max-w-2xl bg-surface-2 border border-white/10 rounded-2xl flex flex-col h-[80vh] overflow-hidden">
              {/* Header */}
              <div className="p-6 border-b border-white/10 flex items-center justify-between bg-surface/30">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 bg-blue-600 rounded-full flex items-center justify-center font-semibold text-black">
                    {selectedUser?.full_name?.charAt(0) || '?'}
                  </div>
                  <div>
                    <h3 className="font-semibold text-foreground">{selectedUser?.full_name || 'User'}</h3>
                    <p className="text-sm text-blue-500 font-semibold">{t('directChat')}</p>
                  </div>
                </div>
                <button onClick={() => setSelectedUser(null)} className="p-2 hover:bg-foreground/5 rounded-full transition-colors text-slate-500 hover:text-foreground">
                  <XCircle size={28} />
                </button>
              </div>

              {/* Chat Area */}
              <div className="flex-1 overflow-y-auto p-6 space-y-6 scrollbar-hide bg-surface/10">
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
                          isMe ? "bg-blue-600 text-black rounded-tr-none px-5" : "bg-border border border-white/5 rounded-tl-none px-5"
                        )}>
                            <p className={cn("text-xs font-semibold", isMe ? "text-foreground/70" : "text-blue-500")}>
                              {isMe ? t('teamLabel') : selectedUser.full_name}
                            </p>
                          {msg.image_url && (
                             <div className="rounded-xl overflow-hidden border border-white/5 mb-2 bg-black/20">
                              <img src={msg.image_url} alt={t('sentAlt')} className="max-w-full rounded-xl cursor-pointer hover:scale-105 transition-transform duration-500" onClick={() => window.open(msg.image_url, '_blank')} />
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
              <div className="p-6 border-t border-white/10 bg-surface/30">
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
                      className="w-full px-5 py-4 bg-border border border-white/10 rounded-2xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all resize-none pr-12 placeholder:text-slate-500 placeholder:italic"
                      rows={1}
                      placeholder={t('writeMessage')}
                    />
                    <label className="absolute right-3 bottom-3 p-2 hover:bg-foreground/10 rounded-xl cursor-pointer transition-all active:scale-95">
                      <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} disabled={uploadingImage} />
                      {uploadingImage ? <Loader2 className="animate-spin text-blue-500" size={20} /> : <ImageIcon size={20} className="text-slate-500" />}
                    </label>
                  </div>
                  <button 
                    onClick={() => sendMessage(selectedUser.id)} 
                    disabled={actionLoading || (!adminMessage.trim() && !uploadingImage)} 
                    className="p-4 bg-blue-600 hover:bg-blue-700 text-black rounded-2xl transition-all flex items-center justify-center disabled:opacity-50 active:scale-90"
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
        {selectedProfile && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setSelectedProfile(null)} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
            <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="relative w-full max-w-2xl bg-surface-2 border border-white/10 rounded-2xl overflow-hidden flex flex-col max-h-[90vh]">
              <div className="p-8 border-b border-white/10 flex items-center justify-between bg-surface/30">
                <h3 className="text-2xl font-semibold tracking-tight text-foreground">{selectedProfile.business_name}</h3>
                <button onClick={() => setSelectedProfile(null)} className="p-3 hover:bg-foreground/5 rounded-full transition-all active:scale-95 text-slate-500 hover:text-foreground">
                  <XCircle size={28} />
                </button>
              </div>
              <div className="p-8 max-h-[60vh] overflow-y-auto space-y-8 custom-scrollbar bg-surface/10 flex-1">
                <div className="grid grid-cols-2 gap-8">
                  <div className="p-4 bg-border/30 rounded-2xl border border-white/5">
                    <label className="text-sm font-semibold text-slate-500 mb-2 block opacity-70">{t('category')}</label>
                    <div className="flex flex-wrap gap-2 mt-1">
                      {selectedProfile.categories?.map((catKey: string) => (
                        <span key={catKey} className="text-xs font-semibold text-blue-500 bg-blue-500/10 px-2 py-0.5 rounded border border-blue-500/20">
                          {t(catKey)}
                        </span>
                      )) || (
                        <p className="font-semibold text-blue-500">{translateValue(selectedProfile.category)}</p>
                      )}
                    </div>
                  </div>
                  <div className="p-4 bg-border/30 rounded-2xl border border-white/5">
                    <label className="text-sm font-semibold text-slate-500 mb-2 block opacity-70">{t('owner')}</label>
                    <p className="font-semibold text-foreground">{selectedProfile.owner?.full_name}</p>
                  </div>
                  <div className="col-span-2 p-4 bg-border/30 rounded-2xl border border-white/5">
                    <label className="text-sm font-semibold text-slate-500 mb-2 block opacity-70">{t('address')}</label>
                    <p className="text-sm text-slate-300 font-medium">{selectedProfile.address}</p>
                  </div>
                  <div className="col-span-2 p-4 bg-border/30 rounded-2xl border border-white/5">
                    <label className="text-sm font-semibold text-slate-500 mb-2 block opacity-70">{t('bio')}</label>
                    <p className="text-sm text-slate-300 font-medium leading-relaxed">{selectedProfile.bio}</p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-6">
                  <div className="space-y-3">
                    <label className="text-sm font-semibold text-slate-500 block opacity-70">{t('logo')}</label>
                    <div className="h-40 bg-border rounded-2xl overflow-hidden border border-white/5 group">
                      <img src={selectedProfile.logo_url || undefined} alt={t('logoAlt')} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700" />
                    </div>
                  </div>
                  <div className="space-y-3">
                    <label className="text-sm font-semibold text-slate-500 block opacity-70">{t('cover')}</label>
                    <div className="h-40 bg-border rounded-2xl overflow-hidden border border-white/5 group">
                      <img src={selectedProfile.cover_url || undefined} alt={t('coverAlt')} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700" />
                    </div>
                  </div>
                </div>
                <div className="space-y-4 pt-8 border-t border-white/10">
                  <div className="flex items-center justify-between">
                    <label className="text-sm font-semibold text-slate-500 block opacity-70">{t('adminMessage')}</label>
                    <button 
                      onClick={() => sendMessage(selectedProfile.owner_id)}
                      disabled={!adminMessage.trim() || actionLoading}
                      className="text-sm font-semibold text-blue-500 hover:text-blue-400 transition-colors flex items-center gap-2"
                    >
                      <Send size={16} /> {t('sendAsDirectMessage')}
                    </button>
                  </div>
                  <textarea value={adminMessage} onChange={(e) => setAdminMessage(e.target.value)} placeholder={t('writeMessage')} className="w-full px-5 py-4 bg-border border border-white/10 rounded-2xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all resize-none h-24 placeholder:text-slate-500 placeholder:italic" />
                </div>
              </div>
              <div className="p-8 bg-surface/30 border-t border-white/5 flex gap-4">
                <button 
                   onClick={() => handleDeactivate('business', selectedProfile.id, selectedProfile.owner_id)}
                   className="flex-1 py-4 bg-border hover:bg-accent/10 text-slate-400 hover:text-accent rounded-2xl font-semibold text-sm transition-all border border-white/10 active:scale-95"
                >
                  <XCircle size={18} className="inline mr-2" /> {t('deactivate')}
                </button>
                <button 
                  onClick={() => handleAction(selectedProfile.id, 'active')}
                  disabled={actionLoading}
                  className="flex-[2] py-4 bg-blue-600 hover:bg-blue-700 text-black rounded-2xl font-semibold text-sm transition-all active:scale-95"
                >
                  <CheckCircle2 size={18} className="inline mr-2" /> {t('approve')}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {showCreatePublicityModal && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-surface border border-border rounded-sm w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="p-6 border-b border-border flex items-center justify-between">
                <div>
                  <h3 className="text-base font-semibold text-foreground">{t('createNewAd')}</h3>
                  <p className="text-sm font-semibold text-muted-foreground mt-1">{t('configureTargetedAdParams')}</p>
                </div>
                <button
                  onClick={() => setShowCreatePublicityModal(false)}
                  className="p-2 hover:bg-surface-2 rounded-sm transition-colors text-muted-foreground"
                >
                  <Plus size={20} className="rotate-45" />
                </button>
              </div>

              <div className="p-6 space-y-6 overflow-y-auto">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-muted-foreground">{t('placement')}</label>
                    <div className="grid grid-cols-1 p-1 bg-surface-2 rounded-sm border border-border">
                      <button
                        onClick={() => setPublicityPlacement('cover')}
                        className="py-2 text-xs font-semibold rounded-sm transition-all bg-accent text-accent-foreground"
                      >
                        {t('profileCover')}
                      </button>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-muted-foreground">{t('contentType')}</label>
                    <div className="grid grid-cols-2 gap-2 p-1 bg-surface-2 rounded-sm border border-border">
                      {['image', 'text'].map((t) => (
                        <button
                          key={t}
                          onClick={() => setPublicityType(t as any)}
                          className={cn(
                            "py-2 text-xs font-semibold rounded-sm transition-all",
                            publicityType === t ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          {t === 'image' ? 'Imagem' : 'Escrita'}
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
                      value={publicityTitle}
                      onChange={(e) => setPublicityTitle(e.target.value)}
                      className="w-full bg-surface border border-border rounded-sm p-3 text-sm font-semibold text-foreground outline-none focus:border-accent/50 transition-colors"
                      placeholder={t('specialTravelOfferPlaceholder')}
                    />
                  </div>

                  {publicityType === 'image' ? (
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-muted-foreground">{t('imageUpload2')}</label>
                      <div className="relative group cursor-pointer">
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handlePublicityImageUpload}
                          className="absolute inset-0 opacity-0 cursor-pointer z-10"
                        />
                        <div className="h-48 border-2 border-dashed border-border rounded-sm flex flex-col items-center justify-center gap-3 transition-all group-hover:border-accent/50 bg-surface text-center">
                          {publicityImage ? (
                            <img src={publicityImage} className="w-full h-full object-cover rounded-sm" />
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
                        value={publicityContent}
                        onChange={(e) => setPublicityContent(e.target.value)}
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
                        value={publicityCodeRef}
                        onChange={(e) => setPublicityCodeRef(e.target.value)}
                        className="w-full bg-surface border border-border rounded-sm p-3 text-xs font-bold text-foreground outline-none focus:border-accent/50 transition-colors"
                        placeholder={t('promoCodePlaceholder')}
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-muted-foreground">{t('externalLink')}</label>
                      <input
                        type="text"
                        value={publicityLink}
                        onChange={(e) => setPublicityLink(e.target.value)}
                        className="w-full bg-surface border border-border rounded-sm p-3 text-xs text-foreground outline-none focus:border-accent/50 transition-colors"
                        placeholder="https://exemplo.com"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                  <h4 className="text-xs font-semibold text-foreground flex items-center gap-2">
                    <Globe size={14} className="text-accent" /> {t('geographicTargeting')}
                  </h4>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-muted-foreground">{t('continentLabel')}</label>
                      <select
                        value={publicityTargetContinent}
                        onChange={(e) => handleContinentChangeForPublicity(e.target.value)}
                        className="w-full bg-surface border border-border rounded-sm p-3 text-xs font-bold text-foreground outline-none focus:border-accent/50 transition-colors appearance-none"
                      >
                        <option value="">{t('allContinentsOption')}</option>
                        {continents.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                      </select>
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-muted-foreground">{t('countryFieldLabel')}</label>
                      <select
                        value={publicityTargetCountry}
                        disabled={!publicityTargetContinent}
                        onChange={(e) => setPublicityTargetCountry(e.target.value)}
                        className="w-full bg-surface border border-border rounded-sm p-3 text-xs font-bold text-foreground outline-none focus:border-accent/50 transition-colors appearance-none disabled:opacity-50"
                      >
                        <option value="">{t('allCountriesOption')}</option>
                        {countries.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                      </select>
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                  <h4 className="text-xs font-semibold text-foreground flex items-center gap-2">
                    <Clock size={14} className="text-accent" /> {t('campaignDuration')}
                  </h4>
                  <div className="grid grid-cols-4 gap-3">
                    {[4, 10, 20, 30].map((days) => (
                      <button
                        key={days}
                        onClick={() => setPublicityDuration(days)}
                        className={cn(
                          "py-4 rounded-sm border font-semibold text-sm transition-all",
                          publicityDuration === days ? "bg-accent text-accent-foreground border-accent" : "bg-surface-2 text-muted-foreground border-border hover:border-accent/30"
                        )}
                      >
                        {days} Dias
                      </button>
                    ))}
                  </div>
                </div>

              </div>

              <div className="p-6 bg-surface-2 flex items-center justify-end gap-4 border-t border-border">
                <button
                  onClick={() => setShowCreatePublicityModal(false)}
                  className="px-6 py-2.5 text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors"
                >
                  {t('cancel')}
                </button>
                <button
                  onClick={handleCreatePublicity}
                  className="flex items-center justify-center px-8 py-2.5 bg-accent text-accent-foreground border border-accent font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90"
                >
                  {t('publishAd')}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      </main>
      </div>
    </div>
  );
}
