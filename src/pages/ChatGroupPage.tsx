import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import { ShareMenu } from '../components/ShareMenu';
import { 
  Share2,
  ChevronRight,
  Plus,
  Hash,
  ArrowLeft, 
  MoreVertical, 
  Paperclip, 
  Smile, 
  Mic, 
  Send, 
  Image as ImageIcon, 
  User as UserIcon,
  Trash2,
  Reply,
  Copy,
  X,
  Languages,
  Pin,
  Shield,
  Check,
  CheckCheck,
  Search,
  Loader2,
  Phone,
  Video,
  Users,
  BookOpen,
  CheckCircle,
  Ghost,
  Glasses,
  Pause,
  Play,
  Heart,
  Bookmark,
  Briefcase,
  ArrowUp,
  ArrowDown,
  MessageSquare,
  Cake,
  Maximize2,
  Minimize2,
  Square,
  UserMinus,
  UserX,
  Bell,
  BellOff,
  AlertTriangle,
  Calendar,
  Clock,
  Info
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn, getYouTubeEmbedUrl, getYouTubeId, extractYouTubeUrl } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { useToast } from '../lib/ToastContext';

interface Message {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  translatedText?: string;
  timestamp: string;
  type: 'text' | 'image' | 'audio';
  mediaUrl?: string;
  isMe: boolean;
  isAnonymous?: boolean;
  replyTo?: string;
  reactions?: { emoji: string; count: number; users: string[] }[];
  status: 'sent' | 'delivered' | 'read';
  topic_id?: string | null;
}

interface Topic {
  id: string;
  name: string;
  group_id: string;
  created_by: string;
  created_at: string;
  expires_at: string;
  color?: string;
  description?: string;
  creator_name?: string;
  creator_avatar?: string;
}

const TOPIC_COLORS = [
  '#00a884', '#005c4b', '#008069', '#128c7e', '#075e54',
  '#34b7f1', '#25d366', '#007bff', '#6610f2', '#6f42c1',
  '#e83e8c', '#dc3545', '#fd7e14', '#ffc107', '#28a745',
  '#20c997', '#17a2b8', '#6c757d', '#343a40', '#5a6268',
  '#b71c1c', '#880e4f', '#4a148c', '#311b92', '#1a237e',
  '#0d47a1', '#01579b', '#006064', '#004d40', '#1b5e20'
];

const emojis = ['😀', '😂', '😍', '🤔', '👍', '🔥', '❤️', '✨', '🌍', '✈️', '🏠', '💼'];

