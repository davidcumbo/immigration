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
    <div className="min-h-screen bg-[#0a0a0b]" data-loading={loading}>
      <div className="max-w-7xl mx-auto px-4 relative z-10">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12 py-8 border-b border-[#343536]">
          <div className="flex items-center gap-6">
            <div className="w-16 h-16 bg-[#1d9bf0]/10 rounded-sm flex items-center justify-center border border-[#1d9bf0]/20">
              <Star size={32} className="text-[#1d9bf0]" />
            </div>
            <div>
              <h1 className="text-[15px] font-black uppercase tracking-widest text-white mb-2 italic">
                {t('internationalSpecialists')}
              </h1>
              <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest italic leading-relaxed">
                {t('specialistsSubtitle')}
              </p>
            </div>
          </div>
        </div>

        {/* Filter Dashboard */}
        <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-4 flex flex-col md:flex-row gap-4 items-center justify-between shadow-md mb-12">
          <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
            <span className="text-gray-400 text-xs font-bold flex items-center gap-1.5 bg-[#272729] px-3 py-1.5 rounded-sm border border-[#343536]">
              <Filter size={13} className="text-[#1d9bf0]" />
              {t('filters') || 'Filtrar por:'}
            </span>
            
            {/* Category Filter */}
            <select 
              value={filterCategory} 
              onChange={(e) => setFilterCategory(e.target.value)}
              className="bg-[#1a1a1b] border border-[#343536] hover:border-gray-500 rounded-sm text-xs px-3 py-1.5 text-white focus:outline-none focus:ring-1 focus:ring-[#1d9bf0] cursor-pointer"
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
              className="bg-[#1a1a1b] border border-[#343536] hover:border-gray-500 rounded-sm text-xs px-3 py-1.5 text-white focus:outline-none focus:ring-1 focus:ring-[#1d9bf0] cursor-pointer"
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
              className="w-full bg-[#1a1a1b] border border-[#343536] hover:border-gray-500 focus:border-[#1d9bf0] focus:outline-none rounded-sm text-xs pl-9 pr-3 py-1.5 text-white transition-all placeholder:text-gray-500"
            />
            {searchTerm && (
              <button onClick={() => setSearchTerm('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white">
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
              <div className="col-span-full py-32 text-center flex flex-col items-center justify-center bg-[#1a1a1b] rounded-sm border border-dashed border-[#343536] shadow-inner">
                <div className="w-24 h-24 rounded-sm bg-[#272729] border border-[#343536] flex items-center justify-center text-[#818384] mb-8 opacity-40">
                  <User size={64} />
                </div>
                <h3 className="text-xl font-black text-white mb-2 uppercase tracking-widest italic">{t('noSpecialistsFound')}</h3>
                <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest opacity-70 italic">{t('tryDifferentSearchDesc')}</p>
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
      className="group bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden hover:border-[#1d9bf0]/30 transition-all shadow-sm duration-500 p-8 flex flex-col h-full"
    >
      <div className="flex items-start justify-between mb-8">
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-4">
            <div className="relative shrink-0">
              <div className="w-20 h-20 rounded-sm overflow-hidden border border-[#343536] bg-[#1a1a1b] flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform duration-500">
                <Avatar src={specialist.avatar} className="w-full h-full" />
              </div>
              {specialist.isVerified && (
                <div className="absolute -bottom-2 -right-2 bg-[#1d9bf0] rounded-sm p-1.5 border-4 border-[#1a1a1b] shadow-sm">
                  <CheckCircle2 size={12} className="text-white" />
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-1.5 px-2 py-0.5 bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 rounded-sm">
                <Star size={10} className="fill-[#1d9bf0] text-[#1d9bf0]" />
                <span className="text-[10px] font-black text-white">{specialist.rating}</span>
                <span className="text-[8px] font-bold text-[#818384] uppercase tracking-widest ml-1">({specialist.reviews})</span>
              </div>
              <div className="flex items-center gap-1.5 text-[9px] text-[#818384] font-bold uppercase tracking-widest opacity-90 italic">
                <MapPin size={10} className="text-[#1d9bf0]" />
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
            <h3 className="text-base font-black group-hover:text-[#1d9bf0] transition-colors uppercase tracking-widest leading-tight text-white italic">
              {specialist.name}
            </h3>
          </div>
        </div>

        <div className="mt-auto flex flex-col gap-2 w-full pt-6 border-t border-[#343536]">
          <button 
            onClick={() => openBooking(specialist.id)}
            className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-[#1d9bf0] text-black border border-[#1d9bf0] font-black uppercase tracking-widest text-[9px] rounded-sm transition-all active:scale-95 shadow-sm hover:opacity-90 italic"
          >
            {t('bookConsultation')}
          </button>
          <Link 
            to={`/specialists/${specialist.id}?tab=menu`}
            className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] text-white rounded-sm transition-all font-black uppercase tracking-widest text-[9px] italic"
          >
            {t('viewServiceMenu')} <ArrowRight size={14} className="group-hover:translate-x-1 transition-transform" />
          </Link>
        </div>
      </div>
    </motion.div>
  );
}
