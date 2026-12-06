import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { EVENT_CATEGORIES } from '../lib/eventCategories';
import { Skeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { UiEmptyState } from '../components/ui/Surface';
import { PageFilterBar, filterSelectClassName, filterToggleClassName } from '../components/ui/PageFilters';
import { EventsMeetupCard, type EventsMeetupRow } from '../components/EventsMeetupCard';
import { EventFeedCard } from '../components/EventFeedCard';
import { CreateCirclePlus } from '../components/ui/CreateCirclePlus';
import '../components/ui/listRows.css';
import '../components/eventsMeetup.css';
import '../components/eventFeed.css';
import { queryKeys } from '../lib/queryKeys';
import { publicContentQueryOptions } from '../lib/queryOptions';

type EventRow = EventsMeetupRow & {
  organizer_id: string;
  description: string | null;
};

function toFeedEvent(row: EventRow) {
  const avatar = row.organizer?.avatar_url?.trim();
  return {
    id: row.id,
    type: 'event',
    title: row.title,
    description: row.description || undefined,
    category: row.category,
    city: row.city,
    country_name: row.countries?.name,
    event_date: row.event_date,
    start_time: row.start_time,
    participant_count: row.participant_count,
    max_participants: row.max_participants,
    participant_avatars: avatar ? [avatar] : [],
    timestamp: `${row.event_date}T${row.start_time || '00:00:00'}`,
  };
}

/** Events page — Em breve uses feed event cards; upcoming/completed stay two-column meetup cards. */
export function EventsPage() {
  const { t } = useLanguage();
  const { profile, session } = useAuth();
  const { data: events = [], isLoading, isError } = useQuery({
    ...publicContentQueryOptions(),
    queryKey: queryKeys.events.list(),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('events')
        .select('id, organizer_id, title, category, description, city, event_date, start_time, end_time, max_participants, participant_count, countries(name), organizer:profiles!events_organizer_id_fkey(full_name, avatar_url)')
        .order('event_date', { ascending: true });
      if (error) throw error;
      return (data || []) as unknown as EventRow[];
    },
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [selectedCountry, setSelectedCountry] = useState('all');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [onlyMine, setOnlyMine] = useState(false);

  const canCreate = profile?.role === 'admin' || ['leader', 'coordinator'].includes(profile?.platform_role);

  const countryOptions = useMemo(() => {
    const names = new Set<string>();
    events.forEach((e) => { if (e.countries?.name) names.add(e.countries.name); });
    return Array.from(names).sort();
  }, [events]);

  const { upcoming, completed } = useMemo(() => {
    const now = new Date();
    const query = searchQuery.trim().toLowerCase();
    const upcomingRows: EventRow[] = [];
    const completedRows: EventRow[] = [];
    events.forEach((e) => {
      if (onlyMine && e.organizer_id !== profile?.id) return;
      if (selectedCountry !== 'all' && e.countries?.name !== selectedCountry) return;
      if (selectedCategory !== 'all' && e.category !== selectedCategory) return;
      if (query && !e.title.toLowerCase().includes(query) && !(e.description || '').toLowerCase().includes(query)) return;
      const eventEnd = new Date(`${e.event_date}T${e.end_time || e.start_time}`);
      (eventEnd >= now ? upcomingRows : completedRows).push(e);
    });
    return { upcoming: upcomingRows, completed: completedRows };
  }, [events, searchQuery, selectedCountry, selectedCategory, onlyMine, profile?.id]);

  // Em breve = nearest in the feed-style rail; Próximos Eventos always lists upcoming below.
  const happeningSoonFeed = useMemo(() => upcoming.slice(0, 8).map(toFeedEvent), [upcoming]);

  return (
    <div className="ui-shell settings-shell pb-16">
      <PageHeader
        showOnMobile
        backTo="/"
        title={t('events')}
        search={{
          open: showSearch,
          value: searchQuery,
          onValueChange: setSearchQuery,
          onOpenChange: setShowSearch,
          placeholder: t('search') || 'Pesquisar',
          label: t('search') || 'Pesquisar',
          closeLabel: t('close') || 'Close',
        }}
      />

      <div className="ui-list-page events-meetup-page">
        <PageFilterBar label={t('filters') || 'Filtrar por:'}>
          {canCreate && (
            <button onClick={() => setOnlyMine(!onlyMine)} className={filterToggleClassName(onlyMine)}>
              {t('myCreatedEvents')}
            </button>
          )}
          <select value={selectedCountry} onChange={(e) => setSelectedCountry(e.target.value)} className={filterSelectClassName}>
            <option value="all">{t('all') || 'Todos'}</option>
            {countryOptions.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
          <select value={selectedCategory} onChange={(e) => setSelectedCategory(e.target.value)} className={filterSelectClassName}>
            <option value="all">{t('category')}</option>
            {EVENT_CATEGORIES.map((key) => (
              <option key={key} value={key}>{t(`eventCategory_${key}`)}</option>
            ))}
          </select>
        </PageFilterBar>

        {isLoading ? (
          <section aria-busy="true">
            <div className="events-meetup-section-head">
              <h2>{t('eventsHappeningSoon') || t('upcomingEvents')}</h2>
            </div>
            <div className="event-feed-rail" data-testid="events-happening-rail">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="event-feed-card" aria-hidden>
                  <Skeleton className="absolute inset-0 h-full w-full rounded-[22px]" />
                </div>
              ))}
            </div>
          </section>
        ) : isError ? (
          <UiEmptyState title={<span className="text-error">{t('cmGenericError')}</span>} />
        ) : upcoming.length === 0 && completed.length === 0 ? (
          <UiEmptyState
            icon={<UsersEmpty />}
            title={t('noResultsForFilter')}
            action={canCreate && (
              <Link to="/eventos/criar" className="ui-pill ui-pill--primary" data-guide="events-create">
                {t('createEvent')}
              </Link>
            )}
          />
        ) : (
          <>
            <section data-guide="events-list">
              <div className="events-meetup-section-head">
                <h2>{t('eventsHappeningSoon') || t('upcomingEvents')}</h2>
                {canCreate && (
                  <Link to="/eventos/criar" className="events-meetup-create" data-guide="events-create">
                    <Plus size={15} strokeWidth={4.5} aria-hidden />
                    {t('createEvent')}
                  </Link>
                )}
              </div>
              <EventFeedCard
                events={happeningSoonFeed}
                session={session}
                priority
                hideHeader
                showCreateWhenEmpty
                railTestId="events-happening-rail"
                createGuide="events-create-rail"
                className="mb-0"
              />
            </section>

            <section>
              <div className="events-meetup-section-head">
                <h2>{t('upcomingEvents')}</h2>
              </div>
              {upcoming.length > 0 ? (
                <div className="events-meetup-stack" data-testid="events-upcoming-stack">
                  {upcoming.map((event) => (
                    <EventsMeetupCard key={event.id} event={event} wide />
                  ))}
                  <Link to="/eventos/criar" className="events-meetup-host-cta" data-testid="events-upcoming-create-cta">
                    <span className="events-meetup-host-cta-icon" aria-hidden>
                      <CreateCirclePlus />
                    </span>
                    <span className="events-meetup-host-cta-copy">
                      <p className="events-meetup-host-cta-title">{t('eventsHostEmptyTitle')}</p>
                      <p className="events-meetup-host-cta-desc">{t('eventsHostEmptyDesc')}</p>
                    </span>
                  </Link>
                </div>
              ) : (
                <Link to="/eventos/criar" className="events-meetup-host-cta" data-testid="events-upcoming-create-cta">
                  <span className="events-meetup-host-cta-icon" aria-hidden>
                    <CreateCirclePlus />
                  </span>
                  <span className="events-meetup-host-cta-copy">
                    <p className="events-meetup-host-cta-title">{t('eventsHostEmptyTitle')}</p>
                    <p className="events-meetup-host-cta-desc">{t('eventsHostEmptyDesc')}</p>
                  </span>
                </Link>
              )}
            </section>

            {completed.length > 0 && (
              <section>
                <div className="events-meetup-section-head">
                  <h2>{t('completedEvents')}</h2>
                </div>
                <div className="events-meetup-stack" data-testid="events-completed-stack">
                  {completed.map((event) => (
                    <EventsMeetupCard key={event.id} event={event} wide />
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function UsersEmpty() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="9" cy="7" r="4" stroke="currentColor" strokeWidth="2" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