export function ChatGroupPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState('');
  const [isFullChat, setIsFullChat] = useState(false);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const [isGlobalTranslationActive, setIsGlobalTranslationActive] = useState(false);
  const [showPinnedModal, setShowPinnedModal] = useState(false);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [showSOSModal, setShowSOSModal] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [savedMessageIds, setSavedMessageIds] = useState<Set<string>>(new Set());
  const [isMember, setIsMember] = useState<boolean | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showTopicModal, setShowTopicModal] = useState(false);
  const [groupColor, setGroupColor] = useState('#0079d3');
  const [groupBannerUrl, setGroupBannerUrl] = useState('');
  const [groupDescription, setGroupDescription] = useState('');
  const [groupCategory, setGroupCategory] = useState('');
  const [activeTab, setActiveTab] = useState<'content' | 'topics'>('topics');
  const [ads, setAds] = useState<any[]>([]);
  const [currentAdIndex, setCurrentAdIndex] = useState(0);
  const [userProfile, setUserProfile] = useState<any>(null);
  const [groupVideos, setGroupVideos] = useState<any[]>([]);
  const [loadingVideos, setLoadingVideos] = useState(false);
  const [selectedVideo, setSelectedVideo] = useState<any>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const [showShareMenuTopic, setShowShareMenuTopic] = useState<{ url: string, title: string } | null>(null);

  useEffect(() => {
    if (currentUserId && id) {
      checkMembership();
    }
  }, [currentUserId, id]);

  const checkMembership = async () => {
    if (!currentUserId || !id) return;
    try {
      const { data, error } = await supabase
        .from('group_members')
        .select('*')
        .eq('group_id', id)
        .eq('user_id', currentUserId)
        .maybeSingle();
      
      if (error) throw error;
      setIsMember(!!data);
    } catch (err) {
      console.error('Error checking membership:', err);
    }
  };

  const handleJoinGroup = async () => {
    if (!currentUserId || !id) return;
    setIsJoining(true);
    try {
      const { error } = await supabase
        .from('group_members')
        .insert({
          group_id: id,
          user_id: currentUserId
        });
      
      if (error) {
        if (error.message.includes('limite máximo de 20 grupos')) {
          addToast(error.message, 'warning');
        } else {
          throw error;
        }
        return;
      }
      
      setIsMember(true);
    } catch (err) {
      console.error('Error joining group:', err);
      addToast('Erro ao entrar no grupo.', 'error');
    } finally {
      setIsJoining(false);
    }
  };

  const handleLeaveGroup = async () => {
    let userId = currentUserId;
    if (!userId) {
      const { data: { user } } = await supabase.auth.getUser();
      userId = user?.id || null;
    }

    if (!userId || !id) {
      addToast('Não foi possível identificar o usuário ou o grupo.', 'error');
      return;
    }

    if (!confirm('Deseja realmente sair deste grupo?')) return;

    try {
      const { error } = await supabase
        .from('group_members')
        .delete()
        .eq('group_id', id)
        .eq('user_id', userId);
      
      if (error) throw error;
      setIsMember(false);
      setShowMenu(false);
      addToast('Você saiu do grupo com sucesso.', 'success');
    } catch (err) {
      console.error('Error leaving group:', err);
      addToast('Erro ao sair do grupo.', 'error');
    }
  };

  useEffect(() => {
    if (currentUserId) {
      fetchSavedMessages();
    }
  }, [currentUserId]);

  const fetchSavedMessages = async () => {
    try {
      const { data, error } = await supabase
        .from('saved_items')
        .select('message_id')
        .eq('user_id', currentUserId)
        .eq('item_type', 'message');
      
      if (error) throw error;
      setSavedMessageIds(new Set(data?.map(s => s.message_id) || []));
    } catch (err) {
      console.error('Error fetching saved messages:', err);
    }
  };

  const handleToggleSaveMessage = async (msgId: string) => {
    if (!currentUserId) return;

    try {
      if (savedMessageIds.has(msgId)) {
        const { error } = await supabase
          .from('saved_items')
          .delete()
          .eq('user_id', currentUserId)
          .eq('message_id', msgId)
          .eq('item_type', 'message');
        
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
            user_id: currentUserId,
            message_id: msgId,
            item_type: 'message'
          });
        
        if (error) throw error;
        setSavedMessageIds(prev => new Set(prev).add(msgId));
      }
    } catch (err) {
      console.error('Error toggling save message:', err);
    }
  };
  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [modalImage, setModalImage] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [topicFilter, setTopicFilter] = useState<'popular' | 'new'>('popular');
  const [topicMessageCounts, setTopicMessageCounts] = useState<Record<string, number>>({});
  const [currentTopicId, setCurrentTopicId] = useState<string | null>(null);
  const [currentTopicColor, setCurrentTopicColor] = useState('#000000');
  const [showTopicSelector, setShowTopicSelector] = useState(false);
  const [newTopicName, setNewTopicName] = useState('');
  const [selectedColor, setSelectedColor] = useState('#00a884');
  const [isCreatingTopic, setIsCreatingTopic] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [showChatHeaderMenu, setShowChatHeaderMenu] = useState(false);
  const [showDeleteChatModal, setShowDeleteChatModal] = useState(false);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [isDeletingChat, setIsDeletingChat] = useState(false);

  // Topic Deletion states
  const [topicToDelete, setTopicToDelete] = useState<Topic | null>(null);
  const [showDeleteTopicModal, setShowDeleteTopicModal] = useState(false);
  const [deleteTopicConfirmInput, setDeleteTopicConfirmInput] = useState('');
  const [isDeletingTopic, setIsDeletingTopic] = useState(false);

  const [showMembersModal, setShowMembersModal] = useState(false);
  const [groupMembersList, setGroupMembersList] = useState<any[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [groupCreatorId, setGroupCreatorId] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [groupName, setGroupName] = useState<string>((location.state as { name?: string })?.name || "Comunidade");
  const [activeMessageMenuId, setActiveMessageMenuId] = useState<string | null>(null);

  useEffect(() => {
    if (userProfile || !currentUserId) {
      const fetchAds = async () => {
        try {
          const now = new Date().toISOString();
          const { data: allAds } = await supabase
            .from('advertisements')
            .select('*')
            .eq('placement', 'cover')
            .eq('status', 'active')
            .gt('expires_at', now);
          
          if (allAds) {
            const filtered = allAds.filter(ad => {
              if (!userProfile) return true; // Show global ads if no profile
              const continentMatch = !ad.target_continent || ad.target_continent === userProfile.continent;
              const countryMatch = !ad.target_country || ad.target_country === userProfile.country;
              return continentMatch && countryMatch;
            });
            setAds(filtered);
          }
        } catch (error) {
          console.error('Error fetching ads:', error);
        }
      };
      fetchAds();
    }
  }, [userProfile, currentUserId]);

  useEffect(() => {
    if (ads.length > 1) {
      const timer = setInterval(() => {
        setCurrentAdIndex((prev) => (prev + 1) % ads.length);
      }, 10000);
      return () => clearInterval(timer);
    }
  }, [ads]);

  useEffect(() => {
    if (id) {
      fetchGroupName();
    }
  }, [id]);

  const isCreator = isAdmin || Boolean(groupCreatorId && currentUserId && groupCreatorId === currentUserId);

  const fetchGroupName = async () => {
    if (!id) return;
    try {
      const { data, error } = await supabase
        .from('community_groups')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      
      if (error) throw error;
      if (data) {
        setGroupName(data.name || "Comunidade");
        setGroupColor(data.color || '#0079d3');
        setGroupBannerUrl(data.banner_url || '');
        setGroupDescription(data.description || '');
        setGroupCategory(data.category || '');
        setGroupCreatorId(data.created_by || data.user_id || data.owner_id || null);
      }
    } catch (err) {
      console.error('Error fetching group name:', err);
    }
  };

  const fetchMembersList = async () => {
    if (!id) return;
    setLoadingMembers(true);
    try {
      const { data: rawMembers, error } = await supabase
        .from('group_members')
        .select('*')
        .eq('group_id', id);

      if (error) throw error;

      if (rawMembers && rawMembers.length > 0) {
        const userIds = rawMembers.map(m => m.user_id);
        const { data: profilesData } = await supabase
          .from('profiles')
          .select('id, full_name, avatar_url, country, email')
          .in('id', userIds);

        const profileMap = new Map(profilesData?.map(p => [p.id, p]) || []);
        const formatted = rawMembers.map(m => ({
          ...m,
          profile: profileMap.get(m.user_id) || { full_name: 'Usuário' }
        }));
        setGroupMembersList(formatted);
      } else {
        setGroupMembersList([]);
      }
    } catch (err) {
      console.error('Error fetching members list:', err);
      addToast('Erro ao carregar lista de membros.', 'error');
    } finally {
      setLoadingMembers(false);
    }
  };

  const handleRemoveMember = async (memberUserId: string, memberName: string) => {
    if (!id) return;
    if (!confirm(`Deseja realmente remover ${memberName} do chat?`)) return;
    try {
      const { error } = await supabase
        .from('group_members')
        .delete()
        .eq('group_id', id)
        .eq('user_id', memberUserId);

      if (error) throw error;
      addToast(`${memberName} foi removido do chat com sucesso.`, 'success');
      setGroupMembersList(prev => prev.filter(m => m.user_id !== memberUserId));
    } catch (err) {
      console.error('Error removing member:', err);
      addToast('Erro ao remover membro.', 'error');
    }
  };

  const handleDeleteChat = async () => {
    const allowedWords = ['ELIMINATE', 'ELIMINAR', 'SUPPRIMER', 'DELETE'];
    if (!allowedWords.includes(deleteConfirmInput.trim().toUpperCase())) {
      addToast('Por favor digite ELIMINATE (ou ELIMINAR / DELETE) para confirmar.', 'warning');
      return;
    }

    if (!id) return;
    setIsDeletingChat(true);
    try {
      await supabase.from('messages').delete().eq('group_id', id);
      await supabase.from('group_topics').delete().eq('group_id', id);
      await supabase.from('group_members').delete().eq('group_id', id);
      await supabase.from('post_community_groups').delete().eq('community_group_id', id);
      
      const { error } = await supabase.from('community_groups').delete().eq('id', id);
      if (error) throw error;

      addToast('Chat eliminado com sucesso.', 'success');
      setShowDeleteChatModal(false);
      navigate('/groups');
    } catch (err: any) {
      console.error('Error deleting chat:', err);
      addToast('Erro ao eliminar chat: ' + (err.message || 'Erro desconhecido'), 'error');
    } finally {
      setIsDeletingChat(false);
    }
  };

  useEffect(() => {
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      setCurrentUserId(user?.id || null);
      setIsAdmin(user?.email === 'edximmigration7@gmail.com');
      
      if (user?.id) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', user.id)
          .single();
        if (profile) setUserProfile(profile);
      }
    });

    if (id) {
      fetchMessages();
      fetchTopics();
      fetchGroupVideos();
      
      const handleGlobalClick = (e: MouseEvent) => {
        const target = e.target as HTMLElement;
        if (!target.closest('.message-bubble')) {
          setActiveMessageMenuId(null);
        }
      };
      document.addEventListener('click', handleGlobalClick);

      const subscription = supabase
        .channel(`group-${id}`)
        .on('postgres_changes', { 
          event: 'INSERT', 
          schema: 'public', 
          table: 'messages',
          filter: `group_id=eq.${id}`
        }, (payload) => {
          const topicKey = payload.new.topic_id || 'general';
          setTopicMessageCounts(prev => ({
            ...prev,
            [topicKey]: (prev[topicKey] || 0) + 1
          }));

          const activeTopic = currentTopicId || 'general';
          const msgTopic = payload.new.topic_id || 'general';
          if (msgTopic === activeTopic) {
            fetchMessages();
          }
        })
        .subscribe();

      const topicsSubscription = supabase
        .channel(`topics-${id}`)
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'group_topics',
          filter: `group_id=eq.${id}`
        }, () => {
          fetchTopics();
        })
        .subscribe();

      return () => {
        subscription.unsubscribe();
        topicsSubscription.unsubscribe();
        document.removeEventListener('click', handleGlobalClick);
      };
    }
  }, [id, currentTopicId]);

  useEffect(() => {
    if (currentTopicId) {
      if (currentTopicId === 'general') {
        setCurrentTopicColor(groupColor || '#1d9bf0');
      } else {
        const topic = topics.find(t => t.id === currentTopicId);
        setCurrentTopicColor(topic?.color || groupColor || '#1d9bf0');
      }
    } else {
      setCurrentTopicColor(groupColor || '#1d9bf0');
    }
  }, [currentTopicId, topics, groupColor]);

  const [activeTopicCreatorName, setActiveTopicCreatorName] = useState<string>('');

  const fetchTopics = async () => {
    if (!id) return;
    try {
      const { data, error } = await supabase
        .from('group_topics')
        .select('*')
        .eq('group_id', id)
        .is('deleted_at', null)
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: true });

      if (error) throw error;
      
      let fetchedTopics: Topic[] = data || [];
      if (fetchedTopics.length > 0) {
        const creatorIds = Array.from(new Set(fetchedTopics.map(t => t.created_by).filter(Boolean)));
        if (creatorIds.length > 0) {
          const { data: profilesData } = await supabase
            .from('profiles')
            .select('id, full_name, username, avatar_url')
            .in('id', creatorIds);

          if (profilesData) {
            const profileMap = new Map();
            profilesData.forEach(p => profileMap.set(p.id, p));
            fetchedTopics = fetchedTopics.map(t => {
              const prof = profileMap.get(t.created_by);
              return {
                ...t,
                creator_name: prof?.full_name || (prof?.username ? `u/${prof.username}` : undefined),
                creator_avatar: prof?.avatar_url
              };
            });
          }
        }
      }

      setTopics(fetchedTopics);

      // Fetch message counts per topic in this group
      const { data: topicMsgs } = await supabase
        .from('messages')
        .select('topic_id')
        .eq('group_id', id);

      if (topicMsgs) {
        const counts: Record<string, number> = {};
        topicMsgs.forEach((msg) => {
          const key = msg.topic_id || 'general';
          counts[key] = (counts[key] || 0) + 1;
        });
        setTopicMessageCounts(counts);
      }
    } catch (err) {
      console.error('Error fetching topics:', err);
    }
  };

  const generalTopic = React.useMemo<Topic>(() => ({
    id: 'general',
    name: 'Geral',
    group_id: id || '',
    created_by: 'system',
    created_at: '2024-01-01T00:00:00.000Z',
    expires_at: '2099-12-31T23:59:59.000Z',
    color: groupColor || '#1d9bf0',
    description: 'Canal principal de discussão e bate-papo geral da comunidade.'
  }), [id, groupColor]);

  const allTopics = React.useMemo(() => {
    return [generalTopic, ...topics];
  }, [generalTopic, topics]);

  const sortedTopics = React.useMemo(() => {
    return [...allTopics].sort((a, b) => {
      if (topicFilter === 'popular') {
        const countA = topicMessageCounts[a.id] || 0;
        const countB = topicMessageCounts[b.id] || 0;
        if (countB !== countA) {
          return countB - countA; // More messages = more popular = higher
        }
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      } else {
        // 'new' tab: newest topics first
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
    });
  }, [allTopics, topicMessageCounts, topicFilter]);

  const activeTopic = React.useMemo(() => {
    if (!currentTopicId || currentTopicId === 'general') return generalTopic;
    return topics.find(t => t.id === currentTopicId) || generalTopic;
  }, [currentTopicId, topics, generalTopic]);

  useEffect(() => {
    if (!activeTopic) return;
    if (activeTopic.id === 'general') {
      setActiveTopicCreatorName('Administração');
      return;
    }
    if (activeTopic.creator_name) {
      setActiveTopicCreatorName(activeTopic.creator_name);
      return;
    }
    if (activeTopic.created_by) {
      const fetchCreator = async () => {
        try {
          const { data } = await supabase
            .from('profiles')
            .select('full_name, username')
            .eq('id', activeTopic.created_by)
            .maybeSingle();

          if (data) {
            setActiveTopicCreatorName(data.full_name || (data.username ? `u/${data.username}` : 'Membro da Comunidade'));
          } else {
            setActiveTopicCreatorName('Membro da Comunidade');
          }
        } catch {
          setActiveTopicCreatorName('Membro da Comunidade');
        }
      };
      fetchCreator();
    } else {
      setActiveTopicCreatorName('Membro da Comunidade');
    }
  }, [activeTopic]);

  const isTopicCreator = React.useMemo(() => {
    if (!activeTopic || activeTopic.id === 'general') return false;
    if (isAdmin || isCreator) return true;
    return Boolean(currentUserId && activeTopic.created_by && activeTopic.created_by === currentUserId);
  }, [activeTopic, isAdmin, isCreator, currentUserId]);

  const fetchGroupVideos = async () => {
    if (!id) return;
    try {
      setLoadingVideos(true);
      const { data, error } = await supabase
        .from('post_community_groups')
        .select(`
          post_id,
          posts (
            id,
            youtube_url,
            title,
            content,
            author_id,
            business_id,
            author:profiles!posts_author_id_fkey (
              id,
              full_name,
              avatar_url,
              country
            ),
            business:business_profiles!posts_business_id_fkey (
              id,
              business_name,
              logo_url
            )
          )
        `)
        .eq('group_id', id)
        .order('created_at', { ascending: false });

      if (error) {
        // Fallback for different join syntax if fkey names are different
        const { data: fallbackData, error: fallbackError } = await supabase
          .from('post_community_groups')
          .select(`
            post_id,
            posts (
              id,
              youtube_url,
              title,
              content,
              author_id,
              business_id,
              author:profiles(id, full_name, avatar_url, country),
              business:business_profiles(id, business_name, logo_url)
            )
          `)
          .eq('group_id', id)
          .order('created_at', { ascending: false });
        
        if (fallbackError) {
          if (fallbackError.code === 'PGRST116' || fallbackError.message?.includes('does not exist')) {
            setGroupVideos([]);
            return;
          }
          throw fallbackError;
        }
        
        const videos = fallbackData
          ?.map((item: any) => item.posts)
          .filter((post: any) => post && post.youtube_url);
        
        setGroupVideos(videos || []);
        return;
      }

      const videos = data
        ?.map((item: any) => item.posts)
        .filter((post: any) => post && post.youtube_url);
      
      setGroupVideos(videos || []);
    } catch (err) {
      console.error('Error fetching group videos:', err);
    } finally {
      setLoadingVideos(false);
    }
  };

  const fetchMessages = async () => {
    if (!id) return;
    try {
      let query = supabase
        .from('messages')
        .select(`
          *,
          sender:profiles(full_name)
        `)
        .eq('group_id', id);
      
      if (currentTopicId && currentTopicId !== 'general') {
        query = query.eq('topic_id', currentTopicId);
      } else {
        query = query.is('topic_id', null);
      }

      const { data, error } = await query.order('created_at', { ascending: true });

      if (error) throw error;

      const { data: { user } } = await supabase.auth.getUser();

      const formattedMessages = data.map((msg: any) => ({
        id: msg.id,
        senderId: msg.sender_id,
        senderName: msg.is_anonymous ? t('anonymous') : (msg.sender?.full_name || 'User'),
        text: msg.text,
        timestamp: new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        type: msg.type,
        mediaUrl: msg.media_url,
        isMe: msg.sender_id === user?.id,
        isAnonymous: msg.is_anonymous,
        replyTo: msg.reply_to,
        status: 'read' as 'sent' | 'delivered' | 'read',
        topic_id: msg.topic_id
      }));

      setMessages(formattedMessages);
    } catch (err) {
      console.error('Error fetching messages:', err);
    }
  };

  const handleCreateTopic = async () => {
    if (!newTopicName.trim() || !id) return;

    let userId = currentUserId;
    if (!userId) {
      const { data: { user } } = await supabase.auth.getUser();
      userId = user?.id || null;
      if (userId) setCurrentUserId(userId);
    }

    if (!userId) {
      addToast('Sessão expirada. Por favor, faça login novamente.', 'warning');
      return;
    }

    setIsCreatingTopic(true);
    try {
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 30);

      const topicData = {
        group_id: id,
        name: newTopicName.trim(),
        created_by: userId,
        expires_at: expiresAt.toISOString(),
        color: selectedColor
      };

      const { data, error } = await supabase
        .from('group_topics')
        .insert(topicData)
        .select()
        .single();

      if (error) {
        // Fallback if color column doesn't exist yet
        if (error.code === '42703') { // undefined_column
          const { color, ...fallbackTopicData } = topicData;
          const { data: fallbackData, error: fallbackError } = await supabase
            .from('group_topics')
            .insert(fallbackTopicData)
            .select()
            .single();
          
          if (fallbackError) throw fallbackError;
          
          setNewTopicName('');
          setShowTopicSelector(false);
          setCurrentTopicId(fallbackData.id);
          await fetchTopics();
          return;
        }
        throw error;
      }

      setNewTopicName('');
      setShowTopicSelector(false);
      setCurrentTopicId(data.id);
      await fetchTopics();
    } catch (err: any) {
      console.error('Error creating topic:', err);
      addToast(`Erro ao criar tema: ${err.message || 'Verifique sua conexão'}`, 'error');
    } finally {
      setIsCreatingTopic(false);
    }
  };

  const handleConfirmDeleteTopic = async () => {
    if (!topicToDelete || topicToDelete.id === 'general') return;
    const allowedWords = ['ELIMINATE', 'ELIMINAR', 'SUPPRIMER', 'DELETE'];
    if (!allowedWords.includes(deleteTopicConfirmInput.trim().toUpperCase())) {
      addToast('Por favor digite ELIMINATE (ou ELIMINAR / DELETE) para confirmar.', 'warning');
      return;
    }

    setIsDeletingTopic(true);
    try {
      // 1. Delete messages belonging to this topic
      await supabase
        .from('messages')
        .delete()
        .eq('topic_id', topicToDelete.id);

      // 2. Delete topic from group_topics
      const { error } = await supabase
        .from('group_topics')
        .delete()
        .eq('id', topicToDelete.id);

      if (error) {
        // Fallback to soft delete
        await supabase
          .from('group_topics')
          .update({ deleted_at: new Date().toISOString() })
          .eq('id', topicToDelete.id);
      }

      addToast(`Tema "${topicToDelete.name}" eliminado com sucesso.`, 'success');
      if (currentTopicId === topicToDelete.id) {
        setCurrentTopicId(null);
      }
      setShowDeleteTopicModal(false);
      setTopicToDelete(null);
      setDeleteTopicConfirmInput('');
      await fetchTopics();
    } catch (err: any) {
      console.error('Error deleting topic:', err);
      addToast('Erro ao eliminar tema: ' + (err.message || 'Erro desconhecido'), 'error');
    } finally {
      setIsDeletingTopic(false);
    }
  };

  const handleSendMessage = async () => {
    if ((!inputText.trim() && !selectedImage) || !id) return;

    let userId = currentUserId;
    if (!userId) {
      const { data: { user } } = await supabase.auth.getUser();
      userId = user?.id || null;
      if (userId) setCurrentUserId(userId);
    }

    if (!userId) {
      addToast('Sessão expirada. Por favor, faça login novamente.', 'warning');
      return;
    }

    setIsUploading(true);
    try {
      let mediaUrl = undefined;

      if (selectedImage) {
        const fileExt = selectedImage.name.split('.').pop();
        const fileName = `${Math.random()}.${fileExt}`;
        const filePath = `${id}/${fileName}`;

        const { error: uploadError } = await supabase.storage
          .from('message-images')
          .upload(filePath, selectedImage);

        if (uploadError) throw uploadError;

        const { data: { publicUrl } } = supabase.storage
          .from('message-images')
          .getPublicUrl(filePath);
        
        mediaUrl = publicUrl;
      }

      const { error } = await supabase
        .from('messages')
        .insert({
          group_id: id,
          sender_id: userId,
          text: inputText.trim(),
          is_anonymous: isAnonymous,
          reply_to: replyingTo?.id,
          type: mediaUrl ? 'image' : 'text',
          media_url: mediaUrl,
          topic_id: (currentTopicId && currentTopicId !== 'general') ? currentTopicId : null
        });

      if (error) {
        console.error('Supabase RLS/Insert Error:', error);
        throw error;
      }

      setInputText('');
      setReplyingTo(null);
      clearSelectedImage();
    } catch (err: any) {
      console.error('Error sending message:', err);
      addToast(`Erro ao enviar mensagem: ${err.message || 'Verifique suas permissões'}`, 'error');
    } finally {
      setIsUploading(false);
    }
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    setSelectedImage(file);
    const reader = new FileReader();
    reader.onloadend = () => {
      setImagePreview(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const clearSelectedImage = () => {
    setSelectedImage(null);
    setImagePreview(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const toggleGlobalTranslation = () => {
    setIsGlobalTranslationActive(!isGlobalTranslationActive);
  };

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const handleDeleteMessage = async (messageId: string) => {
    try {
      const { error } = await supabase
        .from('messages')
        .delete()
        .eq('id', messageId);
      
      if (error) throw error;
      setMessages(messages.filter(m => m.id !== messageId));
    } catch (err) {
      console.error('Error deleting message:', err);
    }
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      const chunks: BlobPart[] = [];

      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: 'audio/ogg; codecs=opus' });
        setAudioBlob(blob);
        setAudioUrl(URL.createObjectURL(blob));
      };

      recorder.start();
      setIsRecording(true);
      setIsPaused(false);
      setRecordingTime(0);
      timerRef.current = setInterval(() => {
        setRecordingTime((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      console.error('Error starting recording:', err);
      addToast('Erro ao acessar microfone.', 'error');
    }
  };

  const pauseRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.pause();
      setIsPaused(true);
      if (timerRef.current) clearInterval(timerRef.current);
    }
  };

  const resumeRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'paused') {
      mediaRecorderRef.current.resume();
      setIsPaused(false);
      timerRef.current = setInterval(() => {
        setRecordingTime((prev) => prev + 1);
      }, 1000);
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current.stream.getTracks().forEach(track => track.stop());
      setIsRecording(false);
      setIsPaused(false);
      if (timerRef.current) clearInterval(timerRef.current);
    }
  };

  const deleteRecording = () => {
    setAudioBlob(null);
    setAudioUrl(null);
    setRecordingTime(0);
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const handleSendAudio = async () => {
    if (!audioBlob || !id) return;

    let userId = currentUserId;
    if (!userId) {
      const { data: { user } } = await supabase.auth.getUser();
      userId = user?.id || null;
      if (userId) setCurrentUserId(userId);
    }

    if (!userId) return;

    setIsUploading(true);
    try {
      const fileName = `${Math.random()}.ogg`;
      const filePath = `${id}/audio/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('audios')
        .upload(filePath, audioBlob);

      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage
        .from('audios')
        .getPublicUrl(filePath);

      const { error } = await supabase
        .from('messages')
        .insert({
          group_id: id,
          sender_id: userId,
          text: '',
          is_anonymous: false, // Audio cannot be anonymous as per user request
          reply_to: replyingTo?.id,
          type: 'audio',
          media_url: publicUrl,
          topic_id: (currentTopicId && currentTopicId !== 'general') ? currentTopicId : null
        });

      if (error) throw error;

      deleteRecording();
      setReplyingTo(null);
    } catch (err: any) {
      console.error('Error sending audio:', err);
      addToast(`Erro ao enviar áudio: ${err.message}`, 'error');
    } finally {
      setIsUploading(false);
    }
  };

  const handleReportMessage = async (message: Message) => {
    if (!confirm('Deseja denunciar esta mensagem ao administrador?')) return;

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { error } = await supabase
        .from('reports')
        .insert({
          message_id: message.id,
          reporter_id: user.id,
          reported_user_id: message.senderId,
          reason: 'Denúncia de usuário',
          status: 'pending'
        });

      if (error) throw error;
      addToast('Mensagem denunciada com sucesso.', 'success');
    } catch (err) {
      console.error('Error reporting message:', err);
      addToast('Erro ao denunciar mensagem. Certifique-se de que a tabela de denúncias existe.', 'error');
    }
  };
  const handleReaction = (messageId: string, emoji: string) => {
    setMessages(messages.map(m => {
      if (m.id === messageId) {
        const reactions = m.reactions || [];
        const existing = reactions.find(r => r.emoji === emoji);
        if (existing) {
          if (existing.users.includes('me')) {
            return {
              ...m,
              reactions: reactions.map(r => r.emoji === emoji ? { ...r, count: r.count - 1, users: r.users.filter(u => u !== 'me') } : r).filter(r => r.count > 0)
            };
          } else {
            return {
              ...m,
              reactions: reactions.map(r => r.emoji === emoji ? { ...r, count: r.count + 1, users: [...r.users, 'me'] } : r)
            };
          }
        } else {
          return {
            ...m,
            reactions: [...reactions, { emoji, count: 1, users: ['me'] }]
          };
        }
      }
      return m;
    }));
  };

  const getVariant = (hex: string, opacity: number) => {
    try {
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      return `rgba(${r}, ${g}, ${b}, ${opacity})`;
    } catch (e) {
      return hex;
    }
  };

  const filteredMessages = messages.filter(msg => 
    msg.text.toLowerCase().includes(searchQuery.toLowerCase()) ||
    msg.senderName.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="flex flex-col min-h-[calc(100vh-48px)] bg-[#0a0a0b] text-[#e9edef] overflow-y-auto overflow-x-hidden">
      {/* Reddit Style Header */}
      <div className="relative bg-transparent">
        {/* Centered Banner Wrapper */}
        <div className="max-w-5xl mx-auto px-4 pt-4">
          {/* Banner Area */}
          <div 
            className="h-32 md:h-48 w-full transition-colors duration-500 relative rounded-lg overflow-hidden shadow-md"
            style={{ backgroundColor: currentTopicId ? getVariant(currentTopicColor, 0.2) : (groupColor || '#0079d3') }}
          >
            {ads.length > 0 ? (
              <AnimatePresence mode="wait">
                <motion.div
                  key={currentAdIndex}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 1 }}
                  className="w-full h-full relative"
                >
                  {ads[currentAdIndex].type === 'image' ? (
                    <img 
                      src={ads[currentAdIndex].image_url} 
                      alt="Ad" 
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-[#001f3f] text-center p-4">
                      <h2 className="text-sm md:text-2xl font-black text-white mb-1 tracking-tighter uppercase line-clamp-1">{ads[currentAdIndex].title}</h2>
                      <p className="max-w-2xl text-white/80 text-[8px] md:text-xs font-medium mb-2 leading-relaxed line-clamp-1 md:line-clamp-2">{ads[currentAdIndex].content}</p>
                      <div className="flex flex-wrap justify-center gap-2">
                         {ads[currentAdIndex].code_ref && (
                          <button
                            onClick={() => navigate(`/profile-redirect/${ads[currentAdIndex].code_ref}`)}
                            className="bg-milk text-slate-900 px-3 py-1 md:px-6 md:py-2 rounded-lg font-black uppercase tracking-widest text-[8px] md:text-[10px] hover:bg-milk/90 transition-all flex items-center gap-1 shadow-lg"
                          >
                            ID: {ads[currentAdIndex].code_ref}
                          </button>
                        )}
                        {ads[currentAdIndex].link_url && (
                          <a 
                            href={ads[currentAdIndex].link_url} 
                            target="_blank" 
                            rel="noopener noreferrer"
                            className="bg-blue-600 text-black px-3 py-1 md:px-6 md:py-2 rounded-lg font-black uppercase tracking-widest text-[8px] md:text-[10px] hover:bg-blue-700 transition-all border border-white/10"
                          >
                            Visitar Site
                          </a>
                        )}
                      </div>
                    </div>
                  )}
                  <div className="absolute top-2 right-2 bg-black/40 backdrop-blur-md text-[7px] font-black uppercase tracking-[0.2em] text-white/40 px-2 py-0.5 rounded-full border border-white/5 z-10">
                    Patrocinado
                  </div>
                </motion.div>
              </AnimatePresence>
            ) : groupBannerUrl ? (
              <img src={groupBannerUrl} alt="" className="w-full h-full object-cover" />
            ) : (
              <div 
                className="w-full h-full opacity-40 md:opacity-60"
                style={{ backgroundImage: 'linear-gradient(45deg, rgba(0,0,0,0.1) 25%, transparent 25%, transparent 50%, rgba(0,0,0,0.1) 50%, rgba(0,0,0,0.1) 75%, transparent 75%, transparent)' , backgroundSize: '40px 40px' }}
              />
            )}

            <button 
              onClick={() => navigate('/community')}
              className="absolute top-4 left-4 p-2 bg-black/40 backdrop-blur-md rounded-full text-white hover:bg-black/60 transition-all z-20"
            >
              <ArrowLeft size={18} />
            </button>
          </div>
        </div>

        {/* Community Info Section */}
        <div className="max-w-5xl mx-auto px-4 pb-4">
          <div className="flex items-start gap-4 -mt-4 md:-mt-10">
            <div className="relative group">
              <div 
                className="w-20 h-20 md:w-32 md:h-32 rounded-full border-[4px] border-white dark:border-[#1a1a1b] flex items-center justify-center text-black text-3xl md:text-5xl font-black shadow-xl overflow-hidden bg-blue-600 shrink-0"
                style={{ backgroundColor: groupColor || '#0079d3' }}
              >
                {groupName?.charAt(0)}
              </div>
            </div>
            
            <div className="flex-1 pt-6 md:pt-12">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h1 className="text-[15px] font-black tracking-tighter uppercase text-white">
                    {groupName}
                  </h1>
                  <div className="flex items-center gap-2 mt-1">
                    <p className="text-[10px] md:text-xs font-bold text-slate-500 uppercase tracking-widest">
                      g/{groupName?.toLowerCase().replace(/\s+/g, '')}
                    </p>
                    <span className="text-[10px] md:text-xs font-black text-blue-500 uppercase tracking-widest px-2 py-0.5 bg-blue-500/10 rounded-md">
                      {groupCategory || 'COMUNIDADE'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <button className="p-2.5 bg-white/5 hover:bg-white/10 rounded-full transition-all text-white border border-white/10">
                    <Share2 size={18} />
                  </button>
                  <button 
                    onClick={handleJoinGroup}
                    disabled={isJoining || isMember === true}
                    className={cn(
                      "px-8 py-2 md:py-2.5 rounded-full font-black text-[10px] md:text-xs uppercase tracking-widest transition-all active:scale-95 border",
                      isMember === true 
                        ? "bg-white border-slate-200 text-slate-400 dark:bg-white/5 dark:border-white/10 dark:text-white/40 cursor-default" 
                        : "text-white hover:opacity-90 shadow-lg"
                    )}
                    style={isMember !== true ? { backgroundColor: groupColor || '#0079d3', borderColor: groupColor || '#0079d3' } : {}}
                  >
                    {isJoining ? <Loader2 className="animate-spin" size={14} /> : (isMember === true ? 'Aderido' : 'Participar')}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Navigation Tabs */}
          <div className="flex items-center gap-8 mt-6 border-b border-white/5 overflow-x-auto scrollbar-hide">
             <button 
               onClick={() => {
                 setActiveTab('topics');
                 setCurrentTopicId(null);
               }}
               className={cn(
                 "flex items-center gap-2 pb-3 border-b-2 font-black text-[10px] md:text-xs uppercase tracking-widest shrink-0 transition-all",
                 activeTab === 'topics' ? "" : "border-transparent text-slate-400 hover:text-white"
               )}
               style={activeTab === 'topics' ? { borderColor: groupColor, color: groupColor } : {}}
             >
               <Hash size={16} /> TEMAS DISCUSSION
             </button>
             <button 
               onClick={() => {
                 setActiveTab('content');
                 setCurrentTopicId(null);
               }}
               className={cn(
                 "flex items-center gap-2 pb-3 border-b-2 font-black text-[10px] md:text-xs uppercase tracking-widest shrink-0 transition-all",
                 activeTab === 'content' ? "" : "border-transparent text-slate-400 hover:text-white"
               )}
               style={activeTab === 'content' ? { borderColor: groupColor, color: groupColor } : {}}
             >
               <Video size={16} /> CONTEÚDO
             </button>
          </div>
        </div>
      </div>

        {/* Main Content Grid */}
        <div className="max-w-5xl mx-auto px-4 py-4 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Topics or Chat */}
          <div className="lg:col-span-8 space-y-4">
            {!currentTopicId ? (
              activeTab === 'topics' ? (
                <>
                  {/* Topic Feed / List */}
                  <div className="space-y-3">
                    {sortedTopics.length === 0 ? (
                      <div className="text-center py-12 bg-[#1a1a1b] rounded-2xl border border-white/10">
                        <Hash className="mx-auto text-slate-500 mb-2" size={32} />
                        <p className="text-slate-400 text-xs font-bold uppercase tracking-widest">Nenhum tema aberto ainda</p>
                      </div>
                    ) : (
                      sortedTopics.map((topic) => {
                        const count = topicMessageCounts[topic.id] || 0;
                        const isActive = currentTopicId === topic.id;
                        return (
                          <motion.div
                            key={topic.id}
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            onClick={() => {
                              setCurrentTopicId(topic.id);
                            }}
                            className={cn(
                              "bg-[#1a1a1b] border border-white/10 rounded-2xl p-5 hover:bg-[#272729] hover:border-[#1d9bf0]/40 transition-all cursor-pointer group relative overflow-hidden shadow-sm",
                              isActive && "border-[#1d9bf0] bg-[#272729]"
                            )}
                          >
                            <div className="flex items-start justify-between gap-4">
                              <div className="flex-1 space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2.5">
                                    <div className="w-2.5 h-2.5 rounded-full bg-[#1d9bf0] shrink-0" />
                                    <h2 className="text-base font-black text-white group-hover:text-[#1d9bf0] transition-colors">
                                      {topic.name}
                                    </h2>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <span className="flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold text-[#1d9bf0] bg-[#1d9bf0]/10 border border-[#1d9bf0]/20">
                                      <MessageSquare size={13} />
                                      {count} {count === 1 ? 'mensagem' : 'mensagens'}
                                    </span>
                                    {topic.id !== 'general' && (isAdmin || (currentUserId && topic.created_by === currentUserId)) && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setTopicToDelete(topic);
                                          setDeleteTopicConfirmInput('');
                                          setShowDeleteTopicModal(true);
                                        }}
                                        className="p-1.5 bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white border border-white/10 rounded-lg transition-all"
                                        title="Eliminar Tema"
                                      >
                                        <Trash2 size={13} />
                                      </button>
                                    )}
                                  </div>
                                </div>
                                <p className="text-xs text-[#818384] line-clamp-2 pl-5 leading-relaxed">
                                  {topic.description || 'Discussão aberta sobre este tema na comunidade.'}
                                </p>
                                <div className="flex items-center gap-2 text-[11px] text-[#818384] pl-5 pt-0.5">
                                  <span>Criado por <strong className="text-[#d7dadc] font-semibold">{topic.creator_name || (topic.id === 'general' ? 'Administração' : 'Membro')}</strong></span>
                                  <span>•</span>
                                  <span>{topic.created_at ? new Date(topic.created_at).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }) : ''}</span>
                                </div>
                              </div>
                            </div>
                          </motion.div>
                        );
                      })
                    )}
                  </div>
                </>
              ) : (
                /* Community Content / Videos View */
                <div className="bg-[#1a1a1b] border border-white/10 rounded-xl p-4 shadow-sm min-h-[400px]">
                  <div className="flex items-center justify-between mb-4 pb-3 border-b border-white/10">
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 flex items-center justify-center text-[#1d9bf0]">
                        <Video size={16} />
                      </div>
                      <div>
                        <h2 className="text-xs md:text-sm font-black uppercase tracking-wider text-white">Vídeos da Comunidade</h2>
                        <p className="text-[9px] text-slate-400 font-bold uppercase tracking-widest">Conteúdo multimídia de especialistas e membros</p>
                      </div>
                    </div>
                    <span className="text-[10px] font-black uppercase tracking-widest text-[#1d9bf0] bg-[#1d9bf0]/10 px-2.5 py-0.5 rounded-full border border-[#1d9bf0]/20">
                      {groupVideos.length} {groupVideos.length === 1 ? 'Vídeo' : 'Vídeos'}
                    </span>
                  </div>

                  {groupVideos.length === 0 ? (
                    <div className="text-center py-12 bg-white/5 rounded-xl border border-white/5">
                      <Video className="mx-auto text-slate-600 mb-2" size={32} />
                      <p className="text-slate-400 text-xs font-black uppercase tracking-widest">Nenhum vídeo publicado ainda nesta comunidade</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {groupVideos.map((video) => {
                        const videoId = getYouTubeId(video.youtube_url);
                        if (!videoId) return null;
                        const thumbnailUrl = `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;

                        return (
                          <div 
                            key={video.id}
                            onClick={() => setSelectedVideo(video)}
                            className="bg-[#1a1a1b] border border-white/10 rounded-xl overflow-hidden hover:border-[#1d9bf0]/50 transition-all cursor-pointer group flex flex-col"
                          >
                            <div className="aspect-video w-full bg-black relative overflow-hidden">
                              <img 
                                src={thumbnailUrl} 
                                alt={video.title || 'Vídeo'} 
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 opacity-80 group-hover:opacity-100"
                              />
                              <div className="absolute inset-0 bg-black/30 group-hover:bg-black/10 transition-colors flex items-center justify-center">
                                <div className="w-10 h-10 rounded-full bg-[#1d9bf0] text-black flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                                  <Play size={18} fill="currentColor" className="ml-0.5" />
                                </div>
                              </div>
                            </div>
                            <div className="p-3 flex-1 flex flex-col justify-between space-y-1.5">
                              <h3 className="font-bold text-xs text-white group-hover:text-[#1d9bf0] transition-colors line-clamp-2 uppercase tracking-wide">
                                {video.title || 'Vídeo da Comunidade'}
                              </h3>
                              {video.description && (
                                <p className="text-[11px] text-slate-400 line-clamp-2">
                                  {video.description}
                                </p>
                              )}
                              <div className="pt-2 flex items-center justify-between border-t border-white/5 text-[9px] text-slate-400 font-bold uppercase tracking-widest">
                                <span>{video.business?.business_name || video.author?.full_name || 'Especialista'}</span>
                                <span className="text-[#1d9bf0] font-black">Assistir</span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )
            ) : (
              /* Topic Chat View */
              <div 
                className={cn(
                  isFullChat && "fixed top-[48px] bottom-0 left-0 md:left-56 lg:left-64 right-0 z-40 flex justify-center px-4 bg-black/60 backdrop-blur-xs transition-all duration-300"
                )}
                onClick={isFullChat ? () => setIsFullChat(false) : undefined}
              >
                <div 
                  onClick={(e) => e.stopPropagation()}
                  className={cn(
                    "bg-[#1a1a1b] border border-white/10 overflow-hidden flex flex-col shadow-2xl relative transition-all duration-300 w-full",
                    isFullChat 
                      ? "max-w-5xl h-[calc(100vh-48px)] rounded-t-xl border-b-0" 
                      : "rounded-xl h-[70vh]"
                  )}
                >
                {/* Chat Header */}
                <header 
                  className="h-14 border-b border-white/10 flex items-center px-4 gap-3 backdrop-blur-md sticky top-0 z-10 shadow-lg"
                  style={{ backgroundColor: currentTopicColor || '#0079d3' }}
                >
                  <button 
                    onClick={() => {
                        setCurrentTopicId(null);
                        setIsFullChat(false);
                        setShowSearch(false);
                        setSearchQuery('');
                    }}
                    className="p-1.5 hover:bg-white/10 rounded-full transition-all text-slate-400 hover:text-white shrink-0"
                    title="Voltar aos temas"
                  >
                    <ArrowLeft size={20} />
                  </button>

                  {showSearch ? (
                    <div className="flex-1 flex items-center gap-2 bg-black/40 border border-white/20 rounded-xl px-3 py-1.5 transition-all">
                      <Search size={16} className="text-[#1d9bf0] shrink-0" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Pesquisar mensagens neste tema..."
                        className="bg-transparent text-xs text-white placeholder-slate-400 focus:outline-none w-full font-medium"
                        autoFocus
                      />
                      {searchQuery && (
                        <span className="text-[10px] font-bold text-slate-400 bg-white/10 px-1.5 py-0.5 rounded shrink-0">
                          {filteredMessages.length}
                        </span>
                      )}
                      {searchQuery && (
                        <button 
                          onClick={() => setSearchQuery('')}
                          className="text-slate-400 hover:text-white p-0.5 rounded-full hover:bg-white/10 transition-colors shrink-0"
                          title="Limpar pesquisa"
                        >
                          <X size={14} />
                        </button>
                      )}
                      <button 
                        onClick={() => {
                          setShowSearch(false);
                          setSearchQuery('');
                        }}
                        className="text-xs font-bold text-slate-300 hover:text-white px-2 py-1 hover:bg-white/10 rounded-lg transition-colors shrink-0"
                      >
                        Fechar
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 text-white">
                          <Hash size={16} />
                          <h3 className="font-black truncate text-[10px] md:text-xs uppercase tracking-widest">
                            {allTopics.find(t => t.id === currentTopicId)?.name}
                          </h3>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button 
                          onClick={() => setIsFullChat(!isFullChat)}
                          className="p-2 hover:bg-white/10 rounded-xl text-white transition-all active:scale-95"
                          title={isFullChat ? "Restaurar" : "Expandir"}
                        >
                          {isFullChat ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
                        </button>
                        <button 
                          onClick={() => setShowSearch(true)} 
                          className="p-2 hover:bg-white/10 rounded-full text-white transition-all active:scale-95 hover:bg-blue-500/20"
                          title="Pesquisar mensagens"
                        >
                          <Search size={20} />
                        </button>
                        <div className="relative">
                          <button 
                            onClick={(e) => {
                              e.stopPropagation();
                              setShowChatHeaderMenu(!showChatHeaderMenu);
                            }}
                            className="p-2 hover:bg-white/10 rounded-full text-white transition-all active:scale-95"
                            title="Mais opções"
                          >
                            <MoreVertical size={20} />
                          </button>
                          <AnimatePresence>
                            {showChatHeaderMenu && (
                              <>
                                <div 
                                  className="fixed inset-0 z-40" 
                                  onClick={() => setShowChatHeaderMenu(false)} 
                                />
                                <motion.div 
                                  initial={{ opacity: 0, scale: 0.95, y: -5 }}
                                  animate={{ opacity: 1, scale: 1, y: 0 }}
                                  exit={{ opacity: 0, scale: 0.95, y: -5 }}
                                  className="absolute right-0 top-11 z-50 w-72 md:w-80 bg-[#1a1a1b] border border-white/10 rounded-xl shadow-2xl py-2 text-white overflow-hidden backdrop-blur-md"
                                >
                                  <div className="px-3.5 py-2.5 border-b border-white/10 bg-white/[0.03]">
                                    <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-[#1d9bf0] mb-2 truncate">
                                      <Info size={13} className="shrink-0" />
                                      <span>Informações do Tema #{activeTopic.name}</span>
                                    </div>

                                    <div className="space-y-1.5 text-xs">
                                      <div className="flex items-center justify-between gap-2 text-slate-300">
                                        <span className="text-[11px] text-slate-400 flex items-center gap-1 shrink-0">
                                          <UserIcon size={12} className="text-slate-400" />
                                          Criado por:
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            if (activeTopic.created_by) {
                                              setShowChatHeaderMenu(false);
                                              navigate(`/profile/${activeTopic.created_by}`);
                                            }
                                          }}
                                          className={cn(
                                            "font-bold text-white truncate max-w-[160px] text-right transition-colors",
                                            activeTopic.created_by ? "hover:text-[#1d9bf0] hover:underline cursor-pointer" : "cursor-default"
                                          )}
                                          title={activeTopicCreatorName || 'Membro da Comunidade'}
                                        >
                                          {activeTopicCreatorName || 'Membro da Comunidade'}
                                        </button>
                                      </div>

                                      <div className="flex items-center justify-between gap-2 text-slate-300">
                                        <span className="text-[11px] text-slate-400 flex items-center gap-1 shrink-0">
                                          <Calendar size={12} className="text-slate-400" />
                                          Criado em:
                                        </span>
                                        <span className="font-semibold text-slate-200 text-[11px]">
                                          {activeTopic.created_at ? new Date(activeTopic.created_at).toLocaleDateString('pt-BR', {
                                            day: '2-digit',
                                            month: '2-digit',
                                            year: 'numeric'
                                          }) + ' às ' + new Date(activeTopic.created_at).toLocaleTimeString('pt-BR', {
                                            hour: '2-digit',
                                            minute: '2-digit'
                                          }) : '01/01/2024'}
                                        </span>
                                      </div>
                                    </div>
                                  </div>

                                  <button
                                    onClick={() => {
                                      setShowChatHeaderMenu(false);
                                      setShowRulesModal(true);
                                    }}
                                    className="w-full px-4 py-2.5 text-left text-xs font-bold hover:bg-white/10 flex items-center gap-2.5 transition-colors"
                                  >
                                    <Shield size={16} className="text-[#1d9bf0]" />
                                    Ver Regras do Grupo
                                  </button>

                                  <button
                                    onClick={() => {
                                      setShowChatHeaderMenu(false);
                                      setShowSearch(true);
                                    }}
                                    className="w-full px-4 py-2.5 text-left text-xs font-bold hover:bg-white/10 flex items-center gap-2.5 transition-colors"
                                  >
                                    <Search size={16} className="text-[#1d9bf0]" />
                                    Pesquisar Mensagens
                                  </button>

                                  <button
                                    onClick={() => {
                                      setShowChatHeaderMenu(false);
                                      setIsMuted(!isMuted);
                                      addToast(isMuted ? 'Notificações ativadas' : 'Notificações silenciadas', 'info');
                                    }}
                                    className="w-full px-4 py-2.5 text-left text-xs font-bold hover:bg-white/10 flex items-center gap-2.5 transition-colors"
                                  >
                                    {isMuted ? <Bell size={16} className="text-[#1d9bf0]" /> : <BellOff size={16} className="text-[#1d9bf0]" />}
                                    {isMuted ? 'Ativar Notificações' : 'Silenciar Notificações'}
                                  </button>

                                  {/* Topic Deletion ONLY for Topic Creator / Admin */}
                                  {activeTopic.id !== 'general' && (isAdmin || (currentUserId && activeTopic.created_by === currentUserId)) && (
                                    <>
                                      <div className="my-1 border-t border-white/5" />
                                      <button
                                        onClick={() => {
                                          setShowChatHeaderMenu(false);
                                          setTopicToDelete(activeTopic);
                                          setDeleteTopicConfirmInput('');
                                          setShowDeleteTopicModal(true);
                                        }}
                                        className="w-full px-4 py-2.5 text-left text-xs font-bold hover:bg-red-500/10 flex items-center gap-2.5 text-red-500 hover:text-red-400 transition-colors"
                                      >
                                        <Trash2 size={16} />
                                        Eliminar Tema
                                      </button>
                                    </>
                                  )}

                                  {/* Member Management ONLY for Topic Creator / Group Creator / Admin */}
                                  {((activeTopic.id === 'general' && (isCreator || isAdmin)) || (activeTopic.id !== 'general' && (isAdmin || (currentUserId && activeTopic.created_by === currentUserId)))) && (
                                    <>
                                      <div className="my-1 border-t border-white/5" />
                                      <button
                                        onClick={() => {
                                          setShowChatHeaderMenu(false);
                                          fetchMembersList();
                                          setShowMembersModal(true);
                                        }}
                                        className="w-full px-4 py-2.5 text-left text-xs font-bold hover:bg-white/10 flex items-center gap-2.5 text-amber-400 hover:text-amber-300 transition-colors"
                                      >
                                        <Users size={16} />
                                        Gerenciar Membros
                                      </button>
                                    </>
                                  )}

                                  {isMember && !isCreator && (
                                    <>
                                      <div className="my-1 border-t border-white/5" />
                                      <button
                                        onClick={() => {
                                          setShowChatHeaderMenu(false);
                                          handleLeaveGroup();
                                        }}
                                        className="w-full px-4 py-2.5 text-left text-xs font-bold hover:bg-red-500/10 flex items-center gap-2.5 text-red-400 transition-colors"
                                      >
                                        <UserMinus size={16} />
                                        Sair do Grupo
                                      </button>
                                    </>
                                  )}
                                </motion.div>
                              </>
                            )}
                          </AnimatePresence>
                        </div>
                      </div>
                    </>
                  )}
                </header>

                {/* Messages Area (Moved from below) */}
                <div 
                  className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar relative bg-[#0a0a0a]"
                  style={{ 
                    backgroundImage: currentTopicColor ? `linear-gradient(rgba(0,0,0,0.85), rgba(0,0,0,0.85)), linear-gradient(${currentTopicColor}, ${currentTopicColor})` : 'none',
                    backgroundBlendMode: 'overlay'
                  }}
                  ref={scrollRef}
                >
                  {/* Messages get rendered here */}
                  {filteredMessages.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-full text-center p-8 space-y-4 opacity-50">
                      <div className="w-16 h-16 rounded-full bg-white/5 flex items-center justify-center">
                        <MessageSquare size={32} />
                      </div>
                      <p className="text-sm">
                        {searchQuery 
                          ? `Nenhuma mensagem encontrada para "${searchQuery}".`
                          : "Ainda não há mensagens neste tema. Seja o primeiro a falar!"}
                      </p>
                    </div>
                  ) : (
                    filteredMessages.map((msg) => {
                      const isOwner = msg.isMe || (Boolean(currentUserId) && msg.senderId === currentUserId);
                      const canDelete = isOwner || isCreator || isAdmin;
                      const isMenuOpen = activeMessageMenuId === msg.id;

                      return (
                        <div 
                          key={msg.id} 
                          className={cn(
                            "flex flex-col max-w-[90%] transition-all group/msg relative",
                            msg.isMe ? "ml-auto items-end" : "mr-auto items-start"
                          )}
                        >
                          {!msg.isMe && (
                            <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1 ml-1 flex items-center gap-1">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (msg.senderId && !msg.isAnonymous) {
                                    navigate(`/profile/${msg.senderId}`);
                                  }
                                }}
                                className={cn(
                                  "transition-colors text-left font-bold",
                                  !msg.isAnonymous && msg.senderId
                                    ? "hover:text-[#1d9bf0] hover:underline cursor-pointer"
                                    : "cursor-default"
                                )}
                                title={!msg.isAnonymous && msg.senderId ? `Ver perfil de ${msg.senderName}` : undefined}
                              >
                                u/{msg.senderName}
                              </button>
                              <span>• {msg.timestamp}</span>
                            </span>
                          )}

                          {/* Message Bubble + Action Trigger Container */}
                          <div className="relative flex items-center gap-1 group/bubble max-w-full">
                            {/* Option button on left for my messages */}
                            {msg.isMe && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveMessageMenuId(isMenuOpen ? null : msg.id);
                                }}
                                className="opacity-0 group-hover/msg:opacity-100 focus:opacity-100 p-1.5 rounded-full hover:bg-white/10 text-slate-400 hover:text-white transition-opacity shrink-0"
                                title="Opções da mensagem"
                              >
                                <MoreVertical size={14} />
                              </button>
                            )}

                            {/* Message Bubble */}
                            <div 
                              onClick={() => setActiveMessageMenuId(isMenuOpen ? null : msg.id)}
                              className={cn(
                                "p-3 rounded-2xl text-[13px] relative shadow-sm break-words border cursor-pointer transition-all max-w-full",
                                msg.isMe 
                                  ? "bg-[#1d9bf0] text-black border-[#1d9bf0]/20 rounded-tr-none font-medium hover:brightness-105" 
                                  : "bg-[#1a1a1b] text-[#e9edef] border-white/5 rounded-tl-none hover:border-white/20"
                              )}
                            >
                              {/* Quoted Replying Preview inside bubble */}
                              {msg.replyTo && (() => {
                                const parentMsg = messages.find(m => m.id === msg.replyTo);
                                return (
                                  <div className={cn(
                                    "mb-2 p-1.5 px-2.5 rounded-lg border-l-2 text-[11px]",
                                    msg.isMe ? "bg-black/15 border-black/50 text-black/90 font-medium" : "bg-black/40 border-[#1d9bf0] text-slate-300"
                                  )}>
                                    <p className="font-bold truncate">
                                      {parentMsg ? parentMsg.senderName : 'Mensagem'}
                                    </p>
                                    <p className="truncate opacity-80">
                                      {parentMsg ? (parentMsg.text || (parentMsg.type === 'audio' ? '🎤 Áudio' : '📷 Imagem')) : 'Conteúdo indisponível'}
                                    </p>
                                  </div>
                                );
                              })()}

                              {/* Body Content */}
                              {msg.type === 'audio' && msg.mediaUrl ? (
                                <div className="flex flex-col gap-1 min-w-[200px]">
                                  <audio src={msg.mediaUrl} controls className="w-full max-w-[260px] h-10 rounded-lg" />
                                  {msg.text && <p className="mt-1">{msg.text}</p>}
                                </div>
                              ) : msg.mediaUrl ? (
                                <div className="space-y-2">
                                  <img 
                                    src={msg.mediaUrl} 
                                    alt="Midia" 
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setModalImage(msg.mediaUrl || null);
                                    }}
                                    className="max-w-xs rounded-lg object-cover max-h-60 cursor-pointer hover:opacity-90 transition-opacity" 
                                  />
                                  {msg.text && <p>{msg.text}</p>}
                                </div>
                              ) : (
                                msg.text
                              )}

                              {/* Reactions rendered below message text */}
                              {msg.reactions && msg.reactions.length > 0 && (
                                <div className="flex flex-wrap gap-1 mt-2 pt-1 border-t border-black/10">
                                  {msg.reactions.map((r, idx) => (
                                    <button
                                      key={idx}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleReaction(msg.id, r.emoji);
                                      }}
                                      className={cn(
                                        "inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded-full border transition-all",
                                        r.users.includes('me') 
                                          ? "bg-white/20 border-white/40 font-bold" 
                                          : "bg-black/20 border-white/10 opacity-80 hover:opacity-100"
                                      )}
                                    >
                                      <span>{r.emoji}</span>
                                      <span>{r.count}</span>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>

                            {/* Option button on right for other people's messages */}
                            {!msg.isMe && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveMessageMenuId(isMenuOpen ? null : msg.id);
                                }}
                                className="opacity-0 group-hover/msg:opacity-100 focus:opacity-100 p-1.5 rounded-full hover:bg-white/10 text-slate-400 hover:text-white transition-opacity shrink-0"
                                title="Opções da mensagem"
                              >
                                <MoreVertical size={14} />
                              </button>
                            )}

                            {/* Floating Options Menu */}
                            {isMenuOpen && (
                              <div 
                                onClick={(e) => e.stopPropagation()}
                                className={cn(
                                  "absolute z-50 bottom-full mb-1 bg-[#1a1a1b] border border-white/15 rounded-xl shadow-2xl p-2 w-52 flex flex-col gap-1 text-xs text-white animate-in fade-in zoom-in-95 duration-150",
                                  msg.isMe ? "right-0" : "left-0"
                                )}
                              >
                                {/* Quick Emoji Reactions */}
                                <div className="flex items-center justify-between gap-1 p-1 bg-black/40 rounded-lg mb-1">
                                  {['👍', '❤️', '😂', '🔥', '😮', '🙏'].map((emoji) => (
                                    <button
                                      key={emoji}
                                      onClick={() => {
                                        handleReaction(msg.id, emoji);
                                        setActiveMessageMenuId(null);
                                      }}
                                      className="p-1 hover:bg-white/20 rounded text-base transition-transform active:scale-125"
                                    >
                                      {emoji}
                                    </button>
                                  ))}
                                </div>

                                {/* Responder / Reply */}
                                <button
                                  onClick={() => {
                                    setReplyingTo(msg);
                                    setActiveMessageMenuId(null);
                                  }}
                                  className="w-full px-2.5 py-2 hover:bg-white/10 rounded-lg flex items-center gap-2 font-medium transition-colors text-left"
                                >
                                  <Reply size={15} className="text-[#1d9bf0]" />
                                  <span>Responder</span>
                                </button>

                                {/* Copiar texto */}
                                {msg.text && (
                                  <button
                                    onClick={() => {
                                      navigator.clipboard.writeText(msg.text);
                                      addToast('Texto copiado!', 'info');
                                      setActiveMessageMenuId(null);
                                    }}
                                    className="w-full px-2.5 py-2 hover:bg-white/10 rounded-lg flex items-center gap-2 font-medium transition-colors text-left"
                                  >
                                    <Copy size={15} className="text-slate-300" />
                                    <span>Copiar texto</span>
                                  </button>
                                )}

                                {/* Denunciar (para mensagens de outros) */}
                                {!isOwner && (
                                  <button
                                    onClick={() => {
                                      handleReportMessage(msg);
                                      setActiveMessageMenuId(null);
                                    }}
                                    className="w-full px-2.5 py-2 hover:bg-white/10 rounded-lg flex items-center gap-2 font-medium text-amber-400 hover:text-amber-300 transition-colors text-left"
                                  >
                                    <AlertTriangle size={15} />
                                    <span>Denunciar</span>
                                  </button>
                                )}

                                {/* Excluir mensagem (para dono ou admin/criador do grupo) */}
                                {canDelete && (
                                  <button
                                    onClick={() => {
                                      handleDeleteMessage(msg.id);
                                      setActiveMessageMenuId(null);
                                    }}
                                    className="w-full px-2.5 py-2 hover:bg-white/10 rounded-lg flex items-center gap-2 font-medium text-red-400 hover:text-red-300 transition-colors text-left border-t border-white/5 pt-2"
                                  >
                                    <Trash2 size={15} />
                                    <span>Excluir mensagem</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Input Area (Integrated) */}
                <div 
                  className="p-3 border-t border-white/10 shadow-[0_-4px_10px_rgba(0,0,0,0.3)]"
                  style={{ backgroundColor: currentTopicColor || '#0079d3' }}
                >
                  {/* Replying-To preview banner */}
                  {replyingTo && (
                    <div className="mb-2 p-2 bg-black/40 rounded-xl border border-white/10 flex items-center justify-between text-xs text-white">
                      <div className="flex items-center gap-2 min-w-0 pr-2">
                        <Reply size={14} className="text-[#1d9bf0] shrink-0" />
                        <div className="min-w-0">
                          <span className="font-bold text-[#1d9bf0]">Respondendo a u/{replyingTo.senderName}:</span>
                          <p className="text-slate-300 truncate text-[11px]">{replyingTo.text || (replyingTo.type === 'audio' ? '🎤 Áudio' : '📷 Imagem')}</p>
                        </div>
                      </div>
                      <button 
                        onClick={() => setReplyingTo(null)}
                        className="p-1 hover:bg-white/10 rounded-full text-slate-400 hover:text-white transition-colors"
                        title="Cancelar resposta"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  )}

                  {/* Selected image preview */}
                  {selectedImage && (
                    <div className="mb-2 relative inline-block">
                      <img 
                        src={URL.createObjectURL(selectedImage)} 
                        alt="Preview" 
                        className="w-16 h-16 object-cover rounded-lg border border-white/20"
                      />
                      <button 
                        onClick={() => setSelectedImage(null)}
                        className="absolute -top-1.5 -right-1.5 bg-red-500 text-white rounded-full p-0.5 hover:bg-red-600 transition-colors"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  )}

                  {/* Audio Ready Preview State */}
                  {audioUrl ? (
                    <div className="flex items-center gap-3 bg-black/40 rounded-xl p-2.5 border border-white/10">
                      <button 
                        onClick={deleteRecording}
                        className="p-2 text-red-400 hover:bg-white/10 rounded-full transition-colors"
                        title="Excluir gravação"
                      >
                        <Trash2 size={18} />
                      </button>
                      
                      <div className="flex-1 flex items-center gap-2">
                        <audio src={audioUrl} controls className="w-full h-8 max-w-[260px]" />
                      </div>

                      <button
                        onClick={handleSendAudio}
                        disabled={isUploading}
                        className="p-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-black font-bold rounded-full transition-all active:scale-90 flex items-center justify-center shrink-0"
                        title="Enviar áudio"
                      >
                        {isUploading ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
                      </button>
                    </div>
                  ) : isRecording ? (
                    /* Active Audio Recording State */
                    <div className="flex items-center justify-between gap-3 bg-black/40 rounded-xl p-2.5 border border-white/10">
                      <div className="flex items-center gap-2 pl-2">
                        <div className="w-3 h-3 rounded-full bg-red-500 animate-pulse" />
                        <span className="text-xs font-mono font-bold text-white">
                          {formatTime(recordingTime)}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {isPaused ? (
                          <button 
                            onClick={resumeRecording} 
                            className="p-2 bg-white/10 hover:bg-white/20 text-white rounded-full transition-colors"
                            title="Continuar"
                          >
                            <Play size={18} />
                          </button>
                        ) : (
                          <button 
                            onClick={pauseRecording} 
                            className="p-2 bg-white/10 hover:bg-white/20 text-white rounded-full transition-colors"
                            title="Pausar"
                          >
                            <Pause size={18} />
                          </button>
                        )}

                        <button 
                          onClick={stopRecording}
                          className="p-2 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded-full transition-colors"
                          title="Finalizar e ouvir"
                        >
                          <Square size={18} />
                        </button>

                        <button 
                          onClick={() => {
                            stopRecording();
                            deleteRecording();
                          }}
                          className="p-2 text-slate-400 hover:bg-white/10 rounded-full transition-colors"
                          title="Cancelar"
                        >
                          <Trash2 size={18} />
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* Standard Input Bar with Mic button */
                    <div className="relative flex items-center gap-2 bg-black/20 rounded-xl px-3 py-2 border border-white/10 focus-within:border-blue-500/50 transition-all">
                      <input 
                        type="file" 
                        ref={fileInputRef} 
                        onChange={(e) => {
                          if (e.target.files?.[0]) setSelectedImage(e.target.files[0]);
                        }} 
                        className="hidden" 
                        accept="image/*" 
                      />
                      <button 
                        onClick={() => fileInputRef.current?.click()}
                        className="p-1.5 hover:bg-white/10 rounded-full text-slate-400 transition-colors"
                        title="Anexar imagem"
                      >
                        <Paperclip size={18} />
                      </button>

                      <input 
                        type="text" 
                        placeholder="Comentar..."
                        className="flex-1 bg-transparent border-none outline-none text-sm placeholder:text-slate-500 text-white"
                        value={inputText}
                        onChange={(e) => setInputText(e.target.value)}
                        onKeyPress={(e) => e.key === 'Enter' && handleSendMessage()}
                      />

                      <button 
                        onClick={() => setIsAnonymous(!isAnonymous)}
                        className={cn("p-1.5 rounded-full transition-all", isAnonymous ? "bg-white text-black" : "text-slate-400 hover:bg-white/10")}
                        title="Comentar anonimamente"
                      >
                        <Ghost size={18} />
                      </button>

                      {/* Microphone Button to record voice message */}
                      <button 
                        onClick={startRecording}
                        className="p-1.5 text-slate-400 hover:text-white hover:bg-white/10 rounded-full transition-colors"
                        title="Gravar mensagem de áudio"
                      >
                        <Mic size={18} />
                      </button>

                      <button 
                        onClick={handleSendMessage}
                        disabled={!inputText.trim() && !selectedImage}
                        className="p-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:bg-slate-600 text-black rounded-full transition-all active:scale-90"
                        title="Enviar mensagem"
                      >
                        {isUploading ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
          </div>

          {/* Right Column: Community Sidebar */}
          <aside className="lg:col-span-4 space-y-4 sticky top-4">
            {/* About Community Card */}
            <div className="bg-[#1a1a1b] border border-white/10 rounded-lg overflow-hidden shadow-sm">
              <div className="h-8" style={{ backgroundColor: groupColor || '#0079d3' }} />
              <div className="p-3">
                <div className="flex items-center gap-3 mb-3">
                  <div 
                    className="w-10 h-10 rounded-full flex items-center justify-center text-white font-black text-xl border-2 border-[#1a1a1b]"
                    style={{ backgroundColor: groupColor || '#0079d3' }}
                  >
                    <Users size={20} />
                  </div>
                  <span className="font-bold text-xs uppercase tracking-widest">Sobre a Comunidade</span>
                </div>
                
                <p className="text-xs text-slate-400 mb-4 leading-relaxed">
                  Espaço dedicado para emigrantes compartilharem experiências, dúvidas e conquistas. Juntos somos mais fortes!
                </p>

                <div className="grid grid-cols-2 gap-4 mb-4 border-t border-white/5 pt-4">
                  <div>
                    <p className="text-sm font-black">5.2k</p>
                    <p className="text-[10px] text-slate-500 uppercase tracking-widest">Membros</p>
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5">
                      <div className="w-1.5 h-1.5 bg-[#1d9bf0] rounded-full" />
                      <p className="text-sm font-black">142</p>
                    </div>
                    <p className="text-[10px] text-slate-500 uppercase tracking-widest">Online</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 mb-4 text-[10px] text-slate-500 uppercase tracking-widest font-black border-t border-white/5 pt-4">
                  <Cake size={14} />
                  <span>Criada em 15 Jan 2024</span>
                </div>

                <div className="space-y-2">
                  <button 
                    onClick={() => setShowTopicSelector(true)}
                    className="w-full py-2 text-white rounded-full font-black text-[10px] uppercase tracking-widest transition-all shadow-lg active:scale-95 flex items-center justify-center gap-2 hover:opacity-90"
                    style={{ backgroundColor: groupColor || '#0079d3' }}
                  >
                    Iniciar Discussão
                  </button>
                  <button 
                    onClick={() => setShowRulesModal(true)}
                    className="w-full py-2 border rounded-full font-black text-[10px] uppercase tracking-widest transition-all hover:bg-white/5 active:scale-95"
                    style={{ borderColor: groupColor || '#0079d3', color: groupColor || '#0079d3' }}
                  >Ver Regras</button>
                </div>
              </div>
            </div>
          </aside>
        </div>

        {/* Join Overlay (Moved bottom center for a cleaner look when not member) */}
        {isMember === false && (
          <div 
            className="fixed bottom-0 left-0 right-0 z-50 py-3 px-6 shadow-2xl flex items-center justify-between animate-in slide-in-from-bottom duration-500"
            style={{ backgroundColor: groupColor || '#0079d3' }}
          >
            <div className="flex items-center gap-4">
              <div className="hidden md:flex w-10 h-10 bg-white/20 rounded-full items-center justify-center text-white">
                <Users size={20} />
              </div>
              <div className="text-white">
                <p className="font-black text-xs uppercase tracking-widest">Faça parte da nossa comunidade</p>
                <p className="text-[10px] opacity-80 font-bold">Cadastre-se para comentar e iniciar novos temas.</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <button 
                onClick={() => navigate('/community')}
                className="px-6 py-2 border border-white/30 text-white rounded-full font-black text-[10px] uppercase tracking-widest hover:bg-white/10 transition-all"
              >
                Voltar
              </button>
              <button 
                onClick={handleJoinGroup}
                className="px-8 py-2 bg-milk text-slate-900 rounded-full font-black text-[10px] uppercase tracking-widest hover:bg-milk/90 transition-all shadow-xl active:scale-95 border border-white/5"
              >
                Join Community
              </button>
            </div>
          </div>
        )}

      {/* Dynamic Topic Selector Modal (Overlay) */}
      <AnimatePresence>
        {showTopicSelector && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="w-full max-w-md bg-black/80 backdrop-blur-2xl border border-white/10 rounded-3xl p-6 flex flex-col max-h-[85vh]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-6">
                <h4 className="text-xl font-bold flex items-center gap-2" style={{ color: currentTopicColor === '#000000' ? '#35cd96' : currentTopicColor }}>
                  <Hash size={24} /> Temas do Grupo
                </h4>
                <button onClick={() => setShowTopicSelector(false)} className="text-[#8696a0] hover:text-white p-2 bg-white/5 rounded-full transition-colors">
                  <X size={24} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto space-y-3 mb-6 pr-1 custom-scrollbar scroll-smooth">
                <button 
                  onClick={() => {
                    setCurrentTopicId('general');
                    setShowTopicSelector(false);
                  }}
                  className={cn(
                    "w-full text-left p-2 rounded-2xl transition-all flex items-center justify-between border-[3px]",
                    currentTopicId === 'general' ? "text-white scale-[1.02] border-transparent" : "bg-white/5 text-[#e9edef] hover:bg-white/10 border-transparent"
                  )}
                  style={{ backgroundColor: currentTopicId === 'general' ? groupColor : undefined }}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-7 h-7 rounded-lg bg-white/10 flex items-center justify-center">
                      <Hash size={16} />
                    </div>
                    <span className="font-bold text-sm">Geral</span>
                  </div>
                  {currentTopicId === 'general' && <Check size={16} />}
                </button>

                {topics.map((topic) => (
                  <div key={topic.id} className="relative group/topic">
                    <button 
                      onClick={() => {
                        setCurrentTopicId(topic.id);
                        setShowTopicSelector(false);
                      }}
                      className={cn(
                        "w-full text-left p-2 rounded-2xl transition-all flex items-center justify-between pr-12 border-[3px]",
                        currentTopicId === topic.id ? "text-white scale-[1.02]" : "bg-white/5 text-[#e9edef] hover:bg-white/10"
                      )}
                      style={{ 
                        backgroundColor: currentTopicId === topic.id ? groupColor : undefined,
                        borderColor: currentTopicId === topic.id ? 'transparent' : groupColor
                      }}
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-7 h-7 rounded-lg bg-white/10 flex items-center justify-center">
                          <Hash size={16} style={{ color: currentTopicId === topic.id ? 'white' : groupColor }} />
                        </div>
                        <span className="truncate font-bold text-sm" style={{ color: currentTopicId === topic.id ? 'white' : undefined }}>{topic.name}</span>
                      </div>
                      {currentTopicId === topic.id && <Check size={16} />}
                    </button>
                    {(topic.created_by === currentUserId || isAdmin) && (
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          setTopicToDelete(topic);
                          setDeleteTopicConfirmInput('');
                          setShowDeleteTopicModal(true);
                        }}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-2 text-[#8696a0] hover:text-red-400 opacity-0 group-hover/topic:opacity-100 transition-opacity bg-black/40 rounded-full"
                        title="Eliminar Tema"
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="pt-6 border-t border-white/10">
                <p className="text-xs text-[#8696a0] mb-3 uppercase font-black tracking-[0.2em]">Criar Novo Tema</p>
                
                <div className="flex flex-wrap gap-2 mb-4 max-h-24 overflow-y-auto p-1 custom-scrollbar">
                  {TOPIC_COLORS.map(color => (
                    <button
                      key={color}
                      onClick={() => setSelectedColor(color)}
                      className={cn(
                        "w-7 h-7 rounded-full border-2 transition-transform active:scale-90",
                        selectedColor === color ? "border-white scale-110" : "border-transparent"
                      )}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>

                <div className="flex gap-3">
                  <input 
                    type="text" 
                    placeholder="Nome do tema..."
                    className="flex-1 bg-[#182229] border-2 border-white/5 outline-none rounded-xl px-4 py-3 text-sm focus:border-white/20 transition-colors"
                    value={newTopicName}
                    onChange={(e) => setNewTopicName(e.target.value)}
                    onKeyPress={(e) => e.key === 'Enter' && handleCreateTopic()}
                  />
                  <button 
                    onClick={handleCreateTopic}
                    disabled={!newTopicName.trim() || isCreatingTopic}
                    className="text-white p-3 rounded-xl disabled:opacity-50 disabled:cursor-not-allowed transition-all active:scale-95"
                    style={{ backgroundColor: selectedColor }}
                  >
                    {isCreatingTopic ? (
                      <div className="w-6 h-6 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <Plus size={24} />
                    )}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showShareMenuTopic && createPortal(
          <ShareMenu 
            url={showShareMenuTopic.url}
            title={showShareMenuTopic.title}
            onClose={() => setShowShareMenuTopic(null)}
          />,
          document.body
        )}
      </AnimatePresence>

      {/* Video Detail Modal */}
      <AnimatePresence>
        {selectedVideo && (
          <div 
            className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md"
            onClick={() => setSelectedVideo(null)}
          >
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-4xl bg-[#1a1a1b] rounded-2xl overflow-hidden shadow-2xl relative"
              onClick={(e) => e.stopPropagation()}
            >
              <button 
                onClick={() => setSelectedVideo(null)}
                className="absolute top-4 right-4 z-50 p-2 bg-black/40 hover:bg-black/60 rounded-full text-white transition-all shadow-lg"
              >
                <X size={24} />
              </button>

              <div className="aspect-video w-full bg-black">
                <iframe
                  src={`${getYouTubeEmbedUrl(selectedVideo.youtube_url)}?autoplay=1&rel=0`}
                  className="w-full h-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>

              <div className="p-6">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-xl overflow-hidden bg-white/5 flex-shrink-0 border border-white/10 shadow-inner">
                      {selectedVideo.business?.logo_url || selectedVideo.author?.avatar_url ? (
                        <img 
                          src={selectedVideo.business?.logo_url || selectedVideo.author?.avatar_url} 
                          alt="" 
                          className="w-full h-full object-cover" 
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-blue-600 text-black font-black text-xl uppercase">
                          {(selectedVideo.business?.business_name || selectedVideo.author?.full_name || '?').charAt(0)}
                        </div>
                      )}
                    </div>
                    <div>
                      {selectedVideo.business ? (
                        <Link 
                          to={`/specialists/${selectedVideo.business.id}`}
                          className="text-sm font-black text-white hover:text-blue-500 transition-all uppercase tracking-widest flex items-center gap-1.5"
                        >
                          {selectedVideo.business.business_name}
                          <CheckCircle size={12} className="text-blue-500 fill-blue-500" />
                        </Link>
                      ) : (
                        <Link 
                          to={`/profile/${selectedVideo.author_id}`}
                          className="text-sm font-black text-white hover:text-blue-500 transition-all uppercase tracking-widest"
                        >
                          {selectedVideo.author?.full_name || 'Usuário'}
                        </Link>
                      )}
                      <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mt-0.5">
                        {selectedVideo.author?.country || 'Comunidade'} especialistas
                      </p>
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                   <h3 className="text-xl font-black text-white tracking-tight uppercase">{selectedVideo.title}</h3>
                   <div className="max-h-[150px] overflow-y-auto custom-scrollbar">
                     <p className="text-sm text-slate-400 leading-relaxed">
                       {selectedVideo.content || 'Este post não possui descrição adicional.'}
                     </p>
                   </div>
                </div>

              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Rules Modal */}
      <AnimatePresence>
        {showRulesModal && (
          <div 
            className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
            onClick={() => setShowRulesModal(false)}
          >
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="w-full max-w-lg bg-[#1a1a1b] border border-white/10 rounded-2xl p-6 flex flex-col max-h-[85vh] shadow-2xl relative"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-4 border-b border-white/10 mb-6">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 flex items-center justify-center text-[#1d9bf0]">
                    <Shield size={22} />
                  </div>
                  <div>
                    <h3 className="text-lg font-black uppercase tracking-wider text-white">Regras da Comunidade</h3>
                    <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">Normas para uma boa convivência</p>
                  </div>
                </div>
                <button 
                  onClick={() => setShowRulesModal(false)}
                  className="p-2 text-slate-400 hover:text-white hover:bg-white/10 rounded-full transition-colors"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto space-y-4 pr-1 custom-scrollbar">
                <div className="p-4 bg-white/5 rounded-xl border border-white/5 space-y-1">
                  <div className="flex items-center gap-2 text-[#1d9bf0] font-bold text-xs uppercase tracking-widest">
                    <span className="w-5 h-5 rounded-full bg-[#1d9bf0] text-black flex items-center justify-center text-[10px] font-black">1</span>
                    <span>Respeito Mútuo</span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed pl-7">
                    Seja respeitoso com todos os membros. Não toleramos discurso de ódio, assédio ou comportamento abusivo.
                  </p>
                </div>

                <div className="p-4 bg-white/5 rounded-xl border border-white/5 space-y-1">
                  <div className="flex items-center gap-2 text-[#1d9bf0] font-bold text-xs uppercase tracking-widest">
                    <span className="w-5 h-5 rounded-full bg-[#1d9bf0] text-black flex items-center justify-center text-[10px] font-black">2</span>
                    <span>Sem Spam ou Autopromoção</span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed pl-7">
                    Não publique links de spam, autopromoção excessiva ou conteúdo irrelevante para o propósito do grupo.
                  </p>
                </div>

                <div className="p-4 bg-white/5 rounded-xl border border-white/5 space-y-1">
                  <div className="flex items-center gap-2 text-[#1d9bf0] font-bold text-xs uppercase tracking-widest">
                    <span className="w-5 h-5 rounded-full bg-[#1d9bf0] text-black flex items-center justify-center text-[10px] font-black">3</span>
                    <span>Ajuda e Partilha</span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed pl-7">
                    O objetivo principal é a entreajuda. Compartilhe informações úteis e ajude os novos membros sempre que possível.
                  </p>
                </div>

                <div className="p-4 bg-white/5 rounded-xl border border-white/5 space-y-1">
                  <div className="flex items-center gap-2 text-[#1d9bf0] font-bold text-xs uppercase tracking-widest">
                    <span className="w-5 h-5 rounded-full bg-[#1d9bf0] text-black flex items-center justify-center text-[10px] font-black">4</span>
                    <span>Temas Relevantes</span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed pl-7">
                    Ao criar um novo tema, certifique-se de que ele é relevante para a categoria da comunidade e adicione uma descrição clara.
                  </p>
                </div>
              </div>

              <div className="pt-4 border-t border-white/10 mt-6 flex justify-end">
                <button 
                  onClick={() => setShowRulesModal(false)}
                  className="px-6 py-2.5 bg-[#1d9bf0] hover:bg-[#1a8cd8] text-black font-black text-xs uppercase tracking-widest rounded-xl transition-all active:scale-95 shadow-md"
                >
                  Entendido
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Message Image Modal Lightbox */}
      <AnimatePresence>
        {modalImage && (
          <div 
            className="fixed inset-0 z-[300] bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => setModalImage(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="relative max-w-5xl max-h-[90vh] flex flex-col items-center justify-center"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => setModalImage(null)}
                className="absolute -top-12 right-0 p-2 bg-white/10 hover:bg-white/20 text-white rounded-full transition-all cursor-pointer"
                title="Fechar"
              >
                <X size={20} />
              </button>
              <img
                src={modalImage}
                alt="Imagem em tamanho inteiro"
                className="max-w-full max-h-[85vh] object-contain rounded-xl shadow-2xl border border-white/10"
              />
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Chat Modal */}
      <AnimatePresence>
        {showDeleteChatModal && (
          <div 
            className="fixed inset-0 z-[300] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => setShowDeleteChatModal(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[#1a1a1b] border border-red-500/30 w-full max-w-md rounded-2xl p-6 shadow-2xl relative text-white"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => setShowDeleteChatModal(false)}
                className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10"
              >
                <X size={20} />
              </button>

              <div className="flex items-center gap-3 mb-4">
                <div className="w-12 h-12 rounded-xl bg-red-500/10 border border-red-500/20 flex items-center justify-center text-red-500">
                  <AlertTriangle size={24} />
                </div>
                <div>
                  <h3 className="font-black text-base text-white">Eliminar Chat Definitivamente</h3>
                  <p className="text-xs text-red-400 font-medium">Ação irreversível</p>
                </div>
              </div>

              <p className="text-xs text-slate-300 mb-4 leading-relaxed">
                Tem certeza de que deseja eliminar o chat <strong className="text-white">{groupName}</strong>? Todas as mensagens, tópicos e arquivos associados serão apagados permanentemente.
              </p>

              <div className="bg-black/40 border border-white/10 rounded-xl p-3.5 mb-5 space-y-2">
                <label className="block text-[11px] font-bold text-slate-300">
                  Para confirmar a exclusão, digite <span className="text-red-400 font-black">ELIMINATE</span> (ou <span className="text-red-400 font-black">ELIMINAR</span> / <span className="text-red-400 font-black">DELETE</span>):
                </label>
                <input
                  type="text"
                  value={deleteConfirmInput}
                  onChange={(e) => setDeleteConfirmInput(e.target.value)}
                  placeholder="ELIMINATE"
                  className="w-full px-3 py-2 bg-[#101011] border border-white/10 rounded-lg text-sm text-white font-mono focus:outline-none focus:border-red-500 transition-colors"
                  autoFocus
                />
              </div>

              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowDeleteChatModal(false)}
                  className="px-4 py-2.5 rounded-xl border border-white/10 text-xs font-bold text-slate-300 hover:bg-white/5 transition-all"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={!['ELIMINATE', 'ELIMINAR', 'SUPPRIMER', 'DELETE'].includes(deleteConfirmInput.trim().toUpperCase()) || isDeletingChat}
                  onClick={handleDeleteChat}
                  className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all shadow-lg shadow-red-600/20 active:scale-95"
                >
                  {isDeletingChat ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      Eliminando...
                    </>
                  ) : (
                    <>
                      <Trash2 size={16} />
                      Confirmar Exclusão
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Topic Modal */}
      <AnimatePresence>
        {showDeleteTopicModal && topicToDelete && (
          <div 
            className="fixed inset-0 z-[300] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => {
              setShowDeleteTopicModal(false);
              setTopicToDelete(null);
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[#1a1a1b] border border-red-500/30 w-full max-w-md rounded-2xl p-6 shadow-2xl relative text-white"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => {
                  setShowDeleteTopicModal(false);
                  setTopicToDelete(null);
                }}
                className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors"
              >
                <X size={20} />
              </button>

              <div className="flex items-center gap-3 mb-4">
                <div className="w-12 h-12 rounded-xl bg-red-500/10 border border-red-500/20 flex items-center justify-center text-red-500 shrink-0">
                  <AlertTriangle size={24} />
                </div>
                <div>
                  <h3 className="font-black text-base text-white">Eliminar Tema Definitivamente</h3>
                  <p className="text-xs text-red-400 font-medium">Ação irreversível</p>
                </div>
              </div>

              <p className="text-xs text-slate-300 mb-4 leading-relaxed">
                Tem certeza de que deseja eliminar o tema <strong className="text-white">{topicToDelete.name}</strong>? Todas as mensagens e dados deste tema serão apagados permanentemente.
              </p>

              <div className="bg-black/40 border border-white/10 rounded-xl p-3.5 mb-5 space-y-2">
                <label className="block text-[11px] font-bold text-slate-300">
                  Para confirmar a exclusão, digite <span className="text-red-400 font-black">ELIMINATE</span> (ou <span className="text-red-400 font-black">ELIMINAR</span> / <span className="text-red-400 font-black">DELETE</span>):
                </label>
                <input
                  type="text"
                  value={deleteTopicConfirmInput}
                  onChange={(e) => setDeleteTopicConfirmInput(e.target.value)}
                  placeholder="ELIMINATE"
                  className="w-full px-3 py-2 bg-[#101011] border border-white/10 rounded-lg text-sm text-white font-mono focus:outline-none focus:border-red-500 transition-colors"
                  autoFocus
                />
              </div>

              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowDeleteTopicModal(false);
                    setTopicToDelete(null);
                  }}
                  className="px-4 py-2.5 rounded-xl border border-white/10 text-xs font-bold text-slate-300 hover:bg-white/5 transition-all"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={!['ELIMINATE', 'ELIMINAR', 'SUPPRIMER', 'DELETE'].includes(deleteTopicConfirmInput.trim().toUpperCase()) || isDeletingTopic}
                  onClick={handleConfirmDeleteTopic}
                  className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all shadow-lg shadow-red-600/20 active:scale-95"
                >
                  {isDeletingTopic ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      Eliminando...
                    </>
                  ) : (
                    <>
                      <Trash2 size={16} />
                      Confirmar Exclusão
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Manage Members Modal */}
      <AnimatePresence>
        {showMembersModal && (
          <div 
            className="fixed inset-0 z-[300] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => setShowMembersModal(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[#1a1a1b] border border-white/10 w-full max-w-lg rounded-2xl p-6 shadow-2xl relative text-white flex flex-col max-h-[80vh]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-white/10 pb-4 mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 flex items-center justify-center text-[#1d9bf0]">
                    <Users size={20} />
                  </div>
                  <div>
                    <h3 className="font-black text-base text-white">Membros do Chat</h3>
                    <p className="text-xs text-slate-400">Gerenciar e remover participantes</p>
                  </div>
                </div>
                <button
                  onClick={() => setShowMembersModal(false)}
                  className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto space-y-3 pr-1 custom-scrollbar">
                {loadingMembers ? (
                  <div className="flex items-center justify-center py-12 text-slate-400 gap-2">
                    <Loader2 size={20} className="animate-spin text-[#1d9bf0]" />
                    <span className="text-xs">Carregando membros...</span>
                  </div>
                ) : groupMembersList.length === 0 ? (
                  <div className="text-center py-12 text-slate-500 text-xs font-medium">
                    Nenhum outro membro encontrado.
                  </div>
                ) : (
                  groupMembersList.map((member) => {
                    const profile = member.profile || {};
                    const memberName = profile.full_name || 'Membro';
                    const memberUserId = member.user_id;
                    const isOwner = memberUserId === groupCreatorId;

                    return (
                      <div 
                        key={member.id || memberUserId}
                        className="flex items-center justify-between p-3 bg-white/5 hover:bg-white/10 rounded-xl border border-white/5 transition-all"
                      >
                        <div 
                          className="flex items-center gap-3 min-w-0 cursor-pointer group/member"
                          onClick={() => {
                            if (memberUserId) {
                              setShowMembersModal(false);
                              navigate(`/profile/${memberUserId}`);
                            }
                          }}
                        >
                          <div className="w-9 h-9 rounded-full bg-[#1d9bf0]/20 border border-[#1d9bf0]/30 flex items-center justify-center text-white font-bold text-xs flex-shrink-0 overflow-hidden group-hover/member:border-[#1d9bf0] transition-colors">
                            {profile.avatar_url ? (
                              <img src={profile.avatar_url} alt={memberName} className="w-full h-full object-cover" />
                            ) : (
                              memberName.charAt(0).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-xs text-white truncate flex items-center gap-1.5 group-hover/member:text-[#1d9bf0] transition-colors">
                              {memberName}
                              {isOwner && (
                                <span className="px-1.5 py-0.5 bg-[#1d9bf0]/20 text-[#1d9bf0] text-[9px] font-black rounded uppercase tracking-wider">
                                  Criador
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400 truncate">
                              {profile.email || `Membro desde ${new Date(member.joined_at || Date.now()).toLocaleDateString()}`}
                            </div>
                          </div>
                        </div>

                        {!isOwner && memberUserId !== currentUserId && (
                          <button
                            onClick={() => handleRemoveMember(memberUserId, memberName)}
                            className="px-3 py-1.5 bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 active:scale-95"
                            title="Remover membro do grupo"
                          >
                            <UserX size={14} />
                            Remover
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
