import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Heart, 
  Users, 
  MapPin, 
  Sparkles, 
  Filter, 
  MessageCircle, 
  Check, 
  Plus, 
  Search, 
  MessageSquare, 
  Settings, 
  User, 
  X, 
  UserPlus, 
  HeartHandshake, 
  Globe, 
  Compass, 
  Instagram, 
  Send,
  CheckCircle2,
  Bookmark,
  Info
} from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { Avatar } from '../components/Avatar';
import { cn } from '../lib/utils';

// Pre-populated high-quality profiles to make the network feel alive instantly
const DEFAULT_CANDIDATES = [
  {
    id: 'cand-1',
    name: 'Mariana Silva',
    age: 28,
    origin: 'Brasil',
    origin_code: 'BR',
    current_location: 'Lisboa, Portugal',
    current_country_code: 'PT',
    looking_for: 'both', // 'dating' | 'friendship' | 'both'
    bio: 'Brasileira em Lisboa há 2 anos! Sou fotógrafa freelancer e adoro explorar cafés escondidos e galerias de arte pela cidade. Busco fazer amizades para passear no fim de semana e também aberta a conexões mais românticas se houver química.',
    interests: ['Cafés', 'Fotografia', 'Museus', 'Vinho', 'Viagens', 'Cultura'],
    avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?q=80&w=400',
    gender: 'Feminino',
    whatsapp: '+351 912 345 678',
    instagram: '@mari_photo'
  },
  {
    id: 'cand-2',
    name: 'Pedro Gonçalves',
    age: 32,
    origin: 'Portugal',
    origin_code: 'PT',
    current_location: 'Londres, Reino Unido',
    current_country_code: 'GB',
    looking_for: 'friendship',
    bio: 'Vivendo em Londres desde 2024. Trabalho com TI na City. Sinto falta de falar português e tomar uma cerveja descontraída ao fim do dia. Procuro malta para assistir aos jogos da Liga Portuguesa, correr no Hyde Park ou trocar ideias de negócios.',
    interests: ['Futebol', 'Cerveja Artesanal', 'Tecnologia', 'Corrida', 'Pub Crawl', 'Networking'],
    avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?q=80&w=400',
    gender: 'Masculino',
    instagram: '@pedro_london'
  },
  {
    id: 'cand-3',
    name: 'Ana Mendes',
    age: 30,
    origin: 'Angola',
    origin_code: 'AO',
    current_location: 'Porto, Portugal',
    current_country_code: 'PT',
    looking_for: 'dating',
    bio: 'Angolana morando no Porto para fazer mestrado. Sou apaixonada por gastronomia africana e fusões culinárias. Procuro uma pessoa especial para um relacionamento sério, que valorize o respeito mútuo, boa conversa e passeios ao pôr do sol na Foz.',
    interests: ['Culinária', 'Música', 'Ioga', 'Praia', 'Cinema', 'Espiritualidade'],
    avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?q=80&w=400',
    gender: 'Feminino',
    whatsapp: '+351 923 888 777'
  },
  {
    id: 'cand-4',
    name: 'Lucas Souza',
    age: 25,
    origin: 'Brasil',
    origin_code: 'BR',
    current_location: 'Dublin, Irlanda',
    current_country_code: 'IE',
    looking_for: 'friendship',
    bio: 'Intercambista em Dublin! Dividindo casa com mais 6 pessoas e tentando melhorar meu inglês dia após dia. Procuro galera pra fazer um som (toco violão), dar uns rolês pelos pubs clássicos ou viajar barato pela Europa.',
    interests: ['Música', 'Violão', 'Pubs', 'Ciclismo', 'Cinema', 'Rock'],
    avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?q=80&w=400',
    gender: 'Masculino',
    instagram: '@lucas_dublin'
  },
  {
    id: 'cand-5',
    name: 'Camila Roche',
    age: 27,
    origin: 'França',
    origin_code: 'FR',
    current_location: 'Rio de Janeiro, Brasil',
    current_country_code: 'BR',
    looking_for: 'both',
    bio: 'Expatriada francesa apaixonada pela Bossa Nova e pelo calor do povo carioca! Trabalho no consulado e quero praticar meu português com nativos. Aberta a ótimas amizades, companhias de praia ou algo a mais com quem ame cultura e música.',
    interests: ['Praia', 'Samba', 'Aulas de Línguas', 'Dança', 'Trilhas', 'Bossa Nova'],
    avatar: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?q=80&w=400',
    gender: 'Feminino',
    instagram: '@cami_rio'
  },
  {
    id: 'cand-6',
    name: 'João Almeida',
    age: 35,
    origin: 'Brasil',
    origin_code: 'BR',
    current_location: 'Boston, EUA',
    current_country_code: 'US',
    looking_for: 'both',
    bio: 'Em Boston há 5 anos, trabalhando no ramo imobiliário. Adoro fazer um churrasco tradicional brasileiro nos finais de semana de verão e esquiar no inverno. Quero expandir minha rede de amizades brasileiras e americanas aqui na área de Massachusetts.',
    interests: ['Churrasco', 'Esqui', 'Negócios', 'Viagens', 'Carros', 'Corrida'],
    avatar: 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?q=80&w=400',
    gender: 'Masculino',
    whatsapp: '+1 617 555 0199'
  },
  {
    id: 'cand-7',
    name: 'Gabriela Santos',
    age: 31,
    origin: 'Brasil',
    origin_code: 'BR',
    current_location: 'Toronto, Canadá',
    current_country_code: 'CA',
    looking_for: 'dating',
    bio: 'Designer gráfica adaptando-se ao frio do Canadá! Amo literatura, concertos indie e noites de jogos de tabuleiro. Procuro um parceiro inteligente, divertido, que tope ir a shows indie comigo e fazer maratona de séries no inverno.',
    interests: ['Livros', 'Jogos de Tabuleiro', 'Música Indie', 'Design', 'Café', 'Séries'],
    avatar: 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?q=80&w=400',
    gender: 'Feminino',
    instagram: '@gabi_toronto'
  },
  {
    id: 'cand-8',
    name: 'Ricardo Nogueira',
    age: 29,
    origin: 'Portugal',
    origin_code: 'PT',
    current_location: 'Zurique, Suíça',
    current_country_code: 'CH',
    looking_for: 'friendship',
    bio: 'Engenheiro português em Zurique. Adoro montanhismo, snowboard e explorar os lagos suíços. Quero criar um grupo de amigos lusófonos para caminhadas nos Alpes e churrascos à beira do lago nos finais de semana.',
    interests: ['Caminhadas', 'Snowboard', 'Alpes', 'Fotografia', 'Churrasco', 'Natureza'],
    avatar: 'https://images.unsplash.com/photo-1492562080023-ab3db95bfbce?q=80&w=400',
    gender: 'Masculino',
    instagram: '@ricardo_swiss'
  }
];

