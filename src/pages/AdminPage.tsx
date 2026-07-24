import React, { useState, useEffect } from 'react';
import { Shield, Users, UserCheck, FileText, MessageSquare, BarChart3, CheckCircle2, XCircle, Eye, Search, Filter, AlertCircle, MapPin, Image as ImageIcon, Plus, Globe, User, Loader2, Send, X, Trash2, Building2, Home, DollarSign, Bed, Bath, Clock, Quote, AlertTriangle, ShieldCheck, Ban, ExternalLink, Zap, Edit, BookOpen, LogOut } from 'lucide-react';
import { AdminDashboardSkeleton } from '../components/ui/Skeleton';
import { Avatar } from '../components/Avatar';
import { motion, AnimatePresence } from 'motion/react';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { Stories } from '../components/Stories';
import { supabase } from '../lib/supabase';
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
      <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="relative w-full max-w-md bg-[#242526] border border-white/10 rounded-xl p-8 shadow-2xl">
        <h3 className="text-2xl font-bold mb-6 text-white">{t('createCoverAd')}</h3>
        <form onSubmit={handleSubmit} className="space-y-6">
          <div>
            <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2 block">{t('adPublicIdLabel')}</label>
            <input 
              required
              type="text"
              value={formData.public_id}
              onChange={(e) => setFormData({ ...formData, public_id: e.target.value })}
              className="w-full px-4 py-3 bg-[#3a3b3c] border border-transparent rounded-xl text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all"
              placeholder={t('publicIdPlaceholder')}
            />
          </div>
          <div>
            <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2 block">{t('imageUrlLabel')}</label>
            <input 
              required
              type="url"
              value={formData.image_url}
              onChange={(e) => setFormData({ ...formData, image_url: e.target.value })}
              className="w-full px-4 py-3 bg-[#3a3b3c] border border-transparent rounded-xl text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all"
              placeholder="https://images.unsplash.com/..."
            />
          </div>
          <div>
            <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2 block">{t('adDurationDaysLabel')}</label>
            <input 
              required
              type="number"
              value={formData.duration_days}
              onChange={(e) => setFormData({ ...formData, duration_days: parseInt(e.target.value) })}
              className="w-full px-4 py-3 bg-[#3a3b3c] border border-transparent rounded-xl text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all"
              min="1"
            />
          </div>
          <div className="flex gap-4 pt-4">
            <button type="button" onClick={onClose} className="flex-1 py-3 bg-white/5 hover:bg-white/10 rounded-xl font-bold transition-all">{t('cancel')}</button>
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
      <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="relative w-full max-w-2xl bg-[#242526] border border-white/10 rounded-2xl overflow-hidden shadow-2xl">
        <div className="p-6 border-b border-white/10 flex items-center justify-between">
          <h3 className="text-xl font-bold text-white">{t('postNewScholarship')}</h3>
          <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-full transition-colors text-slate-400">
            <X size={20} />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">{t('scholarshipTitleLabel')}</label>
              <input 
                required
                type="text" 
                value={formData.title}
                onChange={(e) => setFormData({...formData, title: e.target.value})}
                className="w-full px-4 py-2 bg-[#3a3b3c] border border-transparent rounded-xl text-sm text-white focus:ring-2 focus:ring-blue-500/50 outline-none transition-all"
                placeholder="Ex: Bolsa de Mérito 2024"
              />
            </div>
            <div className="space-y-2">
              <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">{t('offeringEntityLabel')}</label>
              <input 
                required
                type="text" 
                value={formData.provider}
                onChange={(e) => setFormData({...formData, provider: e.target.value})}
                className="w-full px-4 py-2 bg-[#3a3b3c] border border-transparent rounded-xl text-sm text-white focus:ring-2 focus:ring-blue-500/50 outline-none transition-all"
                placeholder="Ex: Fundação Calouste Gulbenkian"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">{t('countryLabel')}</label>
              <input 
                required
                type="text" 
                value={formData.country}
                onChange={(e) => setFormData({...formData, country: e.target.value})}
                className="w-full px-4 py-2 bg-[#3a3b3c] border border-transparent rounded-xl text-sm text-white focus:ring-2 focus:ring-blue-500/50 outline-none transition-all"
                placeholder="Ex: Portugal"
              />
            </div>
            <div className="space-y-2">
              <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">{t('educationLevelLabel')}</label>
              <input 
                required
                type="text" 
                value={formData.education_level}
                onChange={(e) => setFormData({...formData, education_level: e.target.value})}
                className="w-full px-4 py-2 bg-[#3a3b3c] border border-transparent rounded-xl text-sm text-white focus:ring-2 focus:ring-blue-500/50 outline-none transition-all"
                placeholder="Ex: Mestrado"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">{t('deadlineLabel')}</label>
              <input 
                required
                type="date" 
                value={formData.deadline}
                onChange={(e) => setFormData({...formData, deadline: e.target.value})}
                className="w-full px-4 py-2 bg-[#3a3b3c] border border-transparent rounded-xl text-sm text-white focus:ring-2 focus:ring-blue-500/50 outline-none transition-all"
              />
            </div>
            <div className="space-y-2">
              <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">{t('fundingTypeLabel')}</label>
              <select 
                required
                value={formData.funding_type}
                onChange={(e) => setFormData({...formData, funding_type: e.target.value})}
                className="w-full px-4 py-2 bg-[#3a3b3c] border border-transparent rounded-xl text-sm text-white focus:ring-2 focus:ring-blue-500/50 outline-none transition-all font-bold"
              >
                <option value="total">{t('totalFunded')}</option>
                <option value="partial">{t('partiallyFunded')}</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">{t('scholarshipRequirementsLabel')}</label>
            <textarea 
              required
              value={formData.requirements}
              onChange={(e) => setFormData({...formData, requirements: e.target.value})}
              className="w-full px-4 py-2 bg-[#3a3b3c] border border-transparent rounded-xl text-sm text-white focus:ring-2 focus:ring-blue-500/50 outline-none min-h-[100px] resize-none transition-all text-slate-400 italic"
              placeholder={t('jobDescPlaceholder')}
            />
          </div>

          <div className="space-y-2">
            <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">{t('scholarshipLinkLabel')}</label>
            <input 
              required
              type="url" 
              value={formData.link}
              onChange={(e) => setFormData({...formData, link: e.target.value})}
              className="w-full px-4 py-2 bg-[#3a3b3c] border border-transparent rounded-xl text-sm text-white focus:ring-2 focus:ring-blue-500/50 outline-none transition-all"
              placeholder="https://exemplo.com/bolsa"
            />
          </div>

          <button 
            type="submit" 
            disabled={loading}
            className="w-full py-4 bg-blue-600 hover:bg-blue-700 text-black font-black uppercase tracking-widest rounded-xl transition-all disabled:opacity-50 flex items-center justify-center gap-2 active:scale-95 shadow-lg"
          >
            {loading ? <Loader2 className="animate-spin" /> : <Plus size={20} />}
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
  const activeTab = (searchParams.get('tab') || 'geral') as 'geral' | 'verifications' | 'users' | 'businesses' | 'activations' | 'publicity' | 'publicity_cover_chat' | 'deactivated' | 'messages' | 'accommodations' | 'reports' | 'scholarships' | 'panfiloai' | 'blog';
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
        addToast('Por favor, faça upload de uma imagem.', 'error');
        return;
      }
      if (publicityType === 'text' && (!publicityTitle || !publicityContent)) {
        addToast('Título e conteúdo são obrigatórios para anúncios de texto.', 'error');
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
      
      addToast('Anúncio criado com sucesso!', 'success');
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
    if (!confirm('Deseja excluir este anúncio?')) return;
    try {
      const { error } = await supabase.from('advertisements').delete().eq('id', id);
      if (error) throw error;
      addToast('Anúncio excluído.', 'success');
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
        addToast('Instrução atualizada com sucesso!', 'success');
      } else {
        const { error } = await supabase
          .from('journey_ai_instructions')
          .insert([payload]);
        if (error) throw error;
        addToast('Nova instrução adicionada ao cérebro do Panfilo!', 'success');
      }

      setShowInstructionModal(false);
      setAiInstructionForm({ title: '', category: 'general', content: '', is_active: true, metadata: {} });
      setSelectedInstruction(null);
      fetchData();
    } catch (err: any) {
      console.error('Error saving AI instruction:', err);
      addToast('Erro ao salvar instrução: ' + err.message, 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteAiInstruction = async (id: string) => {
    if (!confirm('Tem certeza que deseja apagar esta memória/instrução?')) return;
    try {
      const { error } = await supabase.from('journey_ai_instructions').delete().eq('id', id);
      if (error) throw error;
      addToast('Memória removida.', 'success');
      fetchData();
    } catch (err: any) {
      addToast('Erro ao remover: ' + err.message, 'error');
    }
  };

  const [loading, setLoading] = useState(true);
  const [selectedProfile, setSelectedProfile] = useState<any>(null);
  const [selectedUser, setSelectedUser] = useState<any>(null);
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
      <div className="min-h-screen bg-[#0a0a0b] flex items-center justify-center p-6 text-[#E4E6EB]">
        <div className="text-center">
          <Shield size={64} className="text-[#1d9bf0] mx-auto mb-6" />
          <h1 className="text-2xl font-bold mb-2">Access Denied</h1>
          <p className="text-slate-400">You do not have permission to view this page.</p>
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
          supabase.from('posts').select('created_at, author_id, category, media_url').order('created_at'),
          supabase.from('services').select('created_at, title').order('created_at'),
          supabase.from('bookings').select('created_at').order('created_at'),
          supabase.from('group_members').select('created_at, group_id').order('created_at'),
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
        const tourismIncidence = posts?.filter(p => p.category === 'turismo' || p.category === 'turismo_angola').length || 0;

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
      } else if (activeTab === 'businesses') {
        const { data, error } = await supabase
          .from('business_profiles')
          .select('*, owner:profiles(id, full_name, email)')
          .order('created_at', { ascending: false });
        if (error) throw error;
        setBusinesses(data || []);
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
      const fileExt = file.name.split('.').pop();
      const fileName = `${Math.random().toString(36).substring(2)}.${fileExt}`;
      const filePath = `ads/${fileName}`;

      const { error: uploadError } = await supabase.storage.from('publicity').upload(filePath, file);
      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage.from('publicity').getPublicUrl(filePath);
      setPublicityImage(publicUrl);
      addToast('Imagem carregada com sucesso!', 'success');
    } catch (error: any) {
      addToast('Erro ao carregar imagem: ' + error.message, 'error');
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
      addToast('Erro ao processar denúncia.', 'error');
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
      addToast('Erro ao processar ação no alojamento.', 'error');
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
      const fileExt = file.name.split('.').pop();
      const fileName = `${Math.random()}.${fileExt}`;
      const filePath = `admin/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('chat_images')
        .upload(filePath, file);

      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage
        .from('chat_images')
        .getPublicUrl(filePath);

      await sendMessage(selectedUser.id, publicUrl);
    } catch (err) {
      console.error('Error uploading image:', err);
      addToast('Error uploading image.', 'error');
    } finally {
      setUploadingImage(false);
    }
  };

  const deleteConversation = async (userId: string) => {
    if (!confirm('Deseja apagar toda a conversa com este usuário? Esta ação não pode ser desfeita.')) return;

    try {
      const { error } = await supabase
        .from('admin_user_messages')
        .delete()
        .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`);

      if (error) throw error;

      setMessages([]);
      addToast('Conversa apagada com sucesso.', 'success');
    } catch (err) {
      console.error('Error deleting conversation:', err);
      addToast('Erro ao apagar conversa.', 'error');
    }
  };

  const sendMessage = async (receiverId: string, imageUrl?: string) => {
    if (!receiverId) {
      console.error('Error: receiverId is missing');
      addToast('Erro: Destinatário não identificado.', 'error');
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
    <div className="bg-[#0a0a0b] min-h-screen text-[#E4E6EB] flex flex-col md:flex-row">
      {/* Admin Sidebar */}
      <aside className="w-full md:w-64 bg-[#1a1a1b] border-b md:border-b-0 md:border-r border-[#343536] flex flex-col shrink-0">
        {/* Header */}
        <div className="p-6 border-b border-[#343536] flex items-center justify-between relative overflow-hidden bg-[#1a1a1b]">
          <div className="absolute top-0 right-0 w-1/3 h-full bg-gradient-to-l from-[#1d9bf0]/5 to-transparent pointer-events-none" />
          <div className="flex items-center gap-3 relative z-10">
            <div className="w-10 h-10 bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 rounded-sm flex items-center justify-center text-[#1d9bf0] shadow-lg">
              <Shield size={20} className="fill-current/10" />
            </div>
            <div>
              <h1 className="text-xs font-black tracking-widest text-white uppercase italic">{t('adminDashboard') || 'Painel Admin'}</h1>
              <p className="text-[9px] text-[#1d9bf0] font-black uppercase tracking-[0.2em] italic">{t('platformManagement') || 'Controle'}</p>
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="flex-1 p-4 space-y-2 overflow-y-auto no-scrollbar bg-[#1a1a1b]">
          {[
            { id: 'geral', label: t('tabAnalyticsGeral') || 'Geral', icon: BarChart3 },
            { id: 'verifications', label: t('tabVerifications') || 'Verificações', icon: ShieldCheck },
            { id: 'users', label: t('tabUsers') || 'Usuários', icon: Users },
            { id: 'businesses', label: t('tabBusinesses') || 'Negócios', icon: Building2 },
            { id: 'activations', label: t('tabActivations') || 'Ativações', icon: Globe },
            { id: 'deactivated', label: t('tabDeactivated') || 'Desativados', icon: Ban },
            { id: 'publicity', label: t('tabPublicity') || 'Histórias', icon: FileText },
            { id: 'publicity_cover_chat', label: t('tabPublicityCoverChat') || 'Capa & Chat', icon: ImageIcon },
            { id: 'scholarships', label: t('tabScholarships') || 'Bolsas', icon: BookOpen },
            { id: 'blog', label: 'Blog da Emigração', icon: Edit },
            { id: 'messages', label: t('tabMessages') || 'Mensagens', icon: MessageSquare },
            { id: 'accommodations', label: t('tabAccommodations') || 'Alojamentos', icon: Home },
            { id: 'reports', label: t('tabReports') || 'Denúncias', icon: AlertTriangle },
            { id: 'panfiloai', label: 'Panfilo.ai Intelligence', icon: Zap },
          ].map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={cn(
                  "w-full flex items-center gap-3 px-4 py-3 border rounded-sm transition-all text-left group italic text-[9px] font-black uppercase tracking-widest",
                  isActive
                    ? "bg-[#1d9bf0] border-[#1d9bf0] text-black"
                    : "bg-[#1a1a1b] border-[#343536] text-[#818384] hover:bg-[#1d9bf0]/10 hover:text-[#1d9bf0] hover:border-[#1d9bf0]/20"
                )}
              >
                <tab.icon size={16} className={isActive ? "text-white" : "text-[#818384] group-hover:text-slate-300 transition-colors"} />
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
        <div className="p-4 border-t border-[#343536] bg-[#1a1a1b]">
          <Link
            to="/"
            className="w-full flex items-center justify-center gap-3 px-6 py-4 bg-[#1d9bf0]/10 text-[#1d9bf0] hover:bg-[#1d9bf0]/20 border border-[#1d9bf0]/20 text-[10px] font-black rounded-sm transition-all uppercase tracking-widest italic"
          >
            <LogOut size={16} />
            <span>{t('sairDoAdmin') || 'Sair do Admin'}</span>
          </Link>
        </div>
      </aside>

      {/* Admin Main Content Container */}
      <div className="flex-1 flex flex-col min-w-0 bg-[#1a1a1b]">
        <header className="bg-[#1a1a1b] border-b border-[#343536] p-6 md:p-8 relative overflow-hidden flex flex-col justify-center">
          <div className="absolute top-0 right-0 w-1/3 h-full bg-gradient-to-l from-[#1d9bf0]/5 to-transparent pointer-events-none" />
          <div className="relative z-10">
            <h2 className="text-xl md:text-2xl font-black text-white tracking-widest uppercase italic">
              {activeTab === 'geral' && (t('tabAnalyticsGeral') || 'Geral')}
              {activeTab === 'verifications' && (t('tabVerifications') || 'Verificações')}
              {activeTab === 'users' && (t('tabUsers') || 'Usuários')}
              {activeTab === 'businesses' && (t('tabBusinesses') || 'Negócios')}
              {activeTab === 'activations' && (t('tabActivations') || 'Ativações')}
              {activeTab === 'deactivated' && (t('tabDeactivated') || 'Desativados')}
              {activeTab === 'publicity' && (t('tabPublicity') || 'Histórias')}
              {activeTab === 'publicity_cover_chat' && (t('tabPublicityCoverChat') || 'Capa & Chat')}
              {activeTab === 'scholarships' && (t('tabScholarships') || 'Bolsas')}
              {activeTab === 'blog' && 'Blog da Emigração'}
              {activeTab === 'messages' && (t('tabMessages') || 'Mensagens')}
              {activeTab === 'accommodations' && (t('tabAccommodations') || 'Alojamentos')}
              {activeTab === 'reports' && (t('tabReports') || 'Denúncias')}
              {activeTab === 'panfiloai' && 'Panfilo.ai Intelligence'}
            </h2>
            <p className="text-[#818384] text-[10px] font-black uppercase tracking-[0.1em] italic leading-relaxed opacity-90 mt-2">
              {activeTab === 'geral' && 'Resumo de métricas e performance da plataforma.'}
              {activeTab === 'verifications' && 'Gerencie e aprove solicitações de verificação de conta.'}
              {activeTab === 'users' && 'Visualize, edite e gerencie usuários cadastrados.'}
              {activeTab === 'businesses' && 'Controle perfis comerciais e novos registros.'}
              {activeTab === 'activations' && 'Controle ativações e links globais.'}
              {activeTab === 'deactivated' && 'Visualize contas desativadas ou suspensas.'}
              {activeTab === 'publicity' && 'Histórias de publicidade do feed.'}
              {activeTab === 'publicity_cover_chat' && 'Anúncios de Capa e Chat em destaque.'}
              {activeTab === 'scholarships' && 'Gerencie candidaturas e ofertas de bolsas de estudo.'}
              {activeTab === 'blog' && 'Publicações e rascunhos do Blog da Emigração.'}
              {activeTab === 'messages' && 'Envie avisos globais e suporte técnico.'}
              {activeTab === 'accommodations' && 'Acompanhe e valide listagens de alojamentos.'}
              {activeTab === 'reports' && 'Revise denúncias de conteúdo impróprio.'}
              {activeTab === 'panfiloai' && 'Métricas inteligentes e insights de IA.'}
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
                  { label: 'Usuários', value: analyticsData.totalUsers, icon: User },
                  { label: 'Negócios', value: analyticsData.totalBusinesses, icon: Building2 },
                  { label: 'Posts', value: analyticsData.totalPosts, icon: FileText },
                  { label: 'Serviços', value: analyticsData.totalServices, icon: Globe },
                  { label: 'Reservas', value: analyticsData.totalReservations, icon: CheckCircle2 },
                  { label: 'Publicidade', value: analyticsData.totalPublicity, icon: Zap },
                ].map((stat, i) => (
                  <motion.div 
                    key={stat.label}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.05 }}
                    className="bg-[#131314] p-5 rounded-sm border border-[#343536] shadow-sm hover:border-[#1d9bf0]/30 transition-all duration-300 flex flex-col justify-between"
                  >
                    <div>
                      <div className="w-10 h-10 rounded-sm bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 flex items-center justify-center mb-4 text-[#1d9bf0]">
                        <stat.icon size={18} className="fill-current/10" />
                      </div>
                      <p className="text-[9px] font-black uppercase tracking-widest text-[#818384] mb-1 italic">{stat.label}</p>
                    </div>
                    <p className="text-2xl font-black text-white tracking-widest">{stat.value.toLocaleString()}</p>
                  </motion.div>
                ))}
              </div>

              {/* Main Charts */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                {/* Registrations Chart */}
                <div className="bg-[#131314] p-6 rounded-sm border border-[#343536] shadow-sm h-[400px] flex flex-col hover:border-[#1d9bf0]/20 transition-all duration-300">
                  <div className="flex items-center justify-between mb-6">
                    <h4 className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">Registros de Usuários</h4>
                    <BarChart3 size={16} className="text-[#1d9bf0]" />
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
                <div className="bg-[#131314] p-6 rounded-sm border border-[#343536] shadow-sm h-[400px] flex flex-col hover:border-[#1d9bf0]/20 transition-all duration-300">
                  <div className="flex items-center justify-between mb-6">
                    <h4 className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">Atividade de Posts</h4>
                    <FileText size={16} className="text-[#1d9bf0]" />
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
                <div className="bg-[#131314] p-6 rounded-sm border border-[#343536] shadow-sm h-[400px] flex flex-col hover:border-[#1d9bf0]/20 transition-all duration-300">
                  <div className="flex items-center justify-between mb-6">
                    <h4 className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">Expansão Comercial</h4>
                    <Building2 size={16} className="text-[#1d9bf0]" />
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
                <div className="bg-[#131314] p-6 rounded-sm border border-[#343536] shadow-sm h-[400px] flex flex-col hover:border-[#1d9bf0]/20 transition-all duration-300">
                  <div className="flex items-center justify-between mb-6">
                    <h4 className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">Demanda de Reservas</h4>
                    <Clock size={16} className="text-[#1d9bf0]" />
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
                <div className="bg-[#131314] p-6 rounded-sm border border-[#343536] shadow-sm h-[400px] flex flex-col hover:border-[#1d9bf0]/20 transition-all duration-300">
                  <div className="flex items-center justify-between mb-6">
                    <h4 className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">Engajamento por Comunidade</h4>
                    <Users size={16} className="text-[#1d9bf0]" />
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
                <div className="bg-[#131314] p-6 rounded-sm border border-[#343536] shadow-sm h-[400px] flex flex-col hover:border-[#1d9bf0]/20 transition-all duration-300">
                  <div className="flex items-center justify-between mb-6">
                    <h4 className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">Perfis Mais Ativos</h4>
                    <UserCheck size={16} className="text-[#1d9bf0]" />
                  </div>
                  <div className="flex-1 space-y-4 overflow-y-auto pr-2">
                    {analyticsData.topProfiles.map((profile: any, idx: number) => (
                      <div key={idx} className="flex items-center justify-between p-3 bg-[#1a1a1b]/30 rounded-sm border border-[#343536] hover:border-[#1d9bf0]/30 transition-all">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 rounded-sm flex items-center justify-center font-black text-[#1d9bf0] text-xs">
                            {profile.name?.charAt(0)}
                          </div>
                          <div>
                            <p className="text-xs font-bold text-white truncate max-w-[120px]">{profile.name}</p>
                            <p className="text-[9px] font-black uppercase tracking-widest text-[#818384] italic">Destaque</p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-black text-blue-500">{profile.count}</p>
                          <p className="text-[9px] font-black uppercase tracking-widest text-slate-500">Posts</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Tourism and AI Stats */}
                <div className="bg-[#131314] p-8 rounded-sm border border-[#343536] shadow-sm h-[400px] flex flex-col gap-6">
                  <div className="flex flex-1 flex-col justify-center p-6 bg-blue-600/5 rounded-sm border border-blue-500/10 text-center">
                    <ImageIcon size={32} className="text-blue-500 mx-auto mb-4" />
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1">Incidência Turismo</p>
                    <p className="text-3xl font-black text-white">{analyticsData.tourismIncidence}</p>
                    <p className="text-[9px] font-medium text-slate-500 mt-2 italic">Posts com foco em turismo e fotos</p>
                  </div>
                  <div className="flex flex-1 flex-col justify-center p-6 bg-[#1d9bf0]/5 rounded-sm border border-[#1d9bf0]/10 text-center">
                    <ShieldCheck size={32} className="text-[#1d9bf0] mx-auto mb-4" />
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1">Análises por IA</p>
                    <p className="text-3xl font-black text-white">{analyticsData.aiUsage}</p>
                    <p className="text-[9px] font-medium text-slate-500 mt-2 italic">Casos processados via Gemini Pro</p>
                  </div>
                </div>
              </div>

              {/* Bottom Row */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Messages Activity */}
                <div className="bg-[#131314] p-8 rounded-sm border border-[#343536] shadow-sm lg:col-span-2 h-[350px] flex flex-col">
                  <div className="flex items-center justify-between mb-6">
                    <h4 className="text-sm font-black uppercase tracking-widest text-[#E4E6EB]">Interação (Mensagens)</h4>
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
                <div className="bg-[#131314] p-8 rounded-sm border border-[#343536] shadow-sm h-[350px] flex flex-col">
                  <div className="flex items-center justify-between mb-6">
                    <h4 className="text-sm font-black uppercase tracking-widest text-[#E4E6EB]">Status de Business</h4>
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
            <div className="bg-[#131314] border border-[#343536] rounded-sm overflow-hidden shadow-sm">
              <div className="p-8 border-b border-[#343536] flex flex-col md:flex-row md:items-center justify-between gap-6">
                <h3 className="text-sm font-black text-white tracking-widest uppercase italic">{t('pendingBusinessVerifications')}</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="bg-[#1a1a1b]/60 text-[9px] uppercase tracking-widest font-black text-[#818384] italic border-b border-[#343536]">
                      <th className="px-8 py-4">{t('businessName')}</th>
                      <th className="px-8 py-4">{t('category')}</th>
                      <th className="px-8 py-4">{t('owner')}</th>
                      <th className="px-8 py-4">{t('submitted')}</th>
                      <th className="px-8 py-4 text-right">{t('actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#343536]">
                    {pendingProfiles.length === 0 ? (
                      <tr><td colSpan={5} className="px-8 py-12 text-center text-[#818384] italic bg-[#1a1a1b]/30 text-xs">{t('noPendingVerifications')}</td></tr>
                    ) : (
                      pendingProfiles.map((req) => (
                        <tr key={req.id} className="hover:bg-white/[0.01] transition-colors group">
                          <td className="px-8 py-6 font-bold text-white group-hover:text-[#1d9bf0] transition-colors text-sm">{req.business_name}</td>
                          <td className="px-8 py-6 text-xs text-[#818384]">
                            <div className="flex flex-wrap gap-1">
                              {req.categories?.map((catKey: string) => (
                                <span key={catKey} className="text-[8px] font-black uppercase tracking-wider text-[#818384] bg-[#272729] border border-[#343536] px-2 py-0.5 rounded-sm italic">
                                  {t(catKey)}
                                </span>
                              )) || translateValue(req.category)}
                            </div>
                          </td>
                          <td className="px-8 py-6 text-xs text-white/90">{req.owner?.full_name}</td>
                          <td className="px-8 py-6 text-xs text-[#818384] font-medium">{new Date(req.created_at).toLocaleDateString()}</td>
                          <td className="px-8 py-6 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button onClick={() => setSelectedProfile(req)} className="p-2 hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-transparent hover:border-[#1d9bf0]/20 rounded-sm transition-all active:scale-95"><Eye size={16} /></button>
                              <button onClick={() => handleAction(req.id, 'active')} className="p-2 hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-transparent hover:border-[#1d9bf0]/20 rounded-sm transition-all active:scale-95"><CheckCircle2 size={16} /></button>
                              <button onClick={() => setSelectedProfile(req)} className="p-2 hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-transparent hover:border-[#1d9bf0]/20 rounded-sm transition-all active:scale-95"><XCircle size={16} /></button>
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

          {activeTab === 'users' && (
            <div className="bg-[#131314] border border-[#343536] rounded-sm overflow-hidden shadow-sm">
              <div className="p-8 border-b border-[#343536]">
                <h3 className="text-sm font-black text-white tracking-widest uppercase italic">{t('userManagement')}</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="bg-[#1a1a1b]/60 text-[9px] uppercase tracking-widest font-black text-[#818384] italic border-b border-[#343536]">
                      <th className="px-8 py-4">{t('name')}</th>
                      <th className="px-8 py-4">{t('email')}</th>
                      <th className="px-8 py-4">{t('status')}</th>
                      <th className="px-8 py-4 text-right">{t('actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#343536]">
                    {users.map((user) => (
                      <tr key={user.id} className="hover:bg-white/[0.01] transition-colors group">
                        <td className="px-8 py-6 font-bold text-white group-hover:text-[#1d9bf0] transition-colors text-sm">{user.full_name}</td>
                        <td className="px-8 py-6 text-xs text-white/80">{user.email}</td>
                        <td className="px-8 py-6">
                              <span className={cn(
                                "px-3 py-1 rounded-sm text-[8px] font-black uppercase tracking-widest border italic",
                                user.status === 'active' ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20" : 
                                user.status === 'deactivated' ? "bg-[#818384]/10 text-[#818384] border-[#818384]/20" : "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20"
                              )}>
                                {t(user.status)}
                              </span>
                        </td>
                        <td className="px-8 py-6 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button onClick={() => { setSelectedUser(user); setAdminMessage(''); }} className="p-2 hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-transparent hover:border-[#1d9bf0]/20 rounded-sm active:scale-95 transition-all" title={t('sendMessage')}><MessageSquare size={16} /></button>
                            {user.status === 'active' ? (
                              <button onClick={() => handleUserAction(user.id, 'deactivate')} className="p-2 hover:bg-[#818384]/10 text-[#818384] border border-transparent hover:border-[#818384]/20 rounded-sm active:scale-95 transition-all" title={t('deactivate')}><XCircle size={16} /></button>
                            ) : (
                              <button onClick={() => handleUserAction(user.id, 'activate')} className="p-2 hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-transparent hover:border-[#1d9bf0]/20 rounded-sm active:scale-95 transition-all" title={t('activate')}><CheckCircle2 size={16} /></button>
                            )}
                            <button onClick={() => handleUserAction(user.id, 'ban')} className="p-2 hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-transparent hover:border-[#1d9bf0]/20 rounded-sm active:scale-95 transition-all" title={t('ban')}><AlertCircle size={16} /></button>
                            <button onClick={() => handleUserAction(user.id, 'delete')} className="p-2 hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-transparent hover:border-[#1d9bf0]/20 rounded-sm active:scale-95 transition-all" title={t('delete')}><Plus className="rotate-45" size={16} /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'businesses' && (
            <div className="bg-[#131314] border border-[#343536] rounded-sm overflow-hidden shadow-sm">
              <div className="p-8 border-b border-[#343536]">
                <h3 className="text-sm font-black text-white tracking-widest uppercase italic">{t('businessManagement')}</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="bg-[#1a1a1b]/60 text-[9px] uppercase tracking-widest font-black text-[#818384] italic border-b border-[#343536]">
                      <th className="px-8 py-4">{t('businessName')}</th>
                      <th className="px-8 py-4">{t('owner')}</th>
                      <th className="px-8 py-4">{t('status')}</th>
                      <th className="px-8 py-4">{t('age')}</th>
                      <th className="px-8 py-4 text-right">{t('actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#343536]">
                    {businesses.map((biz) => {
                      const isOld = isOldBusiness(biz.created_at);
                      return (
                        <tr key={biz.id} className={cn("hover:bg-white/[0.01] transition-colors group", isOld && "bg-[#1d9bf0]/[0.02]")}>
                          <td className="px-8 py-6 font-bold text-white group-hover:text-[#1d9bf0] transition-colors text-sm">
                            {biz.business_name}
                            {isOld && <span className="ml-2 text-[8px] bg-[#1d9bf0] text-black px-2 py-0.5 rounded-sm font-black uppercase tracking-widest shadow-md italic">{t('activeMoreThan4Months')}</span>}
                          </td>
                          <td className="px-8 py-6 text-xs text-white/90 font-medium">{biz.owner?.full_name}</td>
                          <td className="px-8 py-6">
                            <span className={cn(
                              "px-3 py-1 rounded-sm text-[8px] font-black uppercase tracking-widest border italic",
                              biz.status === 'active' ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20" : 
                              biz.status === 'deactivated' ? "bg-[#818384]/10 text-[#818384] border-[#818384]/20" : "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20"
                            )}>
                              {t(biz.status)}
                            </span>
                          </td>
                          <td className="px-8 py-6 text-xs text-[#818384] font-medium">{new Date(biz.created_at).toLocaleDateString()}</td>
                          <td className="px-8 py-6 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button onClick={() => { setSelectedUser(biz.owner); setAdminMessage(''); }} className="p-2 hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-transparent hover:border-[#1d9bf0]/20 rounded-sm active:scale-95 transition-all" title={t('contactAdmin')}><MessageSquare size={16} /></button>
                              {biz.status === 'active' ? (
                                <button onClick={() => handleBusinessAction(biz.id, 'deactivate', biz.owner?.id)} className="p-2 hover:bg-[#818384]/10 text-[#818384] border border-transparent hover:border-[#818384]/20 rounded-sm active:scale-95 transition-all" title={t('deactivate')}><XCircle size={16} /></button>
                              ) : (
                                <button onClick={() => handleBusinessAction(biz.id, 'activate', biz.owner?.id)} className="p-2 hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-transparent hover:border-[#1d9bf0]/20 rounded-sm active:scale-95 transition-all" title={t('activate')}><CheckCircle2 size={16} /></button>
                              )}
                              <button onClick={() => handleBusinessAction(biz.id, 'delete', biz.owner?.id)} className="p-2 hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-transparent hover:border-[#1d9bf0]/20 rounded-sm active:scale-95 transition-all" title={t('delete')}><Plus className="rotate-45" size={16} /></button>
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
            <div className="bg-[#131314] border border-[#343536] rounded-sm overflow-hidden shadow-sm">
              <div className="p-8 border-b border-[#343536]">
                <h3 className="text-sm font-black text-white tracking-widest uppercase italic">{t('activationRequests')}</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="bg-[#1a1a1b]/60 text-[9px] uppercase tracking-widest font-black text-[#818384] italic border-b border-[#343536]">
                      <th className="px-8 py-4">{t('user')}</th>
                      <th className="px-8 py-4">{t('target')}</th>
                      <th className="px-8 py-4">{t('reason')}</th>
                      <th className="px-8 py-4 text-right">{t('actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#343536]">
                    {activationRequests.map((req) => (
                      <tr key={req.id} className="hover:bg-white/[0.01] transition-colors group">
                        <td className="px-8 py-6 font-bold text-white group-hover:text-[#1d9bf0] transition-colors text-sm">{req.user?.full_name}</td>
                        <td className="px-8 py-6 text-xs text-white/90 font-medium">{req.business?.business_name || t('account')}</td>
                        <td className="px-8 py-6 text-xs text-[#818384] italic leading-relaxed">{req.reason}</td>
                        <td className="px-8 py-6 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button onClick={() => { setSelectedUser(req.user); setAdminMessage(''); setActiveTab('messages'); }} className="p-2 hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-transparent hover:border-[#1d9bf0]/20 rounded-sm active:scale-95 transition-all" title={t('sendMessage')}><MessageSquare size={16} /></button>
                            <button onClick={() => handleActivationRequest(req.id, req.user_id, req.business_id, 'approve')} className="p-2 hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-transparent hover:border-[#1d9bf0]/20 rounded-sm active:scale-95 transition-all"><CheckCircle2 size={16} className="fill-[#1d9bf0] text-white" /></button>
                            <button onClick={() => handleActivationRequest(req.id, req.user_id, req.business_id, 'reject')} className="p-2 hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-transparent hover:border-[#1d9bf0]/20 rounded-sm active:scale-95 transition-all"><XCircle size={16} /></button>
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
              <div className="bg-[#131314] border border-[#343536] rounded-sm overflow-hidden shadow-sm">
                <div className="p-8 border-b border-[#343536]">
                  <h3 className="text-sm font-black text-white tracking-widest uppercase italic">{t('deactivated')} - {t('users')}</h3>
                  <p className="text-[8px] font-black uppercase tracking-widest text-[#818384] mt-2 opacity-70 italic">{t('activeMoreThan4Months')}</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="bg-[#1a1a1b]/60 text-[9px] uppercase tracking-widest font-black text-[#818384] italic border-b border-[#343536]">
                        <th className="px-8 py-4">{t('name')}</th>
                        <th className="px-8 py-4">{t('email')}</th>
                        <th className="px-8 py-4">{t('status')}</th>
                        <th className="px-8 py-4">{t('submitted')}</th>
                        <th className="px-8 py-4 text-right">{t('actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#343536]">
                      {oldUsers.length === 0 ? (
                        <tr><td colSpan={5} className="px-8 py-12 text-center text-[#818384] italic bg-[#1a1a1b]/30 text-xs">{t('noOldAccounts')}</td></tr>
                      ) : (
                        oldUsers.map((user) => (
                          <tr key={user.id} className="hover:bg-white/[0.01] transition-colors group">
                            <td className="px-8 py-6 font-bold text-white group-hover:text-[#1d9bf0] transition-colors text-sm">{user.full_name}</td>
                            <td className="px-8 py-6 text-xs text-white/80 font-medium">{user.email}</td>
                            <td className="px-8 py-6">
                              <span className={cn(
                                "px-3 py-1 rounded-sm text-[8px] font-black uppercase tracking-widest border italic",
                                user.status === 'active' ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20" : "bg-[#818384]/10 text-[#818384] border-[#818384]/20"
                              )}>
                                {t(user.status)}
                              </span>
                            </td>
                            <td className="px-8 py-6 text-xs text-[#818384] font-medium">{new Date(user.created_at).toLocaleDateString()}</td>
                            <td className="px-8 py-6 text-right">
                              {user.status === 'active' ? (
                                <button onClick={() => handleUserAction(user.id, 'deactivate')} className="p-2 hover:bg-[#818384]/10 text-[#818384] border border-transparent hover:border-[#818384]/20 rounded-sm active:scale-95 transition-all" title={t('deactivate')}><XCircle size={16} /></button>
                              ) : (
                                <button onClick={() => handleUserAction(user.id, 'activate')} className="p-2 hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-transparent hover:border-[#1d9bf0]/20 rounded-sm active:scale-95 transition-all" title={t('activate')}><CheckCircle2 size={16} /></button>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-[#131314] border border-[#343536] rounded-sm overflow-hidden shadow-sm">
                <div className="p-8 border-b border-[#343536]">
                  <h3 className="text-sm font-black text-white tracking-widest uppercase italic">{t('deactivated')} - {t('businesses')}</h3>
                  <p className="text-[8px] font-black uppercase tracking-widest text-[#818384] mt-2 opacity-70 italic">{t('activeMoreThan4Months')}</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="bg-[#1a1a1b]/60 text-[9px] uppercase tracking-widest font-black text-[#818384] italic border-b border-[#343536]">
                        <th className="px-8 py-4">{t('businessName')}</th>
                        <th className="px-8 py-4">{t('owner')}</th>
                        <th className="px-8 py-4">{t('status')}</th>
                        <th className="px-8 py-4">{t('submitted')}</th>
                        <th className="px-8 py-4 text-right">{t('actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#343536]">
                      {oldBusinesses.length === 0 ? (
                        <tr><td colSpan={5} className="px-8 py-12 text-center text-[#818384] italic bg-[#1a1a1b]/30 text-xs">{t('noOldAccounts')}</td></tr>
                      ) : (
                        oldBusinesses.map((biz) => (
                          <tr key={biz.id} className="hover:bg-white/[0.01] transition-colors group">
                            <td className="px-8 py-6 font-bold text-white group-hover:text-[#1d9bf0] transition-colors text-sm">{biz.business_name}</td>
                            <td className="px-8 py-6 text-xs text-white/80 font-medium">{biz.owner?.full_name}</td>
                            <td className="px-8 py-6">
                              <span className={cn(
                                "px-3 py-1 rounded-sm text-[8px] font-black uppercase tracking-widest border italic",
                                biz.status === 'active' ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20" : "bg-[#818384]/10 text-[#818384] border-[#818384]/20"
                              )}>
                                {biz.status}
                              </span>
                            </td>
                            <td className="px-8 py-6 text-xs text-[#818384] font-medium">{new Date(biz.created_at).toLocaleDateString()}</td>
                            <td className="px-8 py-6 text-right">
                              {biz.status === 'active' ? (
                                <button onClick={() => handleBusinessAction(biz.id, 'deactivate', biz.owner?.id)} className="p-2 hover:bg-[#818384]/10 text-[#818384] border border-transparent hover:border-[#818384]/20 rounded-sm active:scale-95 transition-all" title={t('deactivate')}><XCircle size={16} /></button>
                              ) : (
                                <button onClick={() => handleBusinessAction(biz.id, 'activate', biz.owner?.id)} className="p-2 hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-transparent hover:border-[#1d9bf0]/20 rounded-sm active:scale-95 transition-all" title={t('activate')}><CheckCircle2 size={16} /></button>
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
            <div className="md:col-span-1 bg-[#131314] border border-[#343536] rounded-sm overflow-hidden shadow-sm flex flex-col h-[600px]">
              <div className="p-4 border-b border-[#343536] bg-[#1a1a1b]/60">
                <h3 className="font-black uppercase tracking-widest text-[9px] text-[#818384] italic">{t('conversations')}</h3>
              </div>
              <div className="flex-1 overflow-y-auto scrollbar-hide bg-[#1a1a1b]/20">
                {chatUsers.length === 0 ? (
                  <div className="p-8 text-center text-[#818384] italic text-xs">
                    {t('noMessagesYet')}
                  </div>
                ) : (
                  chatUsers.map((user) => (
                    <button
                      key={user.id}
                      onClick={() => setSelectedUser(user)}
                      className={cn(
                        "w-full p-4 flex items-center gap-4 hover:bg-white/[0.01] transition-all border-b border-[#343536] relative group",
                        selectedUser?.id === user.id && "bg-[#1d9bf0]/5 border-l-4 border-l-[#1d9bf0]"
                      )}
                    >
                      <div className="w-10 h-10 bg-[#1a1a1b] border border-[#343536] rounded-sm flex items-center justify-center font-black text-[#1d9bf0] shadow-inner group-hover:scale-105 transition-transform text-sm">
                        {user.full_name?.charAt(0) || '?'}
                      </div>
                      <div className="flex-1 text-left min-w-0">
                        <div className="font-bold text-xs text-white truncate">{user.full_name}</div>
                        <div className="text-[9px] text-[#818384] font-black truncate uppercase tracking-widest italic">{user.email}</div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>

            <div className="md:col-span-2 bg-[#131314] border border-[#343536] rounded-sm overflow-hidden shadow-sm flex flex-col h-[600px]">
              {selectedUser ? (
                <div className="flex flex-col h-full">
                  <div className="p-4 border-b border-[#343536] bg-[#1a1a1b]/60 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 bg-[#1d9bf0]/20 border border-[#1d9bf0]/30 rounded-sm flex items-center justify-center font-black text-[#1d9bf0] text-xs shadow-sm">
                        {selectedUser.full_name?.charAt(0)}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-white truncate">{selectedUser.full_name}</div>
                        <div className="text-[8px] text-[#1d9bf0] font-black uppercase tracking-widest leading-none italic">Online</div>
                      </div>
                    </div>
                    <button 
                      onClick={() => deleteConversation(selectedUser.id)}
                      className="p-2.5 hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-transparent hover:border-[#1d9bf0]/20 rounded-sm transition-all active:scale-90"
                      title={t('deleteBookingBtn')}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <div className="flex-1 overflow-y-auto p-6 space-y-6 scrollbar-hide bg-[#1a1a1b]/20">
                    {messages.map((msg) => {
                      const isMe = msg.sender_id !== selectedUser.id;
                      const repliedMsg = msg.reply_to_id ? messages.find(m => m.id === msg.reply_to_id) : null;

                      return (
                        <div key={msg.id} className={cn("flex", isMe ? "justify-end" : "justify-start")}>
                          <div className={cn(
                            "max-w-[80%] p-4 rounded-sm space-y-2 group relative shadow-md",
                            isMe ? "bg-[#1d9bf0] text-black rounded-tr-none px-5" : "bg-[#1a1a1b] border border-[#343536] rounded-tl-none px-5"
                          )}>
                            <p className={cn(
                              "text-[8px] font-black uppercase tracking-widest italic",
                              isMe ? "text-white/70" : "text-[#1d9bf0]"
                            )}>
                              {isMe ? "Equipe IMMIGRATION" : selectedUser.full_name}
                            </p>

                            {repliedMsg && (
                              <div className={cn(
                                "mb-2 p-3 bg-black/25 rounded-sm border-l-4 text-xs italic",
                                isMe ? "border-white/30" : "border-[#1d9bf0]"
                              )}>
                                <p className="font-black text-[8px] uppercase mb-1 opacity-70">
                                  {repliedMsg.sender_id !== selectedUser.id ? 'Equipe IMMIGRATION' : selectedUser.full_name}
                                </p>
                                <p className="truncate text-white/80">{repliedMsg.message}</p>
                              </div>
                            )}

                            {msg.image_url && (
                              <div className="relative group/img overflow-hidden rounded-sm border border-[#343536] bg-black/20">
                                <img src={msg.image_url} alt="Sent" className="max-w-full rounded-sm cursor-pointer hover:scale-105 transition-transform duration-500" onClick={() => window.open(msg.image_url, '_blank')} />
                                <div className="absolute inset-0 bg-black/0 group-hover/img:bg-black/20 transition-all" />
                              </div>
                            )}
                            {msg.message && <p className="text-xs leading-relaxed font-bold text-white/90">{msg.message}</p>}
                            
                            <div className="flex items-center justify-between gap-6 pt-1">
                              <p className={cn("text-[8px] uppercase tracking-widest font-black opacity-50")}>
                                {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </p>
                              <button 
                                onClick={() => setReplyingTo(msg)}
                                className="opacity-0 group-hover:opacity-100 transition-opacity text-[8px] font-black uppercase tracking-widest hover:text-white underline decoration-2 underline-offset-4 italic"
                              >
                                {t('reply')}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="p-4 border-t border-[#343536] bg-[#1a1a1b]/60">
                    <AnimatePresence>
                      {replyingTo && (
                        <motion.div 
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 10 }}
                          className="mb-4 p-4 bg-[#1a1a1b] rounded-sm border-l-4 border-[#1d9bf0] flex items-center justify-between shadow-lg"
                        >
                          <div className="min-w-0 pr-4">
                            <p className="text-[8px] font-black text-[#1d9bf0] uppercase tracking-widest mb-1 italic">
                              {t('replyingTo')} {replyingTo.sender_id !== selectedUser.id ? t('teamLabel') : selectedUser.full_name}
                            </p>
                            <p className="text-xs text-[#818384] italic truncate">{replyingTo.message}</p>
                          </div>
                          <button onClick={() => setReplyingTo(null)} className="p-2 hover:bg-white/10 rounded-sm transition-colors text-[#818384]">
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
                          className="w-full px-5 py-4 bg-[#1a1a1b] border border-[#343536] rounded-sm text-xs text-white focus:outline-none focus:border-[#1d9bf0] transition-all resize-none pr-12 placeholder:text-[#818384] placeholder:italic"
                          rows={1}
                          placeholder="Escreva uma mensagem..."
                        />
                        <label className="absolute right-3 bottom-3 p-2 hover:bg-white/10 rounded-sm cursor-pointer transition-all active:scale-95">
                          <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} disabled={uploadingImage} />
                          {uploadingImage ? <Loader2 className="animate-spin text-[#1d9bf0]" size={16} /> : <ImageIcon size={16} className="text-[#818384]" />}
                        </label>
                      </div>
                      <button 
                        onClick={() => sendMessage(selectedUser.id)} 
                        disabled={actionLoading || (!adminMessage.trim() && !uploadingImage)} 
                        className="p-4 bg-[#1d9bf0] hover:opacity-95 text-black rounded-sm shadow-lg transition-all flex items-center justify-center disabled:opacity-50 active:scale-90"
                      >
                        {actionLoading ? <Loader2 className="animate-spin" size={16} /> : <Send size={20} />}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-[#818384] space-y-6">
                  <div className="relative">
                    <MessageSquare size={80} className="opacity-10" />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#1a1a1b] to-transparent" />
                  </div>
                  <p className="text-[10px] font-black uppercase tracking-widest opacity-50 italic">{t('selectConversationToStart')}</p>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'publicity' && (
            <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
              <div className="bg-[#131314] border border-[#343536] rounded-sm p-8 shadow-sm">
                <div className="space-y-6">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-black text-white tracking-widest uppercase italic">{t('manageFeedAds')}</h3>
                      <p className="text-[8px] font-black uppercase tracking-widest text-[#818384] opacity-70 italic">{t('manageFeedAdsDesc')}</p>
                    </div>
                  </div>
                  <div className="bg-[#1a1a1b]/40 rounded-sm p-6 border border-[#343536] shadow-inner">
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
                    <h3 className="text-sm font-black text-white tracking-widest uppercase italic">Gestão de Publicidade de Capa e Chat</h3>
                    <p className="text-[8px] font-black uppercase tracking-widest text-[#818384] opacity-70 mt-1 italic">Configure anúncios segmentados para capas de perfil ou fundos de chat.</p>
                  </div>
                  <button 
                    onClick={() => { resetPublicityForm(); setShowCreatePublicityModal(true); }}
                    className="px-6 py-3 bg-[#1d9bf0] text-black font-black uppercase tracking-widest rounded-sm text-[9px] hover:opacity-95 transition-all flex items-center gap-2 active:scale-95 shadow-lg italic"
                  >
                    <Plus size={16} /> Criar Nova Publicidade
                  </button>
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {publicities.length === 0 ? (
                    <div className="col-span-full py-20 text-center text-[#818384] italic bg-[#1a1a1b]/30 rounded-sm border border-dashed border-[#343536] text-xs">
                      Nenhuma publicidade encontrada.
                    </div>
                  ) : (
                    publicities.map((ad) => (
                      <div key={ad.id} className="bg-[#1a1a1b]/30 border border-[#343536] rounded-sm overflow-hidden group hover:border-[#1d9bf0]/30 transition-all shadow-sm">
                        <div className="h-48 bg-[#131314] relative overflow-hidden">
                          {ad.type === 'image' ? (
                            <img src={ad.image_url || undefined} alt="Ad preview" className="w-full h-full object-cover opacity-60 group-hover:opacity-100 group-hover:scale-105 transition-transform duration-500" referrerPolicy="no-referrer" />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-[#1d9bf0]/5">
                              <FileText className="text-[#1d9bf0] mb-2" size={24} />
                              <h4 className="font-bold text-xs text-white">{ad.title}</h4>
                              <p className="text-[10px] text-[#818384] line-clamp-2 mt-2">{ad.content}</p>
                            </div>
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                          <div className="absolute top-4 right-4 flex gap-2">
                            <div className="px-2 py-1 bg-[#1d9bf0] text-black text-[8px] font-black rounded-sm uppercase tracking-widest shadow-lg italic">
                              {ad.placement}
                            </div>
                            <div className="px-2 py-1 bg-[#131314] border border-[#343536] text-white text-[8px] font-black rounded-sm uppercase tracking-widest shadow-lg italic">
                              {ad.type}
                            </div>
                          </div>
                        </div>
                        <div className="p-6 space-y-4">
                          <div className="space-y-2">
                            <div className="flex items-center gap-2">
                              <MapPin size={12} className="text-[#1d9bf0]" />
                              <p className="text-[8px] font-black uppercase text-[#818384] italic">
                                {ad.target_continent || 'Todos os Continentes'} {ad.target_country ? `- ${ad.target_country}` : (ad.target_continent ? '- Todos os Países' : '')}
                              </p>
                            </div>
                            {ad.target_group_id && (
                              <div className="flex items-center gap-2">
                                <Users size={12} className="text-[#1d9bf0]" />
                                <p className="text-[8px] font-black uppercase text-[#818384] italic">Grupo Específico</p>
                              </div>
                            )}
                          </div>
                          
                          <div className="flex items-center justify-between text-[8px] uppercase font-black tracking-widest pt-4 border-t border-[#343536]">
                            <div className="flex items-center gap-2 text-[#818384]">
                              <Clock size={12} className="text-[#1d9bf0]" />
                              <span>Expira em: {new Date(ad.expires_at).toLocaleDateString()}</span>
                            </div>
                            <button 
                              onClick={() => handleDeletePublicity(ad.id)}
                              className="p-2 hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-transparent hover:border-[#1d9bf0]/20 rounded-sm transition-all active:scale-90"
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
              <div className="bg-[#131314] border border-[#343536] rounded-sm p-8 relative overflow-hidden shadow-sm">
                <div className="absolute top-0 right-0 w-64 h-64 bg-[#1d9bf0]/5 blur-3xl rounded-full -mr-32 -mt-32" />
                
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-8 mb-12 relative z-10">
                  <div>
                    <h3 className="text-2xl font-black tracking-widest mb-2 text-white uppercase italic">Alojamentos Pendentes</h3>
                    <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest opacity-80 italic max-w-xl">Revise cuidadosamente cada anúncio antes de torná-lo público para garantir a qualidade da plataforma.</p>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="px-6 py-3 bg-[#1d9bf0]/5 text-[#1d9bf0] rounded-sm border border-[#1d9bf0]/10 flex flex-col items-center shadow-lg">
                      <span className="text-2xl font-black">{accommodations.length}</span>
                      <span className="text-[9px] font-black uppercase tracking-widest opacity-70 leading-none italic">Pendentes</span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {accommodations.length === 0 ? (
                    <div className="col-span-full py-24 text-center bg-[#1a1a1b] rounded-sm border border-dashed border-[#343536]">
                      <div className="flex flex-col items-center gap-6">
                        <div className="w-16 h-16 rounded-sm bg-[#131314] border border-[#343536] flex items-center justify-center text-[#818384]">
                          <Home size={30} className="opacity-40" />
                        </div>
                        <div className="space-y-2">
                          <p className="text-lg font-black text-white uppercase tracking-widest italic">Tudo em dia!</p>
                          <p className="text-[#818384] text-[9px] font-black uppercase tracking-widest italic opacity-70">Nenhum alojamento aguardando aprovação.</p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    accommodations.map((acc) => (
                      <div key={acc.id} className="bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden group hover:border-[#1d9bf0]/30 transition-all duration-300 flex flex-col h-full shadow-sm">
                        <div className="h-64 bg-[#131314] relative overflow-hidden">
                          <img src={acc.image_url || undefined} alt={acc.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" referrerPolicy="no-referrer" />
                          <div className="absolute inset-0 bg-gradient-to-t from-[#1a1a1b] via-[#1a1a1b]/20 to-transparent" />
                          
                          <div className="absolute top-4 left-4 flex gap-2">
                            <div className="px-3 py-1.5 bg-[#1d9bf0] text-black text-[9px] font-black rounded-sm uppercase tracking-widest border border-[#1d9bf0]/20 italic shadow-lg">
                              {t(acc.property_type)}
                            </div>
                          </div>

                          <div className="absolute top-4 right-4">
                            <div className="px-3 py-1.5 bg-[#1d9bf0]/20 text-[#1d9bf0] border border-[#1d9bf0]/30 text-[9px] font-black rounded-sm uppercase tracking-widest shadow-lg italic">
                              {t('pending')}
                            </div>
                          </div>

                          <div className="absolute bottom-6 left-6 right-6 space-y-1">
                            <h4 className="font-black text-lg text-white truncate group-hover:text-[#1d9bf0] transition-colors uppercase tracking-widest italic">{acc.title}</h4>
                            <div className="flex items-center gap-2 text-[#818384] text-[9px] font-black uppercase tracking-widest italic">
                              <MapPin size={12} className="text-[#1d9bf0]" />
                              <span className="truncate">{acc.location_city}, {acc.location_country}</span>
                            </div>
                          </div>
                        </div>

                        <div className="p-6 space-y-6 flex-1 flex flex-col">
                          <div className="relative">
                            <Quote size={20} className="absolute -top-3 -left-3 text-[#1d9bf0]/15" />
                            <p className="text-xs text-[#818384] line-clamp-3 leading-relaxed italic relative z-10 pl-2">
                              {acc.description}
                            </p>
                          </div>
                          
                          <div className="grid grid-cols-2 gap-4">
                            <div className="p-4 bg-[#131314] rounded-sm border border-[#343536] group-hover:border-[#1d9bf0]/10 transition-all">
                              <p className="text-[9px] text-[#818384] uppercase font-black tracking-widest mb-1 italic opacity-70">{t('price')}</p>
                              <p className="text-lg font-black text-[#1d9bf0] leading-none tracking-wider">
                                {new Intl.NumberFormat('pt-PT', { style: 'currency', currency: acc.currency || 'EUR' }).format(acc.price)}
                              </p>
                            </div>
                            <div className="p-4 bg-[#131314] rounded-sm border border-[#343536] group-hover:border-[#1d9bf0]/10 transition-all">
                              <p className="text-[9px] text-[#818384] uppercase font-black tracking-widest mb-1 italic opacity-70">Quartos / Camas</p>
                              <p className="text-lg font-black text-white leading-none tracking-wider">
                                {acc.bedrooms || 0} / {acc.beds || 0}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-4 p-4 bg-[#1d9bf0]/5 rounded-sm border border-[#1d9bf0]/10 group-hover:bg-[#1d9bf0]/10 transition-all shadow-inner">
                            <div className="w-10 h-10 rounded-sm bg-[#1d9bf0]/20 flex items-center justify-center text-[#1d9bf0] shrink-0 border border-[#1d9bf0]/10">
                              <User size={20} />
                            </div>
                            <div className="min-w-0">
                              <p className="text-[9px] text-[#818384] uppercase font-black tracking-widest opacity-70 mb-0.5 italic">Proprietário</p>
                              <p className="text-xs font-bold truncate text-white leading-none mb-1">{acc.owner?.full_name || 'Desconhecido'}</p>
                              <p className="text-[10px] text-[#1d9bf0] font-black truncate">{acc.owner?.email}</p>
                            </div>
                          </div>

                          <div className="mt-auto pt-6 border-t border-[#343536] space-y-4">
                            <div className="flex gap-3">
                              <button 
                                onClick={() => setSelectedAccommodation(acc)}
                                className="flex-1 py-3 bg-[#131314] border border-[#343536] hover:bg-[#343536]/40 text-white rounded-sm transition-all flex items-center justify-center gap-2 text-[9px] font-black uppercase tracking-widest active:scale-95 italic"
                              >
                                <Eye size={14} /> Detalhes
                              </button>
                              <button 
                                onClick={() => { setSelectedUser(acc.owner); setAdminMessage(''); }}
                                className="flex-1 py-3 bg-[#1d9bf0]/10 hover:bg-[#1d9bf0]/20 border border-[#1d9bf0]/20 text-[#1d9bf0] rounded-sm transition-all flex items-center justify-center gap-2 text-[9px] font-black uppercase tracking-widest active:scale-95 italic"
                              >
                                <MessageSquare size={14} /> Contato
                              </button>
                            </div>
                            <div className="flex gap-3">
                              <button 
                                onClick={() => handleAccommodationAction(acc.id, 'rejected')}
                                disabled={actionLoading}
                                className="flex-1 py-4 bg-[#1d9bf0]/10 hover:bg-[#1d9bf0]/20 text-[#1d9bf0] rounded-sm border border-[#1d9bf0]/15 text-[9px] font-black uppercase tracking-widest transition-all flex items-center justify-center gap-2 active:scale-95 disabled:opacity-50 italic"
                              >
                                <XCircle size={16} /> {t('reject')}
                              </button>
                              <button 
                                onClick={() => handleAccommodationAction(acc.id, 'active')}
                                disabled={actionLoading}
                                className="flex-[2] py-4 bg-[#1d9bf0] hover:opacity-95 text-black rounded-sm text-[9px] font-black uppercase tracking-widest transition-all flex items-center justify-center gap-2 active:scale-95 disabled:opacity-50 italic shadow-lg"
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
              <div className="bg-[#131314] border border-[#343536] rounded-sm p-8 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
                  <div>
                    <h3 className="text-sm font-black text-white tracking-widest uppercase italic">Gestão de Bolsas de Estudo</h3>
                    <p className="text-[8px] font-black uppercase tracking-widest text-[#818384] mt-1 opacity-70 italic">Publique e gerencie bolsas de estudo para os usuários.</p>
                  </div>
                  <button 
                    onClick={() => setShowCreateScholarshipModal(true)}
                    className="px-6 py-3 bg-[#1d9bf0] text-black font-black uppercase tracking-widest rounded-sm text-[9px] hover:opacity-95 transition-all flex items-center gap-2 active:scale-95 shadow-lg italic"
                  >
                    <Plus size={16} /> Postar Bolsa
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {scholarships.length === 0 ? (
                    <div className="col-span-full py-20 text-center text-[#818384] italic bg-[#1a1a1b]/30 rounded-sm border border-dashed border-[#343536] text-xs">
                      Nenhuma bolsa encontrada.
                    </div>
                  ) : (
                    scholarships.map((scholarship) => (
                      <div key={scholarship.id} className="bg-[#1a1a1b]/30 border border-[#343536] rounded-sm overflow-hidden group hover:border-[#1d9bf0]/30 transition-all shadow-sm">
                        <div className="p-6 space-y-4">
                          <div className="flex items-start justify-between gap-2">
                            <div className="space-y-1 min-w-0">
                              <h4 className="font-bold text-sm text-[#1d9bf0] line-clamp-1 truncate">{scholarship.title}</h4>
                              <p className="text-[8px] font-black uppercase tracking-widest text-[#818384] opacity-70 italic">{scholarship.provider}</p>
                            </div>
                            <button 
                              onClick={async () => {
                                if (confirm('Deseja excluir esta bolsa?')) {
                                  const { error } = await supabase.from('scholarships').delete().eq('id', scholarship.id);
                                  if (!error) fetchData();
                                }
                              }}
                              className="p-2 hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-transparent hover:border-[#1d9bf0]/20 rounded-sm transition-all active:scale-90"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                          
                          <div className="grid grid-cols-2 gap-3 text-[8px] uppercase tracking-widest font-black">
                            <div className="p-3 bg-[#131314] rounded-sm border border-[#343536] shadow-inner">
                              <p className="text-[#818384] mb-1 opacity-70 italic">País</p>
                              <p className="text-white truncate">{scholarship.country}</p>
                            </div>
                            <div className="p-3 bg-[#131314] rounded-sm border border-[#343536] shadow-inner">
                              <p className="text-[#818384] mb-1 opacity-70 italic">Nível</p>
                              <p className="text-white truncate">{scholarship.education_level}</p>
                            </div>
                            <div className="p-3 bg-[#131314] rounded-sm border border-[#343536] shadow-inner">
                              <p className="text-[#818384] mb-1 opacity-70 italic">{t('funding')}</p>
                              <p className="text-[#1d9bf0] truncate">{t(scholarship.funding_type === 'total' ? 'totalFunded' : 'partiallyFunded')}</p>
                            </div>
                            <div className="p-3 bg-[#1d9bf0]/10 rounded-sm border border-[#1d9bf0]/10 shadow-inner flex items-center justify-center">
                              <a href={scholarship.link} target="_blank" rel="noopener noreferrer" className="text-[#1d9bf0] hover:underline italic font-black">{t('viewDetails')}</a>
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
              <div className="bg-[#131314] border border-[#343536] rounded-sm p-8 shadow-sm">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
                  <div>
                    <h3 className="text-sm font-black text-white tracking-widest uppercase italic flex items-center gap-2">
                      <BookOpen className="text-[#1d9bf0]" size={18} />
                      Gestão do Blog da Emigração
                    </h3>
                    <p className="text-[8px] font-black uppercase tracking-widest text-[#818384] mt-1 opacity-70 italic">Publique e gerencie artigos profissionais para otimizar o SEO e engajamento da plataforma.</p>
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
                    className="px-6 py-3 bg-[#1d9bf0] hover:opacity-95 text-black font-black uppercase tracking-widest rounded-sm text-[9px] transition-all flex items-center gap-2 active:scale-95 shadow-lg shadow-md whitespace-nowrap italic"
                  >
                    <Plus size={16} /> Novo Artigo
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#343536] text-[8px] font-black uppercase tracking-widest text-[#818384] bg-[#1a1a1b]/60">
                        <th className="py-4 px-4">Artigo</th>
                        <th className="py-4 px-4">Categoria</th>
                        <th className="py-4 px-4">Autor</th>
                        <th className="py-4 px-4">Tempo de Leitura</th>
                        <th className="py-4 px-4">Status</th>
                        <th className="py-4 px-4 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#343536]/40 text-sm">
                      {blogPosts.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-12 text-center text-[#818384] italic text-xs">
                            Nenhum artigo encontrado no banco de dados. Os posts padrões estão sendo servidos na página do Blog.
                          </td>
                        </tr>
                      ) : (
                        blogPosts.map((post) => (
                          <tr key={post.id} className="hover:bg-white/[0.01] transition-colors">
                            <td className="py-4 px-4">
                              <div className="flex items-center gap-3">
                                <div className="w-12 h-12 rounded-sm overflow-hidden bg-[#131314] border border-[#343536] flex-shrink-0">
                                  <img src={post.cover_image} alt={post.title} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                                </div>
                                <div className="min-w-0">
                                  <p className="font-bold text-xs text-white line-clamp-1 truncate">{post.title}</p>
                                  <p className="text-[10px] text-[#818384] truncate">{post.summary}</p>
                                </div>
                              </div>
                            </td>
                            <td className="py-4 px-4 text-[9px] font-black text-[#1d9bf0] uppercase tracking-widest italic">{post.category}</td>
                            <td className="py-4 px-4 text-xs text-slate-300">{post.author_name}</td>
                            <td className="py-4 px-4 text-[10px] text-[#818384] uppercase font-black tracking-wider">{post.read_time} min</td>
                            <td className="py-4 px-4">
                              <span className={cn(
                                "text-[8px] uppercase tracking-widest font-black px-2 py-0.5 rounded-sm border",
                                post.is_published 
                                  ? "bg-green-500/10 text-green-500 border-green-500/20" 
                                  : "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20"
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
                                  className="p-2 bg-[#1a1a1b] hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-[#343536] hover:border-[#1d9bf0]/20 rounded-sm transition-all"
                                  title="Editar Artigo"
                                >
                                  <Edit size={14} />
                                </button>
                                <button 
                                  onClick={async () => {
                                    if (confirm('Deseja realmente excluir este artigo do blog?')) {
                                      const { error } = await supabase.from('blog_posts').delete().eq('id', post.id);
                                      if (error) {
                                        addToast('Erro ao excluir artigo: ' + error.message, 'error');
                                      } else {
                                        addToast('Artigo excluído!', 'success');
                                        fetchData();
                                      }
                                    }
                                  }}
                                  className="p-2 bg-[#1a1a1b] hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-[#343536] hover:border-[#1d9bf0]/20 rounded-sm transition-all"
                                  title="Excluir Artigo"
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
                      className="bg-[#1c1d1e] border border-white/10 rounded-2xl w-full max-w-4xl max-h-[90vh] overflow-y-auto p-8 shadow-2xl relative text-left"
                    >
                      <button 
                        onClick={() => setShowCreateBlogModal(false)}
                        className="absolute top-6 right-6 p-2 text-slate-400 hover:text-white hover:bg-white/5 rounded-full transition-all"
                      >
                        <X size={20} />
                      </button>

                      <h4 className="text-xl font-black text-white uppercase italic tracking-tight mb-6 flex items-center gap-2">
                        <BookOpen className="text-blue-500" size={20} />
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
                          addToast('Erro ao salvar no banco: ' + (err.message || err), 'error');
                        }
                      }} className="space-y-6 text-sm text-slate-300">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                          <div className="space-y-2">
                            <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Título do Artigo</label>
                            <input 
                              type="text" 
                              required
                              className="w-full bg-[#141415] border border-white/5 rounded-xl p-3 text-white focus:outline-none focus:border-blue-500 transition-colors"
                              value={blogForm.title}
                              onChange={(e) => setBlogForm({...blogForm, title: e.target.value})}
                              placeholder="ex: Guia Completo para Visto Francês"
                            />
                          </div>

                          <div className="space-y-2">
                            <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Slug (URL amigável)</label>
                            <input 
                              type="text"
                              className="w-full bg-[#141415] border border-white/5 rounded-xl p-3 text-white focus:outline-none focus:border-blue-500 transition-colors"
                              value={blogForm.slug}
                              onChange={(e) => setBlogForm({...blogForm, slug: e.target.value})}
                              placeholder="ex: guia-completo-visto-frances"
                            />
                          </div>

                          <div className="space-y-2">
                            <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Categoria</label>
                            <select 
                              className="w-full bg-[#141415] border border-white/5 rounded-xl p-3 text-white focus:outline-none focus:border-blue-500 transition-colors"
                              value={blogForm.category}
                              onChange={(e) => setBlogForm({...blogForm, category: e.target.value})}
                            >
                              <option value="Geral">Geral</option>
                              <option value="Vistos">Vistos</option>
                              <option value="Cidadania">Cidadania</option>
                              <option value="Trabalho">Trabalho</option>
                              <option value="Estudo">Estudo</option>
                              <option value="Vida Fora">Vida Fora</option>
                              <option value="Notícias">Notícias</option>
                            </select>
                          </div>

                          <div className="space-y-2">
                            <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Autor</label>
                            <input 
                              type="text" 
                              className="w-full bg-[#141415] border border-white/5 rounded-xl p-3 text-white focus:outline-none focus:border-blue-500 transition-colors"
                              value={blogForm.author_name}
                              onChange={(e) => setBlogForm({...blogForm, author_name: e.target.value})}
                            />
                          </div>

                          <div className="space-y-2">
                            <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Tempo de Leitura (minutos)</label>
                            <input 
                              type="number" 
                              className="w-full bg-[#141415] border border-white/5 rounded-xl p-3 text-white focus:outline-none focus:border-blue-500 transition-colors"
                              value={blogForm.read_time}
                              onChange={(e) => setBlogForm({...blogForm, read_time: Number(e.target.value)})}
                            />
                          </div>

                          <div className="space-y-2">
                            <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Imagem de Capa (URL)</label>
                            <input 
                              type="url" 
                              className="w-full bg-[#141415] border border-white/5 rounded-xl p-3 text-white focus:outline-none focus:border-blue-500 transition-colors"
                              value={blogForm.cover_image}
                              onChange={(e) => setBlogForm({...blogForm, cover_image: e.target.value})}
                              placeholder="https://images.unsplash.com/..."
                            />
                          </div>
                        </div>

                        <div className="space-y-2">
                          <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Resumo (SEO e Cards)</label>
                          <textarea 
                            required
                            className="w-full h-20 bg-[#141415] border border-white/5 rounded-xl p-3 text-white focus:outline-none focus:border-blue-500 transition-colors resize-none"
                            value={blogForm.summary}
                            onChange={(e) => setBlogForm({...blogForm, summary: e.target.value})}
                            placeholder="Um resumo curto do artigo para atrair leitores."
                          />
                        </div>

                        <div className="space-y-2">
                          <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Conteúdo do Artigo (Suporta cabeçalhos como # e ## para formatação automática)</label>
                          <textarea 
                            required
                            className="w-full h-80 bg-[#141415] border border-white/5 rounded-xl p-3 text-white font-mono focus:outline-none focus:border-blue-500 transition-colors resize-y"
                            value={blogForm.content}
                            onChange={(e) => setBlogForm({...blogForm, content: e.target.value})}
                            placeholder="# Meu Título\n\nTexto do artigo...\n\n## Subtítulo\n\nMais conteúdo..."
                          />
                        </div>

                        <div className="flex items-center gap-3 py-2">
                          <input 
                            type="checkbox" 
                            id="is_published_checkbox"
                            className="rounded bg-[#141415] border-white/5 text-blue-600 focus:ring-blue-500"
                            checked={blogForm.is_published}
                            onChange={(e) => setBlogForm({...blogForm, is_published: e.target.checked})}
                          />
                          <label htmlFor="is_published_checkbox" className="text-xs text-slate-400 font-bold select-none cursor-pointer">Tornar este artigo público imediatamente</label>
                        </div>

                        <div className="flex items-center justify-end gap-3 pt-4 border-t border-white/5">
                          <button 
                            type="button" 
                            onClick={() => setShowCreateBlogModal(false)}
                            className="px-5 py-3 bg-[#242526] hover:bg-[#343536] text-white rounded-xl text-xs font-bold transition-all"
                          >
                            Cancelar
                          </button>
                          <button 
                            type="submit" 
                            className="px-6 py-3 bg-blue-600 hover:bg-blue-700 text-black font-black uppercase tracking-widest text-xs rounded-xl transition-all shadow-lg"
                          >
                            Salvar Artigo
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
                  <h2 className="text-sm font-black text-white tracking-widest uppercase italic flex items-center gap-3">
                    <Zap className="text-[#1d9bf0]" />
                    Panfilo.ai Intelligence Center
                  </h2>
                  <p className="text-[#818384] text-[8px] font-black uppercase tracking-widest mt-1 italic">Gerencie o cérebro, memórias e regras do seu assistente de emigração.</p>
                </div>
                <button 
                  onClick={() => {
                    setSelectedInstruction(null);
                    setAiInstructionForm({ title: '', category: 'general', content: '', is_active: true, metadata: {} });
                    setShowInstructionModal(true);
                  }}
                  className="px-6 py-3 bg-[#1d9bf0] hover:opacity-95 text-black font-black uppercase tracking-widest text-[9px] rounded-sm flex items-center gap-2 transition-all active:scale-95 shadow-lg shadow-md italic"
                >
                  <Plus size={16} /> Adicionar Instrução/Memória
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="bg-[#131314] border border-[#343536] rounded-sm p-6 shadow-sm">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="p-2 bg-[#1d9bf0]/10 rounded-sm text-[#1d9bf0] border border-[#1d9bf0]/20">
                      <FileText size={18} />
                    </div>
                    <h3 className="font-black text-[9px] uppercase tracking-widest text-[#818384] italic">Instruções Gerais</h3>
                  </div>
                  <p className="text-2xl font-black text-white">{aiInstructions.filter(i => i.category === 'general').length}</p>
                </div>
                <div className="bg-[#131314] border border-[#343536] rounded-sm p-6 shadow-sm">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="p-2 bg-[#1d9bf0]/10 rounded-sm text-[#1d9bf0] border border-[#1d9bf0]/20">
                      <ShieldCheck size={18} />
                    </div>
                    <h3 className="font-black text-[9px] uppercase tracking-widest text-[#818384] italic">Regras de Visto</h3>
                  </div>
                  <p className="text-2xl font-black text-white">{aiInstructions.filter(i => i.category === 'visa_rule').length}</p>
                </div>
                <div className="bg-[#131314] border border-[#343536] rounded-sm p-6 shadow-sm">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="p-2 bg-amber-500/10 rounded-sm text-amber-500 border border-amber-500/20">
                      <Clock size={18} />
                    </div>
                    <h3 className="font-black text-[9px] uppercase tracking-widest text-[#818384] italic">Memórias Recentes</h3>
                  </div>
                  <p className="text-2xl font-black text-white">{aiInstructions.filter(i => i.category === 'memory').length}</p>
                </div>
              </div>

              <div className="bg-[#131314] border border-[#343536] rounded-sm overflow-hidden mt-8">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#1a1a1b]/60 border-b border-[#343536]">
                      <th className="px-6 py-4 text-[8px] font-black uppercase tracking-widest text-[#818384]">Título</th>
                      <th className="px-6 py-4 text-[8px] font-black uppercase tracking-widest text-[#818384]">Categoria</th>
                      <th className="px-6 py-4 text-[8px] font-black uppercase tracking-widest text-[#818384]">Status</th>
                      <th className="px-6 py-4 text-[8px] font-black uppercase tracking-widest text-[#818384]">Data</th>
                      <th className="px-6 py-4 text-[8px] font-black uppercase tracking-widest text-[#818384] text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {aiInstructions.map((inst) => (
                      <tr key={inst.id} className="border-b border-[#343536]/40 hover:bg-white/[0.01] transition-colors">
                        <td className="px-6 py-4">
                          <div className="font-bold text-xs text-white">{inst.title}</div>
                          <div className="text-[10px] text-[#818384] mt-1 line-clamp-1 italic">{inst.content}</div>
                        </td>
                        <td className="px-6 py-4">
                          <span className={cn(
                            "px-2 py-0.5 rounded-sm text-[8px] font-black uppercase tracking-widest border",
                            inst.category === 'general' ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20" :
                            inst.category === 'visa_rule' ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20" :
                            inst.category === 'memory' ? "bg-amber-500/10 text-amber-500 border-amber-500/20" :
                            "bg-[#272729] border-[#343536] text-[#818384]"
                          )}>
                            {inst.category}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          {inst.is_active ? (
                            <span className="flex items-center gap-1.5 text-xs text-green-500 font-bold">
                              <CheckCircle2 size={14} /> Ativo
                            </span>
                          ) : (
                            <span className="flex items-center gap-1.5 text-xs text-[#818384] font-bold">
                              <Clock size={14} /> Inativo
                            </span>
                          )}
                        </td>
                        <td className="px-6 py-4 text-xs text-[#818384]">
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
                              className="p-2 bg-[#1a1a1b] hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-[#343536] hover:border-[#1d9bf0]/20 rounded-sm transition-all"
                            >
                              <Eye size={14} />
                            </button>
                            <button 
                              onClick={() => handleDeleteAiInstruction(inst.id)}
                              className="p-2 bg-[#1a1a1b] hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-[#343536] hover:border-[#1d9bf0]/20 rounded-sm transition-all"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {aiInstructions.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-6 py-12 text-center text-[#818384] italic text-xs">
                          O cérebro do Panfilo está vazio. Adicione as primeiras memórias ou instruções.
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
                    <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="relative w-full max-w-2xl bg-[#131314] border border-[#343536] rounded-sm overflow-hidden shadow-2xl">
                      <div className="p-6 border-b border-[#343536] flex items-center justify-between">
                        <div>
                          <h3 className="text-sm font-black text-white tracking-widest uppercase italic">{selectedInstruction ? 'Editar Memória' : 'Nova Instrução de Cérebro'}</h3>
                          <p className="text-[8px] font-black uppercase tracking-widest text-[#818384] mt-1 italic">Isso afetará o comportamento imediato do Panfilo.ai</p>
                        </div>
                        <button onClick={() => setShowInstructionModal(false)} className="p-2 hover:bg-white/10 rounded-full transition-colors text-[#818384]">
                          <X size={20} />
                        </button>
                      </div>
                      <form onSubmit={handleSaveAiInstruction} className="p-6 space-y-4">
                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <label className="text-[8px] font-black uppercase tracking-widest text-[#818384] italic">Título Identificador</label>
                            <input 
                              required
                              type="text" 
                              value={aiInstructionForm.title}
                              onChange={(e) => setAiInstructionForm({...aiInstructionForm, title: e.target.value})}
                              className="w-full px-4 py-2 bg-[#1a1a1b] border border-[#343536] rounded-sm text-sm text-white focus:ring-1 focus:ring-[#1d9bf0]/50 outline-none transition-all"
                              placeholder="Ex: Regra de Visto de Estudo Portugal"
                            />
                          </div>
                          <div className="space-y-2">
                            <label className="text-[8px] font-black uppercase tracking-widest text-[#818384] italic">Categoria Hub</label>
                            <select 
                              required
                              value={aiInstructionForm.category}
                              onChange={(e) => setAiInstructionForm({...aiInstructionForm, category: e.target.value})}
                              className="w-full px-4 py-2 bg-[#1a1a1b] border border-[#343536] rounded-sm text-sm text-white focus:ring-1 focus:ring-[#1d9bf0]/50 outline-none transition-all font-bold"
                            >
                              <option value="general">Instrução Geral (Cérebro)</option>
                              <option value="visa_rule">Regra Legal / Visto</option>
                              <option value="memory">Memória / Histórico</option>
                              <option value="update">Atualização de Sistema</option>
                            </select>
                          </div>
                        </div>

                        <div className="space-y-2">
                          <label className="text-[8px] font-black uppercase tracking-widest text-[#818384] italic">Instrução Detalhada / Conteúdo da Memória</label>
                          <textarea 
                            required
                            value={aiInstructionForm.content}
                            onChange={(e) => setAiInstructionForm({...aiInstructionForm, content: e.target.value})}
                            className="w-full px-4 py-3 bg-[#1a1a1b] border border-[#343536] rounded-sm text-sm text-white focus:ring-1 focus:ring-[#1d9bf0]/50 outline-none min-h-[200px] resize-none transition-all"
                            placeholder="Descreva aqui o que o Panfilo deve saber ou como deve agir..."
                          />
                        </div>

                        <div className="flex items-center gap-3 py-2">
                          <input 
                            type="checkbox"
                            id="is_active_inst"
                            checked={aiInstructionForm.is_active}
                            onChange={(e) => setAiInstructionForm({...aiInstructionForm, is_active: e.target.checked})}
                            className="w-4 h-4 rounded-sm border-[#343536] bg-[#1a1a1b] text-[#1d9bf0] focus:ring-[#1d9bf0]/50"
                          />
                          <label htmlFor="is_active_inst" className="text-xs font-black uppercase tracking-widest text-[#818384] italic">Este conhecimento está ativo e sincronizado</label>
                        </div>

                        <button 
                          type="submit" 
                          disabled={actionLoading}
                          className="w-full py-4 bg-[#1d9bf0] hover:opacity-95 text-black font-black uppercase tracking-widest rounded-sm transition-all disabled:opacity-50 flex items-center justify-center gap-2 active:scale-95 shadow-lg italic text-xs"
                        >
                          {actionLoading ? <Loader2 className="animate-spin" /> : <Zap size={16} />}
                          {selectedInstruction ? 'Sincronizar Atualização' : 'Implantar no Cérebro'}
                        </button>
                      </form>
                    </motion.div>
                  </div>
                )}
              </AnimatePresence>
            </div>
          )}

          {activeTab === 'reports' && (
            <div className="bg-[#131314] border border-[#343536] rounded-sm overflow-hidden shadow-sm">
              <div className="p-8 border-b border-[#343536] flex items-center justify-between bg-gradient-to-r from-[#1d9bf0]/5 to-transparent">
                <div>
                  <h3 className="text-sm font-black text-white tracking-widest uppercase italic">{t('reportsManagement')}</h3>
                  <p className="text-[8px] font-black uppercase tracking-widest text-[#818384] mt-1 opacity-70 italic">{t('reportsManagementDesc')}</p>
                </div>
                <div className="w-10 h-10 rounded-sm bg-[#1d9bf0]/10 flex items-center justify-center text-[#1d9bf0] border border-[#1d9bf0]/20 shadow-lg">
                  <AlertTriangle size={20} />
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#1a1a1b]/60 text-[8px] uppercase tracking-widest font-black text-[#818384] border-b border-[#343536]">
                      <th className="px-8 py-6">{t('reported')}</th>
                      <th className="px-8 py-6">{t('messageReason')}</th>
                      <th className="px-8 py-6">{t('reporter')}</th>
                      <th className="px-8 py-6">{t('status')}</th>
                      <th className="px-8 py-6 text-right">{t('actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#343536]/40 bg-[#1a1a1b]/10">
                    {reports.length === 0 ? (
                      <tr><td colSpan={5} className="px-8 py-12 text-center text-[#818384] italic text-xs">{t('noReportsFound')}</td></tr>
                    ) : (
                      reports.map((report) => (
                        <tr key={report.id} className="hover:bg-white/[0.01] transition-colors group">
                          <td className="px-8 py-6">
                            <div className="font-bold text-xs text-white group-hover:text-[#1d9bf0] transition-colors">{report.reported_user?.full_name}</div>
                            <div className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic">{report.reported_user?.email}</div>
                            {report.reported_user?.status === 'banned' && (
                              <span className="text-[8px] bg-[#1d9bf0]/20 text-[#1d9bf0] px-2 py-0.5 rounded-sm border border-[#1d9bf0]/30 uppercase font-black tracking-widest mt-2 inline-block shadow-sm italic">
                                {t('banned')}
                              </span>
                            )}
                          </td>
                          <td className="px-8 py-6 max-w-xs">
                            <div className="text-xs line-clamp-2 italic text-slate-400 font-medium">
                              {report.message?.type === 'text' ? report.message.text : `[Mídia: ${report.message?.type}]`}
                            </div>
                            <div className="text-[8px] font-black uppercase tracking-widest text-[#818384] mt-2 opacity-50">
                              {new Date(report.created_at).toLocaleString()}
                            </div>
                          </td>
                          <td className="px-8 py-6">
                            <div className="text-xs text-white font-bold">{report.reporter?.full_name}</div>
                            <div className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic">{report.reporter?.email}</div>
                          </td>
                          <td className="px-8 py-6">
                            <span className={cn(
                              "px-3 py-1 rounded-sm text-[8px] font-black uppercase tracking-widest shadow-sm border",
                              report.status === 'pending' ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20" : 
                              report.status === 'resolved' ? "bg-blue-600/10 text-blue-500 border-blue-500/20" : "bg-[#1a1a1b] border-[#343536] text-[#818384]"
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
                                    className="p-2 bg-[#1a1a1b] hover:bg-blue-500/10 text-blue-500 border border-[#343536] rounded-sm transition-all active:scale-90 shadow-sm"
                                    title={t('markAsResolved')}
                                  >
                                    <CheckCircle2 size={16} />
                                  </button>
                                  <button 
                                    onClick={() => handleReportAction(report.id, 'ban', report.reported_user_id)}
                                    className="p-2 bg-[#1a1a1b] hover:bg-[#1d9bf0]/10 text-[#1d9bf0] border border-[#343536] rounded-sm transition-all active:scale-90 shadow-sm"
                                    title={t('banUser')}
                                  >
                                    <AlertCircle size={16} />
                                  </button>
                                  <button 
                                    onClick={() => handleReportAction(report.id, 'dismiss')}
                                    className="p-2 bg-[#1a1a1b] hover:bg-white/5 text-[#818384] border border-[#343536] rounded-sm transition-all active:scale-90"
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
        {selectedAccommodation && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setSelectedAccommodation(null)} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
            <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="relative w-full max-w-3xl bg-[#242526] border border-white/10 rounded-2xl overflow-hidden flex flex-col max-h-[90vh] shadow-2xl">
              <div className="p-8 border-b border-white/10 flex items-center justify-between bg-[#18191a]/30">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 bg-blue-600/20 rounded-2xl flex items-center justify-center border border-blue-500/20 shadow-inner">
                    <Home className="text-blue-500" size={24} />
                  </div>
                  <div>
                    <h3 className="text-2xl font-black tracking-tight text-white">{selectedAccommodation.title}</h3>
                    <p className="text-[10px] text-slate-500 font-black uppercase tracking-widest">{t(selectedAccommodation.property_type)}</p>
                  </div>
                </div>
                <button onClick={() => setSelectedAccommodation(null)} className="p-3 hover:bg-white/5 rounded-full transition-all active:scale-95 text-slate-500 hover:text-white">
                  <XCircle size={28} />
                </button>
              </div>

              <div className="p-8 overflow-y-auto space-y-8 custom-scrollbar bg-[#18191a]/10">
                {/* Images */}
                <div className="grid grid-cols-2 gap-6">
                  {selectedAccommodation.images?.map((img: string, i: number) => (
                    <div key={i} className="aspect-video bg-[#3a3b3c] rounded-2xl overflow-hidden border border-white/5 shadow-md group">
                      <img src={img} alt="" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700" />
                    </div>
                  )) || (
                    <div className="col-span-2 aspect-video bg-[#3a3b3c] rounded-2xl flex items-center justify-center text-slate-500 italic text-sm border border-dashed border-white/10">
                      {t('noImagesAvailable')}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div className="space-y-8">
                    <div>
                      <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-3 block opacity-70">{t('description')}</label>
                      <p className="text-sm leading-relaxed text-slate-300 font-medium">{selectedAccommodation.description}</p>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="p-4 bg-[#3a3b3c]/50 rounded-2xl border border-white/5 shadow-inner">
                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2 block opacity-70">{t('price')}</label>
                        <p className="text-xl font-black text-blue-500">
                          {new Intl.NumberFormat('pt-PT', { style: 'currency', currency: selectedAccommodation.currency || 'EUR' }).format(selectedAccommodation.price)}
                        </p>
                      </div>
                      <div className="p-4 bg-[#3a3b3c]/50 rounded-2xl border border-white/5 shadow-inner">
                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2 block opacity-70">{t('securityDeposit')}</label>
                        <p className="text-xl font-black text-[#1d9bf0]">
                          {selectedAccommodation.security_deposit ? new Intl.NumberFormat('pt-PT', { style: 'currency', currency: selectedAccommodation.currency || 'EUR' }).format(selectedAccommodation.security_deposit) : 'N/A'}
                        </p>
                      </div>
                    </div>

                    <div className="flex gap-4">
                      <div className={cn("flex items-center gap-2 px-4 py-2 rounded-full text-[9px] font-black uppercase tracking-widest border shadow-sm", selectedAccommodation.expenses_included ? "bg-blue-600/10 border-blue-500/20 text-blue-500" : "bg-[#3a3b3c] border-white/10 text-slate-500")}>
                        <CheckCircle2 size={14} /> {t('expensesIncluded')}
                      </div>
                      <div className={cn("flex items-center gap-2 px-4 py-2 rounded-full text-[9px] font-black uppercase tracking-widest border shadow-sm", selectedAccommodation.rental_contract ? "bg-blue-600/10 border-blue-500/20 text-blue-500" : "bg-[#3a3b3c] border-white/10 text-slate-500")}>
                        <FileText size={14} /> {t('rentalContract')}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-8">
                    <div>
                      <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-3 block opacity-70">{t('location')}</label>
                      <div className="flex items-center gap-3 text-sm text-white font-bold bg-[#3a3b3c]/30 p-4 rounded-2xl border border-white/5 shadow-inner">
                        <MapPin size={20} className="text-blue-500" />
                        <span>{selectedAccommodation.location_city}, {selectedAccommodation.location_country}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="flex items-center gap-4 p-4 bg-[#3a3b3c]/30 rounded-2xl border border-white/5 shadow-sm">
                        <div className="w-10 h-10 bg-blue-600/10 rounded-xl flex items-center justify-center text-blue-500">
                          <Bed size={20} />
                        </div>
                        <div>
                          <p className="text-[10px] text-slate-500 uppercase font-black tracking-tighter opacity-70">{t('rooms')}</p>
                          <p className="font-black text-white">{selectedAccommodation.rooms}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-4 p-4 bg-[#3a3b3c]/30 rounded-2xl border border-white/5 shadow-sm">
                        <div className="w-10 h-10 bg-blue-600/10 rounded-xl flex items-center justify-center text-blue-500">
                          <Bath size={20} />
                        </div>
                        <div>
                          <p className="text-[10px] text-slate-500 uppercase font-black tracking-tighter opacity-70">{t('bathrooms')}</p>
                          <p className="font-black text-white">{selectedAccommodation.bathrooms}</p>
                        </div>
                      </div>
                    </div>

                    <div className="p-6 bg-blue-600/5 border border-blue-500/20 rounded-2xl space-y-6 shadow-lg">
                      <label className="text-[10px] font-black text-blue-500 uppercase tracking-widest block">{t('owner')}</label>
                      <div className="flex items-center gap-4">
                        <div className="w-14 h-14 rounded-full bg-[#3a3b3c] border-2 border-white/10 overflow-hidden shadow-md">
                          <Avatar src={selectedAccommodation.owner?.avatar_url} className="w-full h-full" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-black text-white truncate">{selectedAccommodation.owner?.full_name}</p>
                          <p className="text-[10px] font-medium text-slate-500 uppercase tracking-tight truncate">{selectedAccommodation.owner?.email}</p>
                        </div>
                      </div>
                      <div className="flex gap-3 pt-2">
                        <button 
                          onClick={() => { setSelectedUser(selectedAccommodation.owner); setSelectedAccommodation(null); setAdminMessage(''); }}
                          className="flex-1 py-3 bg-blue-600 hover:bg-blue-700 text-black rounded-xl text-[10px] font-black uppercase tracking-widest transition-all flex items-center justify-center gap-2 active:scale-95 shadow-lg"
                        >
                          <MessageSquare size={16} /> {t('sendMessage')}
                        </button>
                        <Link 
                          to={`/profile/${selectedAccommodation.owner?.id}`}
                          className="flex-1 py-3 bg-[#3a3b3c] hover:bg-[#4a4b4c] text-white rounded-xl text-[10px] font-black uppercase tracking-widest transition-all flex items-center justify-center gap-2 active:scale-95 border border-white/5 shadow-sm"
                        >
                          <User size={16} /> {t('viewProfile')}
                        </Link>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-8 bg-[#18191a]/40 flex items-center gap-6 border-t border-white/10 shadow-inner">
                <button 
                  disabled={actionLoading} 
                  onClick={() => handleAccommodationAction(selectedAccommodation.id, 'rejected')} 
                  className="flex-1 py-5 bg-[#3a3b3c] hover:bg-[#1d9bf0]/10 text-slate-400 hover:text-[#1d9bf0] font-black uppercase tracking-widest rounded-2xl transition-all flex items-center justify-center gap-3 border border-white/10 active:scale-95 text-[10px]"
                >
                  <XCircle size={20} /> {t('reject')}
                </button>
                <button 
                  disabled={actionLoading} 
                  onClick={() => handleAccommodationAction(selectedAccommodation.id, 'active')} 
                  className="flex-[2] py-5 bg-blue-600 text-black font-black uppercase tracking-widest rounded-2xl hover:bg-blue-700 transition-all flex items-center justify-center gap-3 active:scale-95 shadow-xl text-[10px]"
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
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="relative w-full max-w-md bg-[#242526] border border-white/10 rounded-2xl p-8 shadow-2xl">
              <h3 className="text-2xl font-black tracking-tight text-white mb-6 leading-tight">{t('deactivate')} {deactivationType}</h3>
              <div className="space-y-8">
                <div className="space-y-3">
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2 block opacity-70">{t('duration')} (Months)</label>
                  <select 
                    value={deactivationMonths} 
                    onChange={(e) => setDeactivationMonths(parseInt(e.target.value))}
                    className="w-full px-5 py-4 bg-[#3a3b3c] border border-white/10 rounded-xl text-sm text-white focus:outline-none focus:ring-2 focus:ring-red-500/50 transition-all shadow-inner appearance-none cursor-pointer"
                  >
                    {[1, 2, 3, 4].map(m => <option key={m} value={m} className="bg-[#242526]">{m} {t('month')}{m > 1 ? 's' : ''}</option>)}
                  </select>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block opacity-70">{t('reason')}</label>
                      <button 
                        onClick={() => sendMessage(targetOwnerId || targetId!)}
                        disabled={!adminMessage.trim() || actionLoading}
                        className="text-[10px] font-black text-blue-500 uppercase tracking-widest hover:text-blue-400 transition-colors flex items-center gap-2"
                      >
                        <Send size={14} /> {t('sendAsDirectMessage')}
                      </button>
                  </div>
                  <textarea 
                    value={adminMessage} 
                    onChange={(e) => setAdminMessage(e.target.value)}
                    className="w-full px-5 py-4 bg-[#3a3b3c] border border-white/10 rounded-xl text-sm text-white focus:outline-none focus:ring-2 focus:ring-red-500/50 transition-all resize-none h-32 shadow-inner placeholder:text-slate-500 placeholder:italic"
                    placeholder={t('writeReason')}
                  />
                </div>
                <div className="flex gap-4 pt-4">
                  <button onClick={() => setShowDeactivateModal(false)} className="flex-1 py-4 bg-[#3a3b3c] hover:bg-[#4a4b4c] text-white rounded-xl font-black uppercase tracking-widest text-[10px] transition-all active:scale-95 border border-white/5 shadow-sm">{t('cancel')}</button>
                  <button onClick={confirmDeactivation} disabled={actionLoading} className="flex-1 py-4 bg-[#1d9bf0] hover:bg-red-700 text-black font-black uppercase tracking-widest text-[10px] rounded-xl transition-all flex items-center justify-center gap-3 active:scale-95 shadow-lg">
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
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="relative w-full max-w-2xl bg-[#242526] border border-white/10 rounded-2xl flex flex-col h-[80vh] overflow-hidden shadow-2xl">
              {/* Header */}
              <div className="p-6 border-b border-white/10 flex items-center justify-between bg-[#18191a]/30">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 bg-blue-600 rounded-full flex items-center justify-center font-black text-black shadow-lg">
                    {selectedUser?.full_name?.charAt(0) || '?'}
                  </div>
                  <div>
                    <h3 className="font-black text-white">{selectedUser?.full_name || 'User'}</h3>
                    <p className="text-[10px] text-blue-500 font-black uppercase tracking-widest">{t('directChat')}</p>
                  </div>
                </div>
                <button onClick={() => setSelectedUser(null)} className="p-2 hover:bg-white/5 rounded-full transition-colors text-slate-500 hover:text-white">
                  <XCircle size={28} />
                </button>
              </div>

              {/* Chat Area */}
              <div className="flex-1 overflow-y-auto p-6 space-y-6 scrollbar-hide bg-[#18191a]/10">
                {messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-slate-500 space-y-4">
                    <MessageSquare size={64} className="opacity-10" />
                    <p className="text-sm font-black uppercase tracking-widest opacity-50 italic">{t('noMessagesYet')}</p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMe = msg.sender_id !== selectedUser.id;
                    return (
                      <div key={msg.id} className={cn("flex", isMe ? "justify-end" : "justify-start")}>
                        <div className={cn(
                          "max-w-[80%] p-4 rounded-2xl space-y-2 shadow-md relative",
                          isMe ? "bg-blue-600 text-black rounded-tr-none px-5" : "bg-[#3a3b3c] border border-white/5 rounded-tl-none px-5"
                        )}>
                            <p className={cn("text-[9px] font-black uppercase tracking-widest", isMe ? "text-white/70" : "text-blue-500")}>
                              {isMe ? t('teamLabel') : selectedUser.full_name}
                            </p>
                          {msg.image_url && (
                             <div className="rounded-xl overflow-hidden border border-white/5 mb-2 bg-black/20">
                              <img src={msg.image_url} alt="Sent" className="max-w-full rounded-xl cursor-pointer hover:scale-105 transition-transform duration-500" onClick={() => window.open(msg.image_url, '_blank')} />
                            </div>
                          )}
                          {msg.message && <p className="text-sm leading-relaxed font-medium">{msg.message}</p>}
                          <p className={cn("text-[8px] uppercase tracking-widest font-black opacity-50", isMe ? "text-right" : "text-left")}>
                            {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Input Area */}
              <div className="p-6 border-t border-white/10 bg-[#18191a]/30">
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
                      className="w-full px-5 py-4 bg-[#3a3b3c] border border-white/10 rounded-2xl text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all resize-none pr-12 shadow-inner placeholder:text-slate-500 placeholder:italic"
                      rows={1}
                      placeholder={t('writeMessage')}
                    />
                    <label className="absolute right-3 bottom-3 p-2 hover:bg-white/10 rounded-xl cursor-pointer transition-all active:scale-95">
                      <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} disabled={uploadingImage} />
                      {uploadingImage ? <Loader2 className="animate-spin text-blue-500" size={20} /> : <ImageIcon size={20} className="text-slate-500" />}
                    </label>
                  </div>
                  <button 
                    onClick={() => sendMessage(selectedUser.id)} 
                    disabled={actionLoading || (!adminMessage.trim() && !uploadingImage)} 
                    className="p-4 bg-blue-600 hover:bg-blue-700 text-black rounded-2xl shadow-lg transition-all flex items-center justify-center disabled:opacity-50 active:scale-90"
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
            <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="relative w-full max-w-2xl bg-[#242526] border border-white/10 rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
              <div className="p-8 border-b border-white/10 flex items-center justify-between bg-[#18191a]/30">
                <h3 className="text-2xl font-black tracking-tight text-white">{selectedProfile.business_name}</h3>
                <button onClick={() => setSelectedProfile(null)} className="p-3 hover:bg-white/5 rounded-full transition-all active:scale-95 text-slate-500 hover:text-white">
                  <XCircle size={28} />
                </button>
              </div>
              <div className="p-8 max-h-[60vh] overflow-y-auto space-y-8 custom-scrollbar bg-[#18191a]/10 flex-1">
                <div className="grid grid-cols-2 gap-8">
                  <div className="p-4 bg-[#3a3b3c]/30 rounded-2xl border border-white/5 shadow-inner">
                    <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2 block opacity-70">{t('category')}</label>
                    <div className="flex flex-wrap gap-2 mt-1">
                      {selectedProfile.categories?.map((catKey: string) => (
                        <span key={catKey} className="text-xs font-black text-blue-500 bg-blue-500/10 px-2 py-0.5 rounded border border-blue-500/20">
                          {t(catKey)}
                        </span>
                      )) || (
                        <p className="font-black text-blue-500">{translateValue(selectedProfile.category)}</p>
                      )}
                    </div>
                  </div>
                  <div className="p-4 bg-[#3a3b3c]/30 rounded-2xl border border-white/5 shadow-inner">
                    <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2 block opacity-70">{t('owner')}</label>
                    <p className="font-black text-white">{selectedProfile.owner?.full_name}</p>
                  </div>
                  <div className="col-span-2 p-4 bg-[#3a3b3c]/30 rounded-2xl border border-white/5 shadow-inner">
                    <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2 block opacity-70">{t('address')}</label>
                    <p className="text-sm text-slate-300 font-medium">{selectedProfile.address}</p>
                  </div>
                  <div className="col-span-2 p-4 bg-[#3a3b3c]/30 rounded-2xl border border-white/5 shadow-inner">
                    <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2 block opacity-70">{t('bio')}</label>
                    <p className="text-sm text-slate-300 font-medium leading-relaxed">{selectedProfile.bio}</p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-6">
                  <div className="space-y-3">
                    <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block opacity-70">{t('logo')}</label>
                    <div className="h-40 bg-[#3a3b3c] rounded-2xl overflow-hidden border border-white/5 shadow-md group">
                      <img src={selectedProfile.logo_url || undefined} alt="Logo" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700" />
                    </div>
                  </div>
                  <div className="space-y-3">
                    <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block opacity-70">{t('cover')}</label>
                    <div className="h-40 bg-[#3a3b3c] rounded-2xl overflow-hidden border border-white/5 shadow-md group">
                      <img src={selectedProfile.cover_url || undefined} alt="Cover" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700" />
                    </div>
                  </div>
                </div>
                <div className="space-y-4 pt-8 border-t border-white/10">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block opacity-70">{t('adminMessage')}</label>
                    <button 
                      onClick={() => sendMessage(selectedProfile.owner_id)}
                      disabled={!adminMessage.trim() || actionLoading}
                      className="text-[10px] font-black text-blue-500 uppercase tracking-widest hover:text-blue-400 transition-colors flex items-center gap-2"
                    >
                      <Send size={16} /> {t('sendAsDirectMessage')}
                    </button>
                  </div>
                  <textarea value={adminMessage} onChange={(e) => setAdminMessage(e.target.value)} placeholder={t('writeMessage')} className="w-full px-5 py-4 bg-[#3a3b3c] border border-white/10 rounded-2xl text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all resize-none shadow-inner h-24 placeholder:text-slate-500 placeholder:italic" />
                </div>
              </div>
              <div className="p-8 bg-[#18191a]/30 border-t border-white/5 flex gap-4">
                <button 
                   onClick={() => handleDeactivate('business', selectedProfile.id, selectedProfile.owner_id)}
                   className="flex-1 py-4 bg-[#3a3b3c] hover:bg-[#1d9bf0]/10 text-slate-400 hover:text-[#1d9bf0] rounded-2xl font-black uppercase tracking-widest text-[10px] transition-all border border-white/10 active:scale-95"
                >
                  <XCircle size={18} className="inline mr-2" /> {t('deactivate')}
                </button>
                <button 
                  onClick={() => handleAction(selectedProfile.id, 'active')}
                  disabled={actionLoading}
                  className="flex-[2] py-4 bg-blue-600 hover:bg-blue-700 text-black rounded-2xl font-black uppercase tracking-widest text-[10px] transition-all shadow-lg active:scale-95"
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
              className="bg-[#242526] border border-white/10 rounded-2xl w-full max-w-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
            >
              <div className="p-8 border-b border-white/5 flex items-center justify-between bg-[#18191a]/50">
                <div>
                  <h3 className="text-xl font-bold text-white">Criar Nova Publicidade</h3>
                  <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 mt-1">Configure os parâmetros do seu anúncio segmentado</p>
                </div>
                <button 
                  onClick={() => setShowCreatePublicityModal(false)}
                  className="p-3 hover:bg-white/5 rounded-xl transition-all"
                >
                  <Plus size={20} className="rotate-45" />
                </button>
              </div>

              <div className="p-8 space-y-8 overflow-y-auto">
                <div className="grid grid-cols-2 gap-6">
                  <div className="space-y-3">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">Posicionamento</label>
                    <div className="grid grid-cols-1 p-1 bg-[#18191a] rounded-xl border border-white/5">
                      <button
                        onClick={() => setPublicityPlacement('cover')}
                        className="py-2 text-[10px] font-black uppercase tracking-widest rounded-lg transition-all bg-blue-600 text-black shadow-lg"
                      >
                        Capa de Perfil
                      </button>
                    </div>
                  </div>
                  <div className="space-y-3">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">Tipo de Conteúdo</label>
                    <div className="grid grid-cols-2 gap-2 p-1 bg-[#18191a] rounded-xl border border-white/5">
                      {['image', 'text'].map((t) => (
                        <button
                          key={t}
                          onClick={() => setPublicityType(t as any)}
                          className={cn(
                            "py-2 text-[10px] font-black uppercase tracking-widest rounded-lg transition-all",
                            publicityType === t ? "bg-blue-600 text-black shadow-lg" : "text-slate-500 hover:text-black"
                          )}
                        >
                          {t === 'image' ? 'Imagem' : 'Escrita'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-6 bg-[#18191a]/30 p-6 rounded-2xl border border-white/5">
                  <div className="space-y-3">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">Título do Anúncio</label>
                    <input 
                      type="text" 
                      value={publicityTitle} 
                      onChange={(e) => setPublicityTitle(e.target.value)}
                      className="w-full bg-[#18191a] border border-white/10 rounded-xl p-4 text-sm font-medium outline-none focus:border-blue-500 transition-all shadow-inner"
                      placeholder="Ex: Oferta Especial de Viagem"
                    />
                  </div>

                  {publicityType === 'image' ? (
                    <div className="space-y-4">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">Upload de Imagem</label>
                      <div className="relative group cursor-pointer">
                        <input 
                          type="file" 
                          accept="image/*" 
                          onChange={handlePublicityImageUpload}
                          className="absolute inset-0 opacity-0 cursor-pointer z-10" 
                        />
                        <div className="h-48 border-2 border-dashed border-white/10 rounded-2xl flex flex-col items-center justify-center gap-3 transition-all group-hover:border-blue-500/50 bg-[#18191a]/50 text-center">
                          {publicityImage ? (
                            <img src={publicityImage} className="w-full h-full object-cover rounded-xl" />
                          ) : (
                            <>
                              <div className="w-12 h-12 rounded-xl bg-blue-600/10 flex items-center justify-center text-blue-500">
                                <Plus size={24} />
                              </div>
                              <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 px-4">Clique para selecionar imagem</p>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">Conteúdo / Descrição</label>
                      <textarea 
                        value={publicityContent} 
                        onChange={(e) => setPublicityContent(e.target.value)}
                        className="w-full bg-[#18191a] border border-white/10 rounded-xl p-4 text-sm font-medium outline-none focus:border-blue-500 transition-all shadow-inner h-32 resize-none"
                        placeholder="Descreva sua oferta ou mensagem..."
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">Código ID (Botão)</label>
                      <input 
                        type="text" 
                        value={publicityCodeRef} 
                        onChange={(e) => setPublicityCodeRef(e.target.value)}
                        className="w-full bg-[#18191a] border border-white/10 rounded-xl p-3 text-xs font-bold outline-none focus:border-blue-500"
                        placeholder="Ex: PROMO20"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">Link Externo</label>
                      <input 
                        type="text" 
                        value={publicityLink} 
                        onChange={(e) => setPublicityLink(e.target.value)}
                        className="w-full bg-[#18191a] border border-white/10 rounded-xl p-3 text-xs outline-none focus:border-blue-500"
                        placeholder="https://exemplo.com"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-6">
                  <h4 className="text-xs font-black uppercase tracking-widest text-white flex items-center gap-2">
                    <Globe size={14} className="text-blue-500" /> Segmentação Geográfica
                  </h4>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">Continente</label>
                      <select 
                        value={publicityTargetContinent}
                        onChange={(e) => handleContinentChangeForPublicity(e.target.value)}
                        className="w-full bg-[#18191a] border border-white/10 rounded-xl p-3 text-xs outline-none focus:border-blue-500 appearance-none font-bold"
                      >
                        <option value="">Todos os Continentes</option>
                        {continents.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                      </select>
                    </div>
                    <div className="space-y-2">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">País</label>
                      <select 
                        value={publicityTargetCountry}
                        disabled={!publicityTargetContinent}
                        onChange={(e) => setPublicityTargetCountry(e.target.value)}
                        className="w-full bg-[#18191a] border border-white/10 rounded-xl p-3 text-xs outline-none focus:border-blue-500 appearance-none font-bold disabled:opacity-50"
                      >
                        <option value="">Todos os Países</option>
                        {countries.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                      </select>
                    </div>
                  </div>
                </div>

                <div className="space-y-6">
                  <h4 className="text-xs font-black uppercase tracking-widest text-white flex items-center gap-2">
                    <Clock size={14} className="text-blue-500" /> Duração da Campanha
                  </h4>
                  <div className="grid grid-cols-4 gap-3">
                    {[4, 10, 20, 30].map((days) => (
                      <button
                        key={days}
                        onClick={() => setPublicityDuration(days)}
                        className={cn(
                          "py-4 rounded-xl border font-black uppercase tracking-widest text-[10px] transition-all",
                          publicityDuration === days ? "bg-blue-600 text-black border-blue-500 shadow-lg shadow-blue-600/20" : "bg-[#18191a] text-slate-500 border-white/5 hover:border-white/20"
                        )}
                      >
                        {days} Dias
                      </button>
                    ))}
                  </div>
                </div>

              </div>

              <div className="p-8 bg-[#18191a] flex items-center justify-end gap-4 border-t border-white/5">
                <button 
                  onClick={() => setShowCreatePublicityModal(false)}
                  className="px-6 py-3 text-[10px] font-black uppercase tracking-widest text-slate-500 hover:text-white transition-all shadow-none"
                >
                  Cancelar
                </button>
                <button 
                  onClick={handleCreatePublicity}
                  className="px-10 py-3 bg-blue-600 text-black font-black uppercase tracking-widest text-[10px] rounded-xl hover:bg-blue-700 transition-all shadow-lg active:scale-95"
                >
                  Publicar Anúncio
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
