import React, { useState, useEffect, useMemo, useRef } from 'react';
import { MapPin, Bed, Bath, Home, Plus, Loader2, CheckCircle2, DollarSign, FileText, Camera, Trash2, MessageSquare, X, Send, AlertTriangle, Bookmark, Info } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { supabase } from '../lib/supabase';
import { dismissSavePrompt, promptSaveToCollection } from '../lib/savePrompt';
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
import { UiEmptyState, UiField } from '../components/ui/Surface';
import { FilterDialog, filterSelectClassName } from '../components/ui/PageFilters';
import { Switch } from '../components/ui/Switch';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { publicContentQueryOptions } from '../lib/queryOptions';
import { useAuth } from '../lib/AuthContext';
import { useDirectoryList } from '../hooks/useDirectoryList';
import { DirectoryFooter } from '../components/ui/DirectoryFooter';
import {
  fetchAccommodation, fetchAccommodationsByIds, fetchAccommodationsPage, matchesType, type Accommodation,
} from '../lib/accommodationsDirectory';
import { mediaSrc } from '../lib/platform';
import { ListingReportButton } from '../components/ListingReportButton';

export function AccommodationsPage() {
  const { id: accId } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { session } = useAuth();
  // `?q=` seeds the existing search box, whose predicate already matches location_city and
  // location_country — so a Paths "Find accommodation" action for Porto arrives filtered.
  // Initial value only; clearing it restores the unfiltered list.
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get('q')?.trim() ?? '');
  const [showSearch, setShowSearch] = useState(() => Boolean(searchParams.get('q')?.trim()));
  const [selectedType, setSelectedType] = useState('all');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [savedAccIds, setSavedAccIds] = useState<Set<string>>(new Set());
  const { t } = useLanguage();
  const { addToast } = useToast();

  // The directory, a page at a time and searched on the server (hooks/useDirectoryList.ts); the
  // type chosen is applied by the database while browsing, and by the index to a search.
  const directory = useDirectoryList<Accommodation>({
    queryKey: [...queryKeys.catalog.accommodations(), selectedType],
    search: searchTerm,
    searchType: 'accommodation',
    searchFilters: selectedType === 'all' ? undefined : { category: selectedType },
    browse: (range) => fetchAccommodationsPage(range, selectedType),
    hydrate: fetchAccommodationsByIds,
    enabled: Boolean(session) && !accId,
  });
  const loading = directory.isLoading;

  // One listing's page: read by its id, so a shared link opens it whatever page the directory is
  // on. Signed out, through the public endpoint (no owner, no contacts — see publicSeoDetail.ts).
  const listing = useQuery({
    ...publicContentQueryOptions(),
    queryKey: [...queryKeys.catalog.accommodationDetail(accId ?? ''), session ? 'member' : 'public'],
    queryFn: async () => (session
      ? fetchAccommodation(accId!)
      : (await fetchPublicAccommodation(accId!)) as unknown as Accommodation | null),
    enabled: Boolean(accId),
  });
  const selectedAccommodation = accId ? listing.data ?? null : null;
  useEntityView('accommodation', selectedAccommodation?.id, 'accommodation');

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

  // The reader's saved listings, for the bookmark on each card.
  useEffect(() => {
    if (session?.user?.id) void fetchSavedAccommodations(session.user.id);
    else setSavedAccIds(new Set());
  }, [session?.user?.id]);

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
        dismissSavePrompt({ type: 'accommodation', targetId: accId });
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
        promptSaveToCollection({ type: 'accommodation', targetId: accId });
      }
    } catch (err) {
      console.error('Error toggling save accommodation:', err);
    }
  };

  // A search answers for the text; the type chosen still applies to what it found.
  const filteredAccommodations = useMemo(
    () => directory.items.filter((acc) => matchesType(acc, selectedType)),
    [directory.items, selectedType],
  );

  // --- The accommodation detail PAGE (/accommodations/:id) -------------------------------
  //
  // Was a modal ("Accommodation Detail Modal", opened by a card click) — moved to a real,
  // navigable, back-button-able page, same reasoning as the Market item page: a search
  // result, a shared link or a browser back/forward press must all land on real content,
  // not on the list tab with a dialog that never opens because the state driving it lives
  // on a page the visitor never loaded. Content is unchanged from that modal — every field
  // came from the listing form and nothing here was invented for this page.
  const resultsHeading = useRef<HTMLHeadingElement>(null);

  if (accId) {
    if (!selectedAccommodation) {
      return (
        <div className="ui-page min-h-screen bg-background text-foreground">
          <div className="ui-shell">
            <PageHeader backTo="/accommodations" title={t('accommodations')} />
            {listing.isLoading ? (
              <div className="space-y-4 py-8" aria-busy="true">
                <Skeleton className="aspect-video w-full" />
                <Skeleton className="h-6 w-2/3" />
                <Skeleton className="h-4 w-1/3" />
              </div>
            ) : (
              <UiEmptyState
                icon={<Home size={28} />}
                title={t('noAccommodationsFound')}
                desc={t('tryDifferentSearchDesc')}
                action={<Link to="/accommodations" className="ui-pill">{t('accommodations')}</Link>}
              />
            )}
          </div>
        </div>
      );
    }
    return <AccommodationDetailPage accommodation={selectedAccommodation} isOwner={selectedAccommodation.owner_id === session?.user?.id} />;
  }

  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="ui-shell ui-shell--wide">
        <PageHeader
          backTo="/"
          title={t('accommodations')}
          left={session ? (
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="ui-pill ui-pill--primary"
              aria-label={t('postRoom')}
              title={t('postRoom')}
            >
              <Plus size={18} strokeWidth={4.5} aria-hidden="true" />
              <span className="ui-pill-label">{t('postRoom')}</span>
            </button>
          ) : undefined}
          search={{
            open: showSearch,
            value: searchTerm,
            onValueChange: setSearchTerm,
            onOpenChange: (open) => {
              setShowSearch(open);
              if (!open) resultsHeading.current?.focus({ preventScroll: true });
            },
            placeholder: t('searchAccommodations') || 'Pesquisar alojamentos...',
            label: t('searchAccommodations') || 'Pesquisar',
            closeLabel: t('close') || 'Close',
          }}
        />
        <div className="ui-list-page content-page">
          <FilterDialog title={t('filters') || 'Filtros'} triggerLabel={t('filters') || 'Filtros'}>
            <select
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
              className={`${filterSelectClassName} w-full`}
              aria-label={t('filters') || 'Filtros'}
            >
              <option value="all">{t('all') || 'Todos'}</option>
              <option value="apartment">{t('apartment') || 'Apartamento'}</option>
              <option value="house">{t('house') || 'Casa'}</option>
              <option value="studio">{t('studio') || 'Estúdio'}</option>
              <option value="shared_room">{t('sharedRoom') || 'Quarto Partilhado'}</option>
            </select>
          </FilterDialog>

          {loading ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3" aria-busy="true">
              {Array.from({ length: 6 }).map((_, i) => (
                <AccommodationCardSkeleton key={i} />
              ))}
            </div>
          ) : directory.isError ? (
            <UiEmptyState icon={<Home size={28} />} title={t('tryDifferentSearchDesc')} />
          ) : filteredAccommodations.length === 0 ? (
            <UiEmptyState
              icon={<Home size={28} />}
              title={t('noAccommodationsFound')}
              desc={t('tryDifferentSearchDesc')}
            />
          ) : (
            <section>
              <h2 ref={resultsHeading} tabIndex={-1} className="ui-list-heading content-count outline-none">
                {t('accommodations')}
              </h2>
              <ul
                aria-busy={directory.isUpdating}
                className={cn(
                  'grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 transition-opacity',
                  directory.isUpdating && 'opacity-60',
                )}
              >
                {filteredAccommodations.map((acc) => (
                  <li key={acc.id}>
                    <article className="ui-card ui-card--padded flex h-full flex-col gap-3 text-left transition-colors hover:border-accent/50">
                      <button
                        type="button"
                        onClick={() => navigate(`/accommodations/${acc.id}`)}
                        className="flex min-w-0 flex-1 flex-col gap-3 text-left"
                      >
                        <div className="aspect-[4/3] w-full overflow-hidden rounded-[var(--ui-radius)] bg-surface-2">
                          {acc.images?.[0] ? (
                            <img
                              src={mediaSrc(acc.images[0])}
                              alt=""
                              className="h-full w-full object-cover"
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center" aria-hidden="true">
                              <Home size={28} className="text-muted-foreground" />
                            </div>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="ui-chip ui-chip--sm">{t(acc.property_type)}</span>
                          <span className="text-xs font-semibold text-muted-foreground inline-flex items-center gap-1">
                            <MapPin size={12} aria-hidden="true" />
                            {acc.location_city}, {acc.location_country}
                          </span>
                        </div>
                        <p className="ui-row-title line-clamp-2">{acc.title}</p>
                        <p className="text-sm font-semibold text-foreground">
                          {acc.currency} {acc.price}
                          <span className="text-xs font-semibold text-muted-foreground"> / {t('month')}</span>
                        </p>
                        <p className="text-xs font-semibold text-muted-foreground">
                          {acc.rooms} {t('rooms')} · {acc.bathrooms} {t('bathrooms')}
                          {acc.profiles?.full_name ? ` · ${acc.profiles.full_name}` : ''}
                        </p>
                      </button>
                      <div className="mt-auto flex items-center justify-between gap-2 border-t border-border pt-3">
                        <button
                          type="button"
                          className="ui-pill"
                          aria-pressed={savedAccIds.has(acc.id)}
                          onClick={() => void handleToggleSaveAcc(acc.id)}
                        >
                          <Bookmark size={14} aria-hidden="true" fill={savedAccIds.has(acc.id) ? 'currentColor' : 'none'} />
                          {savedAccIds.has(acc.id) ? t('saved') || t('talentSaved') : t('save') || t('talentSave')}
                        </button>
                        <button type="button" className="ui-pill ui-pill--primary" onClick={() => navigate(`/accommodations/${acc.id}`)}>
                          {t('viewDetails')}
                        </button>
                      </div>
                    </article>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <DirectoryFooter {...directory} />
        </div>
      </div>

      <AnimatePresence>
        {showCreateModal && (
          <CreateAccommodationModal
            onClose={() => setShowCreateModal(false)}
            onSuccess={() => {
              setShowCreateModal(false);
              void queryClient.invalidateQueries({ queryKey: queryKeys.catalog.accommodations() });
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
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="ui-shell">
        <PageHeader backTo="/accommodations" title={accommodation.title} />

        <section className="ui-card ui-card--padded space-y-4">
          <div className="aspect-[4/3] w-full overflow-hidden rounded-[var(--ui-radius)] bg-surface-2">
            {accommodation.images?.[activeImage] ? (
              <img
                key={activeImage}
                src={mediaSrc(accommodation.images[activeImage])}
                alt=""
                className="h-full w-full object-cover"
                decoding="async"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center" aria-hidden="true">
                <Home size={40} className="text-muted-foreground" />
              </div>
            )}
          </div>
          {accommodation.images && accommodation.images.length > 1 && (
            <div className="flex gap-2 overflow-x-auto no-scrollbar">
              {accommodation.images.map((img, idx) => (
                <button
                  key={img}
                  type="button"
                  onClick={() => setActiveImage(idx)}
                  aria-pressed={activeImage === idx}
                  className={cn(
                    'h-16 w-16 shrink-0 overflow-hidden rounded-[var(--ui-radius)] border',
                    activeImage === idx ? 'border-accent' : 'border-border opacity-70 hover:opacity-100',
                  )}
                >
                  <img src={mediaSrc(img)} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="ui-card ui-card--padded mt-4 space-y-5">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-muted-foreground">
            <span className="ui-chip ui-chip--sm">{t(accommodation.property_type)}</span>
            <span className="inline-flex items-center gap-1">
              <MapPin size={12} aria-hidden="true" />
              {accommodation.location_city}, {accommodation.location_country}
            </span>
          </div>
          <p className="ui-row-title">{accommodation.title}</p>
          <p className="text-lg font-semibold text-foreground">
            {accommodation.currency} {accommodation.price}
            <span className="text-xs font-semibold text-muted-foreground"> / {t('month')}</span>
          </p>

          <div className="flex flex-wrap gap-2">
            <span className="ui-chip ui-chip--sm"><Bed size={12} aria-hidden="true" /> {accommodation.rooms} {t('rooms')}</span>
            <span className="ui-chip ui-chip--sm"><Bath size={12} aria-hidden="true" /> {accommodation.bathrooms} {t('bathrooms')}</span>
            <span className="ui-chip ui-chip--sm">
              {t('expensesIncluded')}: {accommodation.expenses_included ? t('yes') : t('no')}
            </span>
            <span className="ui-chip ui-chip--sm">
              {t('rentalContract')}: {accommodation.rental_contract ? t('yes') : t('no')}
            </span>
          </div>

          {accommodation.security_deposit ? (
            <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                <DollarSign size={14} aria-hidden="true" />
                {t('securityDeposit')}
              </span>
              <span className="text-sm font-semibold text-foreground">
                {accommodation.currency} {accommodation.security_deposit}
              </span>
            </div>
          ) : null}

          <div className="border-t border-border pt-4">
            <h4 className="ui-section-label">{t('description')}</h4>
            <p className="whitespace-pre-wrap text-sm font-semibold leading-relaxed text-muted-foreground">
              {accommodation.description}
            </p>
          </div>

          <div className="border-t border-border pt-4">
            <h4 className="ui-section-label">{t('amenities')}</h4>
            <div className="flex flex-wrap gap-2">
              {accommodation.amenities && accommodation.amenities.length > 0 ? (
                accommodation.amenities.map((item) => (
                  <span key={item} className="ui-chip ui-chip--sm">{item}</span>
                ))
              ) : (
                <span className="text-xs font-semibold text-muted-foreground">{t('noAmenities')}</span>
              )}
            </div>
          </div>
        </section>

        <section className="ui-card ui-card--padded mt-4 space-y-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 overflow-hidden rounded-sm border border-border bg-surface-2">
              <Avatar src={accommodation.profiles?.avatar_url} userId={accommodation.owner_id} className="h-full w-full" />
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground">{accommodation.profiles?.full_name}</p>
              <p className="text-xs font-semibold text-muted-foreground">{t('owner')}</p>
            </div>
          </div>

          {isOwner ? (
            <div className="ui-pill w-full cursor-not-allowed justify-center">{t('yourListing')}</div>
          ) : (
            <>
            <ListingReportButton targetType="accommodation" targetId={accommodation.id} />
            {showChat ? (
            <form onSubmit={handleSendMessage} className="space-y-3">
              <div className="flex gap-3 rounded-[var(--ui-radius)] border border-border bg-surface-2 p-3">
                <AlertTriangle className="shrink-0 text-muted-foreground" size={16} aria-hidden="true" />
                <p className="text-xs font-semibold leading-tight text-muted-foreground">{t('chatWarning')}</p>
              </div>
              <UiField label={t('typeMessage')}>
                <textarea
                  required
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder={t('typeMessage')}
                  className="min-h-24 w-full resize-none rounded-md border border-transparent bg-input px-4 py-2.5 text-xs font-medium text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-accent/50"
                />
              </UiField>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="ui-pill" onClick={() => setShowChat(false)}>{t('cancel')}</button>
                <button type="submit" className="ui-pill ui-pill--primary" disabled={sending || !message.trim()}>
                  {sending ? <Loader2 className="animate-spin" size={16} aria-hidden="true" /> : <Send size={16} aria-hidden="true" />}
                  {t('contactOwner')}
                </button>
              </div>
            </form>
          ) : (
            <button type="button" onClick={() => setShowChat(true)} className="ui-pill ui-pill--primary w-full justify-center">
              <MessageSquare size={18} aria-hidden="true" />
              {t('contactOwner')}
            </button>
          )}
            </>
          )}
        </section>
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
      if (selectedFiles.length === 0) throw new Error('photo');
      if (!(parseFloat(formData.price) > 0)) throw new Error('price');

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
      const text = err instanceof Error ? err.message : String(err ?? '');
      addToast(text.includes('trust_l2_create') ? (t('trustL2Create') || 'Esta conta ainda não pode criar isto.') : t('errorCreatingAccommodation'), 'error');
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
        className="absolute inset-0 bg-background/80 backdrop-blur-sm"
      />
      <motion.div 
        initial={{ opacity: 0, scale: 0.98, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.98, y: 10 }}
        className="ui-card ui-card--flush ui-liquid-dialog relative w-full max-w-3xl max-h-[90vh] flex flex-col"
      >
        <header className="ui-bar" style={{ position: 'static', margin: 0 }}>
          <button type="button" onClick={onClose} className="ui-control" aria-label={t('close')}>
            <X size={20} />
          </button>
          <h1>{t('postAccommodation')}</h1>
          <span className="ui-control-spacer" aria-hidden="true" />
        </header>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-8 custom-scrollbar">
          {/* Basic Info */}
          <div className="space-y-6">
            <p className="ui-row-title">
              <Info size={14} />
              {t('basicInfo')}
            </p>
            <div className="grid grid-cols-1 gap-6">
              <div>
                <label className="ui-field-label ui-field-label--inline block">{t('jobTitle') /* Reuse job title or add new */ || t('adTitleLabel')}</label>
                <input 
                  required
                  type="text"
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  placeholder={t('accommodationTitlePlaceholder')}
                  className="w-full bg-input border border-transparent rounded-md py-2.5 px-4 text-xs font-medium text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-accent/50 transition-all font-bold"
                />
              </div>
              <div>
                <label className="ui-field-label ui-field-label--inline block">{t('description')}</label>
                <textarea 
                  required
                  rows={4}
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder={t('describeFeaturesPlaceholder')}
                  className="w-full bg-input border border-transparent rounded-md py-2.5 px-4 text-xs font-medium text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-accent/50 resize-none transition-all"
                />
              </div>
            </div>
          </div>

          {/* Location & Type */}
          <div className="space-y-6">
            <p className="ui-row-title">
              <MapPin size={14} />
              {t('locationAndContact')}
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="ui-field-label ui-field-label--inline block">{t('country')}</label>
                <input 
                  required
                  type="text"
                  value={formData.location_country}
                  onChange={(e) => setFormData({ ...formData, location_country: e.target.value })}
                  placeholder={t('countrySinglePlaceholder')}
                  className="w-full bg-input border border-transparent rounded-md py-2.5 px-4 text-xs font-medium text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-accent/50 transition-all"
                />
              </div>
              <div>
                <label className="ui-field-label ui-field-label--inline block">{t('jobLocation')}</label>
                <input 
                  required
                  type="text"
                  value={formData.location_city}
                  onChange={(e) => setFormData({ ...formData, location_city: e.target.value })}
                  placeholder={t('citySinglePlaceholder')}
                  className="w-full bg-input border border-transparent rounded-md py-2.5 px-4 text-xs font-medium text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-accent/50 transition-all"
                />
              </div>
              <div>
                <label className="ui-field-label ui-field-label--inline block">{t('propertyType')}</label>
                <select 
                  value={formData.property_type}
                  onChange={(e) => setFormData({ ...formData, property_type: e.target.value })}
                  className="w-full bg-input border border-transparent rounded-md py-2.5 px-4 text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-accent/50 transition-all"
                >
                  <option value="apartment">{t('apartment')}</option>
                  <option value="house">{t('house')}</option>
                  <option value="studio">{t('studio')}</option>
                  <option value="shared_room">{t('sharedRoom')}</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="ui-field-label ui-field-label--inline block">{t('rooms')}</label>
                  <input 
                    type="number"
                    min="0"
                    value={formData.rooms}
                    onChange={(e) => setFormData({ ...formData, rooms: e.target.value })}
                    className="w-full bg-input border border-transparent rounded-md py-2.5 px-4 text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-accent/50 transition-all"
                  />
                </div>
                <div>
                  <label className="ui-field-label ui-field-label--inline block">{t('bathrooms')}</label>
                  <input 
                    type="number"
                    min="0"
                    value={formData.bathrooms}
                    onChange={(e) => setFormData({ ...formData, bathrooms: e.target.value })}
                    className="w-full bg-input border border-transparent rounded-md py-2.5 px-4 text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-accent/50 transition-all"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Pricing & Contact */}
          <div className="space-y-6">
            <p className="ui-row-title">
              <DollarSign size={14} />
              {t('price')} & {t('contact')}
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="flex gap-2">
                <div className="flex-1">
                  <label className="ui-field-label ui-field-label--inline block">{t('price')}</label>
                  <input 
                    required
                    type="number"
                    value={formData.price}
                    onChange={(e) => setFormData({ ...formData, price: e.target.value })}
                    placeholder="0.00"
                    className="w-full bg-input border border-transparent rounded-md py-2.5 px-4 text-xs font-semibold text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-accent/50 transition-all"
                  />
                </div>
                <div className="flex-1">
                  <label className="ui-field-label ui-field-label--inline block">{t('securityDeposit')}</label>
                  <input 
                    type="number"
                    value={formData.security_deposit}
                    onChange={(e) => setFormData({ ...formData, security_deposit: e.target.value })}
                    placeholder="0.00"
                    className="w-full bg-input border border-transparent rounded-md py-2.5 px-4 text-xs font-semibold text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-accent/50 transition-all"
                  />
                </div>
                <div className="w-20">
                  <label className="ui-field-label ui-field-label--inline block">{t('currency')}</label>
                  <select 
                    value={formData.currency}
                    onChange={(e) => setFormData({ ...formData, currency: e.target.value })}
                    className="w-full bg-input border border-transparent rounded-md py-2.5 px-4 text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-accent/50 transition-all"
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
                <label className="ui-field-label ui-field-label--inline block">{t('emailContact')}</label>
                <input 
                  required
                  type="email"
                  value={formData.contact_email}
                  onChange={(e) => setFormData({ ...formData, contact_email: e.target.value })}
                  placeholder={t('yourEmailPlaceholder')}
                  className="w-full bg-input border border-transparent rounded-md py-2.5 px-4 text-xs font-medium text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-accent/50 transition-all font-bold"
                />
              </div>
              <div>
                <label className="ui-field-label ui-field-label--inline block">{t('phoneContact')}</label>
                <input 
                  required
                  type="tel"
                  value={formData.contact_phone}
                  onChange={(e) => setFormData({ ...formData, contact_phone: e.target.value })}
                  placeholder="+351 900 000 000"
                  className="w-full bg-input border border-transparent rounded-md py-2.5 px-4 text-xs font-medium text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-accent/50 transition-all font-bold"
                />
              </div>
            </div>
          </div>

          {/* Image Upload */}
          <div className="space-y-6">
            <p className="ui-row-title">
              <Camera size={14} />
              {t('accommodationPhotos') || 'Imagens do Alojamento'} (Máx. 5)
            </p>
            
            <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
              {selectedFiles.map((file, index) => (
                <div key={index} className="relative aspect-square bg-border rounded-md overflow-hidden border border-border group">
                  <img
                    src={mediaSrc(selectedFilePreviews[index])}
                    alt={`Preview ${index}`}
                    className="w-full h-full object-cover"
                  />
                  <button 
                    type="button"
                    onClick={() => removeFile(index)}
                    className="absolute top-2 right-2 rounded-md border border-border bg-surface p-1.5 text-error opacity-0 transition-opacity group-hover:opacity-100"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
              
              {selectedFiles.length < 5 && (
                <label className="aspect-square rounded-[var(--ui-radius)] border-2 border-dashed border-border bg-surface-2 flex flex-col items-center justify-center cursor-pointer">
                  <Plus size={20} className="text-muted-foreground group-hover:text-accent transition-colors mb-2" />
                  <span className="text-xs font-semibold text-muted-foreground group-hover:text-foreground transition-colors">{t('add')}</span>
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
            <p className="ui-row-title">
              <CheckCircle2 size={14} />
              {t('services')} & {t('rentalContract')}
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="flex items-center justify-between gap-3 rounded-[var(--ui-radius)] border border-border bg-surface-2 p-4">
                <span className="inline-flex items-center gap-3 text-sm font-semibold text-foreground">
                  <CheckCircle2 size={16} className={formData.expenses_included ? 'text-accent' : 'text-muted-foreground'} aria-hidden="true" />
                  {t('expensesIncluded')}
                </span>
                <Switch
                  checked={formData.expenses_included}
                  onChange={(checked) => setFormData({ ...formData, expenses_included: checked })}
                  label={t('expensesIncluded')}
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-[var(--ui-radius)] border border-border bg-surface-2 p-4">
                <span className="inline-flex items-center gap-3 text-sm font-semibold text-foreground">
                  <FileText size={16} className={formData.rental_contract ? 'text-accent' : 'text-muted-foreground'} aria-hidden="true" />
                  {t('rentalContract')}
                </span>
                <Switch
                  checked={formData.rental_contract}
                  onChange={(checked) => setFormData({ ...formData, rental_contract: checked })}
                  label={t('rentalContract')}
                />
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
              className="ui-pill ui-pill--primary disabled:opacity-50"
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
