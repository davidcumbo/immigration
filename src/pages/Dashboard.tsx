import React, { useState, useEffect, useRef } from 'react';
import { openSafeExternalUrl } from '../lib/safeUrl';
import { LayoutDashboard, Briefcase, Calendar, MessageSquare, Settings, LogOut, Plus, ChevronRight, Clock, CheckCircle2, AlertCircle, Send, Image as ImageIcon, Loader2, XCircle, Shield, Video, Check, X, PlusCircle, Zap, Package, FileText, BarChart2, Star, Building2, Trash2, Edit3, User } from 'lucide-react';
import { InteractiveMenuEditor } from '../components/InteractiveMenuEditor';
import { InteractiveMenuData, toImmigrationFeatures } from '../components/InteractiveMenu';
import { DashboardSkeleton, Skeleton, MessageSkeleton } from '../components/ui/Skeleton';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { Link, useNavigate } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { uploadToR2 } from '../lib/storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { QUERY_TIMING } from '../lib/queryPolicy';
import { publicContentQueryOptions } from '../lib/queryOptions';
import { queryKeys } from '../lib/queryKeys';

// Shape returned by the `get_user_stats` RPC.
interface UserStats {
  bookings?: number;
  messages?: number;
  groups?: number;
}

export function Dashboard() {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [user, setUser] = useState<any>(null);
  const [showChat, setShowChat] = useState(false);
  const [messages, setMessages] = useState<any[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [adminId, setAdminId] = useState<string | null>(null);
  const [isSavingMenu, setIsSavingMenu] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const [activeTab, setActiveTab] = useState<'user' | 'professional'>('user');
  const [professionalSubTab, setProfessionalSubTab] = useState<'services' | 'bookings' | 'menu'>('services');
  const [showCreateService, setShowCreateService] = useState(false);
  const [showMenuEditor, setShowMenuEditor] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [newService, setNewService] = useState({
    name: '',
    description: '',
    price: '',
    currency: 'Euro',
    durationUnit: 'minutes',
    durationValue: '45',
    availableDays: [] as string[],
    availableHours: [] as string[]
  });

  async function fetchAdminId() {
    // The admin is edximmigration7@gmail.com
    const { data, error } = await supabase
      .from('profiles')
      .select('id')
      .eq('email', 'edximmigration7@gmail.com')
      .single();
    
    if (data) setAdminId(data.id);
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('chat') === 'true') {
      setShowChat(true);
    }
    if (params.get('tab') === 'professional') {
      setActiveTab('professional');
    }
    const sub = params.get('sub');
    if (sub === 'services' || sub === 'bookings' || sub === 'menu') {
      setProfessionalSubTab(sub);
    }
  }, []);

  useEffect(() => {
    const getUser = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      setUser(user);
      if (user) {
        fetchAdminId();
      }
    };
    getUser();
  }, []);

  const { data: businessProfile } = useQuery({
    queryKey: ['business-profile', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('business_profiles')
        .select('id, name, business_name, categories, is_verified, public_id')
        .eq('owner_id', user.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!user?.id,
    staleTime: QUERY_TIMING.stableStaleTime,
  });

  const businessDisplayName =
    businessProfile?.name
    || businessProfile?.business_name
    || (t('business') || 'Negocio');
  // get_user_stats is a plpgsql function returning json_build_object(bookings, messages, groups),
  // so the generated type is the opaque `Json` — narrow it to the shape the RPC actually returns.
  const { data: stats, isLoading: loadingStats } = useQuery<UserStats>({
    queryKey: ['user-stats', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_user_stats', { p_user_id: user.id });
      if (error) throw error;
      return (data ?? {}) as UserStats;
    },
    enabled: !!user?.id,
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
  });

  useEffect(() => {
    if (showChat && user && adminId) {
      fetchMessages();
      
      const subscription = supabase
        .channel('user_chat')
        .on('postgres_changes', { 
          event: 'INSERT', 
          schema: 'public', 
          table: 'admin_user_messages',
          filter: `or(sender_id.eq.${user.id},receiver_id.eq.${user.id})`
        }, (payload) => {
          setMessages(prev => [...prev, payload.new]);
        })
        .subscribe();

      return () => {
        // Realtime channel — removeChannel deregisters as well as closing.
        void supabase.removeChannel(subscription);
      };
    }
  }, [showChat, user, adminId]);

  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  const fetchMessages = async () => {
    if (!user || !adminId) return;
    try {
      setLoadingMessages(true);
      const { data, error } = await supabase
        .from('admin_user_messages')
        .select('*')
        .or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`)
        .order('created_at', { ascending: true });
      
      if (error) throw error;
      setMessages(data || []);
    } catch (err) {
      console.error('Error fetching messages:', err);
    } finally {
      setLoadingMessages(false);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user || !adminId) return;

    try {
      setUploadingImage(true);
      const { url: publicUrl } = await uploadToR2('chat_images', file);
      await sendMessage(publicUrl);
    } catch (err) {
      console.error('Error uploading image:', err);
      addToast(t('errorUploadingImage'), 'error');
    } finally {
      setUploadingImage(false);
    }
  };

  const sendMessage = async (imageUrl?: string) => {
    if (!newMessage.trim() && !imageUrl) return;
    if (!user || !adminId) return;

    try {
      const { error } = await supabase.from('admin_user_messages').insert({
        sender_id: user.id,
        receiver_id: adminId,
        message: newMessage,
        image_url: imageUrl
      });

      if (error) throw error;
      setNewMessage('');
    } catch (err) {
      console.error('Error sending message:', err);
    }
  };

  const { data: services = [] } = useQuery({
    queryKey: ['business-services', businessProfile?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('services')
        .select('id, title, description, price, currency, duration, status')
        .eq('business_id', businessProfile.id);
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!businessProfile?.id,
    staleTime: QUERY_TIMING.standardStaleTime,
  });
  const { data: bookings = [] } = useQuery({
    queryKey: ['business-bookings', businessProfile?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('bookings')
        .select('id, status, booking_date, booking_time, user_id, service_id, user:profiles(full_name, avatar_url), service:services(title)')
        .eq('business_id', businessProfile.id)
        .order('booking_date', { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!businessProfile?.id,
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
  });
  const handleCreateService = async () => {
    if (!newService.name || !newService.price || !businessProfile) return;
    try {
      setIsSubmitting(true);
      const durationLabel = newService.durationUnit === 'minutes' ? t('minutes').toLowerCase() : 
                           newService.durationUnit === 'hours' ? t('hours').toLowerCase() :
                           newService.durationUnit === 'days' ? (t('days') || 'Dias').toLowerCase() :
                           (t('months') || 'Meses').toLowerCase();
      
      const duration = `${newService.durationValue} ${durationLabel}`;
      
      const { error } = await supabase
        .from('services')
        .insert({
          business_id: businessProfile.id,
          title: newService.name,
          description: newService.description,
          price: Number(newService.price),
          currency: newService.currency,
          duration: duration,
          available_days: newService.availableDays,
          available_hours: newService.availableHours
        });

      if (error) throw error;
      setShowCreateService(false);
      setNewService({ 
        name: '', 
        description: '', 
        price: '', 
        currency: 'Euro', 
        durationUnit: 'minutes', 
        durationValue: '45', 
        availableDays: [], 
        availableHours: [] 
      });
      addToast(t('serviceCreated'), 'success');
      queryClient.invalidateQueries({ queryKey: ['business-services'] });
    } catch (err) {
      console.error('Error creating service:', err);
      addToast(t('errorCreatingService'), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const MY_BUSINESS_PAGES = businessProfile ? [
    {
      id: businessProfile.id,
      name: businessDisplayName,
      status: businessProfile.is_verified ? 'VIVO' : t('pending'),
      category: businessProfile.categories?.[0] || 'Especialista',
      id_code: `s/${businessProfile.public_id || businessDisplayName.toLowerCase().replace(/\s+/g, '')}`
    }
  ] : [];

  const updateBookingStatus = async (bookingId: string, status: string) => {
    try {
      const { error } = await supabase
        .from('bookings')
        .update({ status })
        .eq('id', bookingId);
      if (error) throw error;
      addToast(t('statusUpdated'), 'success');
      queryClient.invalidateQueries({ queryKey: ['business-bookings'] });
    } catch (err) {
      addToast(t('errorUpdatingStatus'), 'error');
    }
  };

  const averageRating = 5.0; // Mocked for now

  const { data: interactiveMenu } = useQuery({
    ...publicContentQueryOptions(),
    queryKey: queryKeys.business.interactiveMenu(businessProfile?.id ?? ''),
    queryFn: async () => {
      const { data: menuData, error: menuError } = await supabase
        .from('interactive_menus')
        .select('*')
        .eq('business_id', businessProfile.id)
        .maybeSingle();

      if (menuError) throw menuError;
      if (!menuData) return null;

      const [servicesRes, packagesRes] = await Promise.all([
        supabase.from('menu_services').select('*').eq('menu_id', menuData.id),
        supabase.from('menu_packages').select('*').eq('menu_id', menuData.id)
      ]);

      return {
        id: menuData.id,
        business_id: menuData.business_id,
        description: menuData.description,
        color: menuData.color,
        checklist: menuData.checklist || [],
        immigrationFeatures: toImmigrationFeatures(menuData.immigration_features),
        services: servicesRes.data || [],
        packages: packagesRes.data || []
      } as InteractiveMenuData;
    },
    enabled: !!businessProfile?.id,
  });

  if (!user || loadingStats) {
    return (
      <div className="min-h-screen bg-background px-4 py-4 pb-20 text-foreground sm:px-6 md:p-6 lg:p-8">
        <DashboardSkeleton />
      </div>
    );
  }

  const handleSaveMenu = async (menuData: InteractiveMenuData) => {
    try {
      setIsSavingMenu(true);
      const { data: savedMenu, error: menuError } = await supabase
        .from('interactive_menus')
        .upsert({
          business_id: businessProfile.id,
          description: menuData.description,
          color: menuData.color,
          checklist: menuData.checklist,
          immigration_features: menuData.immigrationFeatures,
          updated_at: new Date().toISOString()
        }, { onConflict: 'business_id' })
        .select()
        .single();

      if (menuError) throw menuError;

      const currentServiceIds = menuData.services.map(s => s.id).filter(id => id.length > 10);
      if (currentServiceIds.length > 0) {
        await supabase.from('menu_services').delete().eq('menu_id', savedMenu.id).not('id', 'in', `(${currentServiceIds.join(',')})`);
      } else {
        await supabase.from('menu_services').delete().eq('menu_id', savedMenu.id);
      }

      const servicesToUpsert = menuData.services.map(s => ({
        ...(s.id.length > 10 ? { id: s.id } : {}),
        menu_id: savedMenu.id,
        name: s.name,
        price: s.price,
        currency: s.currency,
        description: s.description,
        includes: s.includes,
        steps: s.steps,
        time: s.time,
        requirements: s.requirements,
        urgency_level: s.urgencyLevel || 'standard'
      }));

      const currentPackageIds = menuData.packages.map(p => p.id).filter(id => id.length > 10);
      if (currentPackageIds.length > 0) {
        await supabase.from('menu_packages').delete().eq('menu_id', savedMenu.id).not('id', 'in', `(${currentPackageIds.join(',')})`);
      } else {
        await supabase.from('menu_packages').delete().eq('menu_id', savedMenu.id);
      }

      const packagesToUpsert = menuData.packages.map(p => ({
        ...(p.id.length > 10 ? { id: p.id } : {}),
        menu_id: savedMenu.id,
        name: p.name,
        price: p.price,
        currency: p.currency,
        benefits: p.benefits,
        type: p.type,
        description: p.description,
        focus: p.focus
      }));

      if (servicesToUpsert.length > 0) {
        await supabase.from('menu_services').upsert(servicesToUpsert);
      }
      if (packagesToUpsert.length > 0) {
        await supabase.from('menu_packages').upsert(packagesToUpsert);
      }
      
      setShowMenuEditor(false);
      addToast(t('menuSaved'), 'success');
      queryClient.invalidateQueries({ queryKey: queryKeys.business.interactiveMenu(businessProfile?.id ?? '') });
    } catch (err) {
      console.error('Error saving menu:', err);
      addToast(t('errorSavingMenu'), 'error');
    } finally {
      setIsSavingMenu(false);
    }
  };

  const USER_STATS = [
    { label: t('bookings'), value: (stats?.bookings || 0).toString(), icon: Calendar, color: 'text-blue-500' },
    { label: t('messages'), value: (stats?.messages || 0).toString(), icon: MessageSquare, color: 'text-blue-500' },
    { label: t('groups'), value: (stats?.groups || 0).toString(), icon: LayoutDashboard, color: 'text-accent' },
  ];

  const RECENT_BOOKINGS = [
    // Mock for now as bookings table doesn't exist
    { id: '1', specialist: t('globalVisaExperts'), date: 'Mar 25, 2026', time: '10:00 AM', status: 'approved' },
  ];

  return (
    <div className="min-h-screen overflow-x-hidden bg-background px-4 py-4 pb-20 text-foreground sm:px-6 md:p-6 lg:p-8">
      {/* Tab Switcher if has Business Profile */}
      {businessProfile && (
        <div className="max-w-6xl mx-auto flex items-center gap-1 overflow-x-auto scrollbar-hide border-b border-border mb-12">
          {([
            { id: 'user', label: t('clientDashboard'), icon: User },
            { id: 'professional', label: t('professionalPanel'), icon: Briefcase },
          ] as { id: typeof activeTab; label: string; icon: typeof User }[]).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "shrink-0 flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 -mb-px transition-colors whitespace-nowrap",
                activeTab === tab.id
                  ? "border-accent text-accent"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              <tab.icon size={14} />
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {activeTab === 'professional' && businessProfile ? (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-6xl mx-auto"
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12 border-b border-border pb-8 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-1/4 h-full bg-gradient-to-l from-accent/5 to-transparent pointer-events-none" />
            <div className="flex items-center gap-5">
              <div className="p-4 bg-accent/10 text-accent rounded-sm border border-accent/20">
                <LayoutDashboard size={28} />
              </div>
              <div>
                <h1 className="text-base font-semibold text-foreground">{t('professionalPanel')}</h1>
                <div className="flex items-center gap-2 mt-2">
                  <div className="w-2 h-2 bg-accent rounded-full animate-pulse" />
                  <p className="text-sm text-muted-foreground font-semibold opacity-85">{businessDisplayName}</p>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <button 
                onClick={() => navigate('/specialist-settings')}
                className="px-6 py-4 bg-surface hover:bg-surface-2 text-foreground rounded-sm font-semibold text-sm transition-all border border-border flex items-center gap-2"
              >
                <Settings size={14} /> {t('settingsLabel')}
              </button>
              <button 
                onClick={() => navigate(`/specialists/${businessProfile.id}`)}
                className="px-8 py-4 bg-accent text-accent-foreground hover:opacity-90 rounded-sm font-semibold text-sm transition-all active:scale-95"
              >
                {t('viewPublicPage')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-6 mb-12">
            <div 
              onClick={() => setProfessionalSubTab('services')}
              className={cn(
                "bg-surface border rounded-sm p-6 group transition-all cursor-pointer",
                professionalSubTab === 'services' ? "border-accent bg-accent/5" : "border-border hover:border-accent/30"
              )}
            >
              <div className="p-3 bg-accent/10 text-accent w-fit rounded-sm border border-accent/20 mb-6 group-hover:scale-105 transition-transform text-left">
                <Zap size={20} />
              </div>
              <div className="font-sans text-3xl font-semibold mb-1 text-left">{services?.length || 0}</div>
              <div className="text-xs text-muted-foreground font-semibold text-left">{t('services') || t('servicesLabel')}</div>
            </div>
            <div 
              onClick={() => setProfessionalSubTab('bookings')}
              className={cn(
                "bg-surface border rounded-sm p-6 group transition-all cursor-pointer",
                professionalSubTab === 'bookings' ? "border-accent bg-accent/5" : "border-border hover:border-accent/30"
              )}
            >
              <div className="p-3 bg-accent/10 text-accent w-fit rounded-sm border border-accent/20 mb-6 group-hover:scale-105 transition-transform text-left">
                <Calendar size={20} />
              </div>
              <div className="font-sans text-3xl font-semibold mb-1 text-left">{bookings?.length || 0}</div>
              <div className="text-xs text-muted-foreground font-semibold text-left">{t('appointments') || 'Agendamentos'}</div>
            </div>
            <div className="bg-surface border border-border rounded-sm p-6 group hover:border-accent/30 transition-all">
              <div className="p-3 bg-accent/10 text-accent w-fit rounded-sm border border-accent/20 mb-6 group-hover:scale-105 transition-transform text-left">
                <Star size={20} />
              </div>
              <div className="font-sans text-3xl font-semibold mb-1 text-left">{averageRating}</div>
              <div className="text-xs text-muted-foreground font-semibold text-left">{t('rating') || 'Média Viral'}</div>
            </div>
            <div className="bg-surface border border-border rounded-sm p-6 group hover:border-accent/30 transition-all bg-accent/5 text-left">
              <div className="p-3 bg-accent/20 text-accent w-fit rounded-sm border border-accent/30 mb-6 group-hover:scale-105 transition-transform text-left">
                <Check size={20} />
              </div>
              <div className="font-sans text-3xl font-semibold mb-1 text-left">{businessProfile.is_verified ? (t('verified') || 'VIVO') : (t('pending') || 'Pendente')}</div>
              <div className="text-xs text-muted-foreground font-semibold text-left">{t('verificationStatus') || 'Status Verificação'}</div>
            </div>
          </div>

          {/* Sub-Tab Navigation */}
          <div className="flex gap-8 mb-10 border-b border-border px-2 overflow-x-auto scrollbar-hide">
              <button 
                onClick={() => setProfessionalSubTab('services')}
                className={cn(
                  "pb-5 px-2 text-sm font-semibold transition-all relative whitespace-nowrap",
                  professionalSubTab === 'services' ? "text-accent" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {t('services')}
                {professionalSubTab === 'services' && (
                  <motion.div layoutId="subtab" className="absolute bottom-[-1px] left-0 right-0 h-[2px] bg-accent" />
                )}
              </button>
              <button 
                onClick={() => setProfessionalSubTab('bookings')}
                className={cn(
                  "pb-5 px-2 text-sm font-semibold transition-all relative whitespace-nowrap",
                  professionalSubTab === 'bookings' ? "text-accent" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {t('appointments')}
                {professionalSubTab === 'bookings' && (
                  <motion.div layoutId="subtab" className="absolute bottom-[-1px] left-0 right-0 h-[2px] bg-accent" />
                )}
              </button>
              <button 
                onClick={() => setProfessionalSubTab('menu')}
                className={cn(
                  "pb-5 px-2 text-sm font-semibold transition-all relative whitespace-nowrap",
                  professionalSubTab === 'menu' ? "text-accent" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {t('menu')}
                {professionalSubTab === 'menu' && (
                  <motion.div layoutId="subtab" className="absolute bottom-[-1px] left-0 right-0 h-[2px] bg-accent" />
                )}
              </button>
          </div>

          <div className="min-h-[400px]">
            <AnimatePresence mode="wait">
              {professionalSubTab === 'bookings' && (
                <motion.div
                  key="bookings"
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 10 }}
                  className="space-y-8"
                >
                  <div className="bg-surface border border-border rounded-sm overflow-hidden">
                    <div className="p-6 border-b border-border flex items-center justify-between bg-surface-2/30">
                      <div className="flex items-center gap-4">
                        <div className="p-3 bg-accent/10 text-accent rounded-sm border border-accent/20">
                          <Calendar size={20} />
                        </div>
                        <div>
                          <h3 className="text-sm font-semibold text-foreground text-left">{t('appointments')}</h3>
                          <p className="text-xs text-left text-muted-foreground font-semibold">{t('manageAppointments')}</p>
                        </div>
                      </div>
                    </div>
                    <div className="p-6 space-y-8">
                      {bookings && bookings.filter((b: any) => b.status === 'pending').length > 0 && (
                        <div className="space-y-3">
                          <p className="text-sm font-semibold text-accent text-left tracking-[0.2em] ml-1 mb-2">{t('pendingRequests')}</p>
                          {bookings.filter((b: any) => b.status === 'pending').map((booking: any) => (
                            <div key={booking.id} className="bg-surface-2 border border-border rounded-sm p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                              <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-sm overflow-hidden bg-surface border border-border">
                                  <User className="w-full h-full p-2 text-muted-foreground" />
                                </div>
                                <div className="text-left font-medium">
                                  <p className="text-sm font-semibold text-foreground">{booking.user?.full_name}</p>
                                  <p className="text-xs text-muted-foreground">{booking.service?.title} • {booking.booking_date} {booking.booking_time}</p>
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <button 
                                  onClick={() => navigate(`/messages?type=user&id=${booking.user_id}&businessId=${businessProfile.id}`)}
                                  className="p-2.5 text-muted-foreground hover:text-accent hover:bg-foreground/5 border border-transparent hover:border-border rounded-sm transition-all"
                                  title={t('message')}
                                >
                                  <MessageSquare size={16} />
                                </button>
                                <button 
                                  onClick={() => updateBookingStatus(booking.id, 'approved')}
                                  className="bg-accent text-accent-foreground px-4 py-3 rounded-sm text-xs font-semibold hover:opacity-90 transition-all flex items-center gap-1.5 active:scale-95 border border-accent/20"
                                >
                                  <Check size={14} /> {t('approve')}
                                </button>
                                <button 
                                  onClick={() => updateBookingStatus(booking.id, 'rejected')}
                                  className="bg-foreground/5 text-muted-foreground border border-border px-4 py-3 rounded-sm text-xs font-semibold hover:bg-accent/10 hover:text-accent hover:border-accent/30 transition-all flex items-center gap-1.5 active:scale-95"
                                >
                                  <X size={14} /> {t('reject')}
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {bookings && bookings.filter((b: any) => b.status === 'approved').length > 0 && (
                        <div className="space-y-3">
                          <p className="text-sm font-semibold text-accent text-left tracking-[0.2em] ml-1 mb-2">{t('confirmedAppointments')}</p>
                          {bookings.filter((b: any) => b.status === 'approved').reverse().slice(0, 10).map((booking: any) => (
                            <div key={booking.id} className="bg-surface-2 border border-border rounded-sm p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 group">
                              <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-sm overflow-hidden bg-surface border border-border">
                                  <User className="w-full h-full p-2 text-muted-foreground" />
                                </div>
                                <div className="text-left font-medium">
                                  <p className="text-sm font-semibold text-foreground">{booking.user?.full_name}</p>
                                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                    <span>{booking.service?.title}</span>
                                    <span className="w-1 h-1 bg-slate-600 rounded-full" />
                                    <span>{booking.booking_date} {booking.booking_time}</span>
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <button 
                                  onClick={() => navigate(`/messages?type=user&id=${booking.user_id}&businessId=${businessProfile.id}`)}
                                  className="p-2.5 text-muted-foreground hover:text-accent hover:bg-foreground/5 border border-transparent hover:border-border rounded-sm transition-all"
                                  title={t('message')}
                                >
                                  <MessageSquare size={16} />
                                </button>
                                <span className="flex items-center gap-1.5 text-xs font-semibold text-accent bg-accent/10 px-3 py-1.5 rounded-sm border border-accent/20">
                                  <CheckCircle2 size={12} /> {t('confirmed')}
                                </span>
                                <button 
                                  onClick={() => updateBookingStatus(booking.id, 'cancelled')}
                                  className="p-2 text-slate-400 hover:text-accent transition-colors opacity-0 group-hover:opacity-100"
                                  title={t('cancel')}
                                >
                                  <X size={16} />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {(!bookings || bookings.length === 0) && (
                        <div className="py-20 text-center text-muted-foreground">
                          <Calendar size={64} className="mx-auto mb-6 opacity-30 text-accent" />
                          <p className="text-sm font-semibold opacity-80">{t('noBookingsYet')}</p>
                        </div>
                      )}
                    </div>
                  </div>
                </motion.div>
              )}

              {professionalSubTab === 'services' && (
                <motion.div
                  key="services"
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 10 }}
                  className="space-y-8"
                >
                  <div className="bg-surface border border-border rounded-sm overflow-hidden text-left">
                    <div className="p-6 border-b border-border flex items-center justify-between bg-surface-2/30">
                      <div className="flex items-center gap-4">
                        <div className="p-3 bg-accent/10 text-accent rounded-sm border border-accent/20 text-left">
                          <Zap size={20} />
                        </div>
                        <div>
                          <h3 className="text-sm font-semibold text-foreground text-left">{t('services')}</h3>
                          <p className="text-xs text-muted-foreground font-semibold text-left">{t('manageServices') || 'Gerenciar Serviços'}</p>
                        </div>
                      </div>
                      <button 
                        onClick={() => setShowCreateService(true)}
                        className="px-6 py-4 bg-accent text-accent-foreground rounded-sm font-semibold text-sm hover:opacity-90 transition-all border border-accent/20 flex items-center gap-2"
                      >
                        <Plus size={16} /> {t('createService')}
                      </button>
                    </div>
                    <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                      {services?.map((service: any) => (
                        <div key={service.id} className="p-6 bg-surface-2/40 border border-border rounded-sm group hover:border-accent/40 transition-all text-left">
                          <div className="flex justify-between items-start mb-4">
                            <h4 className="font-semibold text-foreground text-sm leading-tight text-left">{service.title}</h4>
                            <div className="flex items-center gap-2">
                               <button className="p-2.5 hover:bg-foreground/5 border border-transparent hover:border-border text-muted-foreground hover:text-foreground rounded-sm transition-all"><Edit3 size={14} /></button>
                               <button onClick={() => {}} className="p-2.5 hover:bg-accent/10 border border-transparent hover:border-accent/20 text-muted-foreground hover:text-accent rounded-sm transition-all"><Trash2 size={14} /></button>
                            </div>
                          </div>
                          <div className="flex items-center gap-4 text-xs font-semibold mb-6">
                            <span className="text-accent bg-accent/10 border border-accent/20 px-2.5 py-1 rounded-sm">{service.price} {service.currency || 'USD'}</span>
                            <span className="text-border">•</span>
                            <span className="text-muted-foreground flex items-center gap-1.5"><Clock size={12} className="text-accent/60" /> {service.duration}</span>
                          </div>
                          <p className="text-sm text-left text-muted-foreground font-semibold opacity-90 leading-relaxed">{service.description}</p>
                        </div>
                      ))}
                      {(!services || services.length === 0) && (
                        <div className="col-span-full py-20 text-center text-muted-foreground">
                          <Zap size={64} className="mx-auto mb-6 opacity-30 text-accent" />
                          <p className="text-sm font-semibold opacity-80">{t('noServiceAvailable')}</p>
                        </div>
                      )}
                    </div>
                  </div>
                </motion.div>
              )}

              {professionalSubTab === 'menu' && (
                <motion.div
                  key="menu"
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 10 }}
                  className="space-y-8"
                >
                  <div className="bg-surface-2 border border-border rounded-sm p-8 relative overflow-hidden group bg-surface-2 text-left">
                    <div className="absolute top-0 right-0 w-48 h-48 bg-accent/5 rounded-full blur-3xl -mr-24 -mt-24 group-hover:bg-accent/10 transition-all duration-700" />
                    <div className="relative z-10 w-full max-w-xl text-left">
                      <div className="flex items-center gap-4 mb-8">
                        <div className="p-4 bg-accent/10 text-accent rounded-sm border border-accent/20 group-hover:scale-105 transition-transform text-left">
                          <FileText size={24} />
                        </div>
                        <div>
                          <h3 className="text-sm font-semibold text-foreground text-left">{t('menu')}</h3>
                          <p className="text-xs text-muted-foreground font-semibold text-left">{t('interactiveMenu') || 'Cardápio Interativo'}</p>
                        </div>
                      </div>
                      <p className="text-sm text-muted-foreground font-semibold leading-relaxed mb-8 opacity-90 text-left">
                        {t('menuDescription') || 'Crie um cardápio interativo com planos de assessoria, checklist de imigração e fluxograma de processos para converter mais leads em clientes.'}
                      </p>
                      <button 
                        onClick={() => setShowMenuEditor(true)}
                        className="w-full md:w-fit px-12 py-4.5 bg-accent text-accent-foreground border border-accent/20 font-semibold rounded-sm text-sm hover:opacity-90 transition-all active:scale-95 flex items-center justify-center gap-2"
                      >
                        <Zap size={14} className="fill-current animate-pulse text-foreground" /> {interactiveMenu ? t('editMenu') : t('createMenu')}
                      </button>
                      {interactiveMenu && (
                        <div className="mt-8 flex items-center gap-3 justify-center bg-accent/5 py-3.5 rounded-sm border border-accent/10 w-fit px-6 mx-auto md:mx-0">
                           <div className="w-2 h-2 bg-accent rounded-full animate-pulse" />
                           <span className="text-xs font-semibold text-accent">{t('strategicMenuActive')}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>
      ) : (
        <>
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10 pb-6 border-b border-border max-w-6xl mx-auto">
        <div>
          <h1 className="text-base font-semibold text-foreground mb-1">Dashboard</h1>
          <p className="text-muted-foreground text-sm font-semibold opacity-85">{t('manageJourney')}</p>
        </div>
        <div className="flex items-center gap-3">
          <button className="px-6 py-4 bg-surface border border-border hover:bg-surface-2 rounded-sm font-semibold text-sm text-foreground transition-all flex items-center gap-2">
            <Settings size={14} /> {t('settings')}
          </button>
          <button className="px-6 py-4 bg-accent/10 text-accent border border-accent/20 hover:bg-accent hover:text-foreground rounded-sm font-semibold text-sm transition-all flex items-center gap-2">
            <LogOut size={14} /> {t('logout')}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 max-w-6xl mx-auto text-left">
        {/* Left Column: Stats & Bookings */}
        <div className="lg:col-span-2 space-y-8">
          {/* Stats Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
            {USER_STATS.map((stat) => (
              <div 
                key={stat.label} 
                className="bg-surface border border-border rounded-sm p-6 cursor-pointer hover:border-accent/30 transition-all active:scale-95 group"
                onClick={() => stat.label === t('messages') && setShowChat(true)}
              >
                <div className="p-3 bg-accent/10 text-accent w-fit rounded-sm border border-accent/20 mb-4 transition-transform group-hover:scale-105">
                  <stat.icon size={20} />
                </div>
                <div className="text-3xl font-semibold mb-1 text-foreground">{stat.value}</div>
                <div className="text-xs text-muted-foreground font-semibold opacity-85">{stat.label}</div>
              </div>
            ))}
          </div>

          {/* Recent Bookings */}
          <div className="bg-surface border border-border rounded-sm p-8 relative overflow-hidden">
            <div className="flex items-center justify-between mb-8 relative z-10">
              <h3 className="text-sm font-semibold text-foreground">{t('upcomingConsultations')}</h3>
              <Link to="/dashboard?tab=professional&sub=bookings" className="text-sm text-accent font-semibold hover:text-accent/80 transition-colors border-b border-accent/20 pb-0.5">{t('viewAll')}</Link>
            </div>
            <div className="space-y-4 relative z-10">
              {RECENT_BOOKINGS.map((booking) => (
                <div key={booking.id} className="p-5 bg-surface-2/30 border border-border rounded-sm flex items-center justify-between group hover:border-accent/30 transition-all">
                  <div className="flex items-center gap-5">
                    <div className="w-14 h-14 rounded-sm bg-surface flex items-center justify-center text-accent border border-border">
                      <Calendar size={24} />
                    </div>
                    <div>
                      <div className="font-semibold text-foreground group-hover:text-accent transition-colors text-sm">{booking.specialist}</div>
                      <div className="text-sm text-muted-foreground font-semibold flex items-center gap-2 mt-1">
                        <Clock size={12} className="text-accent" />
                        {booking.date} {t('at')} {booking.time}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-6">
                    <div className={cn(
                      "px-3 py-1.5 rounded-sm text-xs font-semibold flex items-center gap-2 border",
                      booking.status === 'approved' ? "bg-accent/10 text-accent border-accent/20" : "bg-accent/10 text-accent border-accent/20"
                    )}>
                      {booking.status === 'approved' ? <CheckCircle2 size={12} /> : <Clock size={12} />}
                      {booking.status === 'approved' ? t('confirmed') : t('pending')}
                    </div>
                    <ChevronRight size={18} className="text-muted-foreground group-hover:text-foreground group-hover:translate-x-1 transition-all" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: Business Pages */}
        <div className="space-y-8 text-left">
          <div className="bg-surface border border-border rounded-sm p-8 relative overflow-hidden">
            <div className="flex items-center justify-between mb-8 relative z-10">
              <h3 className="text-sm font-semibold text-foreground">{t('businessPages')}</h3>
              <button 
                onClick={() => navigate('/specialist-settings')}
                className="p-2.5 bg-accent hover:opacity-90 border border-accent/20 text-accent-foreground rounded-sm transition-all active:scale-90"
              >
                <Plus size={16} />
              </button>
            </div>
            
            <div className="space-y-4 mb-8 relative z-10">
              {MY_BUSINESS_PAGES.map((page) => (
                <div key={page.id} className="p-6 bg-surface-2/30 border border-border rounded-sm group hover:border-accent/30 transition-all">
                  <div className="flex items-center justify-between mb-4 gap-2">
                    <div className="font-semibold text-foreground text-md group-hover:text-accent transition-colors">{page.name}</div>
                    <div className="px-3 py-1 bg-accent/10 text-accent rounded-sm text-xs font-semibold border border-accent/20 shrink-0">
                      {page.status}
                    </div>
                  </div>
                  <div className="text-xs text-muted-foreground font-semibold mb-6 opacity-85">{page.category} • {page.id_code}</div>
                  <Link to={`/specialists/${page.id}`} className="w-full py-4 bg-surface hover:bg-surface-2 text-foreground rounded-sm text-sm font-semibold flex items-center justify-center transition-all active:scale-95 border border-border">
                    {t('managePage')}
                  </Link>
                </div>
              ))}
            </div>

            <div className="p-6 bg-accent/5 border border-accent/15 rounded-sm relative z-10">
              <div className="flex items-center gap-3 mb-3 text-accent">
                <Shield size={18} />
                <span className="font-semibold text-sm">{t('verificationRequired')}</span>
              </div>
              <p className="text-sm text-muted-foreground leading-relaxed mb-6 font-semibold opacity-85">{t('uploadDocsDesc')}</p>
              <button 
                onClick={() => addToast(t('toastErrVerificationUnavailable'), 'info')}
                className="w-full py-4 bg-accent text-accent-foreground border border-accent/20 font-semibold rounded-sm text-sm hover:opacity-90 transition-all active:scale-95"
              >
                {t('uploadDocs')}
              </button>
            </div>
          </div>
            </div>
          </div>
        </>
      )}

      {/* Modals */}
      <AnimatePresence>
        {showMenuEditor && interactiveMenu && (
          <InteractiveMenuEditor 
            initialData={interactiveMenu}
            onSave={handleSaveMenu}
            onClose={() => setShowMenuEditor(false)}
            isSaving={isSavingMenu}
          />
        )}
        {showMenuEditor && !interactiveMenu && businessProfile && (
           <InteractiveMenuEditor 
             initialData={{
               business_id: businessProfile.id,
               description: '',
               color: '#2563eb',
               checklist: [],
               immigrationFeatures: {
                 showTimeline: true,
                 requiredDocumentsHelper: true,
                 embassyLinks: []
               },
               services: [],
               packages: []
             }}
             onSave={handleSaveMenu}
             onClose={() => setShowMenuEditor(false)}
             isSaving={isSavingMenu}
           />
        )}

        {showCreateService && (
          <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowCreateService(false)}
              className="absolute inset-0 bg-black/95 backdrop-blur-md"
            />
            <motion.div 
              initial={{ scale: 0.95, opacity: 0, y: 30 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              className="relative w-full max-w-md mx-4 bg-surface border border-border rounded-sm overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="flex items-center justify-between p-6 border-b border-border flex-none bg-surface">
                <div className="flex items-center gap-3">
                  <div className="p-3 bg-accent/10 text-accent rounded-sm border border-accent/20">
                    <Zap size={20} />
                  </div>
                  <h3 className="text-sm font-semibold text-foreground">{t('createNewService') || 'Criar Novo Serviço'}</h3>
                </div>
                <button onClick={() => setShowCreateService(false)} className="text-muted-foreground hover:text-foreground p-2 hover:bg-foreground/5 rounded-sm border border-transparent hover:border-border transition-all">
                  <X size={20} />
                </button>
              </div>

              <div className="p-8 flex-1 overflow-y-auto custom-scrollbar space-y-6 bg-surface">
                <div className="space-y-2">
                  <label className="text-sm font-semibold text-muted-foreground mb-3 block">{t('serviceName') || 'Nome do Serviço'}</label>
                  <input 
                    value={newService.name}
                    onChange={e => setNewService({ ...newService, name: e.target.value })}
                    className="w-full bg-surface border border-border rounded-sm px-4 py-4 text-sm text-foreground font-semibold outline-none focus:border-accent focus:ring-1 focus:ring-accent/50 transition-all placeholder-muted-foreground"
                    placeholder={t('serviceNameExamplePlaceholder')}
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-semibold text-muted-foreground mb-3 block">{t('serviceDescription') || 'Descrição'}</label>
                  <textarea 
                    value={newService.description}
                    onChange={e => setNewService({ ...newService, description: e.target.value })}
                    className="w-full bg-surface border border-border rounded-sm px-4 py-4 text-sm text-foreground font-semibold outline-none focus:border-accent focus:ring-1 focus:ring-accent/50 transition-all h-32 resize-none placeholder-muted-foreground"
                    placeholder={t('describeServiceIncludesPlaceholder')}
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-muted-foreground mb-3 block">{t('price') || 'Preço'}</label>
                    <div className="flex gap-2">
                      <select 
                        value={newService.currency}
                        onChange={e => setNewService({ ...newService, currency: e.target.value })}
                        className="bg-surface border border-border rounded-sm px-3 py-4 text-sm text-foreground font-semibold outline-none focus:border-accent transition-all appearance-none"
                      >
                        <option value="Euro" className="bg-surface text-foreground">Euro (€)</option>
                        <option value="Dollar" className="bg-surface text-foreground">Dollar ($)</option>
                        <option value="Real" className="bg-surface text-foreground">Real (R$)</option>
                        <option value="Kwanza" className="bg-surface text-foreground">Kwanza (AOA)</option>
                      </select>
                      <input 
                        type="number"
                        value={newService.price}
                        onChange={e => setNewService({ ...newService, price: e.target.value })}
                        className="flex-1 bg-surface border border-border rounded-sm px-4 py-4 text-sm text-foreground font-semibold outline-none focus:border-accent focus:ring-1 focus:ring-accent/50 transition-all placeholder-muted-foreground"
                        placeholder="0.00"
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-muted-foreground mb-3 block">{t('duration') || 'Duração'}</label>
                    <div className="flex gap-2">
                      <select 
                        value={newService.durationUnit}
                        onChange={e => setNewService({ ...newService, durationUnit: e.target.value })}
                        className="bg-surface border border-border rounded-sm px-3 py-4 text-sm text-foreground font-semibold outline-none focus:border-accent transition-all appearance-none"
                      >
                        <option value="minutes" className="bg-surface text-foreground">{t('minutes')}</option>
                        <option value="hours" className="bg-surface text-foreground">{t('hours')}</option>
                        <option value="days" className="bg-surface text-foreground">{t('days')}</option>
                      </select>
                      <input 
                        type="number"
                        value={newService.durationValue}
                        onChange={e => setNewService({ ...newService, durationValue: e.target.value })}
                        className="flex-1 bg-surface border border-border rounded-sm px-4 py-4 text-sm text-foreground font-semibold outline-none focus:border-accent focus:ring-1 focus:ring-accent/50 transition-all placeholder-muted-foreground"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-semibold text-muted-foreground mb-3 block">{t('availableDays') || 'Dias Disponíveis'}</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(day => (
                      <label key={day} className="flex items-center gap-2 p-3 bg-surface-2 border border-border rounded-sm cursor-pointer hover:border-accent/30 transition-all">
                        <input 
                          type="checkbox" 
                          checked={newService.availableDays.includes(day)}
                          onChange={(e) => {
                            const days = e.target.checked 
                              ? [...newService.availableDays, day]
                              : newService.availableDays.filter(d => d !== day);
                            setNewService({ ...newService, availableDays: days });
                          }}
                          className="w-4 h-4 rounded-sm border-border bg-surface text-accent focus:ring-accent focus:ring-offset-0 focus:ring-offset-transparent"
                        />
                        <span className="text-xs font-semibold text-foreground">{t(day.toLowerCase()) || day}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-semibold text-muted-foreground mb-3 block">{t('availableHours') || 'Horários Disponíveis'}</label>
                  <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 max-h-40 overflow-y-auto pr-2 custom-scrollbar">
                    {Array.from({ length: 24 }).map((_, i) => {
                      const hour = `${i.toString().padStart(2, '0')}:00`;
                      return (
                        <label key={hour} className="flex items-center gap-2 p-2 bg-surface-2 border border-border rounded-sm cursor-pointer hover:border-accent/30 transition-all">
                          <input 
                            type="checkbox" 
                            checked={newService.availableHours.includes(hour)}
                            onChange={(e) => {
                              const hours = e.target.checked 
                                ? [...newService.availableHours, hour].sort()
                                : newService.availableHours.filter(h => h !== hour);
                              setNewService({ ...newService, availableHours: hours });
                            }}
                            className="w-4 h-4 rounded-sm border-border bg-surface text-accent focus:ring-accent focus:ring-offset-0 focus:ring-offset-transparent"
                          />
                          <span className="text-xs font-bold text-foreground">{hour}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="p-8 border-t border-border flex-none bg-surface flex gap-4">
                <button 
                  onClick={() => setShowCreateService(false)}
                  className="flex-1 py-4 bg-transparent border border-border hover:bg-foreground/5 text-sm font-semibold text-muted-foreground hover:text-foreground rounded-sm transition-all"
                >
                  {t('cancel') || 'Cancelar'}
                </button>
                <button 
                  onClick={handleCreateService}
                  disabled={isSubmitting}
                  className="flex-[2] py-4 bg-accent text-accent-foreground border border-accent/20 font-semibold text-sm rounded-sm hover:opacity-90 transition-all flex items-center justify-center gap-3 active:scale-95 disabled:opacity-50"
                >
                  {isSubmitting ? <Loader2 size={18} className="animate-spin text-accent-foreground" /> : <PlusCircle size={18} className="text-accent-foreground" />}
                  {t('createService')}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showChat && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setShowChat(false)} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="relative w-full max-w-2xl bg-surface-2 border border-border rounded-lg flex flex-col h-[80vh] overflow-hidden">
              {/* Header */}
              <div className="p-6 border-b border-border flex items-center justify-between bg-surface/30">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 bg-blue-600 rounded-lg flex items-center justify-center">
                    <Shield size={24} className="text-foreground" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-foreground">{t('supportLabel')}</h3>
                    <p className="text-sm text-blue-500 font-semibold">{t('administration')}</p>
                  </div>
                </div>
                <button onClick={() => setShowChat(false)} className="p-2 hover:bg-foreground/5 rounded-full transition-colors text-slate-500 hover:text-foreground">
                  <XCircle size={28} />
                </button>
              </div>

              {/* Chat Area */}
              <div className="flex-1 overflow-y-auto p-6 space-y-6 scrollbar-hide bg-surface/10">
                {loadingMessages ? (
                  <MessageSkeleton />
                ) : messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-slate-500 space-y-4">
                    <MessageSquare size={64} className="opacity-10" />
                    <p className="text-sm font-semibold opacity-50">{t('startConversationWithAdmin')}</p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMe = msg.sender_id === user?.id;
                    return (
                      <div key={msg.id} className={cn("flex", isMe ? "justify-end" : "justify-start")}>
                        <div className={cn(
                          "max-w-[80%] p-4 rounded-lg space-y-2 relative",
                          isMe ? "bg-blue-600 text-black rounded-tr-none px-5" : "bg-border border border-border rounded-tl-none px-5"
                        )}>
                          {!isMe && (
                            <p className="text-xs font-semibold text-blue-500">
                              {t('teamLabel')}
                            </p>
                          )}
                          {msg.image_url && (
                             <div className="rounded-lg overflow-hidden border border-border mb-2 bg-foreground/5">
                              <img src={msg.image_url} alt={t('sentAlt')} className="max-w-full rounded-lg cursor-pointer hover:scale-105 transition-transform duration-500" onClick={() => openSafeExternalUrl(msg.image_url)} />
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
                <div ref={chatEndRef} />
              </div>

              {/* Input Area */}
              <div className="p-6 border-t border-border bg-surface/30">
                <div className="flex items-end gap-3">
                  <div className="flex-1 relative">
                    <textarea 
                      value={newMessage} 
                      onChange={(e) => setNewMessage(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          sendMessage();
                        }
                      }}
                      className="w-full px-5 py-4 bg-border border border-border rounded-2xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all resize-none pr-12 placeholder:text-slate-500 placeholder:italic"
                      rows={1}
                      placeholder={t('writeMessage')}
                    />
                    <label className="absolute right-3 bottom-3 p-2 hover:bg-foreground/10 rounded-xl cursor-pointer transition-all active:scale-95">
                      <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} disabled={uploadingImage} />
                      {uploadingImage ? <Loader2 className="animate-spin text-blue-500" size={20} /> : <ImageIcon size={20} className="text-slate-500" />}
                    </label>
                  </div>
                  <button 
                    onClick={() => sendMessage()} 
                    disabled={!newMessage.trim() && !uploadingImage} 
                    className="p-4 bg-blue-600 hover:bg-blue-700 text-black rounded-2xl transition-all flex items-center justify-center disabled:opacity-50 active:scale-90"
                  >
                    <Send size={24} />
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
