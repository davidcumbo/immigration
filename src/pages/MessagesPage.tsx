import React, { useState, useEffect, useRef } from 'react';
import { 
  MessageSquare, 
  Shield, 
  Users, 
  Send, 
  Image as ImageIcon, 
  Loader2, 
  Search,
  ArrowLeft,
  MoreVertical,
  Trash2,
  Bookmark,
  Zap,
  Clock,
  X,
  Calendar,
  Landmark
} from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { PaymentModal } from '../components/PaymentModal';
import { motion, AnimatePresence } from 'motion/react';
import { Skeleton, ConversationSkeleton, MessageSkeleton } from '../components/ui/Skeleton';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { useAuth } from '../lib/AuthContext';
import { supabase } from '../lib/supabase';
import { uploadToR2 } from '../lib/storage';

interface Conversation {
  id: string;
  type: 'admin' | 'user';
  name: string;
  lastMessage?: string;
  lastMessageTime?: string;
  unreadCount?: number;
  icon?: string;
  avatar?: string;
  isPinned?: boolean;
  businessId?: string;
}

const AccommodationPreview = ({ id }: { id: string }) => {
  const [accommodation, setAccommodation] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchAcc = async () => {
      try {
        const { data, error } = await supabase
          .from('accommodations')
          .select('*')
          .eq('id', id)
          .single();
        if (data) setAccommodation(data);
      } catch (err) {
        console.error('Error fetching accommodation preview:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchAcc();
  }, [id]);

  if (loading || !accommodation) return null;

  return (
    <div className="mt-2 p-3 bg-surface-2 rounded-lg border border-border flex gap-3 items-center">
      {accommodation.images?.[0] && (
        <img 
          src={accommodation.images[0]} 
          alt={accommodation.title} 
          className="w-16 h-16 object-cover rounded-md shrink-0"
        />
      )}
      <div className="min-w-0">
        <h4 className="text-xs font-bold truncate text-blue-400">{accommodation.title}</h4>
        <p className="text-sm text-muted-foreground truncate">{accommodation.location_city}, {accommodation.location_country}</p>
        <p className="text-sm font-bold mt-1">{accommodation.price} {accommodation.currency}</p>
      </div>
    </div>
  );
};

export function MessagesPage() {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [adminId, setAdminId] = useState<string | null>(null);
  const [initialBusinessId] = useState(searchParams.get('businessId'));
  const [userToBusinessMap, setUserToBusinessMap] = useState<Map<string, string>>(new Map());
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedConv, setSelectedConv] = useState<Conversation | null>(null);
  const [replyingTo, setReplyingTo] = useState<any>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [savedMessageIds, setSavedMessageIds] = useState<Set<string>>(new Set());
  const [showServices, setShowServices] = useState(false);
  const [bookings, setBookings] = useState<any[]>([]);
  const [loadingBookings, setLoadingBookings] = useState(false);

  // "Pay" button (§17): only shown on the support conversation, and only when
  // an admin has activated payment assistance server-side for this user. The
  // backend (payment_assistance_sessions RLS + fin_create_payment_claim) is
  // the real authorization boundary — this state only controls visibility.
  const [paymentAssistanceActive, setPaymentAssistanceActive] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);

  useEffect(() => {
    if (!user || selectedConv?.type !== 'admin') { setPaymentAssistanceActive(false); return; }
    supabase
      .from('payment_assistance_sessions')
      .select('active')
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data }) => setPaymentAssistanceActive(Boolean((data as { active?: boolean } | null)?.active)));
  }, [user, selectedConv?.type]);

  useEffect(() => {
    if (showServices && selectedConv && user) {
      fetchBookings();
    }
  }, [showServices, selectedConv, user]);

  const fetchBookings = async () => {
    if (!selectedConv || !user) return;
    setLoadingBookings(true);
    try {
      const businessIdFromMap = userToBusinessMap.get(selectedConv.id);
      
      // Get my business profiles to check if I am the specialist
      const { data: myBusinesses } = await supabase
        .from('business_profiles')
        .select('id')
        .eq('owner_id', user.id);
      
      const myBusinessIds = new Set(myBusinesses?.map(b => b.id) || []);
      
      let query = supabase
        .from('bookings')
        .select(`
          *,
          service:services(title, price, currency)
        `);

      if (businessIdFromMap) {
        if (myBusinessIds.has(businessIdFromMap)) {
          // I am the specialist talking to a client
          query = query.eq('business_id', businessIdFromMap).eq('user_id', selectedConv.id);
        } else {
          // I am the client talking to a specialist
          query = query.eq('business_id', businessIdFromMap).eq('user_id', user.id);
        }
      } else {
        // Fallback or legacy check: see if they have any business
        const { data: theirBusiness } = await supabase
          .from('business_profiles')
          .select('id')
          .eq('owner_id', selectedConv.id)
          .maybeSingle();
          
        if (theirBusiness) {
          query = query.eq('business_id', theirBusiness.id).eq('user_id', user.id);
        } else if (myBusinesses && myBusinesses.length > 0) {
          // Check if they booked with my first business (simplification)
          query = query.eq('business_id', myBusinesses[0].id).eq('user_id', selectedConv.id);
        } else {
          setBookings([]);
          return;
        }
      }

      const { data, error } = await query.order('booking_date', { ascending: false });
      if (error) throw error;
      setBookings(data || []);
    } catch (err) {
      console.error('Error fetching bookings:', err);
    } finally {
      setLoadingBookings(false);
    }
  };

  useEffect(() => {
    if (user) {
      fetchSavedMessages();
    }
  }, [user]);

  const fetchSavedMessages = async () => {
    try {
      const { data, error } = await supabase
        .from('saved_items')
        .select('direct_message_id, message_id')
        .eq('user_id', user?.id);
      
      if (error) throw error;
      const ids = new Set<string>();
      data?.forEach(s => {
        if (s.direct_message_id) ids.add(s.direct_message_id);
        if (s.message_id) ids.add(s.message_id);
      });
      setSavedMessageIds(ids);
    } catch (err) {
      console.error('Error fetching saved messages:', err);
    }
  };

  const handleToggleSaveMessage = async (msgId: string, type: 'direct' | 'group') => {
    if (!user) return;

    try {
      const isSaved = savedMessageIds.has(msgId);
      const column = type === 'direct' ? 'direct_message_id' : 'message_id';
      const itemType = type === 'direct' ? 'direct_message' : 'message';

      if (isSaved) {
        const { error } = await supabase
          .from('saved_items')
          .delete()
          .eq('user_id', user.id)
          .eq(column, msgId);
        
        if (error) throw error;
        setSavedMessageIds(prev => {
          const next = new Set(prev);
          next.delete(msgId);
          return next;
        });
      } else {
        const { error } = await supabase
          .from('saved_items')
          .insert({
            user_id: user.id,
            [column]: msgId,
            item_type: itemType
          });
        
        if (error) throw error;
        setSavedMessageIds(prev => new Set(prev).add(msgId));
      }
    } catch (err) {
      console.error('Error toggling save message:', err);
    }
  };
  const [uploadingImage, setUploadingImage] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const init = async () => {
      if (user) {
        const supportId = await fetchAdminId();
        await fetchConversations(user.id, supportId);
      }
    };
    init();
  }, [user]);

  const fetchAdminId = async () => {
    // Was a lookup by hardcoded email on profiles. profiles.email is admin-only
    // now, and every user opening Messages ran this — so the support account id
    // comes from an RPC that resolves it server-side instead.
    const { data } = await supabase.rpc('support_contact_id');
    const id = (data as string | null) ?? null;
    if (id) setAdminId(id);
    // Returned as well as stored: setAdminId only lands on the next render, and
    // fetchConversations runs immediately after this in the same async flow.
    return id;
  };

  const fetchConversations = async (userId: string, supportId: string | null = adminId) => {
    try {
      setLoading(true);
      const convs: Conversation[] = [];

      // 1. Fetch all messages from both tables to find unique interactions
      const [adminMsgsRes, directMsgsRes] = await Promise.all([
        supabase
          .from('admin_user_messages')
          .select('id, sender_id, receiver_id, message, created_at')
          .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
          .order('created_at', { ascending: false }),
        supabase
          .from('direct_messages')
          .select('id, sender_id, receiver_id, content, created_at, business_id')
          .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
          .order('created_at', { ascending: false })
      ]);

      if (adminMsgsRes.error) throw adminMsgsRes.error;
      if (directMsgsRes.error) throw directMsgsRes.error;

      // Merge and sort all messages to find the absolute latest for each contact
      const allMsgs = [
        ...(adminMsgsRes.data || []).map(m => ({ ...m, type: 'admin' as const })),
        ...(directMsgsRes.data || []).map(m => ({ ...m, type: 'direct' as const, message: m.content }))
      ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

      const userIds = new Set<string>();
      const lastMessagesMap = new Map<string, any>();
      const businessMap = new Map<string, string>(); 
      const contactBusinessIds = new Set<string>();

      allMsgs.forEach((msg: any) => {
        const otherId = msg.sender_id === userId ? msg.receiver_id : msg.sender_id;
        if (!userIds.has(otherId)) {
          userIds.add(otherId);
          lastMessagesMap.set(otherId, msg);
        }
        
        // If there's a business_id in any message with this contact, track it
        if (msg.business_id) {
          businessMap.set(otherId, msg.business_id);
          contactBusinessIds.add(msg.business_id);
        }
      });

      setUserToBusinessMap(businessMap);

      // Ensure admin is in the list
      if (supportId && !userIds.has(supportId)) {
        userIds.add(supportId);
      }

      // Ensure target user from search params is in the list
      const targetId = searchParams.get('id');
      if (targetId && !userIds.has(targetId)) {
        userIds.add(targetId);
      }

      if (userIds.size > 0) {
        // Fetch profiles and business profiles in parallel
        const [profilesRes, businessByOwnerRes, businessByIdRes] = await Promise.all([
          supabase
            .from('profiles')
            .select('id, full_name, avatar_url')
            .in('id', Array.from(userIds)),
          supabase
            .from('business_profiles')
            .select('id, business_name, logo_url, owner_id')
            .in('owner_id', Array.from(userIds)),
          contactBusinessIds.size > 0 ? supabase
            .from('business_profiles')
            .select('id, business_name, logo_url, owner_id')
            .in('id', Array.from(contactBusinessIds)) : Promise.resolve({ data: [] })
        ]);

        if (profilesRes.error) throw profilesRes.error;

        const allBusinessProfiles = [
          ...(businessByOwnerRes.data || []),
          ...(businessByIdRes.data || [])
        ];

        // Fetch unread counts
        const { data: unreadAdmin } = await supabase
          .from('admin_user_messages')
          .select('sender_id')
          .eq('receiver_id', userId)
          .eq('is_read', false);
          
        const { data: unreadDirect } = await supabase
          .from('direct_messages')
          .select('sender_id')
          .eq('receiver_id', userId)
          .eq('is_read', false);

        const unreadCounts = new Map<string, number>();
        unreadAdmin?.forEach(msg => {
          unreadCounts.set(msg.sender_id, (unreadCounts.get(msg.sender_id) || 0) + 1);
        });
        unreadDirect?.forEach(msg => {
          unreadCounts.set(msg.sender_id, (unreadCounts.get(msg.sender_id) || 0) + 1);
        });

        // Pre-fetch my business IDs
        const { data: myBusinesses } = await supabase
          .from('business_profiles')
          .select('id')
          .eq('owner_id', userId);
        const myBusinessIds = new Set(myBusinesses?.map(b => b.id) || []);

        profilesRes.data?.forEach(profile => {
          const lastMsg = lastMessagesMap.get(profile.id);
          // Identified by id, not by a hardcoded email: profiles.email is no
          // longer readable from a session.
          const isAdmin = !!supportId && profile.id === supportId;
          
          // Improved Name/Avatar Logic
          let displayName = profile.full_name || t('userSingular');
          let displayAvatar = profile.avatar_url;
          
          let amISpecialistForThisConv = false;
          const conversationBusinessId = businessMap.get(profile.id);
          
          if (isAdmin) {
            displayName = 'Suporte IMMIGRATION';
            displayAvatar = "/logo_edx.png";
          } else {
            // Check if I (current user) am acting as a specialist in this conversation
            amISpecialistForThisConv = !!(conversationBusinessId && myBusinessIds.has(conversationBusinessId));
            
            if (!amISpecialistForThisConv) {
              // Either I'm a client speaking to a business, 
              // or it's a user-to-user chat where the other person might be a business.
              let business = conversationBusinessId ? allBusinessProfiles.find(b => b.id === conversationBusinessId) : null;
              if (!business) {
                business = allBusinessProfiles.find(b => b.owner_id === profile.id);
              }
              
              if (business) {
                displayName = business.business_name;
                displayAvatar = business.logo_url;
              }
            }
          }
          
          convs.push({
            id: profile.id,
            type: isAdmin ? 'admin' : 'user',
            name: displayName,
            icon: isAdmin ? '🛡️' : undefined,
            avatar: displayAvatar,
            lastMessage: lastMsg?.message || (isAdmin ? 'Inicie uma conversa com o suporte' : 'Nenhuma mensagem ainda'),
            lastMessageTime: lastMsg?.created_at,
            unreadCount: unreadCounts.get(profile.id) || 0,
            businessId: !isAdmin && !amISpecialistForThisConv ? (businessMap.get(profile.id) || allBusinessProfiles.find(b => b.owner_id === profile.id)?.id) : undefined
          });
        });
      }

      // Sort conversations by last message time
      convs.sort((a, b) => {
        const timeA = a.lastMessageTime ? new Date(a.lastMessageTime).getTime() : 0;
        const timeB = b.lastMessageTime ? new Date(b.lastMessageTime).getTime() : 0;
        return timeB - timeA;
      });

      // Pin support chat to top
      const supportIdx = convs.findIndex(c => c.type === 'admin');
      if (supportIdx > -1) {
        const support = convs.splice(supportIdx, 1)[0];
        support.isPinned = true;
        convs.unshift(support);
      } else {
        // If support not in messages yet, we can still show it if we have adminId
        // but it's usually better to let the initial logic handle it.
      }

      setConversations(convs);

      // Handle initial selection from search params
      const type = searchParams.get('type');
      const id = searchParams.get('id');
      
      if (type === 'admin' || (type === 'user' && id)) {
        const targetId = type === 'admin' ? adminId : id;
        const conv = convs.find(c => c.id === targetId);
        if (conv) setSelectedConv(conv);
        else if (type === 'admin' && adminId) {
           // If admin not in list but we want to talk to them
           setSelectedConv(convs.find(c => c.id === adminId) || null);
        }
      } else if (convs.length > 0 && !searchParams.get('id')) {
        // No auto-selection to show list first
        // setSelectedConv(convs[0]);
      }

    } catch (err) {
      console.error('Error fetching conversations:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedConv && user) {
      fetchMessages();
      fetchBookings(); // Fetch bookings info for count/badge
      
      const adminSubscription = supabase
        .channel(`admin_chat_${user.id}_${selectedConv.id}`)
        .on('postgres_changes', { 
          event: 'INSERT', 
          schema: 'public', 
          table: 'admin_user_messages'
        }, (payload) => {
          const newMsg = payload.new;
          const isFromSelected = (newMsg.sender_id === user.id && newMsg.receiver_id === selectedConv.id) ||
                                (newMsg.sender_id === selectedConv.id && newMsg.receiver_id === user.id);
          
          if (isFromSelected) {
            setMessages(prev => {
              if (prev.some(m => m.id === newMsg.id)) return prev;
              return [...prev, { ...newMsg, type: 'admin', message: newMsg.message }].sort((a, b) => 
                new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
              );
            });
            if (newMsg.receiver_id === user.id) {
              supabase.from('admin_user_messages').update({ is_read: true }).eq('id', newMsg.id).then();
            }
          }
        })
        .subscribe();

      const directSubscription = supabase
        .channel(`direct_chat_${user.id}_${selectedConv.id}`)
        .on('postgres_changes', { 
          event: 'INSERT', 
          schema: 'public', 
          table: 'direct_messages'
        }, (payload) => {
          const newMsg = payload.new;
          const isFromSelected = (newMsg.sender_id === user.id && newMsg.receiver_id === selectedConv.id) ||
                                (newMsg.sender_id === selectedConv.id && newMsg.receiver_id === user.id);
          
          if (isFromSelected) {
            setMessages(prev => {
              if (prev.some(m => m.id === newMsg.id)) return prev;
              return [...prev, { ...newMsg, type: 'direct', message: newMsg.content }].sort((a, b) => 
                new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
              );
            });
            if (newMsg.receiver_id === user.id) {
              supabase.from('direct_messages').update({ is_read: true }).eq('id', newMsg.id).then();
            }
          }
        })
        .subscribe();

      // Mark messages as read
      Promise.all([
        supabase.from('admin_user_messages').update({ is_read: true }).eq('receiver_id', user.id).eq('sender_id', selectedConv.id).eq('is_read', false),
        supabase.from('direct_messages').update({ is_read: true }).eq('receiver_id', user.id).eq('sender_id', selectedConv.id).eq('is_read', false)
      ]);

      return () => {
        adminSubscription.unsubscribe();
        directSubscription.unsubscribe();
      };
    }
  }, [selectedConv, user, adminId]);

  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  const fetchMessages = async () => {
    if (!user || !selectedConv) return;
    
    try {
      setLoadingMessages(true);
      
      // Fetch from both tables to be safe and ensure no messages are missed
      const [adminMsgsRes, directMsgsRes] = await Promise.all([
        supabase
          .from('admin_user_messages')
          .select('*')
          .or(`and(sender_id.eq.${user.id},receiver_id.eq.${selectedConv.id}),and(sender_id.eq.${selectedConv.id},receiver_id.eq.${user.id})`)
          .order('created_at', { ascending: true }),
        supabase
          .from('direct_messages')
          .select('*')
          .or(`and(sender_id.eq.${user.id},receiver_id.eq.${selectedConv.id}),and(sender_id.eq.${selectedConv.id},receiver_id.eq.${user.id})`)
          .order('created_at', { ascending: true })
      ]);

      if (adminMsgsRes.error) throw adminMsgsRes.error;
      if (directMsgsRes.error) throw directMsgsRes.error;

      // Merge and sort
      const allMsgs = [
        ...(adminMsgsRes.data || []).map(m => ({ ...m, type: 'admin', message: m.message })),
        ...(directMsgsRes.data || []).map(m => ({ ...m, type: 'direct', message: m.content }))
      ].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

      setMessages(allMsgs);
    } catch (err) {
      console.error('Error fetching messages:', err);
    } finally {
      setLoadingMessages(false);
    }
  };

  const deleteConversation = async (convId: string) => {
    if (!user || !confirm(t('confirmDeleteWholeConversation'))) return;

    try {
      const lastMsg = conversations.find(c => c.id === convId);
      const table = lastMsg?.type === 'admin' ? 'admin_user_messages' : 'direct_messages';

      const { error } = await supabase
        .from(table)
        .delete()
        .or(`and(sender_id.eq.${user.id},receiver_id.eq.${convId}),and(sender_id.eq.${convId},receiver_id.eq.${user.id})`);

      if (error) throw error;

      setConversations(prev => prev.filter(c => c.id !== convId));
      if (selectedConv?.id === convId) {
        setSelectedConv(null);
        setMessages([]);
      }
    } catch (err) {
      console.error('Error deleting conversation:', err);
      addToast(t('toastErrDeleteConversation'), 'error');
    }
  };

  const handleSendMessage = async (imageUrl?: string) => {
    if (!newMessage.trim() && !imageUrl) return;
    if (!user || !selectedConv) return;

    try {
      const lastMsg = conversations.find(c => c.id === selectedConv.id);
      const table = lastMsg?.type === 'admin' ? 'admin_user_messages' : 'direct_messages';
      
      const payload: any = {
        sender_id: user.id,
        receiver_id: selectedConv.id,
        reply_to_id: replyingTo?.id
      };

      if (table === 'admin_user_messages') {
        payload.message = newMessage;
        payload.image_url = imageUrl;
      } else {
        payload.content = newMessage;
        // If it's a direct message, we might need to include business_id if we have it
        const businessId = userToBusinessMap.get(selectedConv.id) || initialBusinessId;
        if (businessId) {
          payload.business_id = businessId;
        }
      }

      const { error } = await supabase.from(table).insert(payload);
      if (error) throw error;
      
      setNewMessage('');
      setReplyingTo(null);
    } catch (err) {
      console.error('Error sending message:', err);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user || !selectedConv) return;

    if (selectedConv.type === 'user') {
      addToast('As imagens devem ser enviadas por email ou outro meio de concordância entre os dois usuários para evitar imagens inadequadas dentro da plataforma, pedimos a vossa compreensão, obrigado! EQUIPE IMMIGRATION.', 'info');
      return;
    }

    try {
      setUploadingImage(true);
      const { url: publicUrl } = await uploadToR2('chat_images', file);
      await handleSendMessage(publicUrl);
    } catch (err) {
      console.error('Error uploading image:', err);
    } finally {
      setUploadingImage(false);
    }
  };

    if (loading) {
      return (
        <div className="flex h-[calc(100vh-48px)] bg-background overflow-hidden">
          <div className="w-full md:w-[360px] border-r border-border flex flex-col bg-surface">
            <div className="p-4 border-b border-border bg-surface shrink-0">
              <div className="h-6 w-32 bg-surface-2 rounded-sm mb-4 animate-pulse" />
              <div className="h-10 w-full bg-surface-2 rounded-sm animate-pulse" />
            </div>
            <div className="flex-1 overflow-y-auto pt-2 space-y-1.5 p-2">
              {Array.from({ length: 8 }).map((_, i) => (
                <ConversationSkeleton key={i} />
              ))}
            </div>
          </div>
          <div className="flex-1 hidden md:flex flex-col bg-background p-8 justify-center items-center">
            <Loader2 className="animate-spin text-accent mb-2" size={32} />
            <span className="text-sm text-muted-foreground font-semibold opacity-85">{t('loadingMessagesPanel')}</span>
          </div>
        </div>
      );
    }

  return (
    <div className="flex h-[calc(100vh-48px)] bg-background overflow-hidden">
      {/* Sidebar */}
      <div className={cn(
        "w-full md:w-[360px] border-r border-border flex flex-col bg-surface relative z-20",
        selectedConv && "hidden md:flex"
      )}>
        <div className="p-4 border-b border-border bg-surface shrink-0">
          <div className="hidden md:flex items-center justify-between mb-4">
             <h1 className="text-sm font-semibold text-foreground">{t('messages')}</h1>
          </div>
          <div className="relative group">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" size={14} />
            <input 
              type="text" 
              placeholder={t('search')}
              className="w-full pl-10 pr-4 py-3 bg-surface border border-border rounded-sm text-xs focus:outline-none focus:border-accent/50 transition-all text-foreground placeholder-muted-foreground/60 font-semibold"
            />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto custom-scrollbar p-2 space-y-1">
          {loading ? (
            Array.from({ length: 6 }).map((_, i) => (
              <ConversationSkeleton key={i} />
            ))
          ) : (
            conversations.map((conv) => (
              <button
                key={conv.id}
                onClick={() => {
                  setSelectedConv(conv);
                  // replace: true — this is view state (which conversation is
                  // open), not real navigation. Without it, every conversation
                  // click pushed a new history entry, so the page's own back
                  // button had to be clicked once per conversation ever opened
                  // before it would actually leave /messages.
                  setSearchParams({ id: conv.id, type: conv.type }, { replace: true });
                }}
                className={cn(
                  "w-full px-4 py-3.5 flex items-center gap-3.5 rounded-sm border transition-all text-left relative group",
                  selectedConv?.id === conv.id 
                    ? "bg-surface-2 border-accent/20" 
                    : "bg-transparent border-transparent hover:bg-surface-2/40 hover:border-border"
                )}
              >
                <div className="relative shrink-0">
                  <div className="w-12 h-12 rounded-sm overflow-hidden bg-surface-2 border border-border">
                    <Avatar src={conv.avatar} className="w-full h-full object-cover" />
                  </div>
                  <div className="absolute bottom-[-2px] right-[-2px] w-3 h-3 bg-accent border-2 border-surface rounded-full" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <div className={cn(
                      "text-sm font-semibold text-foreground truncate",
                      conv.unreadCount && "text-accent"
                    )}>
                      {conv.name}
                    </div>
                    {conv.lastMessageTime && (
                      <span className="text-xs font-semibold text-muted-foreground shrink-0">
                        {new Date(conv.lastMessageTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-1">
                    <p className={cn(
                      "text-sm font-semibold text-muted-foreground truncate opacity-90",
                      conv.unreadCount && "text-foreground font-semibold"
                    )}>
                      {conv.lastMessage || 'Nenhuma mensagem'}
                    </p>
                    {conv.unreadCount ? (
                      <div className="w-2.5 h-2.5 bg-accent rounded-full shrink-0" />
                    ) : null}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Main Chat Area */}
      <div className={cn(
        "flex-1 flex flex-col bg-background relative h-full",
        selectedConv && "fixed inset-0 z-[9999] h-[100dvh] md:relative md:inset-auto md:z-auto md:h-full",
        !selectedConv && "hidden md:flex"
      )}>
        <AnimatePresence mode="wait">
          {selectedConv ? (
            <motion.div 
               key={selectedConv.id}
               initial={{ opacity: 0, x: 20 }}
               animate={{ opacity: 1, x: 0 }}
               exit={{ opacity: 0, x: -20 }}
               className="flex-1 flex flex-col min-h-0 h-full overflow-hidden text-left"
            >
               {/* Header */}
              <header className="p-3.5 md:p-4 border-b border-border flex items-center justify-between bg-surface shrink-0">
                <div className="flex items-center gap-3">
                  <button onClick={() => {
                    setSelectedConv(null);
                    setSearchParams({}, { replace: true });
                  }} className="md:hidden p-2 hover:bg-surface-2 border border-border rounded-sm transition-all text-accent">
                    <ArrowLeft size={16} />
                  </button>
                  <div 
                    className={cn(
                      "w-10 h-10 md:w-11 md:h-11 rounded-sm overflow-hidden shrink-0 border border-border",
                      selectedConv.businessId && "cursor-pointer hover:border-accent transition-colors"
                    )}
                    onClick={() => {
                      if (selectedConv.businessId) {
                        navigate(`/specialists/${selectedConv.businessId}`);
                      }
                    }}
                  >
                     <Avatar src={selectedConv.avatar} className="w-full h-full object-cover" />
                  </div>
                  <div 
                    className={cn(
                      "min-w-0 flex flex-col",
                      selectedConv.businessId && "cursor-pointer"
                    )}
                    onClick={() => {
                      if (selectedConv.businessId) {
                        navigate(`/specialists/${selectedConv.businessId}`);
                      }
                    }}
                  >
                    <h2 className={cn(
                      "text-sm font-semibold text-foreground leading-tight truncate",
                      selectedConv.businessId && "hover:text-accent transition-colors"
                    )}>
                      {selectedConv.name}
                    </h2>
                    <span className="text-xs font-semibold text-accent opacity-90 mt-0.5">{t('activeNow')}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {selectedConv.type === 'admin' && paymentAssistanceActive && (
                    <button
                      onClick={() => setShowPaymentModal(true)}
                      className="px-3 py-2.5 bg-accent text-accent-foreground border border-accent rounded-sm text-xs font-semibold hover:opacity-90 transition-all flex items-center gap-1.5"
                    >
                      <Landmark size={15} />
                      <span className="hidden sm:inline">{t('finPay') || 'Pagar'}</span>
                    </button>
                  )}
                  {selectedConv.type !== 'admin' && (
                    <button
                      onClick={() => setShowServices(!showServices)}
                      className={cn(
                        "p-2.5 bg-surface border rounded-sm text-muted-foreground transition-all relative",
                        showServices 
                          ? "bg-accent/15 text-accent border-accent/30" 
                          : "border-border hover:bg-surface-2 hover:text-foreground"
                      )}
                      title={t('appointments')}
                    >
                      <Calendar size={15} />
                      {bookings.length > 0 && !showServices && (
                        <span className="absolute -top-1 -right-1 w-4 h-4 bg-accent rounded-sm text-xs flex items-center justify-center font-bold text-accent-foreground border border-surface">
                          {bookings.length}
                        </span>
                      )}
                    </button>
                  )}
                  <button 
                    onClick={() => deleteConversation(selectedConv.id)}
                    className="p-2.5 bg-surface border border-border text-muted-foreground hover:bg-accent/10 hover:border-accent/20 hover:text-accent rounded-sm transition-all"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </header>

              <div className="flex-1 flex min-h-0 relative bg-background">
                {/* Messages Area */}
                <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-4 custom-scrollbar bg-background min-h-0">
                  {loadingMessages ? (
                    <MessageSkeleton />
                  ) : (
                    <>
                      <div className="py-16 flex flex-col items-center justify-center text-center max-w-sm mx-auto">
                         <div className="w-20 h-20 bg-accent/10 border border-accent/20 rounded-sm flex items-center justify-center text-accent mb-6">
                            <Avatar src={selectedConv.avatar} className="w-full h-full rounded-sm object-cover" />
                         </div>
                         <h3 className="text-sm font-semibold text-foreground mb-2">{selectedConv.name}</h3>
                         <p className="text-sm text-muted-foreground font-semibold opacity-85 leading-relaxed">
                           {t('secureConversationStart')}
                         </p>
                      </div>
                      {messages.map((msg, idx) => {
                        const isMe = msg.sender_id === user?.id;
                        const showDate = idx === 0 || new Date(msg.created_at).toDateString() !== new Date(messages[idx-1].created_at).toDateString();
                        
                        return (
                          <div key={msg.id} className="space-y-2">
                            {showDate && (
                              <div className="flex justify-center py-4">
                                <span className="text-xs text-muted-foreground font-semibold">
                                  {new Date(msg.created_at).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase()}
                                </span>
                              </div>
                            )}
                            <div className={cn("flex flex-col", isMe ? "items-end" : "items-start")}>
                              <div className={cn(
                                "max-w-[85%] md:max-w-[70%] group relative flex flex-col",
                                isMe ? "items-end" : "items-start"
                              )}>
                                {msg.reply_to_id && (
                                  <div className="mb-[-4px] pb-2 opacity-70 px-2 scale-95 origin-right">
                                     <div className="p-2.5 bg-surface rounded-sm border-l-2 border-accent text-xs font-semibold text-muted-foreground">
                                        Respondeu a: "{messages.find(m => m.id === msg.reply_to_id)?.message?.slice(0, 45) || 'Mensagem apagada'}..."
                                     </div>
                                   </div>
                                )}
                                <div className={cn(
                                  "px-4 py-3 rounded-sm relative transition-all group-hover:translate-y-[-1px] text-xs border leading-relaxed",
                                  isMe 
                                    ? "bg-accent border-accent/20 text-accent-foreground font-medium" 
                                    : "bg-surface border-border text-foreground font-medium"
                                )}>
                                  {msg.image_url && (
                                    <div className="rounded-sm overflow-hidden mb-2 border border-border">
                                      <img src={msg.image_url} alt={t('sentAlt')} className="max-w-full cursor-pointer hover:opacity-90 transition-opacity" onClick={() => window.open(msg.image_url, '_blank')} />
                                    </div>
                                  )}
                                  <p className="whitespace-pre-wrap select-text">
                                    {msg.message?.split(/(EDXIMMIG-USR-[A-Z0-9]+)/g).map((part: string, i: number) => 
                                      part.match(/EDXIMMIG-USR-[A-Z0-9]+/) ? (
                                        <button 
                                          key={i} 
                                          onClick={async () => {
                                            const { data } = await supabase
                                              .from('business_profiles')
                                              .select('id')
                                              .eq('public_id', part)
                                              .maybeSingle();
                                            if (data) navigate(`/specialists/${data.id}`);
                                          }}
                                          className="text-foreground hover:text-accent font-semibold underline transition-colors"
                                        >
                                          {part}
                                        </button>
                                      ) : part
                                    )}
                                  </p>

                                  {/* Hover Actions */}
                                  <div className={cn(
                                    "absolute top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1.5 bg-surface p-1.5 rounded-sm border border-border z-20",
                                    isMe ? "-left-20" : "-right-20"
                                  )}>
                                    <button 
                                      onClick={() => setReplyingTo(msg)} 
                                      className="p-1.5 hover:bg-surface-2 rounded-sm text-muted-foreground hover:text-accent transition-all" 
                                      title={t('replyTitle')}
                                    >
                                      <MessageSquare size={12} />
                                    </button>
                                    <button 
                                      onClick={() => handleToggleSaveMessage(msg.id, selectedConv?.type === 'admin' ? 'group' : 'direct')} 
                                      className={cn("p-1.5 hover:bg-surface-2 rounded-sm transition-all", savedMessageIds.has(msg.id) ? "text-accent" : "text-muted-foreground")} 
                                      title={t('save')}
                                    >
                                      <Bookmark size={12} fill={savedMessageIds.has(msg.id) ? "currentColor" : "none"} />
                                    </button>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 mt-1 px-1">
                                  <span className="text-xs font-semibold text-muted-foreground">
                                    {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                  </span>
                                  {isMe && <span className="text-accent text-xs font-semibold">✓</span>}
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                      <div ref={chatEndRef} />
                    </>
                  )}
                </div>

                {/* Services Sidebar */}
                <AnimatePresence>
                  {showServices && (
                    <motion.div
                      initial={{ width: 0, opacity: 0 }}
                      animate={{ width: 320, opacity: 1 }}
                      exit={{ width: 0, opacity: 0 }}
                      className="absolute right-0 top-0 bottom-0 bg-surface border-l border-border overflow-hidden z-30 flex flex-col"
                    >
                      <div className="p-4 border-b border-border flex items-center justify-between bg-surface">
                        <div className="flex items-center gap-2">
                          <Calendar size={15} className="text-accent" />
                          <h4 className="text-xs font-semibold text-foreground">{t('bookedServices')}</h4>
                        </div>
                        <button 
                          onClick={() => setShowServices(false)} 
                          className="p-1.5 bg-surface border border-border hover:bg-surface-2 rounded-sm text-muted-foreground hover:text-foreground transition-colors"
                        >
                          <X size={12} />
                        </button>
                      </div>
                      <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar bg-background">
                        {loadingBookings ? (
                          <div className="flex justify-center py-12">
                            <Loader2 className="animate-spin text-accent" size={24} />
                          </div>
                        ) : bookings.length === 0 ? (
                          <div className="text-center py-12">
                            <Calendar size={28} className="mx-auto mb-4 text-muted-foreground opacity-50" />
                            <p className="text-sm text-muted-foreground font-semibold opacity-85">{t('noServiceScheduledBetween')}</p>
                          </div>
                        ) : (
                          bookings.map((booking) => (
                            <div key={booking.id} className="bg-surface p-4 rounded-sm border border-border hover:border-accent/30 transition-all space-y-2.5 text-left">
                              <div className="flex items-center justify-between gap-1">
                                <span className={cn(
                                  "text-xs font-semibold px-2 py-0.5 border rounded-sm",
                                  booking.status === 'approved' && "bg-accent/10 text-accent border-accent/20",
                                  booking.status === 'pending' && "bg-accent/10 text-accent border-accent/20",
                                  booking.status === 'rejected' && "bg-accent/10 text-accent border-accent/20"
                                )}>
                                  {booking.status === 'approved' ? t('confirmed') : 
                                   booking.status === 'rejected' ? t('rejected') : t('pending')}
                                </span>
                                <span className="text-xs font-semibold text-muted-foreground">#{booking.id.slice(0, 6).toUpperCase()}</span>
                              </div>
                              <h5 className="font-semibold text-foreground text-xs flex items-center justify-between gap-2">
                                <span className="truncate">{booking.service?.title || t('customServiceLabel')}</span>
                                {booking.service?.price && (
                                  <span className="text-accent font-semibold text-xs ml-1 shrink-0">
                                    {booking.service.price} {booking.service.currency}
                                  </span>
                                )}
                              </h5>
                              <div className="flex items-center gap-3 text-xs font-semibold text-muted-foreground pt-1 border-t border-border/50">
                                <div className="flex items-center gap-1.5">
                                  <Calendar size={11} className="text-accent" />
                                  <span>{new Date(booking.booking_date).toLocaleDateString()}</span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <Clock size={11} className="text-accent" />
                                  <span>{booking.booking_time}</span>
                                </div>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Input Area */}
              <footer className="p-4 bg-background border-t border-border shrink-0">
                <AnimatePresence>
                  {replyingTo && (
                    <motion.div 
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="mb-2.5 p-3 bg-surface border border-border rounded-sm flex items-center justify-between border-l-2 border-l-accent"
                    >
                      <div className="min-w-0 px-2 text-sm font-semibold">
                        <p className="text-accent">{t('replyingLabel')}</p>
                        <p className="text-muted-foreground truncate opacity-90 mt-0.5">"{replyingTo.message}"</p>
                      </div>
                      <button 
                        onClick={() => setReplyingTo(null)} 
                        className="p-1 hover:bg-surface-2 rounded-sm text-muted-foreground"
                      >
                        <X size={14} />
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
                <div className="flex items-center gap-3">
                  <div className="flex-1 relative flex items-center bg-surface border border-border rounded-sm px-3.5 py-2 min-h-[46px]">
                    <label className="p-2 hover:bg-surface-2 rounded-sm cursor-pointer transition-colors text-muted-foreground hover:text-accent">
                      <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} disabled={uploadingImage} />
                      {uploadingImage ? <Loader2 className="animate-spin text-accent" size={16} /> : <ImageIcon size={16} />}
                    </label>
                    <textarea 
                      value={newMessage} 
                      onChange={(e) => {
                        setNewMessage(e.target.value);
                        e.target.style.height = 'auto';
                        e.target.style.height = e.target.scrollHeight + 'px';
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          handleSendMessage();
                        }
                      }}
                      className="flex-1 bg-transparent border-none text-foreground text-sm leading-relaxed select-text focus:outline-none px-2 resize-none max-h-32 placeholder-muted-foreground/60"
                      rows={1}
                      placeholder={t('writeAMessagePlaceholder')}
                    />
                  </div>
                  <button 
                    onClick={() => handleSendMessage()} 
                    disabled={(!newMessage.trim() && !uploadingImage) || loadingMessages} 
                    className="px-6 py-4 bg-accent text-accent-foreground border border-accent/20 rounded-sm text-sm font-semibold hover:opacity-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50 shrink-0"
                  >
                    <span>{t('send')}</span>
                    <Send size={11} />
                  </button>
                </div>
              </footer>
            </motion.div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center p-8 bg-background relative">
               <div className="w-16 h-16 bg-accent/10 border border-accent/20 rounded-sm flex items-center justify-center mx-auto mb-6">
                  <MessageSquare size={24} className="text-accent" />
               </div>
               <h3 className="text-sm font-semibold text-foreground mb-2">{t('welcomeMessages')}</h3>
               <p className="text-sm text-muted-foreground max-w-xs mx-auto font-semibold opacity-85 leading-relaxed">
                 {t('selectConversationLeft')}
               </p>
            </div>
          )}
        </AnimatePresence>
      </div>
      <PaymentModal open={showPaymentModal} onClose={() => setShowPaymentModal(false)} />
    </div>
  );
}
