import React, { useEffect, useState } from 'react';
import { Search, Filter, MapPin, Star, CheckCircle2, Check, ArrowRight, Loader2, User, X } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { useBooking } from '../lib/BookingContext';
import { CardSkeleton } from '../components/ui/Skeleton';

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
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12 py-8 border-b border-border">
          <div className="flex items-center gap-6">
            <div className="w-16 h-16 bg-accent/10 rounded-sm flex items-center justify-center border border-accent/20">
              <Star size={32} className="text-accent" />
            </div>
            <div>
              <h1 className="text-[15px] font-semibold text-foreground mb-2">
                {t('internationalSpecialists')}
              </h1>
              <p className="text-muted-foreground text-[10px] font-semibold leading-relaxed">
                {t('specialistsSubtitle')}
              </p>
            </div>
          </div>
        </div>

        {/* Filter Dashboard */}
        <div className="bg-surface border border-border rounded-sm p-4 flex flex-col md:flex-row gap-4 items-center justify-between shadow-md mb-12">
          <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
            <span className="text-gray-400 text-xs font-bold flex items-center gap-1.5 bg-surface-2 px-3 py-1.5 rounded-sm border border-border">
              <Filter size={13} className="text-accent" />
              {t('filters') || 'Filtrar por:'}
            </span>
            
            {/* Category Filter */}
            <select 
              value={filterCategory} 
              onChange={(e) => setFilterCategory(e.target.value)}
              className="bg-surface border border-border hover:border-gray-500 rounded-sm text-xs px-3 py-1.5 text-foreground focus:outline-none focus:ring-1 focus:ring-accent cursor-pointer"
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
              className="bg-surface border border-border hover:border-gray-500 rounded-sm text-xs px-3 py-1.5 text-foreground focus:outline-none focus:ring-1 focus:ring-accent cursor-pointer"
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

      <div className="max-w-7xl mx-auto px-4 py-8">
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-10">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <CardSkeleton key={i} />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-10">
            {filteredSpecialists.length === 0 ? (
              <div className="col-span-full py-32 text-center flex flex-col items-center justify-center bg-surface rounded-sm border border-dashed border-border shadow-inner">
                <div className="w-24 h-24 rounded-sm bg-surface-2 border border-border flex items-center justify-center text-muted-foreground mb-8 opacity-40">
                  <User size={64} />
                </div>
                <h3 className="text-xl font-semibold text-foreground mb-2">{t('noSpecialistsFound')}</h3>
                <p className="text-muted-foreground text-[10px] font-semibold opacity-70">{t('tryDifferentSearchDesc')}</p>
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
  const [showAllCategories, setShowAllCategories] = useState(false);

  const displayedCategories = showAllCategories 
    ? specialist.categories 
    : specialist.categories.slice(0, 2);

  return (
    <motion.div
      initial={{ opacity: 0, y: 30 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.1 }}
      className="group bg-surface border border-border rounded-sm overflow-hidden hover:border-accent/30 transition-all shadow-sm duration-500 p-8 flex flex-col h-full"
    >
      <div className="flex items-start justify-between mb-8">
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-4">
            <div className="relative shrink-0">
              <div className="w-20 h-20 rounded-sm overflow-hidden border border-border bg-surface flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform duration-500">
                <Avatar src={specialist.avatar} className="w-full h-full" />
              </div>
              {specialist.isVerified && (
                <div className="absolute -bottom-2 -right-2 bg-accent rounded-sm p-1.5 border-4 border-surface shadow-sm">
                  <CheckCircle2 size={12} className="text-foreground" />
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-1.5 px-2 py-0.5 bg-accent/10 border border-accent/20 rounded-sm">
                <Star size={10} className="fill-accent text-accent" />
                <span className="text-[10px] font-semibold text-foreground">{specialist.rating}</span>
                <span className="text-[8px] font-bold text-muted-foreground ml-1">({specialist.reviews})</span>
              </div>
              <div className="flex items-center gap-1.5 text-[9px] text-muted-foreground font-bold opacity-90">
                <MapPin size={10} className="text-accent" />
                <span className="truncate max-w-[100px]">{specialist.location}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-col items-end pt-1">
          {/* Rating moved to avatar area */}
        </div>
      </div>

      <div className="flex-1 flex flex-col items-center text-center">
        <div className="mb-4">
          <div className="flex items-center justify-center gap-2">
            <h3 className="text-base font-semibold group-hover:text-accent transition-colors leading-tight text-foreground">
              {specialist.name}
            </h3>
          </div>
        </div>

        <div className="mt-auto flex flex-col gap-2 w-full pt-6 border-t border-border">
          <button 
            onClick={() => openBooking(specialist.id)}
            className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-accent text-accent-foreground border border-accent font-semibold text-[9px] rounded-sm transition-all active:scale-95 shadow-sm hover:opacity-90"
          >
            {t('bookConsultation')}
          </button>
          <Link 
            to={`/specialists/${specialist.id}?tab=menu`}
            className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-surface border border-border hover:bg-surface-2 text-foreground rounded-sm transition-all font-semibold text-[9px]"
          >
            {t('viewServiceMenu')} <ArrowRight size={14} className="group-hover:translate-x-1 transition-transform" />
          </Link>
        </div>
      </div>
    </motion.div>
  );
}
