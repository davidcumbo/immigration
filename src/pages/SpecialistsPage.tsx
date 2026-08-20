import React, { useEffect, useState } from 'react';
import { Search, Filter, MapPin, Star, CheckCircle2, Check, ArrowRight, Loader2, User, X } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { useBooking } from '../lib/BookingContext';
import { CardSkeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';

interface Specialist {
  id: string;
  name: string;
  categories: string[];
  avatar: string;
  location: string;
  rating: number;
  reviews: number;
  isVerified: boolean;
  tags: string[];
  public_id?: string;
}

export function SpecialistsPage() {
  const { t } = useLanguage();
  const { openBooking } = useBooking();
  const [specialists, setSpecialists] = useState<Specialist[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterCategory, setFilterCategory] = useState('all');
  const [filterLocation, setFilterLocation] = useState('all');

  useEffect(() => {
    fetchSpecialists();
  }, []);

  const fetchSpecialists = async () => {
    try {
      setLoading(true);
      const [businessRes, reviewsRes] = await Promise.all([
        supabase.from('business_profiles').select('*'),
        supabase.from('reviews').select('business_id, rating')
      ]);

      if (businessRes.error) throw businessRes.error;
      if (reviewsRes.error) throw reviewsRes.error;

      const formattedData = businessRes.data.map((item: any) => {
        const businessReviews = reviewsRes.data.filter(r => r.business_id === item.id);
        const avgRating = businessReviews.length > 0 
          ? (businessReviews.reduce((acc, r) => acc + r.rating, 0) / businessReviews.length).toFixed(1)
          : 4.8; // Default if no reviews

        return {
          id: item.id,
          name: item.business_name,
          categories: item.categories || (item.category ? [item.category] : []),
          avatar: item.logo_url || '',
          location: item.address || 'Portugal',
          rating: Number(avgRating),
          reviews: businessReviews.length,
          isVerified: item.is_verified,
          tags: item.tags || [],
          public_id: item.public_id
        };
      });

      setSpecialists(formattedData);
    } catch (err) {
      console.error('Error fetching specialists:', err);
    } finally {
      setLoading(false);
    }
  };

  const filteredSpecialists = specialists.filter(s => {
    const matchSearch = searchTerm.trim() === '' || 
      s.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.categories.some(c => t(c).toLowerCase().includes(searchTerm.toLowerCase()));

    const matchCategory = filterCategory === 'all' || s.categories.includes(filterCategory);
    const matchLocation = filterLocation === 'all' || s.location === filterLocation;

    return matchSearch && matchCategory && matchLocation;
  });

  const categories = Array.from(new Set(specialists.flatMap(s => s.categories)));
  const locations = Array.from(new Set(specialists.map(s => s.location)));

  return (
    <div className="min-h-screen bg-background" data-loading={loading}>
      <div className="max-w-7xl mx-auto px-4 relative z-10">
        {/* Header */}
        <PageHeader
          backTo="/"
          icon={<Star className="text-accent shrink-0" size={28} />}
          title={t('internationalSpecialists')}
          subtitle={t('specialistsSubtitle')}
        />

        {/* Filter Dashboard */}
        <div className="bg-surface border border-border rounded-sm p-4 flex flex-col md:flex-row gap-3 md:items-center justify-between mb-12">
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 w-full md:w-auto">
            <span className="w-fit text-gray-400 text-xs font-bold flex items-center gap-1.5 bg-surface-2 px-3 py-1.5 rounded-sm border border-border">
              <Filter size={13} className="text-accent" />
              {t('filters') || 'Filtrar por:'}
            </span>

            {/* Category Filter */}
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className="w-full sm:w-auto bg-surface border border-border hover:border-gray-500 rounded-sm text-xs px-3 py-1.5 text-foreground focus:outline-none focus:ring-1 focus:ring-accent cursor-pointer"
            >
              <option value="all">{t('allCategories') || 'Qualquer Categoria'}</option>
              {categories.map(category => (
                <option key={category} value={category}>{t(category) || category}</option>
              ))}
            </select>

            {/* Location Filter */}
            <select
              value={filterLocation}
              onChange={(e) => setFilterLocation(e.target.value)}
              className="w-full sm:w-auto bg-surface border border-border hover:border-gray-500 rounded-sm text-xs px-3 py-1.5 text-foreground focus:outline-none focus:ring-1 focus:ring-accent cursor-pointer"
            >
              <option value="all">{t('allLocations') || 'Qualquer Localização'}</option>
              {locations.map(location => (
                <option key={location} value={location}>{location}</option>
              ))}
            </select>
          </div>

          {/* Search Bar */}
          <div className="relative w-full md:w-72">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input
              type="text"
              placeholder={t('searchSpecialists') || 'Procurar por nome ou categoria...'}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-surface border border-border hover:border-gray-500 focus:border-accent focus:outline-none rounded-sm text-xs pl-9 pr-3 py-1.5 text-foreground transition-all placeholder:text-gray-500"
            />
            {searchTerm && (
              <button onClick={() => setSearchTerm('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-foreground">
                <X size={12} />
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-1 sm:px-4 py-8">
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-1">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <CardSkeleton key={i} />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-1">
            {filteredSpecialists.length === 0 ? (
              <div className="col-span-full py-32 text-center flex flex-col items-center justify-center bg-surface rounded-sm border border-dashed border-border">
                <div className="w-24 h-24 rounded-sm bg-surface-2 border border-border flex items-center justify-center text-muted-foreground mb-8 opacity-40">
                  <User size={64} />
                </div>
                <h3 className="text-xl font-semibold text-foreground mb-2">{t('noSpecialistsFound')}</h3>
                <p className="text-muted-foreground text-sm font-semibold opacity-70">{t('tryDifferentSearchDesc')}</p>
              </div>
            ) : (
              filteredSpecialists.map((specialist, index) => (
                <SpecialistCard key={specialist.id} specialist={specialist} index={index} />
              ))
            )}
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
      transition={{ delay: index * 0.1 }}
      className="group relative h-[456px] flex flex-col overflow-hidden bg-surface border border-border hover:border-accent/40 rounded-sm transition-all"
    >
      {/* Image */}
      <div className="relative h-[200px] shrink-0 overflow-hidden">
        <Avatar src={specialist.avatar} className="w-full h-full group-hover:scale-105 transition-transform duration-500" />
        <div className="absolute inset-0 bg-gradient-to-t from-surface via-transparent to-black/40" />

        {/* Top corner tags */}
        <div className="absolute top-3 left-3 flex flex-col gap-1.5 items-start">
          {specialist.isVerified && (
            <span className="px-2.5 py-1 rounded-sm text-xs font-semibold bg-black/60 backdrop-blur-md border border-border text-accent flex items-center gap-1">
              <CheckCircle2 size={10} /> {t('verified')}
            </span>
          )}
          <span className="px-2.5 py-1 rounded-sm text-xs font-semibold bg-black/60 backdrop-blur-md border border-border text-white flex items-center gap-1">
            <MapPin size={9} /> <span className="truncate max-w-[140px]">{specialist.location}</span>
          </span>
        </div>

        {/* Rating badge */}
        <div className="absolute bottom-3 right-3">
          <span className="px-2.5 py-1 rounded-sm text-xs font-semibold bg-accent text-accent-foreground flex items-center gap-1">
            <Star size={9} className="fill-white" /> {specialist.rating} ({specialist.reviews})
          </span>
        </div>
      </div>

      {/* Content details */}
      <div className="p-4 flex-1 min-h-0 flex flex-col">
        <h3 className="text-sm font-semibold tracking-wide text-foreground group-hover:text-accent transition-colors">
          {specialist.name}
        </h3>

        {/* Category Tags */}
        <div className="mt-4 flex-1 min-h-0 content-start flex flex-wrap items-start gap-1 overflow-y-auto scrollbar-hide">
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
        <div className="mt-3 pt-3 border-t border-border flex flex-col gap-2 shrink-0">
          <button
            onClick={() => openBooking(specialist.id)}
            className="w-full py-2.5 rounded-sm text-sm font-semibold flex items-center justify-center gap-1.5 transition-all border bg-accent hover:bg-accent-hover text-accent-foreground border-transparent active:scale-95"
          >
            {t('bookConsultation')}
          </button>
          <Link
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
