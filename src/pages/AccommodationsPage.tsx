import React, { useState, useEffect } from 'react';
import { Search, MapPin, Bed, Bath, Home, Plus, Filter, Loader2, Heart, Share2, Info, CheckCircle2, Building2, Globe, DollarSign, ArrowRight, FileText, Camera, Trash2, MessageSquare, X, Send, AlertTriangle, Bookmark } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import { motion, AnimatePresence } from 'motion/react';
import { Link, useParams } from 'react-router-dom';
import { AccommodationCardSkeleton, Skeleton } from '../components/ui/Skeleton';

interface Accommodation {
  id: string;
  created_at: string;
  owner_id: string;
  title: string;
  description: string;
  price: number;
  currency: string;
  location_country: string;
  location_city: string;
  property_type: string;
  rooms: number;
  bathrooms: number;
  images: string[];
  amenities: string[];
  expenses_included: boolean;
  rental_contract: boolean;
  security_deposit: number;
  status: 'pending' | 'active' | 'rejected';
  contact_email: string;
  contact_phone: string;
  profiles?: {
    full_name: string;
    avatar_url: string;
  };
}

export function AccommodationsPage() {
  const { id: accId } = useParams();
  const [accommodations, setAccommodations] = useState<Accommodation[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedType, setSelectedType] = useState('all');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedAccommodation, setSelectedAccommodation] = useState<Accommodation | null>(null);
  const [session, setSession] = useState<any>(null);
  const [savedAccIds, setSavedAccIds] = useState<Set<string>>(new Set());
  const { t } = useLanguage();
  const { addToast } = useToast();

  useEffect(() => {
    if (accId && accommodations.length > 0) {
      const acc = accommodations.find(a => a.id === accId);
      if (acc) setSelectedAccommodation(acc);
    }
  }, [accId, accommodations]);

  useEffect(() => {
    const init = async () => {
      try {
        setLoading(true);
        const { data: { session } } = await supabase.auth.getSession();
        setSession(session);

        const promises = [
          supabase
            .from('accommodations')
            .select(`
              *,
              profiles:owner_id(full_name, avatar_url)
            `)
            .eq('status', 'active')
            .order('created_at', { ascending: false })
        ];

        if (session) {
          promises.push(
            supabase
              .from('saved_items')
              .select('accommodation_id')
              .eq('user_id', session.user.id)
              .eq('item_type', 'accommodation')
          );
        }

        const [accRes, savedRes] = await Promise.all(promises as any[]);

        if (accRes.error) throw accRes.error;
        setAccommodations(accRes.data || []);

        if (savedRes && !savedRes.error) {
          setSavedAccIds(new Set(savedRes.data?.map((s: any) => s.accommodation_id) || []));
        }
      } catch (err) {
        console.error('Error initializing accommodations page:', err);
      } finally {
        setLoading(false);
      }
    };

    init();
  }, []);

  const fetchSavedAccommodations = async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from('saved_items')
        .select('accommodation_id')
        .eq('user_id', userId)
        .eq('item_type', 'accommodation');
      
      if (error) throw error;
      setSavedAccIds(new Set(data?.map(s => s.accommodation_id) || []));
    } catch (err) {
      console.error('Error fetching saved accommodations:', err);
    }
  };

  const handleToggleSaveAcc = async (accId: string) => {
    if (!session) {
      addToast(t('loginRequiredToSave'), 'warning');
      return;
    }

    try {
      if (savedAccIds.has(accId)) {
        const { error } = await supabase
          .from('saved_items')
          .delete()
          .eq('user_id', session.user.id)
          .eq('accommodation_id', accId)
          .eq('item_type', 'accommodation');
        
        if (error) throw error;
        setSavedAccIds(prev => {
          const next = new Set(prev);
          next.delete(accId);
          return next;
        });
      } else {
        const { error } = await supabase
          .from('saved_items')
          .insert({
            user_id: session.user.id,
            accommodation_id: accId,
            item_type: 'accommodation'
          });
        
        if (error) throw error;
        setSavedAccIds(prev => new Set(prev).add(accId));
      }
    } catch (err) {
      console.error('Error toggling save accommodation:', err);
    }
  };

  const fetchAccommodations = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('accommodations')
        .select(`
          *,
          profiles:owner_id(full_name, avatar_url)
        `)
        .eq('status', 'active')
        .order('created_at', { ascending: false });

      if (error) throw error;
      setAccommodations(data || []);
    } catch (err) {
      console.error('Error fetching accommodations:', err);
    } finally {
      setLoading(false);
    }
  };

  const filteredAccommodations = accommodations.filter(acc => {
    const matchesSearch = 
      acc.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      acc.location_city.toLowerCase().includes(searchTerm.toLowerCase()) ||
      acc.location_country.toLowerCase().includes(searchTerm.toLowerCase());
    
    const matchesType = selectedType === 'all' || acc.property_type === selectedType;
    
    return matchesSearch && matchesType;
  });

  return (
    <div className="min-h-screen bg-[#0a0a0b] pb-20 text-white">
      <div className="max-w-7xl mx-auto px-4 relative z-10">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12 py-8 border-b border-[#343536]">
          <div className="flex items-center gap-6">
            <div className="w-16 h-16 bg-[#1d9bf0]/10 rounded-sm flex items-center justify-center border border-[#1d9bf0]/20">
              <Home size={32} className="text-[#1d9bf0]" />
            </div>
            <div>
              <h1 className="text-[15px] font-black uppercase tracking-widest text-white mb-2 italic">
                {t('accommodations')}
              </h1>
              <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest italic leading-relaxed">
                {t('findHomeDesc')}
              </p>
            </div>
          </div>
          {session && (
            <button 
              onClick={() => setShowCreateModal(true)}
              className="px-8 py-4 bg-milk text-slate-900 font-black text-[10px] uppercase tracking-widest rounded-sm hover:opacity-90 transition-all flex items-center gap-3 italic shadow-lg"
            >
              <Plus size={18} />
              {t('postRoom')}
            </button>
          )}
        </div>

        {/* Search and Filters */}
        <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-4 flex flex-col md:flex-row gap-4 items-center justify-between shadow-md mb-12">
          <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
            <span className="text-gray-400 text-xs font-bold flex items-center gap-1.5 bg-[#272729] px-3 py-1.5 rounded-sm border border-[#343536]">
              <Filter size={13} className="text-[#1d9bf0]" />
              {t('filters') || 'Filtrar por:'}
            </span>
            
            {/* Property Type Filter */}
            <select 
              value={selectedType} 
              onChange={(e) => setSelectedType(e.target.value)}
              className="bg-[#1a1a1b] border border-[#343536] hover:border-gray-500 rounded-sm text-xs px-3 py-1.5 text-white focus:outline-none focus:ring-1 focus:ring-[#1d9bf0] cursor-pointer"
            >
              <option value="all">{t('all') || 'Todos'}</option>
              <option value="apartment">{t('apartment') || 'Apartamento'}</option>
              <option value="house">{t('house') || 'Casa'}</option>
              <option value="studio">{t('studio') || 'Estúdio'}</option>
              <option value="shared_room">{t('sharedRoom') || 'Quarto Partilhado'}</option>
            </select>
          </div>

          {/* Search Bar */}
          <div className="relative w-full md:w-72">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input 
              type="text" 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('searchAccommodations') || 'Pesquisar alojamentos...'}
              className="w-full bg-[#1a1a1b] border border-[#343536] hover:border-gray-500 focus:border-[#1d9bf0] focus:outline-none rounded-sm text-xs pl-9 pr-3 py-1.5 text-white transition-all placeholder:text-gray-500"
            />
            {searchTerm && (
              <button onClick={() => setSearchTerm('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white">
                <X size={12} />
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 relative z-20">
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-8">
            {Array.from({ length: 6 }).map((_, i) => (
              <AccommodationCardSkeleton key={i} />
            ))}
          </div>
        ) : filteredAccommodations.length === 0 ? (
          <div className="py-24 text-center flex flex-col items-center justify-center bg-[#1a1a1b] rounded-sm border border-dashed border-[#343536]">
            <div className="w-16 h-16 rounded-sm bg-[#272729] border border-[#343536] flex items-center justify-center text-[#818384] mb-6 opacity-40">
              <Home size={40} />
            </div>
            <h3 className="text-xl font-black text-white mb-2 uppercase tracking-widest italic">{t('noAccommodationsFound')}</h3>
            <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest opacity-70 italic">{t('tryDifferentSearchDesc')}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-8">
            {filteredAccommodations.map((acc, index) => (
              <motion.div 
                key={acc.id}
                layout
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.05 }}
                className="group bg-[#1a1a1b] rounded-sm overflow-hidden border border-[#343536] hover:border-[#1d9bf0]/30 transition-all duration-300 flex flex-col shadow-sm"
              >
                {/* Image Container */}
                <div className="relative h-64 overflow-hidden">
                  <img 
                    src={acc.images?.[0] || 'https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&q=80&w=800'} 
                    alt={acc.title} 
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    referrerPolicy="no-referrer"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#1a1a1b] via-transparent to-transparent opacity-40" />
                  
                  <div className="absolute top-4 left-4">
                    <span className="bg-[#1d9bf0] text-black text-[9px] font-black uppercase tracking-widest px-3 py-1.5 rounded-sm border border-[#1d9bf0]/20 italic">
                      {t(acc.property_type)}
                    </span>
                  </div>
                  
                  <div className="absolute top-4 right-4 flex gap-2">
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleSaveAcc(acc.id);
                      }}
                      className={cn(
                        "p-2.5 backdrop-blur-md rounded-sm transition-all active:scale-90 border",
                        savedAccIds.has(acc.id) 
                          ? "bg-[#1d9bf0] border-[#1d9bf0] text-black" 
                          : "bg-black/40 border-[#343536] text-white hover:bg-black/60"
                      )}
                    >
                      <Bookmark size={18} className={cn(savedAccIds.has(acc.id) && "fill-current")} />
                    </button>
                    <button className="p-2.5 bg-black/40 backdrop-blur-md border border-[#343536] rounded-sm text-white hover:bg-black/60 transition-all active:scale-90">
                      <Share2 size={18} />
                    </button>
                  </div>
                  
                  <div className="absolute bottom-4 left-4 right-4">
                    <div className="flex items-baseline gap-2">
                       <div className="bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-sm border border-[#343536]">
                        <span className="text-xl font-black text-white">{acc.currency} {acc.price}</span>
                        <span className="text-white/70 text-[9px] font-black uppercase tracking-widest ml-1">/ {t('month')}</span>
                       </div>
                    </div>
                  </div>
                </div>

                {/* Content */}
                <div className="p-6 flex-grow flex flex-col justify-between">
                  <div>
                    <div className="flex items-center gap-2 text-[#1d9bf0] text-[9px] font-black uppercase tracking-widest mb-3 italic">
                      <MapPin size={14} />
                      <span>{acc.location_city}, {acc.location_country}</span>
                    </div>
                    <h3 className="text-[14px] font-black mb-5 line-clamp-1 group-hover:text-[#1d9bf0] transition-colors uppercase tracking-widest text-white italic">
                      {acc.title}
                    </h3>
                    
                    <div className="flex items-center justify-between mb-6 text-[#818384] bg-[#272729] rounded-sm p-4 border border-[#343536]">
                      <div className="flex flex-col items-center gap-1.5">
                        <Bed size={18} className="text-[#1d9bf0]" />
                        <span className="text-[9px] font-black uppercase tracking-widest">{acc.rooms} {t('rooms')}</span>
                      </div>
                      <div className="h-6 w-[1px] bg-[#343536]" />
                      <div className="flex flex-col items-center gap-1.5">
                        <Bath size={18} className="text-[#1d9bf0]" />
                        <span className="text-[9px] font-black uppercase tracking-widest">{acc.bathrooms} {t('bathrooms')}</span>
                      </div>
                      <div className="h-6 w-[1px] bg-[#343536]" />
                      <div className="flex flex-col items-center gap-1.5">
                        <Building2 size={18} className="text-[#1d9bf0]" />
                        <span className="text-[9px] font-black uppercase tracking-widest">85m²</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-sm bg-[#1a1a1b] border border-[#343536] overflow-hidden shadow-inner">
                        <Avatar src={acc.profiles?.avatar_url} className="w-full h-full" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-bold text-white/80 truncate italic">{acc.profiles?.full_name}</p>
                        <p className="text-[7px] font-black text-[#818384] uppercase tracking-widest opacity-80 italic">Anunciante</p>
                      </div>
                    </div>
                    <button 
                      className="px-4 py-3 bg-[#272729] border border-[#343536] hover:bg-[#343536] text-white font-black text-[9px] uppercase tracking-widest rounded-sm transition-all flex items-center gap-2 active:scale-95 italic" 
                      onClick={() => setSelectedAccommodation(acc)}
                    >
                      {t('viewDetails')}
                      <ArrowRight size={14} />
                    </button>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </div>

      {/* Accommodation Detail Modal */}
      <AnimatePresence>
        {selectedAccommodation && (
          <AccommodationDetailModal 
            accommodation={selectedAccommodation} 
            onClose={() => setSelectedAccommodation(null)} 
          />
        )}
      </AnimatePresence>

      {/* Create Accommodation Modal */}
      <AnimatePresence>
        {showCreateModal && (
          <CreateAccommodationModal 
            onClose={() => setShowCreateModal(false)} 
            onSuccess={() => {
              setShowCreateModal(false);
              fetchAccommodations();
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function AccommodationDetailModal({ accommodation, onClose }: { accommodation: Accommodation; onClose: () => void }) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [activeImage, setActiveImage] = useState(0);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [showChat, setShowChat] = useState(false);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;

    try {
      setSending(true);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        addToast(t('signInToAccessFeatures'), 'warning');
        return;
      }

      const { error } = await supabase
        .from('direct_messages')
        .insert({
          sender_id: session.user.id,
          receiver_id: accommodation.owner_id,
          content: message.trim(),
          accommodation_id: accommodation.id
        });

      if (error) throw error;
      
      addToast(t('messageSent'), 'success');
      setMessage('');
      setShowChat(false);
    } catch (err) {
      console.error('Error sending message:', err);
      addToast(t('errorSendingMessage'), 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <motion.div 
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/90 backdrop-blur-md"
      />
      <motion.div 
        initial={{ opacity: 0, scale: 0.9, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.9, y: 20 }}
        className="relative w-full max-w-5xl bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden max-h-[90vh] flex flex-col md:flex-row shadow-2xl"
      >
        <button 
          onClick={onClose}
          className="absolute top-4 right-4 z-10 p-2 bg-black/50 hover:bg-black/80 text-white rounded-sm transition-all border border-transparent hover:border-[#343536]"
        >
          <X size={24} />
        </button>

        {/* Left Side: Photos */}
        <div className="w-full md:w-3/5 bg-black flex flex-col">
          <div className="flex-1 relative overflow-hidden flex items-center justify-center">
            <AnimatePresence mode="wait">
              <motion.img 
                key={activeImage}
                src={accommodation.images?.[activeImage] || 'https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&q=80&w=1200'}
                initial={{ opacity: 0, scale: 1.05 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={{ duration: 0.3 }}
                className="max-w-full max-h-full object-contain"
              />
            </AnimatePresence>
          </div>
          
          {accommodation.images && accommodation.images.length > 1 && (
            <div className="p-4 bg-black/50 backdrop-blur-md flex gap-2 overflow-x-auto no-scrollbar">
              {accommodation.images.map((img, idx) => (
                <button 
                  key={idx}
                  onClick={() => setActiveImage(idx)}
                  className={cn(
                    "w-20 h-20 rounded-sm overflow-hidden flex-shrink-0 border transition-all",
                    activeImage === idx ? "border-[#1d9bf0] scale-105" : "border-transparent opacity-50 hover:opacity-100"
                  )}
                >
                  <img src={img} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right Side: Details */}
        <div className="w-full md:w-2/5 p-8 overflow-y-auto custom-scrollbar flex flex-col bg-[#1a1a1b]">
          <div className="flex-1">
            <div className="flex items-center gap-2 text-[#1d9bf0] text-[9px] font-black uppercase tracking-widest mb-4 italic">
              <MapPin size={14} />
              <span>{accommodation.location_city}, {accommodation.location_country}</span>
            </div>
            
            <h2 className="text-[18px] font-black mb-4 tracking-widest uppercase text-white italic leading-snug">{accommodation.title}</h2>
            
            <div className="flex items-baseline gap-2 mb-8">
              <span className="text-2xl font-black text-white italic">{accommodation.currency} {accommodation.price}</span>
              <span className="text-[#818384] text-[9px] font-black uppercase tracking-widest ml-1 italic">/ {t('month')}</span>
            </div>

            <div className="grid grid-cols-2 gap-4 mb-8">
              <div className="p-4 bg-[#272729] rounded-sm border border-[#343536] flex flex-col items-center text-center">
                <Bed className="text-[#1d9bf0] mb-2" size={20} />
                <span className="text-[9px] font-black uppercase tracking-widest text-[#818384] italic">{accommodation.rooms} {t('rooms')}</span>
              </div>
              <div className="p-4 bg-[#272729] rounded-sm border border-[#343536] flex flex-col items-center text-center">
                <Bath className="text-[#1d9bf0] mb-2" size={20} />
                <span className="text-[9px] font-black uppercase tracking-widest text-[#818384] italic">{accommodation.bathrooms} {t('bathrooms')}</span>
              </div>
              <div className="p-4 bg-[#272729] rounded-sm border border-[#343536] flex flex-col items-center text-center">
                <CheckCircle2 className={cn("mb-2", accommodation.expenses_included ? "text-[#1d9bf0]" : "text-[#818384]")} size={20} />
                <span className="text-[9px] font-black uppercase tracking-widest text-[#818384] italic">{t('expensesIncluded')}</span>
                <span className="text-[8px] uppercase font-black text-[#818384] opacity-80 italic mt-0.5">{accommodation.expenses_included ? t('yes') : t('no')}</span>
              </div>
              <div className="p-4 bg-[#272729] rounded-sm border border-[#343536] flex flex-col items-center text-center">
                <FileText className={cn("mb-2", accommodation.rental_contract ? "text-[#1d9bf0]" : "text-[#818384]")} size={20} />
                <span className="text-[9px] font-black uppercase tracking-widest text-[#818384] italic">{t('rentalContract')}</span>
                <span className="text-[8px] uppercase font-black text-[#818384] opacity-80 italic mt-0.5">{accommodation.rental_contract ? t('yes') : t('no')}</span>
              </div>
            </div>

            {accommodation.security_deposit && (
              <div className="mb-8 p-4 bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 rounded-sm flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <DollarSign className="text-[#1d9bf0]" size={18} />
                  <span className="text-[9px] font-black uppercase tracking-widest text-[#1d9bf0] italic">{t('securityDeposit')}</span>
                </div>
                <span className="font-black text-[12px] uppercase tracking-widest text-white italic">{accommodation.currency} {accommodation.security_deposit}</span>
              </div>
            )}

            <div className="mb-8 border-t border-[#343536] pt-6">
              <h4 className="text-[10px] font-black uppercase tracking-widest text-[#818384] mb-4 italic">{t('description')}</h4>
              <p className="text-[#818384] text-[11px] font-semibold tracking-wide leading-relaxed whitespace-pre-wrap italic">
                {accommodation.description}
              </p>
            </div>

            <div className="mb-8 border-t border-[#343536] pt-6">
              <h4 className="text-[10px] font-black uppercase tracking-widest text-[#818384] mb-4 italic">{t('amenities')}</h4>
              <div className="flex flex-wrap gap-2">
                {accommodation.amenities && accommodation.amenities.length > 0 ? (
                  accommodation.amenities.map((item, idx) => (
                    <span key={idx} className="px-3 py-1.5 bg-[#272729] border border-[#343536] rounded-sm text-[8px] font-black uppercase tracking-widest text-[#818384] italic">
                      {item}
                    </span>
                  ))
                ) : (
                  <span className="text-[9px] font-black uppercase tracking-widest text-[#818384] italic opacity-50">{t('noAmenities')}</span>
                )}
              </div>
            </div>
          </div>

          {/* Contact Section */}
          <div className="mt-auto pt-8 border-t border-[#343536]">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-sm bg-[#1a1a1b] border border-[#343536] overflow-hidden">
                  <Avatar src={accommodation.profiles?.avatar_url} className="w-full h-full" />
                </div>
                <div>
                  <h5 className="text-[11px] font-black uppercase tracking-widest text-white italic">{accommodation.profiles?.full_name}</h5>
                  <p className="text-[8px] text-[#818384] font-black uppercase tracking-widest italic">{t('owner')}</p>
                </div>
              </div>
            </div>

            <AnimatePresence>
              {showChat ? (
                <motion.form 
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 10 }}
                  onSubmit={handleSendMessage}
                  className="space-y-4"
                >
                  <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-sm flex gap-3">
                    <AlertTriangle className="text-amber-500 shrink-0" size={16} />
                    <p className="text-[9px] text-amber-500/80 leading-tight font-black uppercase tracking-widest italic">
                      {t('chatWarning')}
                    </p>
                  </div>
                  <div className="relative">
                    <textarea 
                      required
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder={t('typeMessage')}
                      className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm py-4 px-4 text-[10px] font-black uppercase tracking-widest text-white focus:outline-none focus:ring-1 focus:ring-[#1d9bf0]/50 focus:border-[#1d9bf0] resize-none h-32 italic placeholder-[#818384]"
                    />
                    <button 
                      type="submit"
                      disabled={sending || !message.trim()}
                      className="absolute bottom-4 right-4 p-2.5 bg-[#1d9bf0] text-black rounded-sm hover:opacity-90 disabled:opacity-50 transition-all font-black text-[10px] uppercase tracking-widest italic"
                    >
                      {sending ? <Loader2 className="animate-spin" size={16} /> : <Send size={16} />}
                    </button>
                  </div>
                  <button 
                    type="button"
                    onClick={() => setShowChat(false)}
                    className="w-full py-2 text-[9px] font-black uppercase tracking-widest text-[#818384] hover:text-white transition-colors italic"
                  >
                    {t('cancel')}
                  </button>
                </motion.form>
              ) : (
                <button 
                  onClick={() => setShowChat(true)}
                  className="w-full py-3 bg-[#1d9bf0] hover:opacity-90 text-black rounded-sm font-black text-[10px] uppercase tracking-widest transition-all flex items-center justify-center gap-2 italic"
                >
                  <MessageSquare size={18} />
                  {t('contactOwner')}
                </button>
              )}
            </AnimatePresence>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

function CreateAccommodationModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: () => void }) {
  const [loading, setLoading] = useState(false);
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    price: '',
    currency: 'EUR',
    location_country: '',
    location_city: '',
    property_type: 'apartment',
    rooms: '1',
    bathrooms: '1',
    contact_email: '',
    contact_phone: '',
    images: [] as string[],
    amenities: [] as string[],
    security_deposit: '',
    expenses_included: false,
    rental_contract: false
  });

  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const files = Array.from(e.target.files);
      if (selectedFiles.length + files.length > 5) {
        addToast(t('maxImagesWarning'), 'warning');
        return;
      }
      setSelectedFiles([...selectedFiles, ...files]);
    }
  };

  const removeFile = (index: number) => {
    setSelectedFiles(selectedFiles.filter((_, i) => i !== index));
  };

  const uploadImages = async (accommodationId: string) => {
    const urls: string[] = [];
    for (const file of selectedFiles) {
      const fileExt = file.name.split('.').pop();
      const fileName = `${accommodationId}/${Math.random()}.${fileExt}`;
      const filePath = `${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('accommodation-photos')
        .upload(filePath, file);

      if (uploadError) {
        console.error('Error uploading image:', uploadError);
        continue;
      }

      const { data: { publicUrl } } = supabase.storage
        .from('accommodation-photos')
        .getPublicUrl(filePath);
      
      urls.push(publicUrl);
    }
    return urls;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setLoading(true);
      setUploading(true);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Not authenticated');

      // 1. Insert accommodation first to get ID
      const { data: accommodation, error } = await supabase
        .from('accommodations')
        .insert({
          ...formData,
          price: parseFloat(formData.price),
          security_deposit: formData.security_deposit ? parseFloat(formData.security_deposit) : null,
          rooms: parseInt(formData.rooms),
          bathrooms: parseInt(formData.bathrooms),
          owner_id: session.user.id,
          status: 'pending' // Requires admin approval
        })
        .select()
        .single();

      if (error) throw error;

      // 2. Upload images if any
      if (selectedFiles.length > 0) {
        const imageUrls = await uploadImages(accommodation.id);
        
        // 3. Update accommodation with image URLs
        await supabase
          .from('accommodations')
          .update({ images: imageUrls })
          .eq('id', accommodation.id);
        
        // 4. Also insert into accommodation_photos table for better tracking
        const photoInserts = imageUrls.map(url => ({
          accommodation_id: accommodation.id,
          url: url
        }));
        
        await supabase
          .from('accommodation_photos')
          .insert(photoInserts);
      }

      addToast(t('accommodationCreated'), 'success');
      onSuccess();
    } catch (err) {
      console.error('Error creating accommodation:', err);
      addToast(t('errorCreatingAccommodation'), 'error');
    } finally {
      setLoading(false);
      setUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <motion.div 
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/80 backdrop-blur-sm"
      />
      <motion.div 
        initial={{ opacity: 0, scale: 0.98, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.98, y: 10 }}
        className="relative w-full max-w-3xl bg-[#242526] border border-white/10 rounded-md overflow-hidden max-h-[90vh] flex flex-col shadow-2xl"
      >
        <div className="p-5 border-b border-white/10 flex items-center justify-between bg-[#242526]">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-md bg-blue-600/20 flex items-center justify-center">
              <Plus className="text-blue-500" size={16} />
            </div>
            <div>
              <h2 className="text-base font-black uppercase tracking-tight text-white">{t('postAccommodation')}</h2>
              <p className="text-[9px] text-slate-500 font-black uppercase tracking-widest">{t('accommodationFormDesc') || 'Preencha os detalhes do seu imóvel'}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-md transition-colors text-slate-400">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-8 custom-scrollbar bg-[#242526]">
          {/* Basic Info */}
          <div className="space-y-6">
            <h3 className="text-[9px] font-black uppercase tracking-[0.2em] text-blue-500 flex items-center gap-2">
              <Info size={14} />
              {t('basicInfo')}
            </h3>
            <div className="grid grid-cols-1 gap-6">
              <div>
                <label className="block text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">{t('jobTitle') /* Reuse job title or add new */ || 'Título do Anúncio'}</label>
                <input 
                  required
                  type="text"
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  placeholder="Ex: Apartamento T2 Moderno no Centro de Lisboa"
                  className="w-full bg-[#3a3b3c] border border-transparent rounded-md py-2.5 px-4 text-xs font-medium text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all font-bold"
                />
              </div>
              <div>
                <label className="block text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">{t('description')}</label>
                <textarea 
                  required
                  rows={4}
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder="Descreva as características, localização e o que está incluído..."
                  className="w-full bg-[#3a3b3c] border border-transparent rounded-md py-2.5 px-4 text-xs font-medium text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500/50 resize-none transition-all"
                />
              </div>
            </div>
          </div>

          {/* Location & Type */}
          <div className="space-y-6">
            <h3 className="text-[9px] font-black uppercase tracking-[0.2em] text-blue-500 flex items-center gap-2">
              <MapPin size={14} />
              {t('locationAndContact')}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">{t('country')}</label>
                <input 
                  required
                  type="text"
                  value={formData.location_country}
                  onChange={(e) => setFormData({ ...formData, location_country: e.target.value })}
                  placeholder="Ex: Portugal"
                  className="w-full bg-[#3a3b3c] border border-transparent rounded-md py-2.5 px-4 text-xs font-medium text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all"
                />
              </div>
              <div>
                <label className="block text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">{t('jobLocation')}</label>
                <input 
                  required
                  type="text"
                  value={formData.location_city}
                  onChange={(e) => setFormData({ ...formData, location_city: e.target.value })}
                  placeholder="Ex: Lisboa"
                  className="w-full bg-[#3a3b3c] border border-transparent rounded-md py-2.5 px-4 text-xs font-medium text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all"
                />
              </div>
              <div>
                <label className="block text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">{t('propertyType')}</label>
                <select 
                  value={formData.property_type}
                  onChange={(e) => setFormData({ ...formData, property_type: e.target.value })}
                  className="w-full bg-[#3a3b3c] border border-transparent rounded-md py-2.5 px-4 text-xs font-black uppercase tracking-widest text-white focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all"
                >
                  <option value="apartment">{t('apartment')}</option>
                  <option value="house">{t('house')}</option>
                  <option value="studio">{t('studio')}</option>
                  <option value="shared_room">{t('sharedRoom')}</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">{t('rooms')}</label>
                  <input 
                    type="number"
                    min="0"
                    value={formData.rooms}
                    onChange={(e) => setFormData({ ...formData, rooms: e.target.value })}
                    className="w-full bg-[#3a3b3c] border border-transparent rounded-md py-2.5 px-4 text-xs font-black text-white focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all"
                  />
                </div>
                <div>
                  <label className="block text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">{t('bathrooms')}</label>
                  <input 
                    type="number"
                    min="0"
                    value={formData.bathrooms}
                    onChange={(e) => setFormData({ ...formData, bathrooms: e.target.value })}
                    className="w-full bg-[#3a3b3c] border border-transparent rounded-md py-2.5 px-4 text-xs font-black text-white focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Pricing & Contact */}
          <div className="space-y-6">
            <h3 className="text-[9px] font-black uppercase tracking-[0.2em] text-blue-500 flex items-center gap-2">
              <DollarSign size={14} />
              {t('price')} & {t('contact')}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="flex gap-2">
                <div className="flex-1">
                  <label className="block text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">{t('price')}</label>
                  <input 
                    required
                    type="number"
                    value={formData.price}
                    onChange={(e) => setFormData({ ...formData, price: e.target.value })}
                    placeholder="0.00"
                    className="w-full bg-[#3a3b3c] border border-transparent rounded-md py-2.5 px-4 text-xs font-black text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all"
                  />
                </div>
                <div className="flex-1">
                  <label className="block text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">{t('securityDeposit')}</label>
                  <input 
                    type="number"
                    value={formData.security_deposit}
                    onChange={(e) => setFormData({ ...formData, security_deposit: e.target.value })}
                    placeholder="0.00"
                    className="w-full bg-[#3a3b3c] border border-transparent rounded-md py-2.5 px-4 text-xs font-black text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all"
                  />
                </div>
                <div className="w-20">
                  <label className="block text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">{t('currency')}</label>
                  <select 
                    value={formData.currency}
                    onChange={(e) => setFormData({ ...formData, currency: e.target.value })}
                    className="w-full bg-[#3a3b3c] border border-transparent rounded-md py-2.5 px-4 text-xs font-black text-white focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all"
                  >
                    <option value="EUR">EUR</option>
                    <option value="USD">USD</option>
                    <option value="GBP">GBP</option>
                    <option value="BRL">BRL</option>
                    <option value="ZAR">ZAR</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">{t('emailContact')}</label>
                <input 
                  required
                  type="email"
                  value={formData.contact_email}
                  onChange={(e) => setFormData({ ...formData, contact_email: e.target.value })}
                  placeholder="seu@email.com"
                  className="w-full bg-[#3a3b3c] border border-transparent rounded-md py-2.5 px-4 text-xs font-medium text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all font-bold"
                />
              </div>
              <div>
                <label className="block text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">{t('phoneContact')}</label>
                <input 
                  required
                  type="tel"
                  value={formData.contact_phone}
                  onChange={(e) => setFormData({ ...formData, contact_phone: e.target.value })}
                  placeholder="+351 900 000 000"
                  className="w-full bg-[#3a3b3c] border border-transparent rounded-md py-2.5 px-4 text-xs font-medium text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all font-bold"
                />
              </div>
            </div>
          </div>

          {/* Image Upload */}
          <div className="space-y-6">
            <h3 className="text-[9px] font-black uppercase tracking-[0.2em] text-blue-500 flex items-center gap-2">
              <Camera size={14} />
              {t('accommodationPhotos') || 'Imagens do Alojamento'} (Máx. 5)
            </h3>
            
            <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
              {selectedFiles.map((file, index) => (
                <div key={index} className="relative aspect-square bg-[#3a3b3c] rounded-md overflow-hidden border border-white/5 group">
                  <img 
                    src={URL.createObjectURL(file)} 
                    alt={`Preview ${index}`} 
                    className="w-full h-full object-cover"
                  />
                  <button 
                    type="button"
                    onClick={() => removeFile(index)}
                    className="absolute top-2 right-2 p-1.5 bg-[#1d9bf0] text-black rounded-md opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
              
              {selectedFiles.length < 5 && (
                <label className="aspect-square bg-[#3a3b3c] border-2 border-dashed border-white/10 rounded-md flex flex-col items-center justify-center cursor-pointer hover:border-blue-500/50 hover:bg-blue-500/5 transition-all group active:scale-95">
                  <Plus size={20} className="text-slate-500 group-hover:text-blue-500 transition-colors mb-2" />
                  <span className="text-[8px] font-black text-slate-500 group-hover:text-white uppercase tracking-widest transition-colors">{t('add')}</span>
                  <input 
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
              )}
            </div>
          </div>

          {/* Toggles at the end */}
          <div className="space-y-6">
            <h3 className="text-[9px] font-black uppercase tracking-[0.2em] text-blue-500 flex items-center gap-2">
              <CheckCircle2 size={14} />
              {t('services')} & {t('rentalContract')}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="flex items-center justify-between p-4 bg-[#3a3b3c] rounded-md border border-white/5">
                <div className="flex items-center gap-3">
                  <CheckCircle2 size={16} className={formData.expenses_included ? "text-blue-500" : "text-slate-500"} />
                  <span className="text-[10px] font-black uppercase tracking-widest text-white">{t('expensesIncluded')}</span>
                </div>
                <button 
                  type="button"
                  onClick={() => setFormData({ ...formData, expenses_included: !formData.expenses_included })}
                  className={cn(
                    "w-10 h-5 rounded-full transition-all relative",
                    formData.expenses_included ? "bg-blue-600" : "bg-white/10"
                  )}
                >
                  <div className={cn(
                    "absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all shadow-sm",
                    formData.expenses_included ? "right-0.5" : "left-0.5"
                  )} />
                </button>
              </div>

              <div className="flex items-center justify-between p-4 bg-[#3a3b3c] rounded-md border border-white/5">
                <div className="flex items-center gap-3">
                  <FileText size={16} className={formData.rental_contract ? "text-blue-500" : "text-slate-500"} />
                  <span className="text-[10px] font-black uppercase tracking-widest text-white">{t('rentalContract')}</span>
                </div>
                <button 
                  type="button"
                  onClick={() => setFormData({ ...formData, rental_contract: !formData.rental_contract })}
                  className={cn(
                    "w-10 h-5 rounded-full transition-all relative",
                    formData.rental_contract ? "bg-blue-600" : "bg-white/10"
                  )}
                >
                  <div className={cn(
                    "absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all shadow-sm",
                    formData.rental_contract ? "right-0.5" : "left-0.5"
                  )} />
                </button>
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-white/10 flex items-center justify-end gap-3">
            <button 
              type="button"
              onClick={onClose}
              className="px-5 py-2 text-[9px] font-black uppercase tracking-widest hover:bg-white/5 rounded-md transition-colors"
            >
              {t('cancel')}
            </button>
            <button 
              type="submit"
              disabled={loading}
              className="px-8 py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-black rounded-md font-black text-[10px] uppercase tracking-widest transition-all flex items-center gap-2"
            >
              {loading ? <Loader2 className="animate-spin" size={16} /> : <CheckCircle2 size={16} />}
              {t('postAccommodation')}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}
