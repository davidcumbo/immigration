import React, { useState, useEffect } from 'react';
import { Search, MapPin, Bed, Bath, Home, Plus, Filter, Loader2, Heart, Share2, Info, CheckCircle2, Building2, Globe, DollarSign, ArrowRight, FileText, Camera, Trash2, MessageSquare, X, Send, AlertTriangle, Bookmark } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { supabase } from '../lib/supabase';
import { messageApi } from '../lib/socialApi';
import { fetchPublicAccommodation } from '../lib/publicSeoDetail';
import { uploadToR2 } from '../lib/storage';
import { useImageCropper } from '../components/useImageCropper';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import { motion, AnimatePresence } from 'motion/react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useEntityView } from '../lib/recommendations/useEntityView';
import { AccommodationCardSkeleton, Skeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { PageFilterBar, filterSelectClassName } from '../components/ui/PageFilters';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { publicContentQueryOptions } from '../lib/queryOptions';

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
  // Free-text column in the DB; consumers compare against known values.
  status: string;
  contact_email: string;
  contact_phone: string;
  profiles?: {
    full_name: string;
    avatar_url: string;
  };
}

export function AccommodationsPage() {
  const { id: accId } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const accommodationsKey = queryKeys.catalog.accommodations();
  const [accommodations, setAccommodations] = useState<Accommodation[]>(
    () => queryClient.getQueryData<Accommodation[]>(accommodationsKey) || [],
  );
  const [loading, setLoading] = useState(() => !queryClient.getQueryData(accommodationsKey));
  // `?q=` seeds the existing search box, whose predicate already matches location_city and
  // location_country — so a Paths "Find accommodation" action for Porto arrives filtered.
  // Initial value only; clearing it restores the unfiltered list.
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get('q')?.trim() ?? '');
  const [selectedType, setSelectedType] = useState('all');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedAccommodation, setSelectedAccommodation] = useState<Accommodation | null>(null);
  const [session, setSession] = useState<any>(null);
  const [savedAccIds, setSavedAccIds] = useState<Set<string>>(new Set());

  useEntityView('accommodation', selectedAccommodation?.id, 'accommodation');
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
        setLoading(!queryClient.getQueryData(
          accId ? queryKeys.catalog.accommodationDetail(accId) : accommodationsKey,
        ));
        const { data: { session } } = await supabase.auth.getSession();
        setSession(session);

        // Anonymous visitors: `/accommodations` (the list) is no longer public, only
        // `/accommodations/:id` is, so an anonymous caller here always has an accId — and the
        // list query would fail anyway (anon holds no grant on `accommodations`). Go straight
        // to the public single-listing endpoint instead.
        if (!session) {
          if (accId) {
            const publicAcc = await queryClient.fetchQuery({
              ...publicContentQueryOptions(),
              queryKey: queryKeys.catalog.accommodationDetail(accId),
              queryFn: () => fetchPublicAccommodation(accId),
            });
            if (publicAcc) {
              setAccommodations([publicAcc as unknown as Accommodation]);
              setSelectedAccommodation(publicAcc as unknown as Accommodation);
            }
          }
          return;
        }

        const [cachedAccommodations, savedRes] = await Promise.all([
          queryClient.fetchQuery({
            ...publicContentQueryOptions(),
            queryKey: accommodationsKey,
            queryFn: async () => {
              const { data, error } = await supabase
                .from('accommodations')
                .select(`*, profiles:owner_id(full_name, avatar_url)`)
                .eq('status', 'active')
                .order('created_at', { ascending: false });
              if (error) throw error;
              return (data || []) as Accommodation[];
            },
          }),
          supabase
            .from('saved_items')
            .select('accommodation_id')
            .eq('user_id', session.user.id)
            .eq('item_type', 'accommodation')
        ]);

        setAccommodations(cachedAccommodations);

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
  }, [accId, queryClient]);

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

  const fetchAccommodations = async (force = false) => {
    try {
      setLoading(!queryClient.getQueryData(accommodationsKey));
      if (force) await queryClient.invalidateQueries({ queryKey: accommodationsKey });
      const data = await queryClient.fetchQuery({
        ...publicContentQueryOptions(),
        queryKey: accommodationsKey,
        queryFn: async () => {
          const { data, error } = await supabase
            .from('accommodations')
            .select(`*, profiles:owner_id(full_name, avatar_url)`)
            .eq('status', 'active')
            .order('created_at', { ascending: false });
          if (error) throw error;
          return (data || []) as Accommodation[];
        },
      });
      setAccommodations(data);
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

  // --- The accommodation detail PAGE (/accommodations/:id) -------------------------------
  //
  // Was a modal ("Accommodation Detail Modal", opened by a card click) — moved to a real,
  // navigable, back-button-able page, same reasoning as the Market item page: a search
  // result, a shared link or a browser back/forward press must all land on real content,
  // not on the list tab with a dialog that never opens because the state driving it lives
  // on a page the visitor never loaded. Content is unchanged from that modal — every field
  // came from the listing form and nothing here was invented for this page.
  if (accId) {
    if (!selectedAccommodation) {
      return (
        <div className="mx-auto min-h-screen max-w-5xl bg-background px-4 text-foreground sm:px-6 lg:px-8">
          <PageHeader backTo="/accommodations" icon={<Home className="shrink-0 text-accent" size={28} />} title={t('accommodations')} />
          {loading ? (
            <div className="space-y-4 py-8">
              <Skeleton className="aspect-video w-full rounded-sm" />
              <Skeleton className="h-6 w-2/3" />
              <Skeleton className="h-4 w-1/3" />
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center gap-3 py-20 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-full border border-border bg-surface-2">
                <Home size={28} className="text-muted-foreground" />
              </div>
              <h3 className="text-base font-semibold text-foreground">{t('noAccommodationsFound')}</h3>
              <p className="max-w-sm text-sm font-semibold text-muted-foreground">{t('tryDifferentSearchDesc')}</p>
            </div>
          )}
        </div>
      );
    }
    return <AccommodationDetailPage accommodation={selectedAccommodation} isOwner={selectedAccommodation.owner_id === session?.user?.id} />;
  }

  return (
    <div className="ui-page min-h-screen bg-background pb-20 text-foreground">
      <div className="max-w-7xl mx-auto px-4 relative z-10">
        {/* Header */}
        <PageHeader
          backTo="/"
          icon={<Home className="text-accent shrink-0" size={28} />}
          title={t('accommodations')}
          subtitle={t('findHomeDesc')}
          right={session && (
            <button
              onClick={() => setShowCreateModal(true)}
              className="px-8 py-4 bg-cta text-cta-foreground font-semibold text-sm rounded-sm hover:opacity-90 transition-all flex items-center gap-3"
            >
              <Plus size={18} />
              {t('postRoom')}
            </button>
          )}
        />

        <PageFilterBar
          label={t('filters') || 'Filtrar por:'}
          searchValue={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder={t('searchAccommodations') || 'Pesquisar alojamentos...'}
          className="mb-6"
        >
          <select value={selectedType} onChange={(e) => setSelectedType(e.target.value)} className={filterSelectClassName}>
            <option value="all">{t('all') || 'Todos'}</option>
            <option value="apartment">{t('apartment') || 'Apartamento'}</option>
            <option value="house">{t('house') || 'Casa'}</option>
            <option value="studio">{t('studio') || 'Estúdio'}</option>
            <option value="shared_room">{t('sharedRoom') || 'Quarto Partilhado'}</option>
          </select>
        </PageFilterBar>
      </div>

      <div className="relative z-20 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {loading ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <AccommodationCardSkeleton key={i} />
            ))}
          </div>
        ) : filteredAccommodations.length === 0 ? (
          <div className="py-24 text-center flex flex-col items-center justify-center bg-surface rounded-sm border border-dashed border-border">
            <div className="w-16 h-16 rounded-sm bg-surface-2 border border-border flex items-center justify-center text-muted-foreground mb-6 opacity-40">
              <Home size={40} />
            </div>
            <h3 className="text-xl font-semibold text-foreground mb-2">{t('noAccommodationsFound')}</h3>
            <p className="text-muted-foreground text-sm font-semibold opacity-70">{t('tryDifferentSearchDesc')}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {filteredAccommodations.map((acc, index) => (
              <motion.div 
                key={acc.id}
                layout
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.05 }}
                className="group bg-surface rounded-sm overflow-hidden border border-border hover:border-accent/30 transition-all duration-300 flex flex-col"
              >
                {/* Image Container */}
                <div className="relative h-64 overflow-hidden">
                  <img 
                    src={acc.images?.[0] || 'https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&q=80&w=800'} 
                    alt={acc.title} 
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    referrerPolicy="no-referrer"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-surface via-transparent to-transparent opacity-40" />
                  
                  <div className="absolute top-4 left-4">
                    <span className="bg-accent text-accent-foreground text-xs font-semibold px-3 py-1.5 rounded-sm border border-accent/20">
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
                          ? "bg-cta border-cta text-cta-foreground" 
                          : "bg-black/40 border-border text-white hover:bg-black/60"
                      )}
                    >
                      <Bookmark size={18} className={cn(savedAccIds.has(acc.id) && "fill-current")} />
                    </button>
                    <button className="p-2.5 bg-black/40 backdrop-blur-md border border-border rounded-sm text-white hover:bg-black/60 transition-all active:scale-90">
                      <Share2 size={18} />
                    </button>
                  </div>
                  
                  <div className="absolute bottom-4 left-4 right-4">
                    <div className="flex items-baseline gap-2">
                       <div className="bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-sm border border-border">
                        <span className="text-xl font-semibold text-foreground">{acc.currency} {acc.price}</span>
                        <span className="text-foreground/70 text-xs font-semibold ml-1">/ {t('month')}</span>
                       </div>
                    </div>
                  </div>
                </div>

                {/* Content */}
                <div className="p-6 flex-grow flex flex-col justify-between">
                  <div>
                    <div className="flex items-center gap-2 text-accent text-xs font-semibold mb-3">
                      <MapPin size={14} />
                      <span>{acc.location_city}, {acc.location_country}</span>
                    </div>
                    <h3 className="text-base font-semibold mb-5 line-clamp-1 group-hover:text-accent transition-colors text-foreground">
                      {acc.title}
                    </h3>
                    
                    <div className="flex items-center justify-between mb-6 text-muted-foreground bg-surface-2 rounded-sm p-4 border border-border">
                      <div className="flex flex-col items-center gap-1.5">
                        <Bed size={18} className="text-accent" />
                        <span className="text-xs font-semibold">{acc.rooms} {t('rooms')}</span>
                      </div>
                      <div className="h-6 w-[1px] bg-border" />
                      <div className="flex flex-col items-center gap-1.5">
                        <Bath size={18} className="text-accent" />
                        <span className="text-xs font-semibold">{acc.bathrooms} {t('bathrooms')}</span>
                      </div>
                      <div className="h-6 w-[1px] bg-border" />
                      <div className="flex flex-col items-center gap-1.5">
                        <Building2 size={18} className="text-accent" />
                        <span className="text-xs font-semibold">85m²</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-sm bg-surface border border-border overflow-hidden">
                        <Avatar src={acc.profiles?.avatar_url} className="w-full h-full" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-foreground/80 truncate">{acc.profiles?.full_name}</p>
                        <p className="text-xs font-semibold text-muted-foreground opacity-80">{t('advertiser')}</p>
                      </div>
                    </div>
                    <button 
                      className="px-4 py-3 bg-surface-2 border border-border hover:bg-border text-foreground font-semibold text-xs rounded-sm transition-all flex items-center gap-2 active:scale-95" 
                      onClick={() => navigate(`/accommodations/${acc.id}`)}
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

      {/* Create Accommodation Modal */}
      <AnimatePresence>
        {showCreateModal && (
          <CreateAccommodationModal 
            onClose={() => setShowCreateModal(false)} 
            onSuccess={() => {
              setShowCreateModal(false);
              fetchAccommodations(true);
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * The accommodation detail PAGE (/accommodations/:id).
 *
 * Was a modal ("Accommodation Detail Modal", a fixed-inset overlay opened only by a card
 * click inside the list) — rebuilt as a real page: a search result, a shared link or a
 * browser back/forward press must land on real content, not on the list tab with a dialog
 * that only ever opened from in-app state. Content is unchanged from that modal (same
 * gallery, same fields, same contact-owner flow) — only the chrome moved from a centered
 * dialog to a page with its own PageHeader back button, and the two-column layout that used
 * to be capped at 90vh with an internal scrollbar now flows with the page like every other
 * detail page on the platform, stacking to one column on narrow screens.
 */
function AccommodationDetailPage({ accommodation, isOwner }: { accommodation: Accommodation; isOwner: boolean }) {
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

      await messageApi.sendDirect({
        id: crypto.randomUUID(),
        receiverId: accommodation.owner_id,
        text: message.trim(),
        accommodationId: accommodation.id,
      });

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
    <div className="mx-auto min-h-screen max-w-5xl bg-background pb-20 text-foreground">
      <div className="px-4 sm:px-6 lg:px-8">
        <PageHeader backTo="/accommodations" icon={<Home className="shrink-0 text-accent" size={28} />} title={accommodation.title} />
      </div>
      <div className="overflow-hidden rounded-sm border border-border bg-surface md:flex">
        {/* Left Side: Photos — a fixed height here, not flex-1: in a modal, flex-1 could
            expand into the dialog's own max-h-[90vh] viewport clamp, but a normal page
            has no such ceiling to fill, so this needs its own explicit size. */}
        <div className="flex h-72 w-full flex-col bg-black sm:h-96 md:h-auto md:min-h-[520px] md:w-3/5">
          <div className="relative flex flex-1 items-center justify-center overflow-hidden">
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
                    activeImage === idx ? "border-accent scale-105" : "border-transparent opacity-50 hover:opacity-100"
                  )}
                >
                  <img src={img} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right Side: Details */}
        {/* No inner scroll here: that was the modal's own max-h-[90vh] clamp. A normal page
            has one scroller — the page itself. */}
        <div className="flex w-full flex-col bg-surface p-6 sm:p-8 md:w-2/5">
          <div className="flex-1">
            <div className="flex items-center gap-2 text-accent text-xs font-semibold mb-4">
              <MapPin size={14} />
              <span>{accommodation.location_city}, {accommodation.location_country}</span>
            </div>
            
            <h2 className="text-lg font-semibold mb-4 text-foreground leading-snug">{accommodation.title}</h2>
            
            <div className="flex items-baseline gap-2 mb-8">
              <span className="text-2xl font-semibold text-foreground">{accommodation.currency} {accommodation.price}</span>
              <span className="text-muted-foreground text-xs font-semibold ml-1">/ {t('month')}</span>
            </div>

            <div className="grid grid-cols-2 gap-4 mb-8">
              <div className="p-4 bg-surface-2 rounded-sm border border-border flex flex-col items-center text-center">
                <Bed className="text-accent mb-2" size={20} />
                <span className="text-xs font-semibold text-muted-foreground">{accommodation.rooms} {t('rooms')}</span>
              </div>
              <div className="p-4 bg-surface-2 rounded-sm border border-border flex flex-col items-center text-center">
                <Bath className="text-accent mb-2" size={20} />
                <span className="text-xs font-semibold text-muted-foreground">{accommodation.bathrooms} {t('bathrooms')}</span>
              </div>
              <div className="p-4 bg-surface-2 rounded-sm border border-border flex flex-col items-center text-center">
                <CheckCircle2 className={cn("mb-2", accommodation.expenses_included ? "text-accent" : "text-muted-foreground")} size={20} />
                <span className="text-xs font-semibold text-muted-foreground">{t('expensesIncluded')}</span>
                <span className="text-xs font-semibold text-muted-foreground opacity-80 mt-0.5">{accommodation.expenses_included ? t('yes') : t('no')}</span>
              </div>
              <div className="p-4 bg-surface-2 rounded-sm border border-border flex flex-col items-center text-center">
                <FileText className={cn("mb-2", accommodation.rental_contract ? "text-accent" : "text-muted-foreground")} size={20} />
                <span className="text-xs font-semibold text-muted-foreground">{t('rentalContract')}</span>
                <span className="text-xs font-semibold text-muted-foreground opacity-80 mt-0.5">{accommodation.rental_contract ? t('yes') : t('no')}</span>
              </div>
            </div>

            {accommodation.security_deposit && (
              <div className="mb-8 p-4 bg-accent/10 border border-accent/20 rounded-sm flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <DollarSign className="text-accent" size={18} />
                  <span className="text-xs font-semibold text-accent">{t('securityDeposit')}</span>
                </div>
                <span className="font-semibold text-sm text-foreground">{accommodation.currency} {accommodation.security_deposit}</span>
              </div>
            )}

            <div className="mb-8 border-t border-border pt-6">
              <h4 className="text-sm font-semibold text-muted-foreground mb-4">{t('description')}</h4>
              <p className="text-muted-foreground text-sm font-semibold tracking-wide leading-relaxed whitespace-pre-wrap">
                {accommodation.description}
              </p>
            </div>

            <div className="mb-8 border-t border-border pt-6">
              <h4 className="text-sm font-semibold text-muted-foreground mb-4">{t('amenities')}</h4>
              <div className="flex flex-wrap gap-2">
                {accommodation.amenities && accommodation.amenities.length > 0 ? (
                  accommodation.amenities.map((item, idx) => (
                    <span key={idx} className="px-3 py-1.5 bg-surface-2 border border-border rounded-sm text-xs font-semibold text-muted-foreground">
                      {item}
                    </span>
                  ))
                ) : (
                  <span className="text-xs font-semibold text-muted-foreground opacity-50">{t('noAmenities')}</span>
                )}
              </div>
            </div>
          </div>

          {/* Contact Section */}
          <div className="mt-auto pt-8 border-t border-border">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-sm bg-surface border border-border overflow-hidden">
                  <Avatar src={accommodation.profiles?.avatar_url} className="w-full h-full" />
                </div>
                <div>
                  <h5 className="text-sm font-semibold text-foreground">{accommodation.profiles?.full_name}</h5>
                  <p className="text-xs text-muted-foreground font-semibold">{t('owner')}</p>
                </div>
              </div>
            </div>

            <AnimatePresence>
              {isOwner ? (
                <div className="w-full cursor-not-allowed rounded-sm border border-border bg-surface-2 py-3 text-center text-sm font-semibold text-muted-foreground">
                  {t('yourListing')}
                </div>
              ) : showChat ? (
                <motion.form
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 10 }}
                  onSubmit={handleSendMessage}
                  className="space-y-4"
                >
                  <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-sm flex gap-3">
                    <AlertTriangle className="text-amber-500 shrink-0" size={16} />
                    <p className="text-xs text-amber-500/80 leading-tight font-semibold">
                      {t('chatWarning')}
                    </p>
                  </div>
                  <div className="relative">
                    <textarea 
                      required
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder={t('typeMessage')}
                      className="w-full bg-surface border border-border rounded-sm py-4 px-4 text-sm font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-accent/50 focus:border-accent resize-none h-32 placeholder-muted-foreground"
                    />
                    <button 
                      type="submit"
                      disabled={sending || !message.trim()}
                      className="absolute bottom-4 right-4 p-2.5 bg-cta text-cta-foreground rounded-sm hover:opacity-90 disabled:opacity-50 transition-all font-semibold text-sm"
                    >
                      {sending ? <Loader2 className="animate-spin" size={16} /> : <Send size={16} />}
                    </button>
                  </div>
                  <button 
                    type="button"
                    onClick={() => setShowChat(false)}
                    className="w-full py-2 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {t('cancel')}
                  </button>
                </motion.form>
              ) : (
                <button 
                  onClick={() => setShowChat(true)}
                  className="w-full py-3 bg-cta hover:opacity-90 text-cta-foreground rounded-sm font-semibold text-sm transition-all flex items-center justify-center gap-2"
                >
                  <MessageSquare size={18} />
                  {t('contactOwner')}
                </button>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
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
  const [selectedFilePreviews, setSelectedFilePreviews] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const { requestCropMany, cropper } = useImageCropper();

  // Phase 8 §17: the preview grid used to call URL.createObjectURL(file) directly
  // in JSX, once per selected file, on every single render — none of them ever
  // revoked. Regenerating the whole array here (capped at 5 files, so cheap) on
  // every real change to the selection creates exactly one URL per file and
  // revokes the previous set, instead of leaking a new set per render.
  useEffect(() => {
    const urls = selectedFiles.map((file) => URL.createObjectURL(file));
    setSelectedFilePreviews(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [selectedFiles]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    const files = Array.from(e.target.files);
    e.target.value = '';
    if (selectedFiles.length + files.length > 5) {
      addToast(t('maxImagesWarning'), 'warning');
      return;
    }
    // Framed 4:3 — the shape of the listing card's photo and of the gallery thumbnails.
    // The picker is multiple, so the cropper is presented once per file, in order; files
    // the user cancels out of are simply not added to the selection.
    const cropped = await requestCropMany(files, 'accommodation');
    if (cropped.length === 0) return;
    setSelectedFiles((previous) => [...previous, ...cropped]);
  };

  const removeFile = (index: number) => {
    setSelectedFiles(selectedFiles.filter((_, i) => i !== index));
  };

  const uploadImages = async (accommodationId: string) => {
    const urls: string[] = [];
    for (const file of selectedFiles) {
      try {
        const { url: publicUrl } = await uploadToR2('accommodation-photos', file);
        urls.push(publicUrl);
      } catch (uploadError) {
        console.error('Error uploading image:', uploadError);
        continue;
      }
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
        className="relative w-full max-w-3xl bg-surface-2 border border-border rounded-md overflow-hidden max-h-[90vh] flex flex-col"
      >
        <div className="p-5 border-b border-border flex items-center justify-between bg-surface-2">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-md bg-blue-600/20 flex items-center justify-center">
              <Plus className="text-blue-500" size={16} />
            </div>
            <div>
              <h2 className="text-base font-semibold tracking-tight text-foreground">{t('postAccommodation')}</h2>
              <p className="text-xs text-slate-500 font-semibold">{t('accommodationFormDesc') || 'Preencha os detalhes do seu imóvel'}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-foreground/10 rounded-md transition-colors text-slate-400">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-8 custom-scrollbar bg-surface-2">
          {/* Basic Info */}
          <div className="space-y-6">
            <h3 className="text-xs font-semibold tracking-[0.2em] text-blue-500 flex items-center gap-2">
              <Info size={14} />
              {t('basicInfo')}
            </h3>
            <div className="grid grid-cols-1 gap-6">
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1.5">{t('jobTitle') /* Reuse job title or add new */ || t('adTitleLabel')}</label>
                <input 
                  required
                  type="text"
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  placeholder={t('accommodationTitlePlaceholder')}
                  className="w-full bg-border border border-transparent rounded-md py-2.5 px-4 text-xs font-medium text-foreground placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1.5">{t('description')}</label>
                <textarea 
                  required
                  rows={4}
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder={t('describeFeaturesPlaceholder')}
                  className="w-full bg-border border border-transparent rounded-md py-2.5 px-4 text-xs font-medium text-foreground placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500/50 resize-none transition-all"
                />
              </div>
            </div>
          </div>

          {/* Location & Type */}
          <div className="space-y-6">
            <h3 className="text-xs font-semibold tracking-[0.2em] text-blue-500 flex items-center gap-2">
              <MapPin size={14} />
              {t('locationAndContact')}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1.5">{t('country')}</label>
                <input 
                  required
                  type="text"
                  value={formData.location_country}
                  onChange={(e) => setFormData({ ...formData, location_country: e.target.value })}
                  placeholder={t('countrySinglePlaceholder')}
                  className="w-full bg-border border border-transparent rounded-md py-2.5 px-4 text-xs font-medium text-foreground placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1.5">{t('jobLocation')}</label>
                <input 
                  required
                  type="text"
                  value={formData.location_city}
                  onChange={(e) => setFormData({ ...formData, location_city: e.target.value })}
                  placeholder={t('citySinglePlaceholder')}
                  className="w-full bg-border border border-transparent rounded-md py-2.5 px-4 text-xs font-medium text-foreground placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1.5">{t('propertyType')}</label>
                <select 
                  value={formData.property_type}
                  onChange={(e) => setFormData({ ...formData, property_type: e.target.value })}
                  className="w-full bg-border border border-transparent rounded-md py-2.5 px-4 text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all"
                >
                  <option value="apartment">{t('apartment')}</option>
                  <option value="house">{t('house')}</option>
                  <option value="studio">{t('studio')}</option>
                  <option value="shared_room">{t('sharedRoom')}</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-1.5">{t('rooms')}</label>
                  <input 
                    type="number"
                    min="0"
                    value={formData.rooms}
                    onChange={(e) => setFormData({ ...formData, rooms: e.target.value })}
                    className="w-full bg-border border border-transparent rounded-md py-2.5 px-4 text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-1.5">{t('bathrooms')}</label>
                  <input 
                    type="number"
                    min="0"
                    value={formData.bathrooms}
                    onChange={(e) => setFormData({ ...formData, bathrooms: e.target.value })}
                    className="w-full bg-border border border-transparent rounded-md py-2.5 px-4 text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Pricing & Contact */}
          <div className="space-y-6">
            <h3 className="text-xs font-semibold tracking-[0.2em] text-blue-500 flex items-center gap-2">
              <DollarSign size={14} />
              {t('price')} & {t('contact')}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="flex gap-2">
                <div className="flex-1">
                  <label className="block text-xs font-semibold text-slate-500 mb-1.5">{t('price')}</label>
                  <input 
                    required
                    type="number"
                    value={formData.price}
                    onChange={(e) => setFormData({ ...formData, price: e.target.value })}
                    placeholder="0.00"
                    className="w-full bg-border border border-transparent rounded-md py-2.5 px-4 text-xs font-semibold text-foreground placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all"
                  />
                </div>
                <div className="flex-1">
                  <label className="block text-xs font-semibold text-slate-500 mb-1.5">{t('securityDeposit')}</label>
                  <input 
                    type="number"
                    value={formData.security_deposit}
                    onChange={(e) => setFormData({ ...formData, security_deposit: e.target.value })}
                    placeholder="0.00"
                    className="w-full bg-border border border-transparent rounded-md py-2.5 px-4 text-xs font-semibold text-foreground placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all"
                  />
                </div>
                <div className="w-20">
                  <label className="block text-xs font-semibold text-slate-500 mb-1.5">{t('currency')}</label>
                  <select 
                    value={formData.currency}
                    onChange={(e) => setFormData({ ...formData, currency: e.target.value })}
                    className="w-full bg-border border border-transparent rounded-md py-2.5 px-4 text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all"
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
                <label className="block text-xs font-semibold text-slate-500 mb-1.5">{t('emailContact')}</label>
                <input 
                  required
                  type="email"
                  value={formData.contact_email}
                  onChange={(e) => setFormData({ ...formData, contact_email: e.target.value })}
                  placeholder={t('yourEmailPlaceholder')}
                  className="w-full bg-border border border-transparent rounded-md py-2.5 px-4 text-xs font-medium text-foreground placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1.5">{t('phoneContact')}</label>
                <input 
                  required
                  type="tel"
                  value={formData.contact_phone}
                  onChange={(e) => setFormData({ ...formData, contact_phone: e.target.value })}
                  placeholder="+351 900 000 000"
                  className="w-full bg-border border border-transparent rounded-md py-2.5 px-4 text-xs font-medium text-foreground placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all font-bold"
                />
              </div>
            </div>
          </div>

          {/* Image Upload */}
          <div className="space-y-6">
            <h3 className="text-xs font-semibold tracking-[0.2em] text-blue-500 flex items-center gap-2">
              <Camera size={14} />
              {t('accommodationPhotos') || 'Imagens do Alojamento'} (Máx. 5)
            </h3>
            
            <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
              {selectedFiles.map((file, index) => (
                <div key={index} className="relative aspect-square bg-border rounded-md overflow-hidden border border-border group">
                  <img
                    src={selectedFilePreviews[index]}
                    alt={`Preview ${index}`}
                    className="w-full h-full object-cover"
                  />
                  <button 
                    type="button"
                    onClick={() => removeFile(index)}
                    className="absolute top-2 right-2 p-1.5 bg-cta text-cta-foreground rounded-md opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
              
              {selectedFiles.length < 5 && (
                <label className="aspect-square bg-border border-2 border-dashed border-border rounded-md flex flex-col items-center justify-center cursor-pointer hover:border-blue-500/50 hover:bg-blue-500/5 transition-all group active:scale-95">
                  <Plus size={20} className="text-slate-500 group-hover:text-blue-500 transition-colors mb-2" />
                  <span className="text-xs font-semibold text-slate-500 group-hover:text-foreground transition-colors">{t('add')}</span>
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
            <h3 className="text-xs font-semibold tracking-[0.2em] text-blue-500 flex items-center gap-2">
              <CheckCircle2 size={14} />
              {t('services')} & {t('rentalContract')}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="flex items-center justify-between p-4 bg-border rounded-md border border-border">
                <div className="flex items-center gap-3">
                  <CheckCircle2 size={16} className={formData.expenses_included ? "text-blue-500" : "text-slate-500"} />
                  <span className="text-sm font-semibold text-foreground">{t('expensesIncluded')}</span>
                </div>
                <button 
                  type="button"
                  onClick={() => setFormData({ ...formData, expenses_included: !formData.expenses_included })}
                  className={cn(
                    "w-10 h-5 rounded-full transition-all relative",
                    formData.expenses_included ? "bg-blue-600" : "bg-foreground/10"
                  )}
                >
                  <div className={cn(
                    "absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all",
                    formData.expenses_included ? "right-0.5" : "left-0.5"
                  )} />
                </button>
              </div>

              <div className="flex items-center justify-between p-4 bg-border rounded-md border border-border">
                <div className="flex items-center gap-3">
                  <FileText size={16} className={formData.rental_contract ? "text-blue-500" : "text-slate-500"} />
                  <span className="text-sm font-semibold text-foreground">{t('rentalContract')}</span>
                </div>
                <button 
                  type="button"
                  onClick={() => setFormData({ ...formData, rental_contract: !formData.rental_contract })}
                  className={cn(
                    "w-10 h-5 rounded-full transition-all relative",
                    formData.rental_contract ? "bg-blue-600" : "bg-foreground/10"
                  )}
                >
                  <div className={cn(
                    "absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all",
                    formData.rental_contract ? "right-0.5" : "left-0.5"
                  )} />
                </button>
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-border flex items-center justify-end gap-3">
            <button 
              type="button"
              onClick={onClose}
              className="px-5 py-2 text-xs font-semibold hover:bg-foreground/5 rounded-md transition-colors"
            >
              {t('cancel')}
            </button>
            <button 
              type="submit"
              disabled={loading}
              className="px-8 py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-black rounded-md font-semibold text-sm transition-all flex items-center gap-2"
            >
              {loading ? <Loader2 className="animate-spin" size={16} /> : <CheckCircle2 size={16} />}
              {t('postAccommodation')}
            </button>
          </div>
        </form>
      </motion.div>
      {cropper}
    </div>
  );
}