interface ChatMessage {
  id: string;
  sender: 'me' | 'them';
  text: string;
  timestamp: string;
}

export function RelationshipsPage() {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const { addToast } = useToast();

  // Navigation State: 'discover' | 'my-profile' | 'messages'
  const [activeTab, setActiveTab] = useState<'discover' | 'my-profile' | 'messages'>('discover');

  // Discover Filters
  const [filterType, setFilterType] = useState<'all' | 'dating' | 'friendship'>('all');
  const [filterOrigin, setFilterOrigin] = useState<string>('all');
  const [filterGender, setFilterGender] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');

  // Profiles and Matches States
  const [candidates, setCandidates] = useState<any[]>(DEFAULT_CANDIDATES);
  const [likedIds, setLikedIds] = useState<string[]>([]);
  const [matches, setMatches] = useState<any[]>([]);
  const [activeChatCandidate, setActiveChatCandidate] = useState<any | null>(null);
  const [chatMessages, setChatMessages] = useState<Record<string, ChatMessage[]>>({});
  const [newMessageText, setNewMessageText] = useState('');

  // User's own Dating & Friendship Profile (Stored in LocalStorage for seamless fallback)
  const [myProfile, setMyProfile] = useState({
    participating: true,
    name: user?.user_metadata?.full_name || 'Seu Nome',
    age: 28,
    gender: 'Masculino',
    origin: 'Brasil',
    current_location: 'Lisboa, Portugal',
    looking_for: 'both',
    bio: 'Olá! Sou membro da comunidade diaspora e quero expandir minha rede de conexões.',
    interests: ['Viagens', 'Café', 'Conversas'],
    whatsapp: '',
    instagram: '',
    avatar: user?.user_metadata?.avatar_url || ''
  });

  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [newInterest, setNewInterest] = useState('');

  // Load from localStorage on mount
  useEffect(() => {
    const savedProfile = localStorage.getItem('diaspora_relationship_profile');
    if (savedProfile) {
      try {
        const parsed = JSON.parse(savedProfile);
        if (parsed && parsed.gender !== 'Masculino' && parsed.gender !== 'Feminino') {
          parsed.gender = 'Masculino';
        }
        setMyProfile(parsed);
      } catch (e) {
        console.error('Error parsing relationship profile:', e);
      }
    }

    const savedLikes = localStorage.getItem('diaspora_relationship_likes');
    if (savedLikes) {
      try {
        setLikedIds(JSON.parse(savedLikes));
      } catch (e) {}
    }

    const savedMatches = localStorage.getItem('diaspora_relationship_matches');
    if (savedMatches) {
      try {
        setMatches(JSON.parse(savedMatches));
      } catch (e) {}
    }

    const savedChats = localStorage.getItem('diaspora_relationship_chats');
    if (savedChats) {
      try {
        setChatMessages(JSON.parse(savedChats));
      } catch (e) {}
    }
  }, []);

  // Save profile to LocalStorage helper
  const saveMyProfile = (updatedProfile: typeof myProfile) => {
    setMyProfile(updatedProfile);
    localStorage.setItem('diaspora_relationship_profile', JSON.stringify(updatedProfile));
  };

  // Handle Like Action
  const handleLike = (candidate: any) => {
    if (likedIds.includes(candidate.id)) {
      addToast(
        language === 'pt' ? `Você já enviou um interesse para ${candidate.name}.` : `You have already sent interest to ${candidate.name}.`,
        'info'
      );
      return;
    }

    const newLikes = [...likedIds, candidate.id];
    setLikedIds(newLikes);
    localStorage.setItem('diaspora_relationship_likes', JSON.stringify(newLikes));

    addToast(
      language === 'pt' 
        ? `Seu interesse foi enviado para ${candidate.name}! 💖` 
        : `Your interest was sent to ${candidate.name}! 💖`,
      'success'
    );

    // Simulate match with high likelihood (e.g. 70% chance of an instant match to make the UI interactive!)
    setTimeout(() => {
      if (Math.random() > 0.3) {
        // Create match!
        const newMatch = {
          ...candidate,
          matchedAt: new Date().toLocaleDateString()
        };
        const updatedMatches = [newMatch, ...matches.filter(m => m.id !== candidate.id)];
        setMatches(updatedMatches);
        localStorage.setItem('diaspora_relationship_matches', JSON.stringify(updatedMatches));

        // Create initial greeting in simulated chat
        const initialGreeting: ChatMessage[] = [
          {
            id: `msg-welcome-${candidate.id}`,
            sender: 'them',
            text: language === 'pt' 
              ? `Olá! Fiquei muito feliz que você demonstrou interesse! Que tal nos conhecermos melhor? Sou de ${candidate.origin} e estou morando em ${candidate.current_location}.` 
              : `Hi! I'm so happy you showed interest! How about we get to know each other? I'm from ${candidate.origin} and currently living in ${candidate.current_location}.`,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          }
        ];

        setChatMessages(prev => {
          const newChats = { ...prev, [candidate.id]: prev[candidate.id] || initialGreeting };
          localStorage.setItem('diaspora_relationship_chats', JSON.stringify(newChats));
          return newChats;
        });

        // Trigger gorgeous full screen Match Toast/Dialog
        addToast(
          language === 'pt'
            ? `Conexão estabelecida com ${candidate.name}! 🎉❤️`
            : `Connected with ${candidate.name}! 🎉❤️`,
          'success'
        );
      }
    }, 1200);
  };

  // Send Message in Active Chat
  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMessageText.trim() || !activeChatCandidate) return;

    const candidateId = activeChatCandidate.id;
    const myNewMessage: ChatMessage = {
      id: `msg-${Date.now()}`,
      sender: 'me',
      text: newMessageText.trim(),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    const updatedMessages = [...(chatMessages[candidateId] || []), myNewMessage];

    setChatMessages(prev => {
      const newChats = { ...prev, [candidateId]: updatedMessages };
      localStorage.setItem('diaspora_relationship_chats', JSON.stringify(newChats));
      return newChats;
    });

    setNewMessageText('');

    // Simulate smart reply from AI match partner
    setTimeout(() => {
      let replyText = '';
      if (language === 'pt') {
        replyText = `Ah, que legal! Eu concordo plenamente. Que ótimo encontrar compatriotas com sintonia por aqui na diáspora. O que você mais gosta de fazer nos tempos livres em ${myProfile.current_location}?`;
      } else {
        replyText = `Oh, that's wonderful! I completely agree. It is so good to find compatible people here in the diaspora. What do you enjoy doing most during your free time in ${myProfile.current_location}?`;
      }

      const replyMessage: ChatMessage = {
        id: `msg-${Date.now() + 1}`,
        sender: 'them',
        text: replyText,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };

      setChatMessages(prev => {
        const newChats = { ...prev, [candidateId]: [...(prev[candidateId] || []), replyMessage] };
        localStorage.setItem('diaspora_relationship_chats', JSON.stringify(newChats));
        return newChats;
      });
    }, 1500);
  };

  // Filter candidates
  const filteredCandidates = candidates.filter(candidate => {
    // Type Filter
    if (filterType === 'dating' && candidate.looking_for === 'friendship') return false;
    if (filterType === 'friendship' && candidate.looking_for === 'dating') return false;

    // Origin Filter
    if (filterOrigin !== 'all' && candidate.origin !== filterOrigin) return false;

    // Gender Filter
    if (filterGender !== 'all' && candidate.gender !== filterGender) return false;

    // Text Search in bio, name, or interests
    if (searchTerm.trim() !== '') {
      const lowerSearch = searchTerm.toLowerCase();
      const matchName = candidate.name.toLowerCase().includes(lowerSearch);
      const matchBio = candidate.bio.toLowerCase().includes(lowerSearch);
      const matchLocation = candidate.current_location.toLowerCase().includes(lowerSearch);
      const matchInterests = candidate.interests.some((tag: string) => tag.toLowerCase().includes(lowerSearch));
      if (!matchName && !matchBio && !matchLocation && !matchInterests) return false;
    }

    return true;
  });

  // Unique list of origins for filtering
  const originCountries = Array.from(new Set(candidates.map(c => c.origin)));

  // Calculate profile completeness %
  const calculateCompleteness = () => {
    let score = 0;
    if (myProfile.name && myProfile.name !== 'Seu Nome') score += 20;
    if (myProfile.age && myProfile.age > 0) score += 10;
    if (myProfile.bio && myProfile.bio.length > 20) score += 25;
    if (myProfile.interests && myProfile.interests.length > 0) score += 15;
    if (myProfile.whatsapp || myProfile.instagram) score += 15;
    if (myProfile.gender) score += 15;
    return score;
  };

  const handleAddInterest = () => {
    const trimmed = newInterest.trim();
    if (trimmed && !myProfile.interests.includes(trimmed)) {
      const updated = {
        ...myProfile,
        interests: [...myProfile.interests, trimmed]
      };
      saveMyProfile(updated);
      setNewInterest('');
    }
  };

  const handleRemoveInterest = (tag: string) => {
    const updated = {
      ...myProfile,
      interests: myProfile.interests.filter(i => i !== tag)
    };
    saveMyProfile(updated);
  };

  return (
    <div className="min-h-screen bg-[#0a0a0b] text-white pb-32">
      {/* Dynamic Header */}
      <div className="max-w-7xl mx-auto px-4 relative z-10">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12 py-8 border-b border-[#343536]">
          <div className="flex items-center gap-6">
            <div className="w-16 h-16 bg-[#1d9bf0]/10 rounded-sm flex items-center justify-center border border-[#1d9bf0]/20">
              <Heart size={32} className="text-[#1d9bf0] animate-pulse" />
            </div>
            <div>
              <h1 className="text-[15px] font-black uppercase tracking-widest text-white mb-2 italic">
                {language === 'pt' ? 'Amores e Amizades Transfronteiriças' : 'Cross-Border Love & Friendships'}
              </h1>
              <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest italic leading-relaxed">
                {language === 'pt' 
                  ? 'Conecte-se com expatriados, imigrantes e compatriotas. Encontre um amor em terras distantes ou grandes amigos!' 
                  : 'Connect with expats, immigrants, and compatriots. Find romance abroad or great friends!'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 w-full md:w-auto">
            <button 
              onClick={() => { setActiveTab('discover'); setActiveChatCandidate(null); }}
              className={cn(
                "px-5 py-3 font-black text-[10px] uppercase tracking-widest rounded-sm transition-all italic border flex items-center gap-1.5",
                activeTab === 'discover' 
                  ? "bg-[#1d9bf0] text-black border-[#1d9bf0]/20 shadow-[0_2px_8px_rgba(29, 155, 240,0.2)]"
                  : "bg-[#1a1a1b] text-gray-300 border-[#343536] hover:bg-[#272729] hover:text-white"
              )}
            >
              <Compass size={13} />
              {language === 'pt' ? 'Descobrir' : 'Discover'}
            </button>
            <button 
              onClick={() => { setActiveTab('messages'); }}
              className={cn(
                "px-5 py-3 font-black text-[10px] uppercase tracking-widest rounded-sm transition-all italic border relative flex items-center gap-1.5",
                activeTab === 'messages' 
                  ? "bg-[#1d9bf0] text-black border-[#1d9bf0]/20 shadow-[0_2px_8px_rgba(29, 155, 240,0.2)]"
                  : "bg-[#1a1a1b] text-gray-300 border-[#343536] hover:bg-[#272729] hover:text-white"
              )}
            >
              <MessageSquare size={13} />
              {language === 'pt' ? 'Minhas Conexões' : 'My Connections'}
              {matches.length > 0 && (
                <span className="absolute -top-1.5 -right-1.5 bg-[#1d9bf0] text-black text-[9px] w-5 h-5 rounded-full flex items-center justify-center font-bold border-2 border-[#1a1a1b] shadow-md animate-bounce">
                  {matches.length}
                </span>
              )}
            </button>
            <button 
              onClick={() => { setActiveTab('my-profile'); setActiveChatCandidate(null); }}
              className={cn(
                "px-5 py-3 font-black text-[10px] uppercase tracking-widest rounded-sm transition-all italic border flex items-center gap-1.5",
                activeTab === 'my-profile' 
                  ? "bg-[#1d9bf0] text-black border-[#1d9bf0]/20 shadow-[0_2px_8px_rgba(29, 155, 240,0.2)]"
                  : "bg-[#1a1a1b] text-gray-300 border-[#343536] hover:bg-[#272729] hover:text-white"
              )}
            >
              <User size={13} />
              {language === 'pt' ? 'Meu Perfil' : 'My Profile'}
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4">
        {/* Main Tab Rendering */}
        <AnimatePresence mode="wait">
          {activeTab === 'discover' && (
            <motion.div 
              key="discover-tab"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
            transition={{ duration: 0.25 }}
            className="space-y-6"
          >
            {/* Filter Dashboard */}
            {/* Filter Dashboard */}
            <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-4 flex flex-col md:flex-row gap-4 items-center justify-between shadow-md">
              <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
                <span className="text-gray-400 text-xs font-bold flex items-center gap-1.5 bg-[#272729] px-3 py-1.5 rounded-sm border border-[#343536]">
                  <Filter size={13} className="text-[#1d9bf0]" />
                  {language === 'pt' ? 'Filtrar por:' : 'Filters:'}
                </span>
                
                {/* Type filter */}
                <select 
                  value={filterType} 
                  onChange={(e) => setFilterType(e.target.value as any)}
                  className="bg-[#1a1a1b] border border-[#343536] hover:border-gray-500 rounded-sm text-xs px-3 py-1.5 text-white focus:outline-none focus:ring-1 focus:ring-[#1d9bf0] cursor-pointer"
                >
                  <option value="all">{language === 'pt' ? 'Dating & Amizades' : 'Dating & Friendship'}</option>
                  <option value="dating">{language === 'pt' ? 'Apenas Romance / Namoro' : 'Romance / Dating Only'}</option>
                  <option value="friendship">{language === 'pt' ? 'Apenas Amizades' : 'Friendship Only'}</option>
                </select>

                {/* Country of Origin filter */}
                <select 
                  value={filterOrigin} 
                  onChange={(e) => setFilterOrigin(e.target.value)}
                  className="bg-[#1a1a1b] border border-[#343536] hover:border-gray-500 rounded-sm text-xs px-3 py-1.5 text-white focus:outline-none focus:ring-1 focus:ring-[#1d9bf0] cursor-pointer"
                >
                  <option value="all">{language === 'pt' ? 'Qualquer País de Origem' : 'Any Origin Country'}</option>
                  {originCountries.map(country => (
                    <option key={country} value={country}>{country}</option>
                  ))}
                </select>

                {/* Gender filter */}
                <select 
                  value={filterGender} 
                  onChange={(e) => setFilterGender(e.target.value)}
                  className="bg-[#1a1a1b] border border-[#343536] hover:border-gray-500 rounded-sm text-xs px-3 py-1.5 text-white focus:outline-none focus:ring-1 focus:ring-[#1d9bf0] cursor-pointer"
                >
                  <option value="all">{language === 'pt' ? 'Qualquer Gênero' : 'Any Gender'}</option>
                  <option value="Feminino">{language === 'pt' ? 'Feminino' : 'Female'}</option>
                  <option value="Masculino">{language === 'pt' ? 'Masculino' : 'Male'}</option>
                </select>
              </div>

              {/* Search Bar */}
              <div className="relative w-full md:w-72">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
                <input 
                  type="text" 
                  placeholder={language === 'pt' ? 'Pesquisar interesses ou cidades...' : 'Search interests or cities...'}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full bg-[#1a1a1b] border border-[#343536] hover:border-gray-500 focus:border-[#1d9bf0] focus:outline-none rounded-sm text-xs pl-9 pr-3 py-1.5 text-white transition-all placeholder:text-gray-500"
                />
                {searchTerm && (
                  <button onClick={() => setSearchTerm('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white">
                    <X size={12} />
                  </button>
                )}
              </div>
            </div>

            {/* Profile Feed Cards Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
              {filteredCandidates.length > 0 ? (
                filteredCandidates.map(cand => {
                  const hasLiked = likedIds.includes(cand.id);
                  const isMatched = matches.some(m => m.id === cand.id);

                  return (
                    <motion.div 
                      key={cand.id}
                      layout
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className="group relative flex flex-col justify-between overflow-hidden bg-[#1a1a1b] border border-[#343536] hover:border-[#1d9bf0]/40 rounded-sm transition-all hover:shadow-[0_8px_30px_rgba(29, 155, 240,0.05)]"
                    >
                      {/* Avatar Image container */}
                      <div className="relative aspect-[4/3] overflow-hidden">
                        <img 
                          src={cand.avatar} 
                          alt={cand.name}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                          referrerPolicy="no-referrer"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#1a1a1b] via-transparent to-black/40" />

                        {/* Top corner tags */}
                        <div className="absolute top-3 left-3 flex flex-col gap-1.5 items-start">
                          <span className="px-2.5 py-1 rounded-sm text-[9px] font-black uppercase tracking-wider bg-black/60 backdrop-blur-md border border-[#343536] text-white flex items-center gap-1">
                            <span className="text-xs">🌍</span> {cand.origin}
                          </span>
                          <span className="px-2.5 py-1 rounded-sm text-[9px] font-black uppercase tracking-wider bg-black/60 backdrop-blur-md border border-[#343536] text-[#1d9bf0] flex items-center gap-1">
                            <MapPin size={9} /> {cand.current_location}
                          </span>
                        </div>

                        {/* Looking for badge */}
                        <div className="absolute bottom-3 right-3">
                          {cand.looking_for === 'dating' && (
                            <span className="px-2.5 py-1 rounded-sm text-[8px] font-black uppercase tracking-widest bg-[#1d9bf0] text-black shadow-md flex items-center gap-1">
                              <Heart size={9} className="fill-white animate-pulse" />
                              {language === 'pt' ? 'Namoro' : 'Dating'}
                            </span>
                          )}
                          {cand.looking_for === 'friendship' && (
                            <span className="px-2.5 py-1 rounded-sm text-[8px] font-black uppercase tracking-widest bg-blue-600 text-black shadow-md flex items-center gap-1">
                              <Users size={9} />
                              {language === 'pt' ? 'Amizade' : 'Friendship'}
                            </span>
                          )}
                          {cand.looking_for === 'both' && (
                            <span className="px-2.5 py-1 rounded-sm text-[8px] font-black uppercase tracking-widest bg-[#1d9bf0] text-black shadow-md flex items-center gap-1">
                              <Sparkles size={9} />
                              {language === 'pt' ? 'Amor & Amigos' : 'Love & Friends'}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Content details */}
                      <div className="p-4 flex-grow flex flex-col justify-between">
                        <div className="space-y-2">
                          <div className="flex items-baseline justify-between">
                            <h3 className="text-sm font-black uppercase tracking-wide text-white group-hover:text-[#1d9bf0] transition-colors italic">
                              {cand.name}, <span className="text-gray-300 font-medium not-italic">{cand.age}</span>
                            </h3>
                            <span className="text-gray-500 text-[10px] font-bold uppercase tracking-wider">{cand.gender}</span>
                          </div>

                          <p className="text-xs text-gray-400 leading-relaxed line-clamp-3">
                            {cand.bio}
                          </p>
                        </div>

                        {/* Interests Tags */}
                        <div className="mt-4 flex flex-wrap gap-1">
                          {cand.interests.slice(0, 4).map((tag: string) => (
                            <span 
                              key={tag} 
                              className="text-[9px] bg-[#272729] text-gray-300 px-2 py-0.5 rounded-sm border border-[#343536] font-medium"
                            >
                              #{tag}
                            </span>
                          ))}
                          {cand.interests.length > 4 && (
                            <span className="text-[8px] bg-[#222] text-gray-500 px-1.5 py-0.5 rounded font-bold">
                              +{cand.interests.length - 4}
                            </span>
                          )}
                        </div>

                        {/* Actions buttons */}
                        <div className="mt-5 pt-3 border-t border-[#343536] flex gap-2">
                          {isMatched ? (
                            <button 
                              onClick={() => {
                                setActiveChatCandidate(cand);
                                setActiveTab('messages');
                              }}
                              className="w-full py-2 bg-[#1d9bf0] hover:from-emerald-500 hover:to-teal-500 text-black rounded-sm text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all shadow-md"
                            >
                              <MessageCircle size={12} />
                              {language === 'pt' ? 'Conversar' : 'Chat'}
                            </button>
                          ) : (
                            <button 
                              onClick={() => handleLike(cand)}
                              disabled={hasLiked}
                              className={cn(
                                "w-full py-2.5 rounded-sm text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all border",
                                hasLiked
                                  ? "bg-gray-800 text-gray-500 cursor-not-allowed border-transparent"
                                  : "bg-[#1d9bf0] hover:bg-[#1a8cd8] text-black border-transparent hover:shadow-[0_4px_15px_rgba(29, 155, 240,0.2)] active:scale-95"
                              )}
                            >
                              <Heart size={12} className={cn(hasLiked ? "" : "fill-white animate-pulse")} />
                              {hasLiked 
                                ? (language === 'pt' ? 'Interessado(a)' : 'Interested') 
                                : (cand.looking_for === 'dating' 
                                  ? (language === 'pt' ? 'Dar Match' : 'Match') 
                                  : (language === 'pt' ? 'Conectar' : 'Connect'))}
                            </button>
                          )}
                        </div>
                      </div>
                    </motion.div>
                  );
                })
              ) : (
                <div className="col-span-full py-12 text-center bg-[#1a1a1b] border border-[#343536] rounded-sm">
                  <Heart size={36} className="mx-auto text-gray-600 mb-3" />
                  <p className="text-gray-300 font-bold mb-1 text-xs uppercase tracking-wider">
                    {language === 'pt' ? 'Nenhum resultado encontrado' : 'No matches found'}
                  </p>
                  <p className="text-gray-500 text-[11px]">
                    {language === 'pt' ? 'Tente alterar os filtros ou a palavra buscada.' : 'Try changing filters or your search term.'}
                  </p>
                </div>
              )}
            </div>
          </motion.div>
        )}

        {/* Tab Conexões / Chat */}
        {activeTab === 'messages' && (
          <motion.div 
            key="messages-tab"
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -15 }}
            transition={{ duration: 0.25 }}
            className="grid grid-cols-1 lg:grid-cols-12 gap-6 bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden min-h-[600px] shadow-lg"
          >
            {/* Left Column: Matches list */}
            <div className="lg:col-span-4 border-r border-[#343536] flex flex-col bg-[#111111]">
              <div className="p-4 border-b border-[#343536] bg-[#1a1a1b] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Heart size={14} className="text-[#1d9bf0] fill-[#1d9bf0]" />
                  <span className="font-black text-xs uppercase tracking-widest text-white">
                    {language === 'pt' ? 'Suas Conexões' : 'Your Connections'}
                  </span>
                </div>
                <span className="bg-[#1d9bf0]/10 text-[#1d9bf0] border border-[#1d9bf0]/20 text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-sm">
                  {matches.length}
                </span>
              </div>

              {/* Match list scroll container */}
              <div className="flex-1 overflow-y-auto divide-y divide-[#343536]">
                {matches.length > 0 ? (
                  matches.map(cand => {
                    const messages = chatMessages[cand.id] || [];
                    const lastMsg = messages[messages.length - 1];
                    const isSelected = activeChatCandidate?.id === cand.id;

                    return (
                      <button
                        key={cand.id}
                        onClick={() => setActiveChatCandidate(cand)}
                        className={cn(
                          "w-full p-4 flex items-center gap-3.5 text-left transition-all hover:bg-[#272729]",
                          isSelected ? "bg-[#272729] border-l-4 border-[#1d9bf0]" : ""
                        )}
                      >
                        <div className="relative">
                          <img 
                            src={cand.avatar} 
                            alt={cand.name}
                            className="w-11 h-11 rounded-full object-cover border border-[#343536]"
                            referrerPolicy="no-referrer"
                          />
                          <span className="absolute bottom-0 right-0 w-3 h-3 bg-[#1d9bf0] rounded-full border-2 border-[#1a1a1b]" />
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-baseline justify-between mb-0.5">
                            <span className="font-black text-xs uppercase tracking-wide text-white truncate">
                              {cand.name}, <span className="font-medium text-gray-400 normal-case">{cand.age}</span>
                            </span>
                            <span className="text-[9px] text-gray-500 font-medium">
                              {cand.looking_for === 'dating' ? '❤️' : '👥'}
                            </span>
                          </div>
                          
                          <p className="text-[11px] text-gray-400 truncate">
                            {lastMsg ? lastMsg.text : cand.bio}
                          </p>

                          <div className="flex items-center gap-1.5 mt-1">
                            <span className="text-[9px] text-gray-500 flex items-center gap-1 font-bold uppercase tracking-wider">
                              🌍 {cand.origin} ➔ {cand.current_location.split(',')[0]}
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })
                ) : (
                  <div className="p-8 text-center text-gray-500 text-xs flex flex-col items-center justify-center h-48">
                    <Heart size={24} className="text-gray-700 mb-2" />
                    <p className="font-black text-gray-400 mb-1 text-xs uppercase tracking-wider">
                      {language === 'pt' ? 'Nenhuma conexão ativa' : 'No connections yet'}
                    </p>
                    <p className="text-[11px] max-w-[200px] mx-auto text-gray-500">
                      {language === 'pt' 
                        ? 'Explore a aba Descobrir e envie interesse. O amor na diáspora te espera!' 
                        : 'Explore the Discover tab and send interest. Connection is just a tap away!'}
                    </p>
                    <button 
                      onClick={() => setActiveTab('discover')}
                      className="mt-4 px-4 py-2 bg-[#1d9bf0]/10 hover:bg-[#1d9bf0]/20 text-[#1d9bf0] border border-[#1d9bf0]/20 rounded-sm text-[9px] font-black uppercase tracking-widest transition-colors"
                    >
                      {language === 'pt' ? 'Buscar Pessoas' : 'Find People'}
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: Active Conversation area */}
            <div className="lg:col-span-8 flex flex-col bg-[#111111]">
              {activeChatCandidate ? (
                <div className="flex flex-col h-full min-h-[500px]">
                  {/* Chat header info */}
                  <div className="p-4 border-b border-[#343536] bg-[#1a1a1b] flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <img 
                        src={activeChatCandidate.avatar} 
                        alt={activeChatCandidate.name} 
                        className="w-10 h-10 rounded-full object-cover border border-[#343536]"
                        referrerPolicy="no-referrer"
                      />
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-black text-xs uppercase tracking-wide">
                            {activeChatCandidate.name}, {activeChatCandidate.age}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-sm text-[8px] font-black bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 text-[#1d9bf0] uppercase tracking-widest">
                            {activeChatCandidate.looking_for === 'dating' ? (language === 'pt' ? 'Dating' : 'Dating') : (language === 'pt' ? 'Amizade' : 'Friendship')}
                          </span>
                        </div>
                        <p className="text-[10px] text-gray-400 flex items-center gap-1 uppercase tracking-wider font-bold">
                          <span>📍 {activeChatCandidate.current_location}</span>
                          <span className="text-gray-600">•</span>
                          <span>De: {activeChatCandidate.origin}</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {activeChatCandidate.whatsapp && (
                        <a 
                          href={`https://wa.me/${activeChatCandidate.whatsapp.replace(/\s+/g, '')}`} 
                          target="_blank" 
                          rel="noopener noreferrer"
                          className="p-2 bg-[#25d366]/10 hover:bg-[#25d366]/20 text-[#25d366] rounded-sm transition-all border border-[#25d366]/20 flex items-center justify-center"
                          title="WhatsApp"
                        >
                          <Send size={14} className="rotate-45" />
                        </a>
                      )}
                      {activeChatCandidate.instagram && (
                        <a 
                          href={`https://instagram.com/${activeChatCandidate.instagram.replace('@', '')}`} 
                          target="_blank" 
                          rel="noopener noreferrer"
                          className="p-2 bg-[#1d9bf0]/10 hover:bg-[#1d9bf0]/20 text-[#1d9bf0] rounded-sm transition-all border border-[#1d9bf0]/20 flex items-center justify-center"
                          title="Instagram"
                        >
                          <Instagram size={14} />
                        </a>
                      )}
                      <button 
                        onClick={() => setActiveChatCandidate(null)}
                        className="p-2 bg-[#272729] hover:bg-[#343536] text-gray-400 rounded-sm transition-colors flex items-center justify-center"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>

                  {/* Message stream container */}
                  <div className="flex-1 p-4 overflow-y-auto space-y-3.5 bg-[#090909] min-h-[350px]">
                    {(chatMessages[activeChatCandidate.id] || []).map(msg => {
                      const isMe = msg.sender === 'me';
                      return (
                        <div 
                          key={msg.id} 
                          className={cn(
                            "flex flex-col max-w-[80%] rounded-sm p-3 text-xs leading-relaxed",
                            isMe 
                              ? "bg-[#1d9bf0] text-black ml-auto" 
                              : "bg-[#272729] text-gray-200 mr-auto border border-[#343536]"
                          )}
                        >
                          <p>{msg.text}</p>
                          <span className={cn(
                            "text-[9px] mt-1.5 select-none self-end font-mono",
                            isMe ? "text-blue-100/70" : "text-gray-500"
                          )}>
                            {msg.timestamp}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {/* Message input bar */}
                  <form onSubmit={handleSendMessage} className="p-3 border-t border-[#343536] bg-[#1a1a1b] flex gap-2">
                    <input 
                      type="text" 
                      placeholder={language === 'pt' ? 'Envie uma mensagem...' : 'Send a message...'}
                      value={newMessageText}
                      onChange={(e) => setNewMessageText(e.target.value)}
                      className="flex-1 bg-[#1a1a1b] border border-[#343536] focus:border-[#1d9bf0] focus:outline-none rounded-sm text-xs px-3.5 py-2.5 text-white transition-all placeholder:text-gray-500"
                    />
                    <button 
                      type="submit" 
                      className="p-2.5 bg-[#1d9bf0] hover:bg-[#1a8cd8] text-black rounded-sm transition-all shadow-md active:scale-95 flex items-center justify-center"
                    >
                      <Send size={15} />
                    </button>
                  </form>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center flex-1 p-8 text-center text-gray-500 h-full min-h-[400px]">
                  <MessageSquare size={36} className="text-gray-700 animate-bounce mb-3" />
                  <h3 className="font-black text-gray-300 text-xs uppercase tracking-wider mb-1">
                    {language === 'pt' ? 'Mantenha a chama acesa' : 'Keep the spark alive'}
                  </h3>
                  <p className="text-[11px] text-gray-500 max-w-sm">
                    {language === 'pt' 
                      ? 'Selecione uma de suas conexões na barra lateral para abrir a conversa, trocar ideias e agendar um café presencial!' 
                      : 'Select one of your connections on the sidebar to open the chat, exchange experiences, and schedule a coffee meetup!'}
                  </p>
                </div>
              )}
            </div>
          </motion.div>
        )}

        {/* Tab Meu Perfil */}
        {activeTab === 'my-profile' && (
          <motion.div 
            key="profile-tab"
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -15 }}
            transition={{ duration: 0.25 }}
            className="grid grid-cols-1 lg:grid-cols-12 gap-8"
          >
            {/* Left Col: Setup form */}
            <div className="lg:col-span-7 bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 space-y-6 shadow-md">
              <div className="flex items-center justify-between border-b border-[#343536] pb-4">
                <div>
                  <h2 className="text-sm font-black text-white uppercase tracking-wider italic">
                    {language === 'pt' ? 'Configuração do Perfil' : 'Profile Settings'}
                  </h2>
                  <p className="text-xs text-gray-400">
                    {language === 'pt' ? 'Defina suas informações para o sistema de namoro e amizades.' : 'Define your details for the dating and friendship system.'}
                  </p>
                </div>

                {/* Toggle to participate */}
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-gray-400 font-black uppercase tracking-wider">
                    {myProfile.participating ? (language === 'pt' ? 'Visível' : 'Visible') : (language === 'pt' ? 'Invisível' : 'Invisible')}
                  </span>
                  <button 
                    onClick={() => {
                      const updated = { ...myProfile, participating: !myProfile.participating };
                      saveMyProfile(updated);
                      addToast(
                        updated.participating 
                          ? (language === 'pt' ? 'Seu perfil agora está visível na busca! 🟢' : 'Your profile is now visible in search! 🟢')
                          : (language === 'pt' ? 'Seu perfil foi ocultado com sucesso! 🔴' : 'Your profile was successfully hidden! 🔴'),
                        'info'
                      );
                    }}
                    className={cn(
                      "w-11 h-6 rounded-full transition-all relative flex items-center px-1",
                      myProfile.participating ? "bg-[#1d9bf0]" : "bg-gray-700"
                    )}
                  >
                    <motion.div 
                      layout 
                      className="w-4 h-4 bg-white rounded-full shadow-md"
                      animate={{ x: myProfile.participating ? 20 : 0 }}
                    />
                  </button>
                </div>
              </div>

              {/* Form entries */}
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Name field */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{language === 'pt' ? 'Nome de Exibição' : 'Display Name'}</label>
                    <input 
                      type="text" 
                      value={myProfile.name}
                      onChange={(e) => saveMyProfile({ ...myProfile, name: e.target.value })}
                      className="w-full bg-[#1a1a1b] border border-[#343536] focus:border-[#1d9bf0] focus:outline-none rounded-sm text-xs px-3.5 py-2.5 text-white transition-all"
                    />
                  </div>

                  {/* Age field */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{language === 'pt' ? 'Sua Idade' : 'Your Age'}</label>
                    <input 
                      type="number" 
                      value={myProfile.age}
                      onChange={(e) => saveMyProfile({ ...myProfile, age: parseInt(e.target.value) || 18 })}
                      className="w-full bg-[#1a1a1b] border border-[#343536] focus:border-[#1d9bf0] focus:outline-none rounded-sm text-xs px-3.5 py-2.5 text-white transition-all"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Gender field */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{language === 'pt' ? 'Gênero' : 'Gender'}</label>
                    <select 
                      value={myProfile.gender}
                      onChange={(e) => saveMyProfile({ ...myProfile, gender: e.target.value })}
                      className="w-full bg-[#1a1a1b] border border-[#343536] hover:border-gray-500 rounded-sm text-xs px-3.5 py-2.5 text-white focus:outline-none focus:ring-1 focus:ring-[#1d9bf0] cursor-pointer"
                    >
                      <option value="Feminino">{language === 'pt' ? 'Feminino' : 'Female'}</option>
                      <option value="Masculino">{language === 'pt' ? 'Masculino' : 'Male'}</option>
                    </select>
                  </div>

                  {/* Looking for field */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{language === 'pt' ? 'O que busca?' : 'Looking For?'}</label>
                    <select 
                      value={myProfile.looking_for}
                      onChange={(e) => saveMyProfile({ ...myProfile, looking_for: e.target.value as any })}
                      className="w-full bg-[#1a1a1b] border border-[#343536] hover:border-gray-500 rounded-sm text-xs px-3.5 py-2.5 text-white focus:outline-none focus:ring-1 focus:ring-[#1d9bf0] cursor-pointer"
                    >
                      <option value="both">{language === 'pt' ? 'Dating & Amigos' : 'Dating & Friends'}</option>
                      <option value="dating">{language === 'pt' ? 'Apenas Dating / Namoro' : 'Romance / Dating Only'}</option>
                      <option value="friendship">{language === 'pt' ? 'Apenas Novas Amizades' : 'Friendship Only'}</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Origin field */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{language === 'pt' ? 'País de Origem' : 'Country of Origin'}</label>
                    <input 
                      type="text" 
                      value={myProfile.origin}
                      placeholder="Brasil, Portugal, Angola..."
                      onChange={(e) => saveMyProfile({ ...myProfile, origin: e.target.value })}
                      className="w-full bg-[#1a1a1b] border border-[#343536] focus:border-[#1d9bf0] focus:outline-none rounded-sm text-xs px-3.5 py-2.5 text-white transition-all"
                    />
                  </div>

                  {/* Destination field */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{language === 'pt' ? 'Localização Atual' : 'Current Location'}</label>
                    <input 
                      type="text" 
                      value={myProfile.current_location}
                      placeholder="Lisboa, Toronto, Dublin..."
                      onChange={(e) => saveMyProfile({ ...myProfile, current_location: e.target.value })}
                      className="w-full bg-[#1a1a1b] border border-[#343536] focus:border-[#1d9bf0] focus:outline-none rounded-sm text-xs px-3.5 py-2.5 text-white transition-all"
                    />
                  </div>
                </div>

                {/* Bio text field */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{language === 'pt' ? 'Sua Biografia / Apresentação' : 'Your Bio / Presentation'}</label>
                  <textarea 
                    rows={4}
                    value={myProfile.bio}
                    placeholder={language === 'pt' ? 'Fale um pouco sobre você, seu trabalho, o que gosta de fazer no final de semana e o tipo de pessoa que gostaria de encontrar...' : 'Tell us a bit about yourself, your work, what you like doing on weekends, and what kind of connections you would like to make...'}
                    onChange={(e) => saveMyProfile({ ...myProfile, bio: e.target.value })}
                    className="w-full bg-[#1a1a1b] border border-[#343536] focus:border-[#1d9bf0] focus:outline-none rounded-sm text-xs px-3.5 py-2.5 text-white transition-all resize-none leading-relaxed"
                  />
                </div>

                {/* Social media connections */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest flex items-center gap-1.5">
                      <Instagram size={12} className="text-[#1d9bf0]" />
                      Instagram (Opcional)
                    </label>
                    <input 
                      type="text" 
                      value={myProfile.instagram}
                      placeholder="@seu_perfil"
                      onChange={(e) => saveMyProfile({ ...myProfile, instagram: e.target.value })}
                      className="w-full bg-[#1a1a1b] border border-[#343536] focus:border-[#1d9bf0] focus:outline-none rounded-sm text-xs px-3.5 py-2.5 text-white transition-all"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest flex items-center gap-1.5">
                      <Send size={12} className="text-[#1d9bf0] rotate-45" />
                      WhatsApp (Opcional)
                    </label>
                    <input 
                      type="text" 
                      value={myProfile.whatsapp}
                      placeholder="+55 11 99999-9999"
                      onChange={(e) => saveMyProfile({ ...myProfile, whatsapp: e.target.value })}
                      className="w-full bg-[#1a1a1b] border border-[#343536] focus:border-[#1d9bf0] focus:outline-none rounded-sm text-xs px-3.5 py-2.5 text-white transition-all"
                    />
                  </div>
                </div>

                {/* Photo URL selection (Simulated custom avatar) */}
                <div className="space-y-1.5 pt-2">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{language === 'pt' ? 'URL da Imagem de Perfil' : 'Profile Image URL'}</label>
                  <input 
                    type="text" 
                    value={myProfile.avatar}
                    placeholder="Cole um link de imagem do Unsplash ou mantenha o do Google"
                    onChange={(e) => saveMyProfile({ ...myProfile, avatar: e.target.value })}
                    className="w-full bg-[#1a1a1b] border border-[#343536] focus:border-[#1d9bf0] focus:outline-none rounded-sm text-xs px-3.5 py-2.5 text-white transition-all"
                  />
                </div>

                {/* Interests Tag manager */}
                <div className="space-y-2 pt-2">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">
                    {language === 'pt' ? 'Interesses & Hobbies' : 'Interests & Hobbies'}
                  </label>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {myProfile.interests.map(tag => (
                      <span 
                        key={tag} 
                        className="text-[9px] bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 text-[#1d9bf0] px-3 py-1 rounded-sm flex items-center gap-1 font-black uppercase tracking-wider"
                      >
                        #{tag}
                        <button type="button" onClick={() => handleRemoveInterest(tag)} className="hover:text-white transition-colors">
                          <X size={10} />
                        </button>
                      </span>
                    ))}
                  </div>

                  <div className="flex gap-2">
                    <input 
                      type="text" 
                      placeholder={language === 'pt' ? 'Adicionar interesse (ex: Futebol, Café, Livros)' : 'Add interest...'}
                      value={newInterest}
                      onChange={(e) => setNewInterest(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddInterest(); } }}
                      className="flex-1 bg-[#1a1a1b] border border-[#343536] focus:border-[#1d9bf0] focus:outline-none rounded-sm text-xs px-3 py-1.5 text-white transition-all"
                    />
                    <button 
                      type="button" 
                      onClick={handleAddInterest}
                      className="px-4 py-1.5 bg-[#1d9bf0] hover:bg-[#1a8cd8] text-black rounded-sm text-[10px] font-black uppercase tracking-wider transition-colors flex items-center gap-1"
                    >
                      <Plus size={12} />
                      {language === 'pt' ? 'Adicionar' : 'Add'}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Col: Interactive Live Preview Card */}
            <div className="lg:col-span-5 space-y-6">
              {/* Profile Card Preview */}
              <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-4 shadow-md space-y-4">
                <span className="text-[9px] font-black uppercase tracking-[0.15em] text-[#1d9bf0] bg-[#1d9bf0]/10 px-2.5 py-1 rounded-sm border border-[#1d9bf0]/20 italic">
                  {language === 'pt' ? 'Visualização em Tempo Real' : 'Live Card Preview'}
                </span>

                <div className="bg-[#111111] border border-[#343536] rounded-sm overflow-hidden flex flex-col justify-between">
                  <div className="relative aspect-[4/3] bg-[#222]">
                    {myProfile.avatar ? (
                      <img 
                        src={myProfile.avatar} 
                        alt={myProfile.name} 
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-gray-600 space-y-2">
                        <User size={48} />
                        <span className="text-xs">{language === 'pt' ? 'Nenhuma foto carregada' : 'No photo uploaded'}</span>
                      </div>
                    )}
                    
                    <div className="absolute inset-0 bg-gradient-to-t from-[#111111] via-transparent to-black/35" />

                    <div className="absolute top-3 left-3 flex flex-col gap-1.5">
                      <span className="px-2.5 py-0.5 rounded-sm text-[9px] font-black bg-black/60 border border-[#343536] text-white flex items-center gap-1">
                        🌍 {myProfile.origin}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-sm text-[9px] font-black bg-black/60 border border-[#343536] text-[#1d9bf0] flex items-center gap-1">
                        <MapPin size={9} /> {myProfile.current_location}
                      </span>
                    </div>

                    <div className="absolute bottom-3 right-3">
                      {myProfile.looking_for === 'dating' && (
                        <span className="px-2.5 py-0.5 rounded-sm text-[8px] font-black uppercase bg-[#1d9bf0] text-black flex items-center gap-1">
                          <Heart size={9} className="fill-white" />
                          {language === 'pt' ? 'Dating' : 'Dating'}
                        </span>
                      )}
                      {myProfile.looking_for === 'friendship' && (
                        <span className="px-2.5 py-0.5 rounded-sm text-[8px] font-black uppercase bg-blue-600 text-black flex items-center gap-1">
                          <Users size={9} />
                          {language === 'pt' ? 'Amizade' : 'Friendship'}
                        </span>
                      )}
                      {myProfile.looking_for === 'both' && (
                        <span className="px-2.5 py-0.5 rounded-sm text-[8px] font-black uppercase bg-[#1d9bf0] text-black flex items-center gap-1">
                          <Sparkles size={9} />
                          {language === 'pt' ? 'Amor & Amigos' : 'Love & Friends'}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="p-4 space-y-2">
                    <div className="flex items-baseline justify-between">
                      <h4 className="font-black text-sm uppercase tracking-wide text-white italic">
                        {myProfile.name}, <span className="font-medium text-gray-300 not-italic">{myProfile.age}</span>
                      </h4>
                      <span className="text-gray-500 text-[10px] font-bold uppercase tracking-wider">{myProfile.gender}</span>
                    </div>

                    <p className="text-xs text-gray-400 leading-relaxed min-h-[40px] italic">
                      "{myProfile.bio || (language === 'pt' ? 'Escreva algo cativante...' : 'Write something captivating...')}"
                    </p>

                    <div className="flex flex-wrap gap-1 pt-2">
                      {myProfile.interests.map(tag => (
                        <span key={tag} className="text-[9px] bg-[#272729] text-gray-300 px-2 py-0.5 rounded-sm border border-[#343536] font-medium">
                          #{tag}
                        </span>
                      ))}
                    </div>

                    {/* Social networks check indicators */}
                    <div className="mt-4 pt-3 border-t border-[#343536] flex gap-2 justify-end">
                      {myProfile.instagram && (
                        <span className="text-[9px] text-[#1d9bf0] bg-[#1d9bf0]/5 px-2 py-1 rounded-sm border border-[#1d9bf0]/20 flex items-center gap-1 font-bold">
                          <Instagram size={9} /> {myProfile.instagram}
                        </span>
                      )}
                      {myProfile.whatsapp && (
                        <span className="text-[9px] text-[#1d9bf0] bg-[#1d9bf0]/5 px-2 py-1 rounded-sm border border-[#1d9bf0]/10 flex items-center gap-1 font-bold">
                          <Send size={9} className="rotate-45" /> WhatsApp
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Completeness index box */}
              <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-4 shadow-md space-y-4">
                <h3 className="text-[10px] font-black text-gray-400 uppercase tracking-widest flex items-center gap-1.5">
                  <Bookmark size={12} className="text-[#1d9bf0]" />
                  {language === 'pt' ? 'Completude do Perfil' : 'Profile Completeness'}
                </h3>

                <div className="flex items-center gap-4">
                  <div className="relative w-16 h-16 flex items-center justify-center">
                    {/* SVG Circle progress */}
                    <svg className="w-full h-full -rotate-90">
                      <circle 
                        cx="32" 
                        cy="32" 
                        r="28" 
                        className="stroke-white/5 fill-transparent stroke-2" 
                      />
                      <circle 
                        cx="32" 
                        cy="32" 
                        r="28" 
                        className="stroke-[#1d9bf0] fill-transparent stroke-2 transition-all duration-500" 
                        strokeDasharray={175.9}
                        strokeDashoffset={175.9 - (175.9 * calculateCompleteness()) / 100}
                      />
                    </svg>
                    <span className="absolute font-black text-xs text-white">
                      {calculateCompleteness()}%
                    </span>
                  </div>

                  <div className="space-y-1">
                    <h4 className="text-xs font-black text-gray-200 uppercase tracking-wider">
                      {calculateCompleteness() === 100 
                        ? (language === 'pt' ? 'Perfil 100% Irresistível! ✨' : '100% Irresistible Profile! ✨')
                        : (language === 'pt' ? 'Melhore sua visibilidade!' : 'Increase your visibility!')}
                    </h4>
                    <p className="text-[11px] text-gray-400 leading-relaxed">
                      {language === 'pt' 
                        ? 'Perfis com bio detalhada, foto e pelo menos 3 interesses aumentam as chances de matches em até 300%.' 
                        : 'Profiles with a detailed bio, photo, and at least 3 interests boost match chances by up to 300%.'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      </div>
    </div>
  );
}
