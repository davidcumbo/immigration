import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Calendar, Users, MapPin, Search, Filter, PlusCircle, Clock, X } from 'lucide-react';
import { motion } from 'motion/react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { EVENT_CATEGORIES } from '../lib/eventCategories';
import { CardSkeleton } from '../components/ui/Skeleton';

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
  const [events, setEvents] = useState<EventRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCountry, setSelectedCountry] = useState('all');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [cityFilter, setCityFilter] = useState('');
  const [timeframe, setTimeframe] = useState<'upcoming' | 'completed'>('upcoming');
  const [onlyMine, setOnlyMine] = useState(false);

  const canCreate = profile?.role === 'admin' || ['leader', 'coordinator'].includes(profile?.platform_role);

  useEffect(() => {
    const fetchEvents = async () => {
      setIsLoading(true);
      const { data, error } = await supabase
        .from('events')
        .select('id, organizer_id, title, category, description, city, event_date, start_time, end_time, max_participants, participant_count, countries(name)')
        .order('event_date', { ascending: true });
      if (!error && data) setEvents(data as any);
      setIsLoading(false);
    };
    fetchEvents();
  }, []);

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
    <div className="max-w-6xl mx-auto px-1 py-4 sm:px-4 md:p-6 pb-24 bg-background min-h-screen text-foreground">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12 py-8 border-b border-border">
        <div className="hidden md:flex items-center gap-6">
          <div className="w-16 h-16 bg-accent/10 rounded-sm flex items-center justify-center border border-accent/20">
            <Calendar size={32} className="text-accent" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-foreground mb-2">{t('events')}</h1>
            <p className="text-muted-foreground text-sm font-semibold leading-relaxed">{t('inPersonCommunity')}</p>
          </div>
        </div>
        {canCreate && (
          <button
            onClick={() => navigate('/eventos/criar')}
            className="px-8 py-4 bg-milk text-slate-900 font-semibold text-sm rounded-sm hover:opacity-90 transition-all flex items-center gap-3"
          >
            <PlusCircle size={18} /> {t('createEvent')}
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 mb-8 bg-surface-2 border border-border rounded-sm p-1 w-fit">
        <button
          onClick={() => setTimeframe('upcoming')}
          className={`px-4 py-2 rounded-sm text-xs font-semibold transition-all ${timeframe === 'upcoming' ? 'bg-accent text-accent-foreground' : 'text-muted-foreground'}`}
        >
          {t('upcomingEvents')}
        </button>
        <button
          onClick={() => setTimeframe('completed')}
          className={`px-4 py-2 rounded-sm text-xs font-semibold transition-all ${timeframe === 'completed' ? 'bg-accent text-accent-foreground' : 'text-muted-foreground'}`}
        >
          {t('completedEvents')}
        </button>
        {canCreate && (
          <button
            onClick={() => setOnlyMine(!onlyMine)}
            className={`px-4 py-2 rounded-sm text-xs font-semibold transition-all ${onlyMine ? 'bg-accent text-accent-foreground' : 'text-muted-foreground'}`}
          >
            {t('myCreatedEvents')}
          </button>
        )}
      </div>

      <div className="bg-surface border border-border rounded-sm p-4 flex flex-col md:flex-row gap-4 items-center justify-between mb-12">
        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
          <span className="text-muted-foreground text-xs font-bold flex items-center gap-1.5 bg-surface-2 px-3 py-1.5 rounded-sm border border-border">
            <Filter size={13} className="text-accent" /> {t('filters') || 'Filtrar por:'}
          </span>
          <select
            value={selectedCountry}
            onChange={(e) => setSelectedCountry(e.target.value)}
            className="bg-surface border border-border rounded-sm text-xs px-3 py-1.5 text-foreground focus:outline-none focus:ring-1 focus:ring-accent cursor-pointer"
          >
            <option value="all">{t('all') || 'Todos'}</option>
            {countryOptions.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="bg-surface border border-border rounded-sm text-xs px-3 py-1.5 text-foreground focus:outline-none focus:ring-1 focus:ring-accent cursor-pointer"
          >
            <option value="all">{t('category')}</option>
            {EVENT_CATEGORIES.map((key) => (
              <option key={key} value={key}>{t(`eventCategory_${key}`)}</option>
            ))}
          </select>
          <input
            type="text"
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
            placeholder={t('city') || 'Cidade'}
            className="bg-surface border border-border rounded-sm text-xs px-3 py-1.5 text-foreground w-28 focus:outline-none focus:ring-1 focus:ring-accent"
          />
        </div>
        <div className="relative w-full md:w-72">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('search') || 'Pesquisar'}
            className="w-full bg-surface border border-border rounded-sm text-xs pl-9 pr-3 py-1.5 text-foreground transition-all"
          />
          {searchQuery && (
            <button onClick={() => setSearchQuery('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-1">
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
