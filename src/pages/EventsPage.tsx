import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Calendar, Users, MapPin, Search, Filter, PlusCircle, Clock, X } from 'lucide-react';
import { motion } from 'motion/react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { EVENT_CATEGORIES } from '../lib/eventCategories';
import { CardSkeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { PageFilterBar, SearchField, filterSelectClassName, filterToggleClassName } from '../components/ui/PageFilters';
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

export function EventsPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { data: events = [], isLoading } = useQuery({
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
  const [cityFilter, setCityFilter] = useState('');
  const [timeframe, setTimeframe] = useState<'upcoming' | 'completed'>('upcoming');
  const [onlyMine, setOnlyMine] = useState(false);

  const canCreate = profile?.role === 'admin' || ['leader', 'coordinator'].includes(profile?.platform_role);

  const countryOptions = useMemo(() => {
    const names = new Set<string>();
    events.forEach((e) => { if (e.countries?.name) names.add(e.countries.name); });
    return Array.from(names).sort();
  }, [events]);

  const filtered = useMemo(() => {
    const now = new Date();
    const query = searchQuery.trim().toLowerCase();
    return events.filter((e) => {
      const eventEnd = new Date(`${e.event_date}T${e.end_time || e.start_time}`);
      const isUpcoming = eventEnd >= now;
      if (timeframe === 'upcoming' && !isUpcoming) return false;
      if (timeframe === 'completed' && isUpcoming) return false;
      if (onlyMine && e.organizer_id !== profile?.id) return false;
      if (selectedCountry !== 'all' && e.countries?.name !== selectedCountry) return false;
      if (selectedCategory !== 'all' && e.category !== selectedCategory) return false;
      if (cityFilter.trim() && !e.city.toLowerCase().includes(cityFilter.trim().toLowerCase())) return false;
      if (query && !e.title.toLowerCase().includes(query) && !(e.description || '').toLowerCase().includes(query)) return false;
      return true;
    });
  }, [events, searchQuery, selectedCountry, selectedCategory, cityFilter, timeframe, onlyMine, profile?.id]);

  return (
    <div className="mx-auto min-h-screen max-w-6xl bg-background px-4 pb-24 text-foreground sm:px-6 lg:px-8">
      <PageHeader
        backTo="/"
        icon={<Calendar className="text-accent shrink-0" size={28} />}
        title={t('events')}
        subtitle={t('inPersonCommunity')}
        right={canCreate && (
          <button
            onClick={() => navigate('/eventos/criar')}
            className="px-8 py-4 bg-milk text-slate-900 font-semibold text-sm rounded-sm hover:opacity-90 transition-all flex items-center gap-3"
          >
            <PlusCircle size={18} /> {t('createEvent')}
          </button>
        )}
      />

      <PageFilterBar
        label={t('filters') || 'Filtrar por:'}
        searchValue={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder={t('search') || 'Pesquisar'}
        className="mb-6"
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
        <SearchField
          value={cityFilter}
          onValueChange={setCityFilter}
          placeholder={t('city') || 'Cidade'}
          icon={MapPin}
          wrapperClassName="w-full sm:w-36 md:w-36"
        />
      </PageFilterBar>

      <div className="flex items-center gap-1 overflow-x-auto scrollbar-hide border-b border-border mb-8">
        {([
          { id: 'upcoming', label: t('upcomingEvents'), icon: Calendar },
          { id: 'completed', label: t('completedEvents'), icon: Clock },
        ] as { id: typeof timeframe; label: string; icon: typeof Calendar }[]).map((tab) => (
          <button
            key={tab.id}
            onClick={() => setTimeframe(tab.id)}
            className={`shrink-0 flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 -mb-px transition-colors whitespace-nowrap ${timeframe === tab.id ? 'border-accent text-accent' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
          >
            <tab.icon size={14} />
            {tab.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
        {isLoading ? (
          Array.from({ length: 6 }).map((_, i) => <CardSkeleton key={i} />)
        ) : filtered.length === 0 ? (
          <p className="text-muted-foreground text-sm col-span-full text-center py-12">{t('noResultsForFilter')}</p>
        ) : (
          filtered.map((event, index) => (
            <motion.div
              key={event.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.03 }}
              onClick={() => navigate(`/eventos/${event.id}`)}
              className="group bg-surface rounded-sm overflow-hidden border border-border hover:border-accent/30 transition-all duration-300 flex flex-col cursor-pointer"
            >
              <div className="p-6 flex items-center gap-4 border-b border-border">
                <div className="w-12 h-12 shrink-0 bg-accent/10 rounded-sm flex items-center justify-center border border-accent/20">
                  <Calendar size={22} className="text-accent" />
                </div>
                <span className="text-accent text-xs font-semibold px-2.5 py-1 bg-accent/10 border border-accent/20 rounded-sm">
                  {t(`eventCategory_${event.category}`)}
                </span>
              </div>
              <div className="p-6 flex-grow flex flex-col justify-between">
                <div>
                  <div className="flex items-center gap-2 text-accent text-xs font-semibold mb-3">
                    <MapPin size={14} /><span>{event.city}{event.countries?.name ? `, ${event.countries.name}` : ''}</span>
                  </div>
                  <h3 className="text-base font-semibold mb-4 line-clamp-2 group-hover:text-accent transition-colors text-foreground">{event.title}</h3>
                  <div className="flex items-center justify-between mb-6 text-muted-foreground bg-surface-2 rounded-sm p-4 border border-border text-xs font-semibold">
                    <span className="flex items-center gap-1.5"><Clock size={13} className="text-accent" /> {new Date(event.event_date).toLocaleDateString()} · {event.start_time?.slice(0, 5)}</span>
                    <span className="flex items-center gap-1.5"><Users size={13} className="text-accent" /> {event.participant_count}{event.max_participants ? `/${event.max_participants}` : ''}</span>
                  </div>
                </div>
                <button className="w-full py-3 bg-milk text-slate-900 font-semibold rounded-sm text-sm hover:opacity-90 transition-all active:scale-95">
                  {t('participate')}
                </button>
              </div>
            </motion.div>
          ))
        )}
      </div>
    </div>
  );
}
