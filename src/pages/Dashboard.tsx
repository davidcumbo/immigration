import React, { useState, useEffect, useRef } from 'react';
import { LayoutDashboard, Briefcase, Calendar, MessageSquare, Settings, LogOut, Plus, ChevronRight, Clock, CheckCircle2, AlertCircle, Send, Image as ImageIcon, Loader2, XCircle, Shield, Video, Check, X, PlusCircle, Zap, Package, FileText, BarChart2, Star, Building2, Trash2, Edit3, User } from 'lucide-react';
import { InteractiveMenuEditor } from '../components/InteractiveMenuEditor';
import { InteractiveMenuData } from '../components/InteractiveMenu';
import { DashboardSkeleton, Skeleton, MessageSkeleton } from '../components/ui/Skeleton';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { Link, useNavigate } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { useQuery, useQueryClient } from '@tanstack/react-query';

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

  const { data: profile } = useQuery({
    queryKey: ['profile', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .single();
      if (error) throw error;
      return data;
    },
    enabled: !!user?.id,
  });

  const { data: businessProfile } = useQuery({
    queryKey: ['business-profile', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('business_profiles')
        .select('*')
        .eq('owner_id', user.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!user?.id,
  });

  const { data: stats, isLoading: loadingStats } = useQuery({
    queryKey: ['user-stats', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_user_stats', { p_user_id: user.id });
      if (error) throw error;
      return data;
    },
    enabled: !!user?.id,
    staleTime: 60000, // 1 minute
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
        subscription.unsubscribe();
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
      const fileExt = file.name.split('.').pop();
      const fileName = `${Math.random()}.${fileExt}`;
      const filePath = `${user.id}/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('chat_images')
        .upload(filePath, file);

      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage
        .from('chat_images')
        .getPublicUrl(filePath);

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

  const { data: services } = useQuery({
    queryKey: ['business-services', businessProfile?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('services')
        .select('*')
        .eq('business_id', businessProfile.id);
      if (error) throw error;
      return data;
    },
    enabled: !!businessProfile?.id,
  });

  const { data: bookings } = useQuery({
    queryKey: ['business-bookings', businessProfile?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('bookings')
        .select(`
          *,
          user:profiles(full_name, avatar_url),
          service:services(title)
        `)
        .eq('business_id', businessProfile.id)
        .order('booking_date', { ascending: true });
      if (error) throw error;
      return data;
    },
    enabled: !!businessProfile?.id,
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
          price: newService.price,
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
      name: businessProfile.name,
      status: businessProfile.is_verified ? 'VIVO' : t('pending'),
      category: businessProfile.categories?.[0] || 'Especialista',
      id_code: `s/${businessProfile.public_id || businessProfile.name.toLowerCase().replace(/\s+/g, '')}`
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
    queryKey: ['interactive-menu', businessProfile?.id],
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
        immigrationFeatures: menuData.immigration_features,
        services: servicesRes.data || [],
        packages: packagesRes.data || []
      } as InteractiveMenuData;
    },
    enabled: !!businessProfile?.id,
  });

  if (!user || loadingStats) {
    return (
      <div className="p-4 md:p-6 pb-20 bg-[#0a0a0b] min-h-screen text-white">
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
      queryClient.invalidateQueries({ queryKey: ['interactive-menu'] });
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
    { label: t('groups'), value: (stats?.groups || 0).toString(), icon: LayoutDashboard, color: 'text-[#1d9bf0]' },
  ];

  const RECENT_BOOKINGS = [
    // Mock for now as bookings table doesn't exist
    { id: '1', specialist: t('globalVisaExperts'), date: 'Mar 25, 2026', time: '10:00 AM', status: 'approved' },
  ];

  return (
    <div className="p-4 md:p-6 pb-20 bg-[#0a0a0b] min-h-screen text-white overflow-x-hidden">
      {/* Tab Switcher if has Business Profile */}
      {businessProfile && (
        <div className="max-w-6xl mx-auto flex items-center justify-center gap-2 mb-12 bg-[#1a1a1b] p-1.5 rounded-sm border border-[#343536] w-fit">
          <button 
            onClick={() => setActiveTab('user')}
            className={cn(
              "px-6 py-3 rounded-sm font-black text-[10px] uppercase tracking-widest transition-all italic border",
              activeTab === 'user' ? "bg-white border-white text-black shadow-sm" : "bg-transparent border-transparent text-[#818384] hover:text-white"
            )}
          >
            Dashboard Cliente
          </button>
          <button 
            onClick={() => setActiveTab('professional')}
            className={cn(
              "px-6 py-3 rounded-sm font-black text-[10px] uppercase tracking-widest transition-all italic border",
              activeTab === 'professional' ? "bg-[#1d9bf0] border-[#1d9bf0] text-black shadow-sm" : "bg-transparent border-transparent text-[#818384] hover:text-black"
            )}
          >
            Painel Profissional
          </button>
        </div>
      )}

      {activeTab === 'professional' && businessProfile ? (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-6xl mx-auto"
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12 border-b border-[#343536] pb-8 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-1/4 h-full bg-gradient-to-l from-[#1d9bf0]/5 to-transparent pointer-events-none" />
            <div className="flex items-center gap-5">
              <div className="p-4 bg-[#1d9bf0]/10 text-[#1d9bf0] rounded-sm border border-[#1d9bf0]/20 shadow-inner">
                <LayoutDashboard size={28} />
              </div>
              <div>
                <h1 className="text-[15px] font-black uppercase tracking-widest text-white italic">Painel Profissional</h1>
                <div className="flex items-center gap-2 mt-2">
                  <div className="w-2 h-2 bg-[#1d9bf0] rounded-full animate-pulse" />
                  <p className="text-[10px] text-[#818384] font-black uppercase tracking-widest opacity-85 italic">{businessProfile.name}</p>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <button 
                onClick={() => navigate('/specialist-settings')}
                className="px-6 py-4 bg-[#1a1a1b] hover:bg-[#272729] text-white rounded-sm font-black text-[10px] uppercase tracking-widest transition-all border border-[#343536] flex items-center gap-2 italic"
              >
                <Settings size={14} /> Configurações
              </button>
              <button 
                onClick={() => navigate(`/specialists/${businessProfile.id}`)}
                className="px-8 py-4 bg-white text-black hover:opacity-90 rounded-sm font-black text-[10px] uppercase tracking-widest transition-all shadow-sm active:scale-95 italic"
              >
                Ver Página Pública
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-6 mb-12">
            <div 
              onClick={() => setProfessionalSubTab('services')}
              className={cn(
                "bg-[#1a1a1b] border rounded-sm p-6 group transition-all cursor-pointer",
                professionalSubTab === 'services' ? "border-[#1d9bf0] bg-[#1d9bf0]/5 shadow-sm" : "border-[#343536] hover:border-[#1d9bf0]/30"
              )}
            >
              <div className="p-3 bg-[#1d9bf0]/10 text-[#1d9bf0] w-fit rounded-sm border border-[#1d9bf0]/20 mb-6 group-hover:scale-105 transition-transform text-left">
                <Zap size={20} />
              </div>
              <div className="font-sans text-3xl font-black mb-1 text-left italic">{services?.length || 0}</div>
              <div className="text-[9px] text-[#818384] uppercase tracking-widest font-black text-left italic">{t('services') || 'Serviços'}</div>
            </div>
            <div 
              onClick={() => setProfessionalSubTab('bookings')}
              className={cn(
                "bg-[#1a1a1b] border rounded-sm p-6 group transition-all cursor-pointer",
                professionalSubTab === 'bookings' ? "border-[#1d9bf0] bg-[#1d9bf0]/5 shadow-sm" : "border-[#343536] hover:border-[#1d9bf0]/30"
              )}
            >
              <div className="p-3 bg-[#1d9bf0]/10 text-[#1d9bf0] w-fit rounded-sm border border-[#1d9bf0]/20 mb-6 group-hover:scale-105 transition-transform text-left">
                <Calendar size={20} />
              </div>
              <div className="font-sans text-3xl font-black mb-1 text-left italic">{bookings?.length || 0}</div>
              <div className="text-[9px] text-[#818384] uppercase tracking-widest font-black text-left italic">{t('appointments') || 'Agendamentos'}</div>
            </div>
            <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 group hover:border-[#1d9bf0]/30 transition-all">
              <div className="p-3 bg-[#1d9bf0]/10 text-[#1d9bf0] w-fit rounded-sm border border-[#1d9bf0]/20 mb-6 group-hover:scale-105 transition-transform text-left">
                <Star size={20} />
              </div>
              <div className="font-sans text-3xl font-black mb-1 text-left italic">{averageRating}</div>
              <div className="text-[9px] text-[#818384] uppercase tracking-widest font-black text-left italic">{t('rating') || 'Média Viral'}</div>
            </div>
            <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 group hover:border-[#1d9bf0]/30 transition-all bg-[#1d9bf0]/5 text-left">
              <div className="p-3 bg-[#1d9bf0]/20 text-[#1d9bf0] w-fit rounded-sm border border-[#1d9bf0]/30 mb-6 group-hover:scale-105 transition-transform text-left">
                <Check size={20} />
              </div>
              <div className="font-sans text-3xl font-black mb-1 text-left italic">{businessProfile.is_verified ? (t('verified') || 'VIVO') : (t('pending') || 'Pendente')}</div>
              <div className="text-[9px] text-[#818384] uppercase tracking-widest font-black text-left italic">{t('verificationStatus') || 'Status Verificação'}</div>
            </div>
          </div>

          {/* Sub-Tab Navigation */}
          <div className="flex gap-8 mb-10 border-b border-[#343536] px-2 overflow-x-auto scrollbar-hide">
              <button 
                onClick={() => setProfessionalSubTab('services')}
                className={cn(
                  "pb-5 px-2 text-[10px] font-black uppercase tracking-widest transition-all relative whitespace-nowrap italic",
                  professionalSubTab === 'services' ? "text-[#1d9bf0]" : "text-[#818384] hover:text-white"
                )}
              >
                {t('services')}
                {professionalSubTab === 'services' && (
                  <motion.div layoutId="subtab" className="absolute bottom-[-1px] left-0 right-0 h-[2px] bg-[#1d9bf0] shadow-[0_-4px_12px_rgba(0,166,81,0.5)]" />
                )}
              </button>
              <button 
                onClick={() => setProfessionalSubTab('bookings')}
                className={cn(
                  "pb-5 px-2 text-[10px] font-black uppercase tracking-widest transition-all relative whitespace-nowrap italic",
                  professionalSubTab === 'bookings' ? "text-[#1d9bf0]" : "text-[#818384] hover:text-white"
                )}
              >
                {t('appointments')}
                {professionalSubTab === 'bookings' && (
                  <motion.div layoutId="subtab" className="absolute bottom-[-1px] left-0 right-0 h-[2px] bg-[#1d9bf0] shadow-[0_-4px_12px_rgba(0,166,81,0.5)]" />
                )}
              </button>
              <button 
                onClick={() => setProfessionalSubTab('menu')}
                className={cn(
                  "pb-5 px-2 text-[10px] font-black uppercase tracking-widest transition-all relative whitespace-nowrap italic",
                  professionalSubTab === 'menu' ? "text-[#1d9bf0]" : "text-[#818384] hover:text-white"
                )}
              >
                {t('menu')}
                {professionalSubTab === 'menu' && (
                  <motion.div layoutId="subtab" className="absolute bottom-[-1px] left-0 right-0 h-[2px] bg-[#1d9bf0] shadow-[0_-4px_12px_rgba(0,166,81,0.5)]" />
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
                  <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden shadow-2xl">
                    <div className="p-6 border-b border-[#343536] flex items-center justify-between bg-[#272729]/30">
                      <div className="flex items-center gap-4">
                        <div className="p-3 bg-[#1d9bf0]/10 text-[#1d9bf0] rounded-sm border border-[#1d9bf0]/20">
                          <Calendar size={20} />
                        </div>
                        <div>
                          <h3 className="text-sm font-black text-white tracking-widest uppercase text-left italic">{t('appointments')}</h3>
                          <p className="text-[9px] text-left text-[#818384] font-black uppercase tracking-widest italic">{t('manageAppointments')}</p>
                        </div>
                      </div>
                    </div>
                    <div className="p-6 space-y-8">
                      {bookings && bookings.filter((b: any) => b.status === 'pending').length > 0 && (
                        <div className="space-y-3">
                          <p className="text-[10px] font-black text-[#1d9bf0] text-left uppercase tracking-[0.2em] ml-1 mb-2 italic">{t('pendingRequests')}</p>
                          {bookings.filter((b: any) => b.status === 'pending').map((booking: any) => (
                            <div key={booking.id} className="bg-[#272729] border border-[#343536] rounded-sm p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm">
                              <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-sm overflow-hidden bg-[#1a1a1b] border border-[#343536]">
                                  <User className="w-full h-full p-2 text-[#818384]" />
                                </div>
                                <div className="text-left font-medium">
                                  <p className="text-[11px] font-black text-white uppercase tracking-widest italic">{booking.user?.full_name}</p>
                                  <p className="text-[9px] text-[#818384] uppercase tracking-widest italic">{booking.service?.title} • {booking.booking_date} {booking.booking_time}</p>
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <button 
                                  onClick={() => navigate(`/messages?type=user&id=${booking.user_id}&businessId=${businessProfile.id}`)}
                                  className="p-2.5 text-[#818384] hover:text-[#1d9bf0] hover:bg-white/5 border border-transparent hover:border-[#343536] rounded-sm transition-all"
                                  title={t('message')}
                                >
                                  <MessageSquare size={16} />
                                </button>
                                <button 
                                  onClick={() => updateBookingStatus(booking.id, 'approved')}
                                  className="bg-[#1d9bf0] text-black px-4 py-3 rounded-sm text-[9px] font-black uppercase tracking-widest hover:opacity-90 transition-all flex items-center gap-1.5 active:scale-95 border border-[#1d9bf0]/20 italic"
                                >
                                  <Check size={14} /> {t('approve')}
                                </button>
                                <button 
                                  onClick={() => updateBookingStatus(booking.id, 'rejected')}
                                  className="bg-white/5 text-[#818384] border border-[#343536] px-4 py-3 rounded-sm text-[9px] font-black uppercase tracking-widest hover:bg-[#1d9bf0]/10 hover:text-[#1d9bf0] hover:border-[#1d9bf0]/30 transition-all flex items-center gap-1.5 active:scale-95 italic"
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
                          <p className="text-[10px] font-black text-[#1d9bf0] text-left uppercase tracking-[0.2em] ml-1 mb-2 italic">{t('confirmedAppointments')}</p>
                          {bookings.filter((b: any) => b.status === 'approved').reverse().slice(0, 10).map((booking: any) => (
                            <div key={booking.id} className="bg-[#272729] border border-[#343536] rounded-sm p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 group shadow-sm">
                              <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-sm overflow-hidden bg-[#1a1a1b] border border-[#343536]">
                                  <User className="w-full h-full p-2 text-[#818384]" />
                                </div>
                                <div className="text-left font-medium">
                                  <p className="text-[11px] font-black text-white uppercase tracking-widest italic">{booking.user?.full_name}</p>
                                  <div className="flex items-center gap-2 text-[9px] text-[#818384] uppercase tracking-widest italic">
                                    <span>{booking.service?.title}</span>
                                    <span className="w-1 h-1 bg-slate-600 rounded-full" />
                                    <span>{booking.booking_date} {booking.booking_time}</span>
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <button 
                                  onClick={() => navigate(`/messages?type=user&id=${booking.user_id}&businessId=${businessProfile.id}`)}
                                  className="p-2.5 text-[#818384] hover:text-[#1d9bf0] hover:bg-white/5 border border-transparent hover:border-[#343536] rounded-sm transition-all"
                                  title={t('message')}
                                >
                                  <MessageSquare size={16} />
                                </button>
                                <span className="flex items-center gap-1.5 text-[9px] font-black text-[#1d9bf0] bg-[#1d9bf0]/10 px-3 py-1.5 rounded-sm uppercase tracking-widest border border-[#1d9bf0]/20 italic">
                                  <CheckCircle2 size={12} /> {t('confirmed')}
                                </span>
                                <button 
                                  onClick={() => updateBookingStatus(booking.id, 'cancelled')}
                                  className="p-2 text-slate-400 hover:text-[#1d9bf0] transition-colors opacity-0 group-hover:opacity-100"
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
                        <div className="py-20 text-center text-[#818384]">
                          <Calendar size={64} className="mx-auto mb-6 opacity-30 text-[#1d9bf0]" />
                          <p className="text-[10px] font-black uppercase tracking-widest opacity-80 italic">{t('noBookingsYet')}</p>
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
                  <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden shadow-2xl text-left">
                    <div className="p-6 border-b border-[#343536] flex items-center justify-between bg-[#272729]/30">
                      <div className="flex items-center gap-4">
                        <div className="p-3 bg-[#1d9bf0]/10 text-[#1d9bf0] rounded-sm border border-[#1d9bf0]/20 text-left">
                          <Zap size={20} />
                        </div>
                        <div>
                          <h3 className="text-sm font-black text-white tracking-widest uppercase text-left italic">{t('services')}</h3>
                          <p className="text-[9px] text-[#818384] font-black uppercase tracking-widest text-left italic">{t('manageServices') || 'Gerenciar Serviços'}</p>
                        </div>
                      </div>
                      <button 
                        onClick={() => setShowCreateService(true)}
                        className="px-6 py-4 bg-[#1d9bf0] text-black rounded-sm font-black text-[10px] uppercase tracking-widest hover:opacity-90 transition-all border border-[#1d9bf0]/20 flex items-center gap-2 italic"
                      >
                        <Plus size={16} /> {t('createService')}
                      </button>
                    </div>
                    <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                      {services?.map((service: any) => (
                        <div key={service.id} className="p-6 bg-[#272729]/40 border border-[#343536] rounded-sm group hover:border-[#1d9bf0]/40 transition-all text-left">
                          <div className="flex justify-between items-start mb-4">
                            <h4 className="font-black text-white uppercase tracking-widest text-[12px] italic leading-tight text-left">{service.title}</h4>
                            <div className="flex items-center gap-2">
                               <button className="p-2.5 hover:bg-white/5 border border-transparent hover:border-[#343536] text-[#818384] hover:text-white rounded-sm transition-all"><Edit3 size={14} /></button>
                               <button onClick={() => {}} className="p-2.5 hover:bg-[#1d9bf0]/10 border border-transparent hover:border-[#1d9bf0]/20 text-[#818384] hover:text-[#1d9bf0] rounded-sm transition-all"><Trash2 size={14} /></button>
                            </div>
                          </div>
                          <div className="flex items-center gap-4 text-[9px] font-black uppercase tracking-widest mb-6 italic">
                            <span className="text-[#1d9bf0] bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 px-2.5 py-1 rounded-sm">{service.price} {service.currency || 'USD'}</span>
                            <span className="text-[#343536]">•</span>
                            <span className="text-[#818384] flex items-center gap-1.5"><Clock size={12} className="text-[#1d9bf0]/60" /> {service.duration}</span>
                          </div>
                          <p className="text-[10px] text-left text-[#818384] font-black uppercase tracking-widest opacity-90 italic leading-relaxed">{service.description}</p>
                        </div>
                      ))}
                      {(!services || services.length === 0) && (
                        <div className="col-span-full py-20 text-center text-[#818384]">
                          <Zap size={64} className="mx-auto mb-6 opacity-30 text-[#1d9bf0]" />
                          <p className="text-[10px] font-black uppercase tracking-widest opacity-80 italic">Nenhum serviço disponível</p>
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
                  <div className="bg-[#272729] border border-[#343536] rounded-sm p-8 relative overflow-hidden group shadow-sm bg-[#272729] text-left">
                    <div className="absolute top-0 right-0 w-48 h-48 bg-[#1d9bf0]/5 rounded-full blur-3xl -mr-24 -mt-24 group-hover:bg-[#1d9bf0]/10 transition-all duration-700" />
                    <div className="relative z-10 w-full max-w-xl text-left">
                      <div className="flex items-center gap-4 mb-8">
                        <div className="p-4 bg-[#1d9bf0]/10 text-[#1d9bf0] rounded-sm border border-[#1d9bf0]/20 group-hover:scale-105 transition-transform shadow-inner text-left">
                          <FileText size={24} />
                        </div>
                        <div>
                          <h3 className="text-sm font-black text-white tracking-widest uppercase text-left italic">{t('menu')}</h3>
                          <p className="text-[9px] text-[#818384] font-black uppercase tracking-widest text-left italic">{t('interactiveMenu') || 'Cardápio Interativo'}</p>
                        </div>
                      </div>
                      <p className="text-[10px] text-[#818384] font-black uppercase tracking-widest leading-relaxed mb-8 opacity-90 italic text-left">
                        {t('menuDescription') || 'Crie um cardápio interativo com planos de assessoria, checklist de imigração e fluxograma de processos para converter mais leads em clientes.'}
                      </p>
                      <button 
                        onClick={() => setShowMenuEditor(true)}
                        className="w-full md:w-fit px-12 py-4.5 bg-[#1d9bf0] text-black border border-[#1d9bf0]/20 font-black rounded-sm text-[10px] uppercase tracking-widest hover:opacity-90 transition-all active:scale-95 shadow-sm flex items-center justify-center gap-2 italic"
                      >
                        <Zap size={14} className="fill-current animate-pulse text-white" /> {interactiveMenu ? t('editMenu') : t('createMenu')}
                      </button>
                      {interactiveMenu && (
                        <div className="mt-8 flex items-center gap-3 justify-center bg-[#1d9bf0]/5 py-3.5 rounded-sm border border-[#1d9bf0]/10 w-fit px-6 mx-auto md:mx-0">
                           <div className="w-2 h-2 bg-[#1d9bf0] rounded-full animate-pulse shadow-sm" />
                           <span className="text-[9px] font-black text-[#1d9bf0] uppercase tracking-widest italic">Cardápio Estratégico Ativo</span>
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
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10 pb-6 border-b border-[#343536] max-w-6xl mx-auto">
        <div>
          <h1 className="text-[15px] font-black uppercase tracking-widest text-white mb-1 italic">DASHBOARD</h1>
          <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest opacity-85 italic">{t('manageJourney')}</p>
        </div>
        <div className="flex items-center gap-3">
          <button className="px-6 py-4 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] rounded-sm font-black text-[10px] uppercase tracking-widest text-white transition-all flex items-center gap-2 italic">
            <Settings size={14} /> {t('settings')}
          </button>
          <button className="px-6 py-4 bg-[#1d9bf0]/10 text-[#1d9bf0] border border-[#1d9bf0]/20 hover:bg-[#1d9bf0] hover:text-white rounded-sm font-black text-[10px] uppercase tracking-widest transition-all flex items-center gap-2 italic">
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
                className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 cursor-pointer hover:border-[#1d9bf0]/30 transition-all active:scale-95 shadow-sm group"
                onClick={() => stat.label === t('messages') && setShowChat(true)}
              >
                <div className="p-3 bg-[#1d9bf0]/10 text-[#1d9bf0] w-fit rounded-sm border border-[#1d9bf0]/20 mb-4 transition-transform group-hover:scale-105">
                  <stat.icon size={20} />
                </div>
                <div className="text-3xl font-black mb-1 text-white italic">{stat.value}</div>
                <div className="text-[9px] text-[#818384] uppercase tracking-widest font-black opacity-85 italic">{stat.label}</div>
              </div>
            ))}
          </div>

          {/* Recent Bookings */}
          <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-8 relative overflow-hidden">
            <div className="flex items-center justify-between mb-8 relative z-10">
              <h3 className="text-sm font-black text-white tracking-widest uppercase italic">{t('upcomingConsultations')}</h3>
              <Link to="/bookings" className="text-[10px] text-[#1d9bf0] font-black uppercase tracking-widest hover:text-[#1d9bf0]/80 transition-colors border-b border-[#1d9bf0]/20 pb-0.5 italic">{t('viewAll')}</Link>
            </div>
            <div className="space-y-4 relative z-10">
              {RECENT_BOOKINGS.map((booking) => (
                <div key={booking.id} className="p-5 bg-[#272729]/30 border border-[#343536] rounded-sm flex items-center justify-between group hover:border-[#1d9bf0]/30 transition-all">
                  <div className="flex items-center gap-5">
                    <div className="w-14 h-14 rounded-sm bg-[#1a1a1b] flex items-center justify-center text-[#1d9bf0] border border-[#343536]">
                      <Calendar size={24} />
                    </div>
                    <div>
                      <div className="font-black text-white group-hover:text-[#1d9bf0] transition-colors uppercase tracking-widest text-[11px] italic">{booking.specialist}</div>
                      <div className="text-[10px] text-[#818384] font-black uppercase tracking-widest flex items-center gap-2 mt-1 italic">
                        <Clock size={12} className="text-[#1d9bf0]" />
                        {booking.date} {t('at')} {booking.time}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-6">
                    <div className={cn(
                      "px-3 py-1.5 rounded-sm text-[9px] font-black uppercase tracking-widest flex items-center gap-2 border italic",
                      booking.status === 'approved' ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20" : "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20"
                    )}>
                      {booking.status === 'approved' ? <CheckCircle2 size={12} /> : <Clock size={12} />}
                      {booking.status === 'approved' ? t('confirmed') : t('pending')}
                    </div>
                    <ChevronRight size={18} className="text-[#818384] group-hover:text-white group-hover:translate-x-1 transition-all" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: Business Pages */}
        <div className="space-y-8 text-left">
          <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-8 relative overflow-hidden">
            <div className="flex items-center justify-between mb-8 relative z-10">
              <h3 className="text-sm font-black text-white tracking-widest uppercase italic">{t('businessPages')}</h3>
              <button 
                onClick={() => navigate('/specialist-settings')}
                className="p-2.5 bg-[#1d9bf0] hover:opacity-90 border border-[#1d9bf0]/20 text-black rounded-sm transition-all active:scale-90"
              >
                <Plus size={16} />
              </button>
            </div>
            
            <div className="space-y-4 mb-8 relative z-10">
              {MY_BUSINESS_PAGES.map((page) => (
                <div key={page.id} className="p-6 bg-[#272729]/30 border border-[#343536] rounded-sm group hover:border-[#1d9bf0]/30 transition-all">
                  <div className="flex items-center justify-between mb-4 gap-2">
                    <div className="font-black text-white text-md group-hover:text-[#1d9bf0] transition-colors uppercase tracking-widest italic">{page.name}</div>
                    <div className="px-3 py-1 bg-[#1d9bf0]/10 text-[#1d9bf0] rounded-sm text-[9px] font-black uppercase tracking-widest border border-[#1d9bf0]/20 italic shrink-0">
                      {page.status}
                    </div>
                  </div>
                  <div className="text-[9px] text-[#818384] font-black uppercase tracking-widest mb-6 opacity-85 italic">{page.category} • {page.id_code}</div>
                  <Link to={`/specialists/${page.id}`} className="w-full py-4 bg-[#1a1a1b] hover:bg-[#272729] text-white rounded-sm text-[10px] font-black uppercase tracking-widest flex items-center justify-center transition-all active:scale-95 border border-[#343536] italic">
                    {t('managePage')}
                  </Link>
                </div>
              ))}
            </div>

            <div className="p-6 bg-[#1d9bf0]/5 border border-[#1d9bf0]/15 rounded-sm relative z-10">
              <div className="flex items-center gap-3 mb-3 text-[#1d9bf0]">
                <Shield size={18} />
                <span className="font-black text-[10px] uppercase tracking-widest italic">{t('verificationRequired')}</span>
              </div>
              <p className="text-[10px] text-[#818384] leading-relaxed mb-6 font-black uppercase tracking-widest italic opacity-85">{t('uploadDocsDesc')}</p>
              <button 
                onClick={() => addToast('Verificação indisponível temporariamente', 'info')}
                className="w-full py-4 bg-[#1d9bf0] text-black border border-[#1d9bf0]/20 font-black rounded-sm text-[10px] uppercase tracking-widest hover:opacity-90 transition-all active:scale-95 italic"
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
              className="relative w-full max-w-md mx-4 bg-[#1a1a1b] border border-[#343536] rounded-sm shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="flex items-center justify-between p-6 border-b border-[#343536] flex-none bg-[#1a1a1b]">
                <div className="flex items-center gap-3">
                  <div className="p-3 bg-[#1d9bf0]/10 text-[#1d9bf0] rounded-sm border border-[#1d9bf0]/20">
                    <Zap size={20} />
                  </div>
                  <h3 className="text-[12px] font-black uppercase tracking-widest text-white italic">{t('createNewService') || 'Criar Novo Serviço'}</h3>
                </div>
                <button onClick={() => setShowCreateService(false)} className="text-[#818384] hover:text-white p-2 hover:bg-white/5 rounded-sm border border-transparent hover:border-[#343536] transition-all">
                  <X size={20} />
                </button>
              </div>

              <div className="p-8 flex-1 overflow-y-auto custom-scrollbar space-y-6 bg-[#1a1a1b]">
                <div className="space-y-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic mb-3 block">{t('serviceName') || 'Nome do Serviço'}</label>
                  <input 
                    value={newService.name}
                    onChange={e => setNewService({ ...newService, name: e.target.value })}
                    className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm px-4 py-4 text-[10px] text-white font-black uppercase tracking-widest outline-none focus:border-[#1d9bf0] focus:ring-1 focus:ring-[#1d9bf0]/50 transition-all italic placeholder-[#818384]"
                    placeholder="Ex: Consultoria de Visto D7"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic mb-3 block">{t('serviceDescription') || 'Descrição'}</label>
                  <textarea 
                    value={newService.description}
                    onChange={e => setNewService({ ...newService, description: e.target.value })}
                    className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm px-4 py-4 text-[10px] text-white font-black uppercase tracking-widest outline-none focus:border-[#1d9bf0] focus:ring-1 focus:ring-[#1d9bf0]/50 transition-all h-32 resize-none italic placeholder-[#818384]"
                    placeholder="Descreva o que está incluído no serviço..."
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic mb-3 block">{t('price') || 'Preço'}</label>
                    <div className="flex gap-2">
                      <select 
                        value={newService.currency}
                        onChange={e => setNewService({ ...newService, currency: e.target.value })}
                        className="bg-[#1a1a1b] border border-[#343536] rounded-sm px-3 py-4 text-[10px] text-white font-black uppercase tracking-widest outline-none focus:border-[#1d9bf0] transition-all italic appearance-none"
                      >
                        <option value="Euro" className="bg-[#1a1a1b] text-white">Euro (€)</option>
                        <option value="Dollar" className="bg-[#1a1a1b] text-white">Dollar ($)</option>
                        <option value="Real" className="bg-[#1a1a1b] text-white">Real (R$)</option>
                        <option value="Kwanza" className="bg-[#1a1a1b] text-white">Kwanza (AOA)</option>
                      </select>
                      <input 
                        type="number"
                        value={newService.price}
                        onChange={e => setNewService({ ...newService, price: e.target.value })}
                        className="flex-1 bg-[#1a1a1b] border border-[#343536] rounded-sm px-4 py-4 text-[10px] text-white font-black uppercase tracking-widest outline-none focus:border-[#1d9bf0] focus:ring-1 focus:ring-[#1d9bf0]/50 transition-all italic placeholder-[#818384]"
                        placeholder="0.00"
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic mb-3 block">{t('duration') || 'Duração'}</label>
                    <div className="flex gap-2">
                      <select 
                        value={newService.durationUnit}
                        onChange={e => setNewService({ ...newService, durationUnit: e.target.value })}
                        className="bg-[#1a1a1b] border border-[#343536] rounded-sm px-3 py-4 text-[10px] text-white font-black uppercase tracking-widest outline-none focus:border-[#1d9bf0] transition-all italic appearance-none"
                      >
                        <option value="minutes" className="bg-[#1a1a1b] text-white">{t('minutes')}</option>
                        <option value="hours" className="bg-[#1a1a1b] text-white">{t('hours')}</option>
                        <option value="days" className="bg-[#1a1a1b] text-white">{t('days')}</option>
                      </select>
                      <input 
                        type="number"
                        value={newService.durationValue}
                        onChange={e => setNewService({ ...newService, durationValue: e.target.value })}
                        className="flex-1 bg-[#1a1a1b] border border-[#343536] rounded-sm px-4 py-4 text-[10px] text-white font-black uppercase tracking-widest outline-none focus:border-[#1d9bf0] focus:ring-1 focus:ring-[#1d9bf0]/50 transition-all italic placeholder-[#818384]"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic mb-3 block">{t('availableDays') || 'Dias Disponíveis'}</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(day => (
                      <label key={day} className="flex items-center gap-2 p-3 bg-[#272729] border border-[#343536] rounded-sm cursor-pointer hover:border-[#1d9bf0]/30 transition-all">
                        <input 
                          type="checkbox" 
                          checked={newService.availableDays.includes(day)}
                          onChange={(e) => {
                            const days = e.target.checked 
                              ? [...newService.availableDays, day]
                              : newService.availableDays.filter(d => d !== day);
                            setNewService({ ...newService, availableDays: days });
                          }}
                          className="w-4 h-4 rounded-sm border-[#343536] bg-[#1a1a1b] text-[#1d9bf0] focus:ring-[#1d9bf0] focus:ring-offset-0 focus:ring-offset-transparent"
                        />
                        <span className="text-[9px] font-black text-white uppercase tracking-widest italic">{t(day.toLowerCase()) || day}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic mb-3 block">{t('availableHours') || 'Horários Disponíveis'}</label>
                  <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 max-h-40 overflow-y-auto pr-2 custom-scrollbar">
                    {Array.from({ length: 24 }).map((_, i) => {
                      const hour = `${i.toString().padStart(2, '0')}:00`;
                      return (
                        <label key={hour} className="flex items-center gap-2 p-2 bg-[#272729] border border-[#343536] rounded-sm cursor-pointer hover:border-[#1d9bf0]/30 transition-all">
                          <input 
                            type="checkbox" 
                            checked={newService.availableHours.includes(hour)}
                            onChange={(e) => {
                              const hours = e.target.checked 
                                ? [...newService.availableHours, hour].sort()
                                : newService.availableHours.filter(h => h !== hour);
                              setNewService({ ...newService, availableHours: hours });
                            }}
                            className="w-4 h-4 rounded-sm border-[#343536] bg-[#1a1a1b] text-[#1d9bf0] focus:ring-[#1d9bf0] focus:ring-offset-0 focus:ring-offset-transparent"
                          />
                          <span className="text-[9px] font-bold text-white">{hour}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="p-8 border-t border-[#343536] flex-none bg-[#1a1a1b] flex gap-4">
                <button 
                  onClick={() => setShowCreateService(false)}
                  className="flex-1 py-4 bg-transparent border border-[#343536] hover:bg-white/5 text-[10px] font-black uppercase tracking-widest text-[#818384] hover:text-white rounded-sm transition-all italic"
                >
                  {t('cancel') || 'Cancelar'}
                </button>
                <button 
                  onClick={handleCreateService}
                  disabled={isSubmitting}
                  className="flex-[2] py-4 bg-[#1d9bf0] text-black border border-[#1d9bf0]/20 font-black text-[10px] uppercase tracking-widest rounded-sm hover:opacity-90 transition-all flex items-center justify-center gap-3 active:scale-95 disabled:opacity-50 shadow-sm italic"
                >
                  {isSubmitting ? <Loader2 size={18} className="animate-spin text-white" /> : <PlusCircle size={18} className="text-white" />}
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
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="relative w-full max-w-2xl bg-[#242526] border border-white/10 rounded-lg flex flex-col h-[80vh] overflow-hidden shadow-2xl">
              {/* Header */}
              <div className="p-6 border-b border-white/10 flex items-center justify-between bg-[#18191a]/30">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 bg-blue-600 rounded-lg flex items-center justify-center">
                    <Shield size={24} className="text-white" />
                  </div>
                  <div>
                    <h3 className="font-black text-white">{t('supportLabel')}</h3>
                    <p className="text-[10px] text-blue-500 font-black uppercase tracking-widest">{t('administration')}</p>
                  </div>
                </div>
                <button onClick={() => setShowChat(false)} className="p-2 hover:bg-white/5 rounded-full transition-colors text-slate-500 hover:text-white">
                  <XCircle size={28} />
                </button>
              </div>

              {/* Chat Area */}
              <div className="flex-1 overflow-y-auto p-6 space-y-6 scrollbar-hide bg-[#18191a]/10">
                {loadingMessages ? (
                  <MessageSkeleton />
                ) : messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-slate-500 space-y-4">
                    <MessageSquare size={64} className="opacity-10" />
                    <p className="text-sm font-black uppercase tracking-widest opacity-50 italic">{t('startConversationWithAdmin')}</p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMe = msg.sender_id === user?.id;
                    return (
                      <div key={msg.id} className={cn("flex", isMe ? "justify-end" : "justify-start")}>
                        <div className={cn(
                          "max-w-[80%] p-4 rounded-lg space-y-2 relative",
                          isMe ? "bg-blue-600 text-black rounded-tr-none px-5" : "bg-[#3a3b3c] border border-white/5 rounded-tl-none px-5"
                        )}>
                          {!isMe && (
                            <p className="text-[9px] font-black text-blue-500 uppercase tracking-widest">
                              {t('teamLabel')}
                            </p>
                          )}
                          {msg.image_url && (
                             <div className="rounded-lg overflow-hidden border border-white/5 mb-2 bg-black/20">
                              <img src={msg.image_url} alt="Sent" className="max-w-full rounded-lg cursor-pointer hover:scale-105 transition-transform duration-500" onClick={() => window.open(msg.image_url, '_blank')} />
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
                <div ref={chatEndRef} />
              </div>

              {/* Input Area */}
              <div className="p-6 border-t border-white/10 bg-[#18191a]/30">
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
                    onClick={() => sendMessage()} 
                    disabled={!newMessage.trim() && !uploadingImage} 
                    className="p-4 bg-blue-600 hover:bg-blue-700 text-black rounded-2xl shadow-lg transition-all flex items-center justify-center disabled:opacity-50 active:scale-90"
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
