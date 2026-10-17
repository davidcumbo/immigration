import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, MapPin, Search, Star, User } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { Link } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useBooking } from '../lib/BookingContext';
import { SEARCH_MAX_QUERY_LENGTH } from '../lib/searchClient';
import { Skeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { FilterDialog, filterSelectClassName } from '../components/ui/PageFilters';
import { UiEmptyState } from '../components/ui/Surface';
import { cn } from '../lib/utils';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { useAuth } from '../lib/AuthContext';
import { fetchRecommendedOrder } from '../lib/recommendations/client';
import { recordImpressions, recordRecEvent } from '../lib/recommendations/signals';
import { fetchSpecialistsByIds, fetchSpecialistsPage, type Specialist, type SpecialistFilters } from '../lib/specialistsDirectory';
import { useDirectoryList } from '../hooks/useDirectoryList';
import { DirectoryFooter } from '../components/ui/DirectoryFooter';
import { VerifiedBadge } from '../components/VerifiedBadge';
import '../components/specialists/specialists.css';

export function SpecialistsPage() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const [searchTerm, setSearchTerm] = useState('');
  // The results heading: where a submitted search sends the focus.
  const resultsHeading = useRef<HTMLHeadingElement>(null);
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

  const sectionLabel = directory.searching ? t('specialistsResults') : t('recommended');
  // Opening the list with other filters keeps the previous cards on screen while the new ones
  // load; when none of them is left, that moment is the loading state, not "nothing found".
  const loadingCards = loading || (directory.isUpdating && orderedSpecialists.length === 0);

  // Laid out like a category's page on HIMMIH (owner, 2026-10-17: "os cards e o input de pesquisa, como a
  // página de produtos dentro duma categoria"), with what a specialist has: the bar with the filters'
  // trigger, the search as the comment composer, the section's name, then the cards two across on a phone.
  return (
    <div className="ui-shell ui-shell--wide" data-loading={loading}>
      <PageHeader backTo="/" title={t('internationalSpecialists')} />
      <FilterDialog title={t('filters')} triggerLabel={t('filters')}>
        <select value={filterCategory} onChange={(e) => setFilterCategory(e.target.value)} className={filterSelectClassName} aria-label={t('category')}>
          <option value="all">{t('allCategories') || 'Qualquer Categoria'}</option>
          {categories.map(category => (
            <option key={category} value={category}>{t(category) || category}</option>
          ))}
        </select>
        <select value={filterLocation} onChange={(e) => setFilterLocation(e.target.value)} className={filterSelectClassName} aria-label={t('location')}>
          <option value="all">{t('allLocations') || 'Qualquer Localização'}</option>
          {locations.map(location => (
            <option key={location} value={location}>{location}</option>
          ))}
        </select>
      </FilterDialog>

      <SpecialistSearchBar
        value={searchTerm}
        onChange={setSearchTerm}
        onSubmit={() => resultsHeading.current?.focus({ preventScroll: true })}
        label={t('searchSpecialists') || 'Pesquisar especialistas...'}
      />

      <h2 ref={resultsHeading} tabIndex={-1} className="ui-section-label specialist-results-label">{sectionLabel}</h2>
      {loadingCards ? (
        <div className="specialist-grid" aria-busy="true" aria-label={t('loading')}>
          {Array.from({ length: 8 }, (_, index) => (
            <SpecialistCardSkeleton key={index} />
          ))}
        </div>
      ) : orderedSpecialists.length === 0 && !directory.isError ? (
        <UiEmptyState icon={<User size={26} />} title={t('noSpecialistsFound')} desc={t('tryDifferentSearchDesc')} />
      ) : (
        // Dimmed while the answer for new text or filters is on its way; the cards stay put.
        <div aria-busy={directory.isUpdating} className={cn('specialist-grid transition-opacity', directory.isUpdating && 'opacity-60')}>
          {orderedSpecialists.map((specialist) => (
            <SpecialistCard key={specialist.id} specialist={specialist} />
          ))}
        </div>
      )}
      {!loadingCards && <DirectoryFooter {...directory} />}
    </div>
  );
}

/**
 * The search, drawn as the comment composer (CommentSection): the reader's avatar, the field, the round
 * blue control. The list follows the typing; the control (or the keyboard's search key) hands the focus
 * to the results, which puts a phone's keyboard away. The text is cut at the search index's limit.
 */
