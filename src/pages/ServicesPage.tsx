import React, { useState, useEffect } from 'react';
import { Briefcase, Search, Filter, Star, Clock, ArrowRight, CheckCircle2, Loader2, User, Calendar } from 'lucide-react';
import { motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { useBooking } from '../lib/BookingContext';
import { ServiceCardSkeleton } from '../components/ui/Skeleton';

export function ServicesPage() {
  const { t, translateValue } = useLanguage();
  const { openBooking } = useBooking();
  const [services, setServices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');

  useEffect(() => {
    fetchServices();
  }, []);

  const fetchServices = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('services')
        .select(`
          *,
          business_profiles (
            id,
            business_name,
            is_verified,
            logo_url
          )
        `);

      if (error) {
        console.error('Error fetching services:', error);
        return;
      }
      setServices(data || []);
    } catch (err) {
      console.error('Error in fetchServices:', err);
    } finally {
      setLoading(false);
    }
  };

  const filteredServices = services.filter(service => 
    service.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (service.business_profiles?.business_name?.toLowerCase().includes(searchTerm.toLowerCase()) ?? false)
  );

  return (
    <div className="min-h-screen bg-[#0a0a0b] text-white">
      <div className="max-w-7xl mx-auto px-4 relative z-10">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12 py-8 border-b border-[#343536]">
          <div className="flex items-center gap-6">
            <div className="w-16 h-16 bg-[#1d9bf0]/10 rounded-sm flex items-center justify-center border border-[#1d9bf0]/20">
              <Briefcase size={32} className="text-[#1d9bf0]" />
            </div>
            <div>
              <h1 className="text-[15px] font-black uppercase tracking-widest text-white mb-2 italic">
                {t('availableServices') || 'Serviços Disponíveis'}
              </h1>
              <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest italic leading-relaxed">
                {t('bookProfessionalServices') || 'Reserva serviços profissionais verificados pela nossa rede de especialistas.'}
              </p>
            </div>
          </div>
        </div>

        {/* Search */}
        <div className="bg-[#272729] p-3 rounded-sm border border-[#343536] max-w-2xl shadow-sm mb-12">
          <div className="relative group">
            <Search className="absolute left-6 top-1/2 -translate-y-1/2 text-[#818384] group-focus-within:text-[#1d9bf0] transition-colors" size={20} />
            <input 
              type="text" 
              placeholder={t('searchServices') || 'Procurar serviços ou empresas...'}
              className="w-full pl-14 pr-6 py-5 bg-[#1a1a1b] border border-[#343536] rounded-sm text-white focus:outline-none focus:ring-1 focus:ring-[#1d9bf0]/50 focus:border-[#1d9bf0]/50 transition-all placeholder:text-[#818384] font-medium uppercase text-[10px] tracking-widest font-black italic"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-8">
        {loading ? (
          <div className="flex flex-col gap-8">
            {Array.from({ length: 3 }).map((_, i) => (
              <ServiceCardSkeleton key={i} />
            ))}
          </div>
        ) : filteredServices.length === 0 ? (
          <div className="py-32 text-center flex flex-col items-center justify-center bg-[#1a1a1b] rounded-sm border border-dashed border-[#343536]">
            <div className="w-24 h-24 rounded-sm bg-[#272729] flex items-center justify-center text-[#818384] mb-8 opacity-40 border border-[#343536]">
              <Briefcase size={64} />
            </div>
            <h3 className="text-xl font-black text-white mb-2 uppercase tracking-widest italic">{t('noServicesFound')}</h3>
            <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest opacity-70 italic">{t('tryDifferentSearchDesc')}</p>
          </div>
        ) : (
          <div className="flex flex-col gap-8">
            {filteredServices.map((service, index) => (
              <motion.div
                key={service.id}
                initial={{ opacity: 0, x: -30 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: index * 0.05 }}
                className="group bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden hover:border-[#1d9bf0]/30 transition-all p-8 flex flex-col lg:flex-row gap-8 shadow-sm"
              >
                   {/* Business Side */}
                   <div className="lg:w-1/4 flex flex-col items-center text-center lg:items-start lg:text-left border-b lg:border-b-0 lg:border-r border-[#343536] pb-8 lg:pb-0 lg:pr-8">
                      <div className="w-20 h-20 rounded-sm bg-[#1a1a1b] border border-[#343536] overflow-hidden mb-4 group-hover:scale-105 transition-transform duration-500 shadow-sm">
                         {service.business_profiles?.logo_url ? (
                           <img src={service.business_profiles.logo_url} alt="" className="w-full h-full object-cover" />
                         ) : (
                           <div className="w-full h-full flex items-center justify-center font-black text-2xl uppercase text-[#818384]">
                             {service.business_profiles?.business_name?.charAt(0)}
                           </div>
                         )}
                      </div>
                      <div className="flex items-center gap-2 mb-2">
                        <h4 className="font-black text-sm uppercase tracking-widest text-white truncate max-w-full italic">
                          {service.business_profiles?.business_name}
                        </h4>
                        {service.business_profiles?.is_verified && (
                          <CheckCircle2 size={14} className="text-[#1d9bf0] shrink-0" />
                        )}
                      </div>
                      <Link 
                        to={`/specialists/${service.business_id}`}
                        className="text-[9px] font-black uppercase tracking-[0.2em] text-[#1d9bf0] hover:text-white transition-colors italic"
                      >
                        {t('viewProfile') || 'VER PERFIL'}
                      </Link>
                   </div>

                   {/* Service Details */}
                   <div className="flex-1 space-y-6">
                      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                        <div className="space-y-4">
                          <div className="flex items-center gap-4">
                            <span className="text-[10px] uppercase tracking-widest font-black text-[#1d9bf0] bg-[#1d9bf0]/10 px-3 py-1 rounded-sm border border-[#1d9bf0]/20 italic">
                              {translateValue(service.category) || t('service')}
                            </span>
                            <div className="px-2 py-1 bg-[#1a1a1b] rounded-sm text-[10px] font-black flex items-center gap-1 border border-[#343536]">
                              <Star size={10} className="fill-[#1d9bf0] text-[#1d9bf0]" /> {service.business_profiles?.rating || '5.0'}
                            </div>
                          </div>
                          <h3 className="text-xl font-black uppercase tracking-widest text-white group-hover:text-[#1d9bf0] transition-colors leading-tight italic">
                            {service.title}
                          </h3>
                        </div>
                        <div className="bg-[#272729] border border-[#343536] px-8 py-4 rounded-sm text-center min-w-[140px] shadow-inner">
                           <p className="text-[10px] font-black text-[#818384] uppercase tracking-widest mb-1 opacity-90 italic">{t('price') || 'PREÇO'}</p>
                           <p className="text-xl font-black text-white italic tracking-widest">
                             {service.currency === 'Euro' ? '€' : service.currency === 'Kwanza' ? 'Kz' : '$'}
                             {service.price}
                           </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-6 pt-6 border-t border-[#343536]">
                        <div className="flex items-center gap-2 text-[#818384] text-[10px] font-black uppercase tracking-widest bg-[#272729] px-4 py-2 rounded-sm border border-[#343536] italic">
                          <Clock size={16} className="text-[#1d9bf0]" />
                          <span>{service.duration} MIN</span>
                        </div>
                        <div className="hidden lg:flex items-center gap-1.5 text-[#1d9bf0] text-[10px] font-black uppercase tracking-widest italic bg-[#1d9bf0]/5 px-3 py-1.5 rounded-sm border border-[#1d9bf0]/10">
                           <Briefcase size={14} />
                           {t('professionalVerified') || 'PROFISSIONAL VERIFICADO'}
                        </div>
                      </div>
                   </div>

                   {/* Action */}
                   <div className="lg:w-1/4 flex flex-col gap-4 justify-center">
                      <button 
                        onClick={() => openBooking(service.business_id, service.id)}
                        className="group flex items-center justify-center gap-3 px-4 py-4 md:px-8 md:py-5 bg-milk text-slate-900 rounded-sm transition-all hover:opacity-90 active:scale-95 text-[11px] font-black uppercase tracking-[0.2em] italic shadow-sm"
                      >
                         <Calendar size={18} className="shrink-0" />
                         <span className="hidden md:inline">{t('bookNow') || 'RESERVAR'}</span>
                         <ArrowRight size={18} className="group-hover:translate-x-2 transition-transform hidden md:inline-block" />
                      </button>
                      <Link 
                        to={`/specialists/${service.business_id}?tab=menu`}
                        className="flex items-center justify-center gap-2 px-8 py-4 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] text-white rounded-sm transition-all font-black uppercase tracking-widest text-[10px] italic shadow-sm"
                      >
                        <User size={14} className="text-[#1d9bf0]" /> {t('viewServiceMenu')}
                      </Link>
                   </div>
              </motion.div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
