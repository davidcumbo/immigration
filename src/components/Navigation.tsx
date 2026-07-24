import React, { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Home, Search, Bell, User, Menu, PlusCircle, MessageSquare, Globe, Users, BookOpen, LayoutDashboard, BarChart3, HelpCircle, LogIn, LogOut, ArrowRight, GraduationCap, Languages, MapPin, X, Plane, Shield, Calendar, Clock, ExternalLink, MessageCircle, Trash2 as CancelIcon, Building2, Pin, Briefcase, AlertCircle, Send, Baby, Book, Wrench, Award, Heart, Info, Settings, TrendingUp, TrendingDown, ShoppingBag, Loader2, FileText, Ban, AlertTriangle, MoreHorizontal } from 'lucide-react';
import { Avatar } from './Avatar';
import { cn } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { Session } from '@supabase/supabase-js';
import { useLanguage, Language } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { useToast } from '../lib/ToastContext';
import { AnimatePresence, motion } from 'motion/react';
import logoImg from '../assets/images/regenerated_image_1778660882384.png';

export function Navbar({ onMenuClick, profile }: { onMenuClick?: () => void; profile?: any }) {
  const { session, signOut } = useAuth();
  const [hasNewMessages, setHasNewMessages] = useState(false);
  const [hasNewNotifications, setHasNewNotifications] = useState(false);
  const { language, setLanguage, t } = useLanguage();
  const { addToast } = useToast();
  const [showLangMenu, setShowLangMenu] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const navigate = useNavigate();

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = searchQuery.trim();
    if (!query) return;

    // Check for direct public_id match
    if (query.toUpperCase().startsWith('EDXIMMIG-USR-')) {
      const { data } = await supabase
        .from('business_profiles')
        .select('id')
        .eq('public_id', query.toUpperCase())
        .maybeSingle();
      
      if (data) {
        navigate(`/specialists/${data.id}`);
        setSearchQuery('');
        return;
      }
    }

    navigate(`/search?q=${encodeURIComponent(query)}`);
  };

  useEffect(() => {
    let active = true;
    let messageCleanup: (() => void) | undefined;
    let notificationCleanup: (() => void) | undefined;

    if (session) {
      checkNewMessages(session.user.id).then(cleanup => {
        if (active) {
          messageCleanup = cleanup;
        } else {
          cleanup();
        }
      });
      checkNewNotifications(session.user.id).then(cleanup => {
        if (active) {
          notificationCleanup = cleanup;
        } else {
          cleanup();
        }
      });
    }

    return () => {
      active = false;
      if (messageCleanup) messageCleanup();
      if (notificationCleanup) notificationCleanup();
    };
  }, [session]);

  const checkNewMessages = async (userId: string) => {
    const { count } = await supabase
      .from('admin_user_messages')
      .select('*', { count: 'exact', head: true })
      .eq('receiver_id', userId)
      .eq('is_read', false);
    
    setHasNewMessages((count || 0) > 0);

    // Subscribe to new messages
    const subscription = supabase
      .channel(`navbar_messages_${userId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'admin_user_messages',
        filter: `receiver_id=eq.${userId}`
      }, () => {
        setHasNewMessages(true);
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'admin_user_messages',
        filter: `receiver_id=eq.${userId}`
      }, () => {
        // Re-check if messages were read
        checkNewMessages(userId);
      })
      .subscribe();

    return () => {
      subscription.unsubscribe();
    };
  };

  const checkNewNotifications = async (userId: string) => {
    const { count } = await supabase
      .from('notifications')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('is_read', false);
    
    setHasNewNotifications((count || 0) > 0);

    const subscription = supabase
      .channel(`navbar_notifications_${userId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`
      }, () => {
        setHasNewNotifications(true);
      })
      .subscribe();

    return () => {
      subscription.unsubscribe();
    };
  };

  const languages: { code: Language; label: string; flag: string }[] = [
    { code: 'en', label: 'English', flag: '🇺🇸' },
    { code: 'pt', label: 'Português', flag: '🇵🇹' },
    { code: 'fr', label: 'Français', flag: '🇫🇷' },
  ];

  return (
    <nav className="fixed top-0 left-0 right-0 h-[48px] bg-[#1a1a1b] border-b border-[#343536] z-50 flex items-center px-4 gap-4">
      {/* Left: Logo */}
      <div className="flex items-center gap-2">
        <Link to="/" className="flex items-center gap-3 pr-2">
          <div className="w-8 h-8 rounded-full bg-[#1d9bf0] flex items-center justify-center overflow-hidden shrink-0 border border-white/10">
            <span className="font-bold text-[#1a1a1b] text-sm">I</span>
          </div>
          <span className="hidden lg:block font-bold text-[#d7dadc] text-[15px] uppercase tracking-wider">IMMIGRATION7</span>
        </Link>
      </div>
      
      {/* Search Bar (Reddit Style) */}
      <div className="flex-1 hidden md:flex justify-center max-w-[690px]">
        <form onSubmit={handleSearch} className="w-full">
          <div className="relative group">
            <div className="absolute left-3 top-1/2 -translate-y-1/2 text-[#818384] group-focus-within:text-[#d7dadc]">
              <Search size={18} />
            </div>
            <input 
              type="text" 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('searchPlaceholder') || 'Pesquisar no IMMIGRATION7...'}
              className="w-full bg-[#272729] border border-[#343536] hover:border-[#d7dadc] hover:bg-[#1a1a1b] focus:bg-[#1a1a1b] focus:border-[#d7dadc] rounded-md py-1.5 pl-10 pr-4 text-[14px] text-[#d7dadc] placeholder-[#818384] outline-none transition-all"
            />
          </div>
        </form>
      </div>

      {/* Right: User Stats & Actions */}
      <div className="flex items-center gap-4 ml-auto">
        <div className="flex items-center gap-2">
          {/* Search Button (Mobile Only) */}
          <Link 
            to="/search" 
            className="p-2 text-[#d7dadc] hover:bg-[#272729] rounded transition-all md:hidden"
            title={t('search') || 'Pesquisar'}
          >
            <Search size={20} />
          </Link>

          {session ? (
            <>
              {/* Create Post Button */}
              <Link 
                to="/profile?create=true"
                className="hidden md:flex items-center gap-1.5 px-3 py-1.5 bg-[#272729] hover:bg-[#343536] text-[#d7dadc] hover:text-white border border-[#343536] rounded-full transition-all text-xs font-bold"
                title={t('createPost') || 'Criar Publicação'}
              >
                <PlusCircle size={14} className="text-[#1d9bf0]" />
                <span className="uppercase tracking-wider text-[10px]">{t('createPost') || 'Criar'}</span>
              </Link>

              {/* Messages Button */}
              <Link 
                to="/messages" 
                className="p-2 text-[#d7dadc] hover:bg-[#272729] rounded transition-all relative"
                title={t('messages') || 'Mensagens'}
              >
                <MessageSquare size={20} className={cn(hasNewMessages && "text-[#1d9bf0]")} />
                {hasNewMessages && (
                  <span className="absolute top-2 right-2 w-2 h-2 bg-[#1d9bf0] rounded-full border border-[#1a1a1b]" />
                )}
              </Link>

              {/* Notifications Button */}
              <Link 
                to="/notifications" 
                className="p-2 text-[#d7dadc] hover:bg-[#272729] rounded transition-all relative"
                title={t('notifications') || 'Notificações'}
              >
                <Bell size={20} className={cn(hasNewNotifications && "fill-[#d7dadc]")} />
                {hasNewNotifications && (
                  <span className="absolute top-2 right-2 w-2 h-2 bg-[#1d9bf0] rounded-full border border-[#1a1a1b]" />
                )}
              </Link>

              {/* User Profile Avatar */}
              <Link to="/profile" className="w-8 h-8 rounded-full overflow-hidden border border-[#343536] hover:brightness-110 transition-all">
                <Avatar src={profile?.avatar_url} className="w-full h-full" />
              </Link>
            </>
          ) : (
            <Link 
              to="/auth" 
              className="px-6 py-1.5 bg-[#d7dadc] text-[#1a1a1b] rounded-full hover:bg-white transition-colors text-sm font-bold"
            >
              {t('logIn') || 'Log In'}
            </Link>
          )}
        </div>
      </div>
    </nav>
  );
}

export function BottomNav({ onMenuClick, profile }: { onMenuClick?: () => void; profile?: any }) {
  const location = useLocation();
  const { session } = useAuth();
  const [hasNewMessages, setHasNewMessages] = useState(false);
  const { t } = useLanguage();
  const { addToast } = useToast();

  useEffect(() => {
    let active = true;
    let messageCleanup: (() => void) | undefined;

    if (session) {
      checkNewMessages(session.user.id).then(cleanup => {
        if (active) {
          messageCleanup = cleanup;
        } else {
          cleanup();
        }
      });
    }

    return () => {
      active = false;
      if (messageCleanup) messageCleanup();
    };
  }, [session]);

  const checkNewMessages = async (userId: string) => {
    const { count } = await supabase
      .from('admin_user_messages')
      .select('*', { count: 'exact', head: true })
      .eq('receiver_id', userId)
      .eq('is_read', false);
    
    setHasNewMessages((count || 0) > 0);

    const subscription = supabase
      .channel(`bottom_nav_messages_${userId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'admin_user_messages',
        filter: `receiver_id=eq.${userId}`
      }, () => {
        setHasNewMessages(true);
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'admin_user_messages',
        filter: `receiver_id=eq.${userId}`
      }, () => {
        checkNewMessages(userId);
      })
      .subscribe();

    return () => {
      subscription.unsubscribe();
    };
  };
  
  const navItems = [
    { icon: Home, label: t('feed'), path: '/' },
    { icon: MapPin, label: t('turismo'), path: '/turismo' },
    { icon: Heart, label: t('relationships') || 'Namoro', path: '/relationships' },
    { icon: Users, label: t('community'), path: '/my-groups' },
    { icon: Menu, label: t('menu'), onClick: onMenuClick },
  ];

  return (
    <div className="fixed bottom-6 left-0 right-0 z-50 flex justify-center px-4 md:hidden pointer-events-none">
      <nav className="pointer-events-auto h-10 w-full max-w-sm bg-[#1c1d1e]/80 backdrop-blur-xl border border-white/10 rounded-2xl shadow-[0_8px_32px_rgba(0,0,0,0.4)] flex items-center justify-around px-2">
        {navItems.map((item) => {
          const isActive = item.path ? location.pathname === item.path : false;
          const isHeart = item.path === '/relationships';
          
          if (item.onClick) {
            return (
              <button
                key={item.label}
                onClick={item.onClick}
                className="flex flex-col items-center justify-center p-2 rounded-xl transition-all active:scale-90 text-[#b0b3b8] hover:bg-white/5"
              >
                <item.icon size={24} />
              </button>
            );
          }

          return (
            <Link 
              key={item.label} 
              to={item.path!} 
              className={cn(
                "flex flex-col items-center justify-center transition-all p-2 rounded-xl active:scale-90 relative",
                isActive 
                  ? (isHeart ? "text-[#1d9bf0] bg-[#1d9bf0]/10" : "text-[#0866ff] bg-[#0866ff]/10") 
                  : (isHeart ? "text-rose-400 hover:bg-white/5" : "text-[#b0b3b8] hover:bg-white/5")
              )}
            >
              <item.icon 
                size={24} 
                className={cn(
                  isActive && (isHeart ? "fill-red-500/20" : "fill-[#0866ff]/20"),
                  !isActive && isHeart && "animate-pulse text-[#1d9bf0]"
                )} 
              />
              {isActive && (
                <motion.div 
                  layoutId="bottomNavTab"
                  className={cn(
                    "absolute -bottom-1 w-1 h-1 rounded-full",
                    isHeart ? "bg-[#1d9bf0]" : "bg-[#0866ff]"
                  )}
                  transition={{ type: "spring", bounce: 0.2, duration: 0.6 }}
                />
              )}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

export function Sidebar({ isOpen, onClose, profile }: { isOpen?: boolean; onClose?: () => void; profile?: any }) {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { session, profile: authProfile, signOut } = useAuth();
  const [hasNewMessages, setHasNewMessages] = useState(false);
  const [hasNewNotifications, setHasNewNotifications] = useState(false);
  const [userBookings, setUserBookings] = useState<any[]>([]);
  const [loadingBookings, setLoadingBookings] = useState(false);
  const [showReservationsModal, setShowReservationsModal] = useState(false);
  const [pinnedTopics, setPinnedTopics] = useState<any[]>([]);
  const [pinnedSearch, setPinnedSearch] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [supportWhatsApp, setSupportWhatsApp] = useState('');
  const [supportFullName, setSupportFullName] = useState('');
  const [supportBusinessName, setSupportBusinessName] = useState('');
  const [sendingSupport, setSendingSupport] = useState(false);
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [eduSectionExpanded, setEduSectionExpanded] = useState(false);
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [selectedBookingForDetail, setSelectedBookingForDetail] = useState<any>(null);
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const eduCategories = [
    { id: 'infantil', label: t('eduInfantil'), icon: Baby },
    { id: 'primaria', label: t('eduPrimaria'), icon: Book },
    { id: 'secundaria', label: t('eduSecundaria'), icon: BookOpen },
    { id: 'tecnico', label: t('eduTecnico'), icon: Wrench },
    { id: 'superior', label: t('eduSuperior'), icon: GraduationCap },
    { id: 'linguas', label: t('eduLinguas'), icon: Languages },
    { id: 'especializada', label: t('eduEspecializada'), icon: Award },
    { id: 'especial', label: t('eduEspecial'), icon: Heart },
    { id: 'adultos', label: t('eduAdultos'), icon: Users },
  ];

  useEffect(() => {
    let active = true;
    let messageCleanup: (() => void) | undefined;
    let notificationCleanup: (() => void) | undefined;
    let sub: any;

    if (session) {
      checkNewMessages(session.user.id).then(cleanup => {
        if (active) {
          messageCleanup = cleanup;
        } else {
          cleanup();
        }
      });
      checkNewNotifications(session.user.id).then(cleanup => {
        if (active) {
          notificationCleanup = cleanup;
        } else {
          cleanup();
        }
      });
      fetchUserBookings(session.user.id);
      fetchPinnedTopics();
      sub = subscribeToBookings(session.user.id);
    } else {
      setUserBookings([]);
      setPinnedTopics([]);
    }

    return () => {
      active = false;
      if (messageCleanup) messageCleanup();
      if (notificationCleanup) notificationCleanup();
      if (sub) sub.unsubscribe();
    };
  }, [session]);

  useEffect(() => {
    const handleStorageChange = () => fetchPinnedTopics();
    window.addEventListener('storage', handleStorageChange);
    window.addEventListener('pinned_topics_updated', handleStorageChange);
    return () => {
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('pinned_topics_updated', handleStorageChange);
    };
  }, []);

  const handleSendSupport = () => {
    if (!supportMessage || !supportEmail || !supportFullName) return;
    
    const subject = encodeURIComponent(`Suporte EDX: ${supportFullName}${supportBusinessName ? ` - ${supportBusinessName}` : ''}`);
    const body = encodeURIComponent(
      `Nome Completo: ${supportFullName}\n` +
      `Email: ${supportEmail}\n` +
      `WhatsApp/Telefone: ${supportWhatsApp}\n` +
      `Página de Negócio: ${supportBusinessName || 'N/A'}\n\n` +
      `Mensagem:\n${supportMessage}`
    );
    
    const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=edximmigration7@gmail.com&su=${subject}&body=${body}`;
    window.open(gmailUrl, '_blank');
    
    setSupportMessage('');
    setSupportEmail('');
    setSupportWhatsApp('');
    setSupportFullName('');
    setSupportBusinessName('');
    setShowSupportModal(false);
    addToast(t('supportSuccess'), 'success');
  };

  const getPinnedTopicsKey = () => session?.user?.id ? `pinned_topics_${session.user.id}` : 'pinned_topics';

  const fetchPinnedTopics = async () => {
    const key = getPinnedTopicsKey();
    const pinnedIds = JSON.parse(localStorage.getItem(key) || '[]') as string[];
    if (pinnedIds.length === 0) {
      setPinnedTopics([]);
      return;
    }

    try {
      const { data, error } = await supabase
        .from('group_topics')
        .select('*')
        .in('id', pinnedIds)
        .is('deleted_at', null);

      if (error) throw error;
      setPinnedTopics(data || []);
    } catch (err) {
      console.error('Error fetching pinned topics:', err);
    }
  };

  const handleUnpin = (topicId: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const key = getPinnedTopicsKey();
    const pinned = JSON.parse(localStorage.getItem(key) || '[]') as string[];
    const newPinned = pinned.filter(id => id !== topicId);
    localStorage.setItem(key, JSON.stringify(newPinned));
    window.dispatchEvent(new CustomEvent('pinned_topics_updated'));
    fetchPinnedTopics();
  };

  const fetchUserBookings = async (userId: string) => {
    try {
      setLoadingBookings(true);
      const { data, error } = await supabase
        .from('bookings')
        .select(`
          *,
          business:business_profiles(id, business_name, logo_url, owner_id),
          service:services(title)
        `)
        .eq('user_id', userId)
        .order('booking_date', { ascending: false })
        .order('booking_time', { ascending: false });

      if (error) throw error;
      setUserBookings(data || []);
    } catch (err) {
      console.error('Error fetching user bookings:', err);
    } finally {
      setLoadingBookings(false);
    }
  };

  const subscribeToBookings = (userId: string) => {
    return supabase
      .channel(`sidebar_bookings_${userId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'bookings',
        filter: `user_id=eq.${userId}`
      }, () => {
        fetchUserBookings(userId);
      })
      .subscribe();
  };

  const handleCancelBooking = async (bookingId: string) => {
    if (!confirm(t('confirmCancel'))) return;

    try {
      const { error } = await supabase
        .from('bookings')
        .delete()
        .eq('id', bookingId);

      if (error) throw error;
      addToast(t('bookingCancelled'), 'success');
      if (session) fetchUserBookings(session.user.id);
    } catch (err) {
      console.error('Error cancelling booking:', err);
    }
  };

  const checkNewMessages = async (userId: string) => {
    const { count } = await supabase
      .from('admin_user_messages')
      .select('*', { count: 'exact', head: true })
      .eq('receiver_id', userId)
      .eq('is_read', false);
    
    setHasNewMessages((count || 0) > 0);

    const subscription = supabase
      .channel(`sidebar_messages_${userId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'admin_user_messages',
        filter: `receiver_id=eq.${userId}`
      }, () => {
        setHasNewMessages(true);
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'admin_user_messages',
        filter: `receiver_id=eq.${userId}`
      }, () => {
        checkNewMessages(userId);
      })
      .subscribe();

    return () => {
      subscription.unsubscribe();
    };
  };

  const checkNewNotifications = async (userId: string) => {
    const { count } = await supabase
      .from('notifications')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('is_read', false);
    
    setHasNewNotifications((count || 0) > 0);

    const subscription = supabase
      .channel(`sidebar_notifications_${userId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`
      }, () => {
        setHasNewNotifications(true);
      })
      .subscribe();

    return () => {
      subscription.unsubscribe();
    };
  };

  useEffect(() => {
    if (onClose) onClose();
  }, [location.pathname]);

  return (
    <>
      {isOpen && (
        <div 
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[60] md:hidden"
          onClick={onClose}
        />
      )}

      <aside className={cn(
        "fixed z-[70] p-0 overflow-y-auto custom-scrollbar transition-all duration-300",
        // Mobile-only styles
        "max-md:left-0 max-md:top-0 max-md:bottom-0 max-md:border-r max-md:border-[#343536] max-md:w-72 max-md:bg-[#1a1a1b]",
        isOpen ? "max-md:translate-x-0" : "max-md:-translate-x-full",
        // Desktop-only styles
        "md:translate-x-0 md:top-[48px] md:left-4 md:bottom-0 md:h-[calc(100vh-48px)] md:w-56 lg:w-64 md:z-30 md:bg-transparent md:border-none md:shadow-none"
      )}>
        <div className="flex items-center justify-between p-4 md:hidden">
          <Link to="/" className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-full bg-[#1d9bf0] flex items-center justify-center overflow-hidden border border-white/10 p-1">
              <span className="font-bold text-[#1a1a1b]">U</span>
            </div>
            <span className="font-bold text-lg tracking-tight text-[#e4e6eb]">r/UnitedAfrica</span>
          </Link>
          <button onClick={onClose} className="p-2 text-[#818384] hover:text-white transition-colors">
            <X size={20} />
          </button>
        </div>

        {location.pathname === '/admin' ? (
          <div className="py-4 space-y-4">
            <div className="px-4 pb-2 border-b border-[#343536]">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-blue-600/20 flex items-center justify-center font-black text-blue-500 text-sm">
                  <Shield size={16} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white uppercase tracking-wider">{t('adminDashboard') || 'Painel Admin'}</h3>
                  <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Painel de Gestão</p>
                </div>
              </div>
            </div>

            <div className="space-y-0.5 px-2">
              {[
                { id: 'geral', label: t('tabAnalyticsGeral') || 'Geral', icon: BarChart3 },
                { id: 'verifications', label: t('tabVerifications') || 'Verificações', icon: Shield },
                { id: 'users', label: t('tabUsers') || 'Usuários', icon: Users },
                { id: 'businesses', label: t('tabBusinesses') || 'Negócios', icon: Building2 },
                { id: 'activations', label: t('tabActivations') || 'Ativações', icon: Globe },
                { id: 'deactivated', label: t('tabDeactivated') || 'Desativados', icon: Ban },
                { id: 'publicity', label: t('tabPublicity') || 'Histórias', icon: FileText },
                { id: 'publicity_cover_chat', label: t('tabPublicityCoverChat') || 'Capa & Chat', icon: FileText },
                { id: 'scholarships', label: t('tabScholarships') || 'Bolsas', icon: GraduationCap },
                { id: 'blog', label: 'Blog da Emigração', icon: BookOpen },
                { id: 'messages', label: t('tabMessages') || 'Mensagens', icon: MessageSquare },
                { id: 'accommodations', label: t('tabAccommodations') || 'Alojamentos', icon: Home },
                { id: 'reports', label: t('tabReports') || 'Denúncias', icon: AlertTriangle },
                { id: 'panfiloai', label: 'Panfilo.ai Brain', icon: HelpCircle },
              ].map((tab) => {
                const isActive = (searchParams.get('tab') || 'geral') === tab.id;
                return (
                  <Link
                    key={tab.id}
                    to={`/admin?tab=${tab.id}`}
                    onClick={onClose}
                    className={cn(
                      "w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-all text-left",
                      isActive 
                        ? "bg-blue-600/10 text-blue-400 font-bold border-l-2 border-blue-500" 
                        : "text-[#d7dadc] hover:bg-[#272729] hover:text-white"
                    )}
                  >
                    <tab.icon size={18} className={isActive ? "text-blue-400" : "text-[#818384]"} />
                    <span className="text-[13px]">{tab.label}</span>
                  </Link>
                );
              })}
            </div>

            <div className="h-[1px] bg-[#343536] my-1 mx-4" />

            <div className="px-2">
              <Link
                to="/"
                onClick={onClose}
                className="flex items-center gap-3 px-3 py-2 text-[#d7dadc] hover:bg-[#272729] rounded-lg transition-all"
              >
                <Home size={18} className="text-[#818384]" />
                <span className="text-[13px] font-bold">Voltar ao Início</span>
              </Link>
            </div>
          </div>
        ) : (
          <div className="flex flex-col h-full justify-between py-2 md:py-4">
            <div className="space-y-1.5 px-2">
              {[
                { icon: MapPin, label: t('turismo') || 'Turismo', path: '/turismo' },
                { icon: Users, label: t('myGroups') || 'Meus Grupos', path: '/my-groups' },
                { icon: Wrench, label: t('specialists') || 'Especialistas', path: '/specialists' },
                { icon: Globe, label: t('destinations') || 'Destinos', path: '/countries' },
                { icon: BookOpen, label: t('blog') || 'Blog', path: '/blog' },
                { icon: Building2, label: t('accommodations') || 'Alojamentos', path: '/accommodations' },
                { icon: GraduationCap, label: t('education') || 'Educação', path: '/education' },
                { icon: Briefcase, label: t('jobs') || 'Empregos', path: '/jobs' },
                { icon: ShoppingBag, label: t('marketCentral') || 'Mercado', path: '/market' },
                { icon: Calendar, label: t('myReservations') || 'Minhas Reservas', onClick: () => setShowReservationsModal(true) },
                { 
                  icon: MoreHorizontal, 
                  label: t('more') || 'Mais', 
                  onClick: () => setIsMoreOpen(!isMoreOpen),
                  count: hasNewMessages || hasNewNotifications,
                  isActive: isMoreOpen
                }
              ].map((item) => {
                const isActive = item.path ? location.pathname === item.path : (item.isActive || false);
                const Icon = item.icon;

                const content = (
                  <>
                    <div className="relative">
                      <Icon 
                        size={24} 
                        className={cn(
                          "transition-transform group-hover:scale-105 duration-200 shrink-0",
                          isActive ? "text-white" : "text-[#d7dadc] group-hover:text-white"
                        )} 
                      />
                      {item.count && (
                        <span className="absolute -top-1 -right-1 w-2 h-2 bg-[#1d9bf0] rounded-full border border-[#1a1a1b]" />
                      )}
                    </div>
                    <span className={cn(
                      "text-[17px] tracking-wide truncate font-medium",
                      isActive ? "font-bold text-white" : "text-[#d7dadc] group-hover:text-white"
                    )}>
                      {item.label}
                    </span>
                  </>
                );

                if (item.onClick) {
                  return (
                    <button
                      key={item.label}
                      onClick={() => {
                        item.onClick();
                        if (item.label !== 'Mais' && onClose) onClose();
                      }}
                      className={cn(
                        "w-full flex items-center gap-4 px-4 py-2.5 rounded-full transition-all text-left group relative",
                        isActive ? "bg-[#272729]/40" : "hover:bg-[#272729]/60"
                      )}
                    >
                      {content}
                    </button>
                  );
                }

                return (
                  <Link
                    key={item.label}
                    to={item.path!}
                    onClick={onClose}
                    className={cn(
                      "flex items-center gap-4 px-4 py-2.5 rounded-full transition-all group relative",
                      isActive ? "bg-[#272729]/40" : "hover:bg-[#272729]/60"
                    )}
                  >
                    {content}
                  </Link>
                );
              })}

            </div>
          </div>
        )}
      </aside>

      {/* Side flyout panel next to the sidebar */}
      <AnimatePresence>
        {isMoreOpen && (
          <>
            {/* Desktop click outside backdrop */}
            <div 
              className="fixed inset-0 z-[75] hidden md:block" 
              onClick={() => setIsMoreOpen(false)} 
            />
            
            {/* Mobile backdrop */}
            <div 
              className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[75] md:hidden" 
              onClick={() => setIsMoreOpen(false)} 
            />
            
            <motion.div
              initial={{ opacity: 0, x: -30 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -30 }}
              transition={{ type: "spring", stiffness: 300, damping: 30 }}
              className={cn(
                "fixed z-[80] bg-[#1a1a1b] border border-[#343536] rounded-sm shadow-2xl p-6 overflow-y-auto custom-scrollbar flex flex-col gap-5 text-left",
                // Mobile positions
                "max-md:inset-x-4 max-md:bottom-20 max-md:top-16",
                // Desktop positions right next to the left sidebar
                "md:top-[64px] md:left-[244px] lg:left-[276px] md:w-[340px] md:h-[calc(100vh-96px)]"
              )}
            >
              {/* Flyout Header */}
              <div className="flex items-center justify-between pb-3 border-b border-[#343536]">
                <div>
                  <h2 className="text-sm font-black uppercase tracking-widest italic text-white mb-0.5">
                    {t('moreResources') || 'Mais Recursos'}
                  </h2>
                  <p className="text-[10px] text-[#818384] font-black uppercase tracking-widest opacity-85 italic mt-1">
                    {t('accessAllSections') || 'Aceda a todas as secções sem scroll'}
                  </p>
                </div>
                <button 
                  onClick={() => setIsMoreOpen(false)}
                  className="p-2.5 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] rounded-sm text-[#818384] hover:text-white transition-colors shrink-0"
                >
                  <X size={14} />
                </button>
              </div>

              {/* Vertical Layout */}
              <div className="flex flex-col gap-5">
                
                {/* Column 1: Conexões & Mensagens */}
                <div className="space-y-3">
                  <div className="text-[10px] font-black uppercase tracking-widest text-[#1d9bf0] italic pl-1 mb-2">
                    {t('connectionsAndMessages') || 'Conexões & Mensagens'}
                  </div>
                  {([
                    { icon: Heart, label: t('relationships') || 'Namoro & Amizade', path: '/relationships', isNew: true, color: 'text-rose-400 group-hover:text-rose-300' },
                    { icon: MessageSquare, label: t('messages') || 'Mensagens', path: '/messages', count: hasNewMessages, color: 'text-[#1d9bf0] group-hover:text-white' },
                    { icon: Bell, label: t('notifications') || 'Notificações', path: '/notifications', count: hasNewNotifications, color: 'text-sky-400 group-hover:text-sky-300' }
                  ] as { icon: any; label: string; path?: string; onClick?: () => void; isNew?: boolean; color: string; count?: boolean }[]).map((item) => {
                    const isActive = item.path ? location.pathname === item.path : false;
                    const Icon = item.icon;

                    const innerContent = (
                      <>
                        <div className="relative flex items-center shrink-0">
                          <Icon size={18} className={cn("transition-transform group-hover:scale-105 duration-200 shrink-0", item.color)} />
                          {item.count && (
                            <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-[#1d9bf0] rounded-full animate-pulse border border-[#1a1a1b]" />
                          )}
                        </div>
                        <span className="text-[11px] font-black uppercase tracking-wider text-[#d7dadc] group-hover:text-white truncate italic">
                          {item.label}
                        </span>
                        {item.isNew && (
                          <span className="text-[8px] font-black px-1.5 py-0.5 bg-[#1d9bf0] text-black rounded-sm shrink-0">
                            {language === 'pt' ? 'NOVO' : 'NEW'}
                          </span>
                        )}
                      </>
                    );

                    if (item.onClick) {
                      return (
                        <button
                          key={item.label}
                          onClick={() => {
                            item.onClick();
                            if (onClose) onClose();
                          }}
                          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-sm border border-[#343536]/20 bg-[#1a1a1b] hover:bg-[#272729] hover:border-[#343536] transition-all text-left group"
                        >
                          {innerContent}
                        </button>
                      );
                    }

                    return (
                      <Link
                        key={item.label}
                        to={item.path!}
                        onClick={() => {
                          setIsMoreOpen(false);
                          if (onClose) onClose();
                        }}
                        className={cn(
                          "flex items-center gap-3 px-3 py-2.5 rounded-sm border transition-all group",
                          isActive 
                            ? "bg-[#1d9bf0]/10 border-[#1d9bf0]/30 text-white" 
                            : "bg-[#1a1a1b] border-[#343536]/20 hover:bg-[#272729] hover:border-[#343536]"
                        )}
                      >
                        {innerContent}
                      </Link>
                    );
                  })}
                </div>

                {/* Column 2: Atalhos Gerais */}
                <div className="space-y-3">
                  <div className="text-[10px] font-black uppercase tracking-widest text-[#1d9bf0] italic pl-1 mb-2">
                    {t('generalShortcuts') || 'Atalhos Gerais'}
                  </div>
                  {([
                    { icon: Home, label: t('inicio') || 'Página Inicial', path: '/', color: 'text-amber-400 group-hover:text-amber-300' },
                    { icon: Users, label: t('community') || 'Comunidades', path: '/community', color: 'text-emerald-400 group-hover:text-emerald-300' },
                    { icon: Search, label: t('popular') || 'Explorar', path: '/popular', color: 'text-[#1d9bf0] group-hover:text-white' }
                  ] as { icon: any; label: string; path?: string; onClick?: () => void; isNew?: boolean; color: string; count?: boolean }[]).map((item) => {
                    const isActive = item.path ? location.pathname === item.path : false;
                    const Icon = item.icon;

                    return (
                      <Link
                        key={item.label}
                        to={item.path!}
                        onClick={() => {
                          setIsMoreOpen(false);
                          if (onClose) onClose();
                        }}
                        className={cn(
                          "flex items-center gap-3 px-3 py-2.5 rounded-sm border transition-all group",
                          isActive 
                            ? "bg-[#1d9bf0]/10 border-[#1d9bf0]/30 text-white" 
                            : "bg-[#1a1a1b] border-[#343536]/20 hover:bg-[#272729] hover:border-[#343536]"
                        )}
                      >
                        <Icon size={18} className={cn("transition-transform group-hover:scale-105 duration-200 shrink-0", item.color)} />
                        <span className="text-[11px] font-black uppercase tracking-wider text-[#d7dadc] group-hover:text-white truncate italic">
                          {item.label}
                        </span>
                      </Link>
                    );
                  })}

                  {/* Education Accordion */}
                  <div className="border border-[#343536] rounded-sm overflow-hidden bg-[#272729]/10">
                    <button
                      onClick={() => setEduSectionExpanded(!eduSectionExpanded)}
                      className="w-full flex items-center justify-between p-2.5 text-[#d7dadc] hover:bg-[#272729]/40 transition-all text-left group"
                    >
                      <div className="flex items-center gap-3">
                        <GraduationCap size={18} className="text-[#1d9bf0] group-hover:text-white shrink-0" />
                        <span className="text-[11px] font-black uppercase tracking-wider text-white group-hover:text-white italic">
                          {t('education') || 'Categorias de Ensino'}
                        </span>
                      </div>
                      <motion.div animate={{ rotate: eduSectionExpanded ? 180 : 0 }} className="text-[#818384] group-hover:text-white shrink-0">
                        <TrendingDown size={14} />
                      </motion.div>
                    </button>
                    <AnimatePresence>
                      {eduSectionExpanded && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="overflow-hidden bg-[#1a1a1b]/60 border-t border-[#343536]"
                        >
                          <div className="p-2 grid grid-cols-1 gap-1">
                            {eduCategories.map((cat) => (
                              <Link
                                key={cat.id}
                                to={`/education?category=${cat.id}`}
                                onClick={() => {
                                  setIsMoreOpen(false);
                                  if (onClose) onClose();
                                }}
                                className="flex items-center gap-2.5 px-3 py-2 rounded-sm text-[10px] font-black uppercase tracking-widest italic text-[#818384] hover:text-white hover:bg-[#272729]/40 transition-all"
                              >
                                <cat.icon size={14} className="text-[#1d9bf0]/80 shrink-0" />
                                <span className="truncate">{cat.label}</span>
                              </Link>
                            ))}
                            <Link
                              to="/education"
                              onClick={() => {
                                setIsMoreOpen(false);
                                if (onClose) onClose();
                              }}
                              className="flex items-center gap-2.5 px-3 py-2 rounded-sm text-[10px] font-black uppercase tracking-widest italic text-[#1d9bf0] hover:bg-[#272729]/40 transition-all"
                            >
                              <BookOpen size={14} className="shrink-0" />
                              <span>{t('viewAll') || 'Ver Tudo'}</span>
                            </Link>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                </div>
              </div>

              {/* Footer divider */}
              <div className="h-[1px] bg-[#343536] my-2" />

              {/* Utility / Session control Footer */}
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-2 gap-3">
                  {(authProfile?.role === 'admin' || profile?.role === 'admin') && (
                    <Link
                      to="/admin"
                      onClick={() => {
                        setIsMoreOpen(false);
                        if (onClose) onClose();
                      }}
                      className="col-span-2 flex items-center gap-2.5 p-3 rounded-sm bg-[#1d9bf0]/10 border border-[#1d9bf0]/40 hover:bg-[#1d9bf0]/20 text-[10px] font-black uppercase tracking-widest text-[#1d9bf0] transition-all italic group"
                    >
                      <Shield size={15} className="text-[#1d9bf0] shrink-0" />
                      <span>{t('adminPanel') || 'Painel de Administração'}</span>
                    </Link>
                  )}
                  <Link
                    to="/profile"
                    onClick={() => {
                      setIsMoreOpen(false);
                      if (onClose) onClose();
                    }}
                    className="flex items-center gap-2.5 p-3 rounded-sm bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] text-[10px] font-black uppercase tracking-widest text-[#d7dadc] hover:text-white transition-all italic group"
                  >
                    <User size={15} className="text-[#818384] group-hover:text-white shrink-0" />
                    <span>{t('profile') || 'Perfil'}</span>
                  </Link>

                  <Link
                    to="/settings"
                    onClick={() => {
                      setIsMoreOpen(false);
                      if (onClose) onClose();
                    }}
                    className="flex items-center gap-2.5 p-3 rounded-sm bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] text-[10px] font-black uppercase tracking-widest text-[#d7dadc] hover:text-white transition-all italic group"
                  >
                    <Settings size={15} className="text-[#818384] group-hover:text-white shrink-0" />
                    <span>{t('accountSettings') || 'Configurações'}</span>
                  </Link>

                  <button
                    onClick={() => {
                      setShowSupportModal(true);
                      setIsMoreOpen(false);
                    }}
                    className="flex items-center gap-2.5 p-3 rounded-sm bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] text-[10px] font-black uppercase tracking-widest text-[#d7dadc] hover:text-white transition-all text-left italic group"
                  >
                    <HelpCircle size={15} className="text-[#818384] group-hover:text-white shrink-0" />
                    <span>{t('support') || 'Suporte'}</span>
                  </button>

                  {session && (
                    <button
                      onClick={() => {
                        signOut();
                        setIsMoreOpen(false);
                        if (onClose) onClose();
                      }}
                      className="flex items-center gap-2.5 p-3 rounded-sm bg-[#1d9bf0] hover:opacity-95 text-black text-[10px] font-black uppercase tracking-widest transition-all text-left italic group shadow-lg shadow-md"
                    >
                      <LogOut size={15} className="text-black group-hover:translate-x-0.5 transition-transform shrink-0" />
                      <span>{t('logOut') || 'Sair'}</span>
                    </button>
                  )}
                </div>

                {/* Logged in User Profile Badge */}
                {session && profile && (
                  <div className="flex items-center gap-3 p-3 bg-[#030303] border border-[#343536] rounded-sm mt-1">
                    <div className="w-8 h-8 rounded-sm overflow-hidden border border-[#343536] shrink-0">
                      <Avatar src={profile?.avatar_url} className="w-full h-full" />
                    </div>
                    <div className="min-w-0 flex-1 text-left">
                      <p className="text-[11px] font-black uppercase tracking-wider text-white truncate leading-tight">
                        {profile?.display_name || authProfile?.username || profile?.username || 'User'}
                      </p>
                      <p className="text-[9px] font-medium tracking-wide text-[#818384] truncate leading-tight mt-1">
                        @{authProfile?.username || profile?.username || 'user'}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>


      {/* Reservations Modal */}
      <AnimatePresence>
        {showReservationsModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowReservationsModal(false)}
              className="absolute inset-0 bg-black/85 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-2xl bg-[#1a1a1b] border border-[#343536] rounded-sm shadow-2xl overflow-hidden max-h-[80vh] flex flex-col text-left"
            >
              <div className="p-6 border-b border-[#343536] flex items-center justify-between bg-[#1a1a1b]">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-sm bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 flex items-center justify-center">
                    <Calendar className="text-[#1d9bf0]" size={18} />
                  </div>
                  <div>
                    <h2 className="text-sm font-black tracking-widest uppercase italic text-white mb-0.5">{t('myReservations')}</h2>
                    <p className="text-[10px] text-[#818384] font-black uppercase tracking-widest opacity-85 italic">{t('manageYourBookings')}</p>
                  </div>
                </div>
                <button 
                  onClick={() => setShowReservationsModal(false)}
                  className="p-3 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] rounded-sm text-[#818384] hover:text-white transition-colors"
                >
                  <X size={14} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6 custom-scrollbar bg-[#030303] text-white">
                {loadingBookings ? (
                  <div className="flex flex-col items-center justify-center py-16">
                    <Loader2 className="animate-spin text-[#1d9bf0] mb-4" size={28} />
                    <p className="text-[10px] text-[#818384] font-black uppercase tracking-widest italic opacity-85">Carregando reservas...</p>
                  </div>
                ) : userBookings.length === 0 ? (
                  <div className="text-center py-16">
                    <div className="w-16 h-16 bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 rounded-sm flex items-center justify-center mx-auto mb-6">
                      <Calendar size={28} className="text-[#1d9bf0]" />
                    </div>
                    <h3 className="text-sm font-black uppercase tracking-widest italic text-white mb-2">{t('noReservations')}</h3>
                    <p className="text-[10px] text-[#818384] max-w-xs mx-auto uppercase tracking-widest font-black italic opacity-80 leading-relaxed">
                      Você ainda não tem nenhuma reserva marcada. Explore nossos especialistas para começar.
                    </p>
                    <Link 
                      to="/specialists"
                      onClick={() => setShowReservationsModal(false)}
                      className="inline-block mt-8 px-6 py-4 bg-[#1d9bf0] text-black border border-[#1d9bf0]/20 font-black rounded-sm text-[10px] uppercase tracking-widest hover:opacity-90 transition-all italic"
                    >
                      {t('findSpecialists')}
                    </Link>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {userBookings.map((booking) => (
                      <div 
                        key={booking.id}
                        onClick={() => setSelectedBookingForDetail(booking)}
                        className="p-5 bg-[#1a1a1b] border border-[#343536] rounded-sm space-y-4 hover:border-[#1d9bf0]/30 transition-all group cursor-pointer"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-sm bg-[#272729] border border-[#343536] overflow-hidden shrink-0">
                              <Avatar src={booking.business?.logo_url} className="w-full h-full" />
                            </div>
                            <div className="min-w-0">
                              <h4 className="text-[12px] font-black text-white group-hover:text-[#1d9bf0] transition-colors uppercase tracking-widest italic truncate">{booking.business?.business_name}</h4>
                              <p className="text-[11px] text-[#818384] font-black uppercase tracking-wider italic truncate mt-0.5">{booking.service?.title}</p>
                            </div>
                          </div>
                          <div className={cn(
                            "text-[8px] uppercase tracking-widest px-2.5 py-1 rounded-sm font-black border italic shrink-0",
                            booking.status === 'approved' && "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20",
                            booking.status === 'pending' && "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20",
                            booking.status === 'rejected' && "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20"
                          )}>
                            {booking.status === 'approved' ? t('confirmed') : 
                             booking.status === 'rejected' ? t('rejected') : t('pending')}
                          </div>
                        </div>

                        <div className="flex items-center gap-4 text-[10px] font-black uppercase tracking-widest text-white bg-[#272729]/30 p-2.5 rounded-sm border border-[#343536] italic">
                          <div className="flex items-center gap-2">
                            <Calendar size={13} className="text-[#1d9bf0]" />
                            <span>{booking.booking_date}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <Clock size={13} className="text-[#1d9bf0]" />
                            <span>{booking.booking_time}</span>
                          </div>
                        </div>

                        <div className="space-y-3" onClick={(e) => e.stopPropagation()}>
                          <div className="grid grid-cols-2 gap-2 pt-1">
                            <Link 
                              to={`/specialists/${booking.business?.id}`}
                              onClick={() => setShowReservationsModal(false)}
                              className="flex items-center justify-center gap-2 py-3 bg-[#1a1a1b] hover:bg-[#272729] border border-[#343536] rounded-sm text-[10px] font-black uppercase tracking-widest transition-colors italic text-white"
                            >
                              <ExternalLink size={12} />
                              {t('viewBusiness')}
                            </Link>

                            {booking.status === 'approved' ? (
                              <Link 
                                to={`/messages?type=user&id=${booking.business?.owner_id}`}
                                onClick={() => setShowReservationsModal(false)}
                                className="flex items-center justify-center gap-2 py-3 bg-[#1d9bf0] hover:opacity-95 text-black rounded-sm text-[10px] font-black uppercase tracking-widest transition-all italic"
                              >
                                <MessageCircle size={12} />
                                {t('messageBusiness')}
                              </Link>
                            ) : booking.status === 'pending' ? (
                              <button 
                                onClick={() => handleCancelBooking(booking.id)}
                                className="flex items-center justify-center gap-2 py-3 bg-[#1d9bf0]/10 hover:bg-[#1d9bf0]/20 border border-[#1d9bf0]/20 text-[#1d9bf0] rounded-sm text-[10px] font-black uppercase tracking-widest transition-colors italic"
                              >
                                <CancelIcon size={12} />
                                {t('cancelBooking')}
                              </button>
                            ) : null}
                          </div>

                          {booking.status === 'rejected' && (
                            <div className="space-y-2 pt-2 border-t border-[#343536]">
                              <div className="flex items-start gap-2.5 text-[9px] text-[#1d9bf0] font-black uppercase tracking-widest italic bg-[#1d9bf0]/5 p-3 rounded-sm border border-[#1d9bf0]/10 leading-relaxed">
                                <AlertCircle size={12} className="shrink-0 mt-0.5" />
                                <span>O especialista está indisponível. <Link to="/specialists" onClick={() => setShowReservationsModal(false)} className="text-white hover:text-[#1d9bf0] underline">Ver outros especialistas</Link></span>
                              </div>
                              <button 
                                onClick={() => handleCancelBooking(booking.id)}
                                className="w-full flex items-center justify-center gap-2 py-3 bg-[#1d9bf0]/10 hover:bg-[#1d9bf0]/20 border border-[#1d9bf0]/20 text-[#1d9bf0] rounded-sm text-[10px] font-black uppercase tracking-widest transition-colors italic"
                              >
                                <CancelIcon size={12} />
                                Eliminar Reserva
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-4 border-t border-[#343536] bg-[#1a1a1b] flex justify-end">
                <Link 
                  to="/reservations"
                  onClick={() => setShowReservationsModal(false)}
                  className="text-[10px] font-black uppercase tracking-widest text-[#1d9bf0] hover:text-[#1d9bf0]/80 flex items-center gap-1.5 transition-colors italic"
                >
                  {t('viewFullHistory')}
                  <ArrowRight size={12} />
                </Link>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {/* Booking Detail Modal */}
      <AnimatePresence>
        {selectedBookingForDetail && (
          <div className="fixed inset-0 z-[999] flex items-center justify-center p-4 md:p-6 bg-black/85 backdrop-blur-md">
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="bg-[#1a1a1b] w-full max-w-2xl max-h-[90vh] rounded-sm border border-[#343536] overflow-hidden flex flex-col shadow-2xl relative z-[1000] text-left"
            >
              <div className="p-4 border-b border-[#343536] flex items-center justify-between bg-[#1a1a1b] shrink-0">
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 rounded-sm bg-[#1a1a1b] border border-[#343536] flex items-center justify-center">
                    <Calendar size={18} className="text-[#1d9bf0]" />
                  </div>
                  <h3 className="text-sm font-black uppercase tracking-widest text-white italic">
                    {t('bookingDetails') || 'Detalhes da Reserva'}
                  </h3>
                </div>
                <button 
                  onClick={() => setSelectedBookingForDetail(null)}
                  className="p-3 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] rounded-sm text-[#818384] hover:text-white transition-colors"
                >
                  <X size={14} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto custom-scrollbar p-6 md:p-8 space-y-8 bg-[#030303] text-white">
                {/* Header Info */}
                <div className="flex items-center gap-6">
                  <div className="w-20 h-20 rounded-sm bg-[#272729] border border-[#343536] overflow-hidden shrink-0 shadow-lg">
                    <Avatar src={selectedBookingForDetail.business?.logo_url} className="w-full h-full rounded-sm" />
                  </div>
                  <div>
                    <h2 className="text-xl font-black italic uppercase tracking-widest text-white mb-2">
                      {selectedBookingForDetail.business?.business_name}
                    </h2>
                    <div className="flex items-center gap-3">
                      <span className={cn(
                        "text-[8px] uppercase tracking-widest px-2.5 py-1 rounded-sm font-black border italic",
                        selectedBookingForDetail.status === 'approved' && "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20",
                        selectedBookingForDetail.status === 'pending' && "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20",
                        selectedBookingForDetail.status === 'rejected' && "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20"
                      )}>
                        {selectedBookingForDetail.status === 'approved' ? t('confirmed') : 
                         selectedBookingForDetail.status === 'rejected' ? t('rejected') : t('pending')}
                      </span>
                      <span className="text-[10px] text-[#818384] font-black uppercase tracking-widest italic opacity-75">
                        ID: #{selectedBookingForDetail.id.slice(0, 8).toUpperCase()}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Service Details */}
                <div className="bg-[#272729]/30 border border-[#343536] rounded-sm p-6 relative overflow-hidden">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-1 h-3.5 bg-[#1d9bf0] rounded-sm" />
                    <h4 className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">Serviço Agendado</h4>
                  </div>
                  <div className="flex flex-col md:flex-row md:justify-between md:items-center gap-4">
                    <p className="text-md font-black italic uppercase tracking-wider text-white">{selectedBookingForDetail.service?.title}</p>
                    <div className="flex items-center gap-4">
                      <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-[#818384] italic">
                        <Calendar size={14} className="text-[#1d9bf0]" />
                        <span>{selectedBookingForDetail.booking_date}</span>
                      </div>
                      <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-[#818384] italic">
                        <Clock size={14} className="text-[#1d9bf0]" />
                        <span>{selectedBookingForDetail.booking_time}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="grid grid-cols-2 gap-4">
                  <Link 
                    to={`/specialists/${selectedBookingForDetail.business?.id}`}
                    onClick={() => setSelectedBookingForDetail(null)}
                    className="flex items-center justify-center gap-3 py-4 bg-[#1a1a1b] hover:bg-[#272729] border border-[#343536] rounded-sm text-[10px] font-black uppercase tracking-widest text-white transition-all active:scale-95 italic"
                  >
                    <ExternalLink size={16} />
                    {t('viewBusiness')}
                  </Link>

                  {selectedBookingForDetail.status === 'approved' ? (
                    <Link 
                      to={`/messages?type=user&id=${selectedBookingForDetail.business?.owner_id}`}
                      onClick={() => setSelectedBookingForDetail(null)}
                      className="flex items-center justify-center gap-3 py-4 bg-[#1d9bf0] hover:opacity-95 text-black rounded-sm text-[10px] font-black uppercase tracking-widest transition-all italic shadow-lg shadow-md"
                    >
                      <MessageCircle size={16} />
                      {t('messageBusiness')}
                    </Link>
                  ) : selectedBookingForDetail.status === 'pending' ? (
                    <button 
                      onClick={() => {
                        handleCancelBooking(selectedBookingForDetail.id);
                        setSelectedBookingForDetail(null);
                      }}
                      className="flex items-center justify-center gap-3 py-4 bg-[#1d9bf0]/10 hover:bg-[#1d9bf0]/20 border border-[#1d9bf0]/20 text-[#1d9bf0] rounded-sm text-[10px] font-black uppercase tracking-widest transition-all active:scale-95"
                    >
                      <CancelIcon size={16} />
                      {t('cancelBooking')}
                    </button>
                  ) : (
                    <button 
                      onClick={() => {
                        handleCancelBooking(selectedBookingForDetail.id);
                        setSelectedBookingForDetail(null);
                      }}
                      className="flex items-center justify-center gap-3 py-4 bg-[#1d9bf0]/10 hover:bg-[#1d9bf0]/20 border border-[#1d9bf0]/20 text-[#1d9bf0] rounded-sm text-[10px] font-black uppercase tracking-widest transition-all active:scale-95"
                    >
                      <CancelIcon size={16} />
                      Eliminar Registro
                    </button>
                  )}
                </div>

                {selectedBookingForDetail.status === 'rejected' && (
                  <div className="p-4 bg-[#1d9bf0]/5 border border-[#1d9bf0]/10 rounded-sm flex items-start gap-4">
                    <AlertCircle size={18} className="text-[#1d9bf0] shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-[10px] font-black text-[#1d9bf0] uppercase tracking-widest italic">Informação Importante</p>
                      <p className="text-[10px] text-[#818384] uppercase tracking-widest font-black italic opacity-85 leading-relaxed">
                        O especialista não pôde confirmar este agendamento para o horário solicitado. Por favor, tente escolher outro especialista ou entre em contato direto se houver de dúvidas.
                      </p>
                      <Link 
                        to="/specialists" 
                        onClick={() => setSelectedBookingForDetail(null)}
                        className="inline-block text-[#1d9bf0] hover:text-white font-black text-[9px] uppercase tracking-widest hover:underline mt-2 italic"
                      >
                        Descobrir outros especialistas
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {/* Support Modal */}
      <AnimatePresence>
        {showSupportModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowSupportModal(false)}
              className="absolute inset-0 bg-black/85 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-md bg-[#1a1a1b] border border-[#343536] rounded-sm shadow-2xl overflow-hidden flex flex-col text-left"
            >
              <div className="p-6 border-b border-[#343536] flex items-center justify-between bg-[#1a1a1b]">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-sm bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 flex items-center justify-center">
                    <HelpCircle className="text-[#1d9bf0]" size={18} />
                  </div>
                  <div>
                    <h2 className="text-sm font-black tracking-widest uppercase italic text-white mb-0.5">{t('support')}</h2>
                    <p className="text-[10px] text-[#818384] font-black uppercase tracking-widest opacity-85 italic">{t('supportDesc')}</p>
                  </div>
                </div>
                <button 
                  onClick={() => setShowSupportModal(false)}
                  className="p-3 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] rounded-sm text-[#818384] hover:text-white transition-colors"
                >
                  <X size={14} />
                </button>
              </div>

              <div className="p-6 space-y-4 overflow-y-auto max-h-[70vh] custom-scrollbar bg-[#030303] text-white">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic ml-1">{t('fullName')}</label>
                  <input 
                    type="text"
                    value={supportFullName}
                    onChange={(e) => setSupportFullName(e.target.value)}
                    placeholder={t('fullNamePlaceholder')}
                    className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-3.5 text-xs text-white placeholder-[#818384]/50 outline-none focus:border-[#1d9bf0]/50 transition-all font-black uppercase tracking-widest italic"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic ml-1">{t('businessNameField')}</label>
                  <input 
                    type="text"
                    value={supportBusinessName}
                    onChange={(e) => setSupportBusinessName(e.target.value)}
                    placeholder={t('businessNamePlaceholder')}
                    className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-3.5 text-xs text-white placeholder-[#818384]/50 outline-none focus:border-[#1d9bf0]/50 transition-all font-black uppercase tracking-widest italic"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic ml-1">{t('supportEmail')}</label>
                  <input 
                    type="email"
                    value={supportEmail}
                    onChange={(e) => setSupportEmail(e.target.value)}
                    placeholder="email@exemplo.com"
                    className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-3.5 text-xs text-white placeholder-[#818384]/50 outline-none focus:border-[#1d9bf0]/50 transition-all font-black uppercase tracking-widest italic"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic ml-1">{t('supportWhatsApp')}</label>
                  <input 
                    type="text"
                    value={supportWhatsApp}
                    onChange={(e) => setSupportWhatsApp(e.target.value)}
                    placeholder="+244..."
                    className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-3.5 text-xs text-white placeholder-[#818384]/50 outline-none focus:border-[#1d9bf0]/50 transition-all font-black uppercase tracking-widest italic"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic ml-1">{t('supportMessage')}</label>
                  <textarea 
                    value={supportMessage}
                    onChange={(e) => setSupportMessage(e.target.value)}
                    placeholder={t('supportMessagePlaceholder')}
                    className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-3.5 text-xs text-white placeholder-[#818384]/50 outline-none focus:border-[#1d9bf0]/50 transition-all min-h-[120px] resize-none font-black uppercase tracking-widest italic"
                  />
                </div>

                <button 
                  onClick={handleSendSupport}
                  disabled={sendingSupport || !supportMessage || !supportEmail || !supportFullName}
                  className="w-full py-4 bg-[#1d9bf0] text-black border border-[#1d9bf0]/20 rounded-sm text-[10px] font-black uppercase tracking-widest hover:opacity-90 transition-all flex items-center justify-center gap-2 disabled:opacity-50 active:scale-95 shadow-lg shadow-md mt-6 italic"
                >
                  {sendingSupport ? <Loader2 className="w-4 h-4 animate-spin text-white" /> : <Send size={12} />}
                  {t('sendSupport')}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {/* Education Institutions Modal Removed - Navigating to EducationPage instead */}
    </>
  );
}