function SpecialistSearchBar({ value, onChange, onSubmit, label }: { value: string; onChange: (value: string) => void; onSubmit: () => void; label: string }) {
  const { t } = useLanguage();
  const { session } = useAuth();
  return (
    <div role="search" className="specialist-search">
      <div className="specialist-search-avatar" aria-hidden="true">
        <Avatar src={session?.user.user_metadata.avatar_url} className="w-full h-full" />
      </div>
      <input
        type="text"
        enterKeyHint="search"
        maxLength={SEARCH_MAX_QUERY_LENGTH}
        value={value}
        onChange={(event) => onChange(event.target.value.slice(0, SEARCH_MAX_QUERY_LENGTH))}
        onKeyDown={(event) => event.key === 'Enter' && onSubmit()}
        placeholder={label}
        aria-label={label}
        className="ui-input min-w-0 flex-1"
      />
      <button
        type="button"
        onClick={onSubmit}
        disabled={!value.trim()}
        aria-label={t('search')}
        className="ui-control ui-control--primary disabled:cursor-not-allowed"
      >
        <Search size={18} />
      </button>
    </div>
  );
}

/**
 * One specialist: the photo in a rounded square, with — at its top corner — the verification seal in a
 * round glass control when HIMMIH verified the specialist (owner, 2026-10-17: "aí onde tem o carrinho no
 * card, deve ter o símbolo de verificado (se for especialista verificado)", "deve ser responsivo"), and
 * the rating on the photo when there are reviews. Under it, what a specialist has (owner: "os
 * especialistas não têm preço, organize de acordo o que aí existe"): the name, the category (and how many
 * more), the place, then the two actions the directory always had — book a consultation, and the menu of
 * services. The photo and the name open the specialist's page.
 */
function SpecialistCard({ specialist }: { specialist: Specialist }) {
  const { t } = useLanguage();
  const { openBooking } = useBooking();
  const href = `/specialists/${specialist.id}`;
  const [category, ...moreCategories] = specialist.categories;
  const viewed = () => recordRecEvent({ type: 'specialist_view', kind: 'specialist', id: specialist.id }, 'specialists');

  return (
    <article className="specialist-card">
      <div className="specialist-card-figure">
        <Link to={href} onClick={viewed} className="specialist-card-media" aria-label={specialist.name}>
          <Avatar src={specialist.avatar} alt="" className="specialist-card-photo" iconClassName="h-1/3 w-1/3" />
        </Link>
        {specialist.isVerified && (
          <span className="ui-control specialist-card-seal">
            <VerifiedBadge label={t('verified')} />
          </span>
        )}
        {/* Rating badge — only for a specialist who has reviews. Black on the blue accent. */}
        {specialist.rating !== null && (
          <span className="specialist-card-rating bg-accent text-black">
            <Star size={11} className="fill-black" aria-hidden="true" /> {specialist.rating.toFixed(1)} ({specialist.reviews})
          </span>
        )}
      </div>
      <div className="specialist-card-body">
        <Link to={href} onClick={viewed} className="specialist-card-name">{specialist.name}</Link>
        {category && (
          <p className="specialist-card-line">
            <span className="truncate">{t(category) || category}</span>
            {moreCategories.length > 0 && <span className="shrink-0">+{moreCategories.length}</span>}
          </p>
        )}
        {specialist.location && (
          <p className="specialist-card-line">
            <MapPin size={13} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{specialist.location}</span>
          </p>
        )}
        <div className="specialist-card-actions">
          <button
            type="button"
            onClick={() => {
              // Starting a booking is the strongest positive signal any surface here can
              // produce — it is someone spending money on the recommendation being right.
              recordRecEvent({ type: 'booking_start', kind: 'specialist', id: specialist.id }, 'specialists');
              openBooking(specialist.id);
            }}
            className="specialist-card-book"
          >
            {t('bookConsultation')}
          </button>
          <Link to={`${href}?tab=menu`} onClick={viewed} className="specialist-card-menu">
            <span className="truncate">{t('viewServiceMenu')}</span>
            <ArrowRight size={14} className="shrink-0" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </article>
  );
}

/** A card while the directory loads: the same photo square, the lines and the two actions. */
function SpecialistCardSkeleton() {
  return (
    <div className="specialist-card" aria-hidden="true">
      <Skeleton className="aspect-square w-full rounded-2xl" />
      <div className="specialist-card-body">
        <Skeleton className="h-3.5 w-5/6" />
        <Skeleton className="h-3 w-1/2" />
        <Skeleton className="h-3 w-2/5" />
        <div className="specialist-card-actions">
          <Skeleton className="h-9 w-full rounded-full" />
          <Skeleton className="h-9 w-full rounded-full" />
        </div>
      </div>
    </div>
  );
}
