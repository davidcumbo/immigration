import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, Filter, MapPin, Star, CheckCircle2, Check, ArrowRight, Loader2, User, X } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useBooking } from '../lib/BookingContext';
import { Skeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { PageFilterBar, filterSelectClassName } from '../components/ui/PageFilters';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { useAuth } from '../lib/AuthContext';
import { fetchRecommendedOrder } from '../lib/recommendations/client';
import { recordImpressions, recordRecEvent } from '../lib/recommendations/signals';
import { fetchSpecialistsByIds, fetchSpecialistsPage, type Specialist, type SpecialistFilters } from '../lib/specialistsDirectory';
import { useDirectoryList } from '../hooks/useDirectoryList';

export function SpecialistsPage() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const [searchTerm, setSearchTerm] = useState('');
  const [filterCategory, setFilterCategory] = useState('all');
  const [filterLocation, setFilterLocation] = useState('all');
  const filters = useMemo<SpecialistFilters>(() => ({
    category: filterCategory === 'all' ? null : filterCategory,
    location: filterLocation === 'all' ? null : filterLocation,
  }), [filterCategory, filterLocation]);

  // A page at a time, searched on the server (hooks/useDirectoryList.ts). Only the columns a
  // card draws, and the ratings of the specialists listed — see lib/specialistsDirectory.ts for
  // what this used to download, and what it used to invent.
  const directory = useDirectoryList<Specialist>({
    queryKey: [...queryKeys.catalog.specialists(), filters],
    search: searchTerm,
    searchType: 'business',
    browse: (range) => fetchSpecialistsPage(range, filters),
    hydrate: fetchSpecialistsByIds,
  });
  const loading = directory.isLoading;

  // Browsing, the database applies the category and location; a search answers for the text,
  // and the category and location chosen still apply to what it found.
  const matchesFilters = useCallback((s: Specialist) =>
    (!filters.category || s.categories.includes(filters.category))
    && (!filters.location || s.location === filters.location), [filters]);

  /**
   * Personalized ORDERING, layered on top of the shared catalogue query above.
   *
   * Two separate queries on purpose. `queryKeys.catalog.specialists()` is shared, cached
   * and persisted — it is the same answer for everyone, and it must stay that way. A
   * ranking is the opposite: it is a statement about this viewer, so it lives under a
   * viewer-scoped, never-persisted key and is merged at render (§31).
   *
   * The failure mode is designed to be invisible: an empty order (engine off, viewer
   * opted out, request failed) leaves the list in exactly the order it already had.
   */
  const { data: recommendedOrder = [] } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.recommendations.surface(user?.id, 'specialists', 50),
    queryFn: () => fetchRecommendedOrder('specialists', 50),
    enabled: Boolean(user?.id),
  });

  const orderedSpecialists = useMemo(() => {
    const rank = new Map(recommendedOrder.map((id, index) => [id, index]));
    // Within each page, as it arrived: a page that loads later never reorders the cards
    // already on screen. A search keeps the index's own relevance order. Anything the ranker
    // did not return keeps its relative position behind the ranked ones, rather than being
    // dropped — a recommender that silently removes rows from a directory is a bug.
    return directory.pages.flatMap((page) => {
      const visible = page.filter(matchesFilters);
      if (rank.size === 0 || directory.searching) return visible;
      return [...visible].sort(
        (a, b) => (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER)
      );
    });
  }, [directory.pages, directory.searching, matchesFilters, recommendedOrder]);

  // Impressions drive fatigue control (§23): without them the same specialists keep
  // resurfacing for someone who has scrolled past them repeatedly. Deduped per session
  // inside the emitter, so re-renders cost nothing.
  React.useEffect(() => {
    recordImpressions('specialist', orderedSpecialists.slice(0, 20).map(s => s.id), 'specialists');
  }, [orderedSpecialists]);

  // The filter options: every category and location seen while browsing without a filter (a
  // filtered list would otherwise shrink its own options to the one chosen). Today the first
  // page holds the whole directory; at thousands of specialists this wants a facets read.
  const [facets, setFacets] = useState<{ categories: string[]; locations: string[] }>({ categories: [], locations: [] });
  useEffect(() => {
    if (filters.category || filters.location || directory.searching) return;
    setFacets((current) => {
      const categories = new Set(current.categories);
      const locations = new Set(current.locations);
      for (const s of directory.items) {
        s.categories.forEach((category) => categories.add(category));
        if (s.location) locations.add(s.location);
      }
      return categories.size === current.categories.length && locations.size === current.locations.length
        ? current
        : { categories: [...categories], locations: [...locations] };
    });
  }, [directory.items, directory.searching, filters]);
  const categories = filters.category && !facets.categories.includes(filters.category)
    ? [...facets.categories, filters.category]
    : facets.categories;
  const locations = filters.location && !facets.locations.includes(filters.location)
    ? [...facets.locations, filters.location]
    : facets.locations;

  return (
    <div className="ui-page min-h-screen bg-background" data-loading={loading}>
      <div className="max-w-5xl mx-auto px-1 sm:px-4 lg:px-8 relative z-10">
        {/* Header */}
        <PageHeader
          backTo="/"
          icon={<Star className="text-accent shrink-0" size={28} />}
          title={t('internationalSpecialists')}
        />
        <p className="text-sm font-semibold text-muted-foreground mb-6">{t('specialistsSubtitle')}</p>

        <PageFilterBar
          label={t('filters') || 'Filtrar por:'}
          searchValue={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder={t('searchSpecialists') || 'Procurar por nome ou categoria...'}
          className="mb-6"
        >
          <select value={filterCategory} onChange={(e) => setFilterCategory(e.target.value)} className={filterSelectClassName}>
            <option value="all">{t('allCategories') || 'Qualquer Categoria'}</option>
            {categories.map(category => (
              <option key={category} value={category}>{t(category) || category}</option>
            ))}
          </select>
          <select value={filterLocation} onChange={(e) => setFilterLocation(e.target.value)} className={filterSelectClassName}>
            <option value="all">{t('allLocations') || 'Qualquer Localização'}</option>
            {locations.map(location => (
              <option key={location} value={location}>{location}</option>
            ))}
          </select>
        </PageFilterBar>
      </div>

      <div className="mx-auto max-w-5xl px-3 py-5 sm:px-4 sm:py-6 lg:px-8">
        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <SpecialistCardSkeleton key={i} />
            ))}
          </div>
        ) : (
          // Dimmed while the answer for new text or filters is on its way; the cards stay put.
          <div aria-busy={directory.isUpdating} className={`grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 transition-opacity ${directory.isUpdating ? 'opacity-60' : ''}`}>
            {orderedSpecialists.length === 0 ? (
              <div className="col-span-full py-32 text-center flex flex-col items-center justify-center bg-surface rounded-sm border border-dashed border-border">
                <div className="w-24 h-24 rounded-sm bg-surface-2 border border-border flex items-center justify-center text-muted-foreground mb-8 opacity-40">
                  <User size={64} />
                </div>
                <h3 className="text-xl font-semibold text-foreground mb-2">{t('noSpecialistsFound')}</h3>
                <p className="text-muted-foreground text-sm font-semibold opacity-70">{t('tryDifferentSearchDesc')}</p>
              </div>
            ) : (
              orderedSpecialists.map((specialist, index) => (
                <SpecialistCard key={specialist.id} specialist={specialist} index={index} />
              ))
            )}
          </div>
        )}
        {directory.isError && !loading && (
          <div role="alert" className="mt-6 flex flex-col items-center gap-3 text-center">
            <p className="text-sm font-semibold text-error">{t('directoryLoadError') || 'Não foi possível carregar a lista.'}</p>
            <button type="button" onClick={directory.retry} className="ui-pill ui-pill--keep-label">{t('retry') || 'Tentar novamente'}</button>
          </div>
        )}
        {directory.hasMore && !loading && (
          <div className="mt-6">
            <button type="button" onClick={directory.loadMore} disabled={directory.isFetchingMore} className="ui-pill ui-pill--keep-label w-full">
              {directory.isFetchingMore && <Loader2 size={14} className="animate-spin shrink-0" />}
              {t('seeMore') || 'Ver mais'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function SpecialistCard({ specialist, index }: { specialist: Specialist, index: number }) {
  const { t, translateValue } = useLanguage();
  const { openBooking } = useBooking();
  const [categoriesExpanded, setCategoriesExpanded] = useState(false);

  const hasMoreCategories = specialist.categories.length > 1;
  const displayedCategories = categoriesExpanded ? specialist.categories : specialist.categories.slice(0, 1);

  return (
    <motion.div
      initial={{ opacity: 0, y: 30 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, delay: Math.min(index, 6) * 0.04 }}
      className="group relative h-[430px] flex flex-col overflow-hidden rounded-sm border border-border bg-surface transition-colors hover:border-muted-foreground"
    >
      {/* Image */}
      <div className="relative h-[180px] shrink-0 overflow-hidden bg-surface-2">
        <Avatar src={specialist.avatar} className="w-full h-full group-hover:scale-105 transition-transform duration-500" />
        <div className="absolute inset-0 bg-gradient-to-t from-surface via-transparent to-black/40" />

        {/* Top corner tags */}
        <div className="absolute top-3 left-3 flex flex-col gap-1.5 items-start">
          {specialist.isVerified && (
            <span className="px-2.5 py-1 rounded-sm text-xs font-semibold bg-black/60 backdrop-blur-md border border-border text-accent flex items-center gap-1">
              <CheckCircle2 size={10} /> {t('verified')}
            </span>
          )}
          {specialist.location && (
            <span className="px-2.5 py-1 rounded-sm text-xs font-semibold bg-black/60 backdrop-blur-md border border-border text-white flex items-center gap-1">
              <MapPin size={9} /> <span className="truncate max-w-[140px]">{specialist.location}</span>
            </span>
          )}
        </div>

        {/* Rating badge — only for a specialist who has reviews. Black on the blue accent. */}
        {specialist.rating !== null && (
          <div className="absolute bottom-3 right-3">
            <span className="px-2.5 py-1 rounded-sm text-xs font-bold bg-accent text-black flex items-center gap-1">
              <Star size={9} className="fill-black" /> {specialist.rating.toFixed(1)} ({specialist.reviews})
            </span>
          </div>
        )}
      </div>

      {/* Content details */}
      <div className="flex min-h-0 flex-1 flex-col p-4">
        <h3 className="text-sm font-semibold tracking-wide text-foreground group-hover:text-accent transition-colors">
          {specialist.name}
        </h3>

        {/* Category Tags */}
        <div className="mt-3 flex min-h-0 flex-1 content-start flex-wrap items-start gap-1.5 overflow-y-auto scrollbar-hide">
          {displayedCategories.map((tag) => (
            <span
              key={tag}
              className="text-xs bg-surface-2 text-gray-300 px-2 py-0.5 rounded-sm border border-border font-medium"
            >
              #{t(tag) || tag}
            </span>
          ))}
          {hasMoreCategories && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setCategoriesExpanded((prev) => !prev);
              }}
              className="text-xs bg-surface-2 text-gray-500 hover:text-foreground px-1.5 py-0.5 rounded-sm border border-border font-bold transition-colors"
            >
              {categoriesExpanded ? t('showLess') : '...'}
            </button>
          )}
        </div>

        {/* Actions buttons */}
        <div className="mt-3 grid shrink-0 grid-cols-1 gap-2 border-t border-border pt-3">
          <button
            onClick={() => {
              // Starting a booking is the strongest positive signal any surface here can
              // produce — it is someone spending money on the recommendation being right.
              recordRecEvent(
                { type: 'booking_start', kind: 'specialist', id: specialist.id },
                'specialists'
              );
              openBooking(specialist.id);
            }}
            className="w-full py-2.5 rounded-sm text-sm font-semibold flex items-center justify-center gap-1.5 transition-all border bg-cta hover:bg-cta-hover text-cta-foreground border-transparent active:scale-95"
          >
            {t('bookConsultation')}
          </button>
          <Link
            onClick={() =>
              recordRecEvent(
                { type: 'specialist_view', kind: 'specialist', id: specialist.id },
                'specialists'
              )
            }
            to={`/specialists/${specialist.id}?tab=menu`}
            className="w-full py-2.5 rounded-sm text-sm font-semibold flex items-center justify-center gap-1.5 transition-all border bg-surface border-border hover:bg-surface-2 text-foreground"
          >
            {t('viewServiceMenu')} <ArrowRight size={14} className="group-hover:translate-x-1 transition-transform" />
          </Link>
        </div>
      </div>
    </motion.div>
  );
}

/**
 * A card while the directory loads: the same 430px box, the 180px picture, the name, one
 * category chip and the two buttons, each the height the loaded card gives it.
 */
function SpecialistCardSkeleton() {
  return (
    <div aria-hidden="true" className="relative h-[430px] flex flex-col overflow-hidden rounded-sm border border-border bg-surface">
      <Skeleton className="h-[180px] w-full shrink-0 rounded-none" />
      <div className="flex min-h-0 flex-1 flex-col p-4">
        <div className="flex h-5 items-center"><Skeleton className="h-3.5 w-2/3" /></div>
        <div className="mt-3 flex min-h-0 flex-1 content-start flex-wrap items-start gap-1.5">
          <Skeleton className="h-[22px] w-24" />
        </div>
        <div className="mt-3 grid shrink-0 grid-cols-1 gap-2 border-t border-border pt-3">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      </div>
    </div>
  );
}
