import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, PlusCircle, Users } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { formatCount } from '../lib/formatCount';
import { EVENT_CATEGORIES } from '../lib/eventCategories';
import { Skeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { UiEmptyState } from '../components/ui/Surface';
import { PageFilterBar, filterSelectClassName, filterToggleClassName } from '../components/ui/PageFilters';
import '../components/ui/listRows.css';
import { queryKeys } from '../lib/queryKeys';
import { publicContentQueryOptions } from '../lib/queryOptions';

interface EventRow {
  id: string;
  organizer_id: string;
  title: string;
  category: string;
  description: string | null;
  city: string;
  event_date: string;
  start_time: string;
  end_time: string | null;
  max_participants: number | null;
  participant_count: number;
  countries: { name: string } | null;
}

/** The events, as Settings lists its own: a group of rows for what is coming, one for what is done. */
export function EventsPage() {
  const { t, language } = useLanguage();
  const { profile } = useAuth();
  const { data: events = [], isLoading, isError } = useQuery({
    ...publicContentQueryOptions(),
    queryKey: queryKeys.events.list(),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('events')
        .select('id, organizer_id, title, category, description, city, event_date, start_time, end_time, max_participants, participant_count, countries(name)')
        .order('event_date', { ascending: true });
      if (error) throw error;
      return (data || []) as unknown as EventRow[];
    },
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCountry, setSelectedCountry] = useState('all');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [onlyMine, setOnlyMine] = useState(false);

  const canCreate = profile?.role === 'admin' || ['leader', 'coordinator'].includes(profile?.platform_role);

  const countryOptions = useMemo(() => {
    const names = new Set<string>();
    events.forEach((e) => { if (e.countries?.name) names.add(e.countries.name); });
    return Array.from(names).sort();
  }, [events]);

  // What the filters let through, split by whether the event has ended.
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

  const eventRow = (event: EventRow) => {
    const day = new Date(`${event.event_date}T00:00:00`);
    const place = [event.city, event.countries?.name].filter(Boolean).join(', ');
    return (
      <Link key={event.id} to={`/eventos/${event.id}`} className="ui-list-row">
        <span className="ui-row-thumb shrink-0">
          <span className="flex flex-col items-center leading-none">
            <span>{day.getDate()}</span>
            <span className="mt-0.5 text-xs font-semibold">{day.toLocaleDateString(language, { month: 'short' })}</span>
          </span>
        </span>
        <span className="ui-list-main">
          <span className="ui-list-title">{event.title}</span>
          <span className="ui-list-desc">{t(`eventCategory_${event.category}`)} · {place}</span>
          <span className="ui-list-desc">{day.toLocaleDateString(language)} · {event.start_time?.slice(0, 5)}</span>
        </span>
        <span className="ui-list-desc flex shrink-0 items-center gap-1">
          <Users size={14} aria-hidden="true" /> {formatCount(event.participant_count, language)}{event.max_participants ? `/${formatCount(event.max_participants, language)}` : ''}
        </span>
        <ChevronRight className="ui-list-chevron" aria-hidden="true" />
      </Link>
    );
  };

  return (
    <div className="ui-shell settings-shell pb-16">
      <PageHeader showOnMobile backTo="/" title={t('events')} />

      <div className="ui-list-page">
        {canCreate && (
          <section className="ui-card">
            <Link to="/eventos/criar" className="ui-list-row" data-guide="events-create">
              <PlusCircle className="ui-list-icon" aria-hidden="true" />
              <span className="ui-list-main ui-list-title">{t('createEvent')}</span>
              <ChevronRight className="ui-list-chevron" aria-hidden="true" />
            </Link>
          </section>
        )}

        <PageFilterBar
          label={t('filters') || 'Filtrar por:'}
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={t('search') || 'Pesquisar'}
          className="mb-0"
        >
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
            <h2 className="ui-list-heading">{t('upcomingEvents')}</h2>
            <div className="ui-card">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="ui-list-row">
                  <Skeleton className="h-11 w-11 shrink-0" />
                  <span className="ui-list-main">
                    <Skeleton className="h-4 w-48 max-w-full" />
                    <Skeleton className="h-3 w-32 max-w-full" />
                  </span>
                </div>
              ))}
            </div>
          </section>
        ) : isError ? (
          <UiEmptyState title={<span className="text-error">{t('cmGenericError')}</span>} />
        ) : upcoming.length === 0 && completed.length === 0 ? (
          <UiEmptyState
            icon={<Users size={26} />}
            title={t('noResultsForFilter')}
            action={canCreate && <Link to="/eventos/criar" className="ui-pill ui-pill--primary">{t('createEvent')}</Link>}
          />
        ) : (
          <>
            {upcoming.length > 0 && (
              <section>
                <h2 className="ui-list-heading">{t('upcomingEvents')}</h2>
                <div className="ui-card" data-guide="events-list">{upcoming.map(eventRow)}</div>
              </section>
            )}
            {completed.length > 0 && (
              <section>
                <h2 className="ui-list-heading">{t('completedEvents')}</h2>
                <div className="ui-card">{completed.map(eventRow)}</div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
