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
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-7xl mx-auto px-4 relative z-10">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12 py-8 border-b border-border">
          <div className="flex items-center gap-6">
            <div className="w-16 h-16 bg-accent/10 rounded-sm flex items-center justify-center border border-accent/20">
              <Briefcase size={32} className="text-accent" />
            </div>
            <div>
              <h1 className="text-[15px] font-semibold text-foreground mb-2">
                {t('availableServices') || 'Serviços Disponíveis'}
              </h1>
              <p className="text-muted-foreground text-[10px] font-semibold leading-relaxed">
                {t('bookProfessionalServices') || 'Reserva serviços profissionais verificados pela nossa rede de especialistas.'}
              </p>
            </div>
          </div>
        </div>

        {/* Search */}
        <div className="bg-surface-2 p-3 rounded-sm border border-border max-w-2xl shadow-sm mb-12">
          <div className="relative group">
            <Search className="absolute left-6 top-1/2 -translate-y-1/2 text-muted-foreground group-focus-within:text-accent transition-colors" size={20} />
            <input 
              type="text" 
              placeholder={t('searchServices') || 'Procurar serviços ou empresas...'}
              className="w-full pl-14 pr-6 py-5 bg-surface border border-border rounded-sm text-foreground focus:outline-none focus:ring-1 focus:ring-accent/50 focus:border-accent/50 transition-all placeholder:text-muted-foreground font-medium text-[10px] font-semibold"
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
          <div className="py-32 text-center flex flex-col items-center justify-center bg-surface rounded-sm border border-dashed border-border">
            <div className="w-24 h-24 rounded-sm bg-surface-2 flex items-center justify-center text-muted-foreground mb-8 opacity-40 border border-border">
              <Briefcase size={64} />
            </div>
            <h3 className="text-xl font-semibold text-foreground mb-2">{t('noServicesFound')}</h3>
            <p className="text-muted-foreground text-[10px] font-semibold opacity-70">{t('tryDifferentSearchDesc')}</p>
          </div>
        ) : (
          <div className="flex flex-col gap-8">
            {filteredServices.map((service, index) => (
              <motion.div
                key={service.id}
                initial={{ opacity: 0, x: -30 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: index * 0.05 }}
                className="group bg-surface border border-border rounded-sm overflow-hidden hover:border-accent/30 transition-all p-8 flex flex-col lg:flex-row gap-8 shadow-sm"
              >
                   {/* Business Side */}
                   <div className="lg:w-1/4 flex flex-col items-center text-center lg:items-start lg:text-left border-b lg:border-b-0 lg:border-r border-border pb-8 lg:pb-0 lg:pr-8">
                      <div className="w-20 h-20 rounded-sm bg-surface border border-border overflow-hidden mb-4 group-hover:scale-105 transition-transform duration-500 shadow-sm">
                         {service.business_profiles?.logo_url ? (
                           <img src={service.business_profiles.logo_url} alt="" className="w-full h-full object-cover" />
                         ) : (
                           <div className="w-full h-full flex items-center justify-center font-semibold text-2xl text-muted-foreground">
                             {service.business_profiles?.business_name?.charAt(0)}
                           </div>
                         )}
                      </div>
                      <div className="flex items-center gap-2 mb-2">
                        <h4 className="font-semibold text-sm text-foreground truncate max-w-full">
                          {service.business_profiles?.business_name}
                        </h4>
                        {service.business_profiles?.is_verified && (
                          <CheckCircle2 size={14} className="text-accent shrink-0" />
                        )}
                      </div>
                      <Link 
                        to={`/specialists/${service.business_id}`}
                        className="text-[9px] font-semibold tracking-[0.2em] text-accent hover:text-foreground transition-colors"
                      >
                        {t('viewProfile') || 'VER PERFIL'}
                      </Link>
                   </div>

                   {/* Service Details */}
                   <div className="flex-1 space-y-6">
                      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                        <div className="space-y-4">
                          <div className="flex items-center gap-4">
                            <span className="text-[10px] font-semibold text-accent bg-accent/10 px-3 py-1 rounded-sm border border-accent/20">
                              {translateValue(service.category) || t('service')}
                            </span>
                            <div className="px-2 py-1 bg-surface rounded-sm text-[10px] font-semibold flex items-center gap-1 border border-border">
                              <Star size={10} className="fill-accent text-accent" /> {service.business_profiles?.rating || '5.0'}
                            </div>
                          </div>
                          <h3 className="text-xl font-semibold text-foreground group-hover:text-accent transition-colors leading-tight">
                            {service.title}
                          </h3>
                        </div>
                        <div className="bg-surface-2 border border-border px-8 py-4 rounded-sm text-center min-w-[140px] shadow-inner">
                           <p className="text-[10px] font-semibold text-muted-foreground mb-1 opacity-90">{t('price') || 'PREÇO'}</p>
                           <p className="text-xl font-semibold text-foreground">
                             {service.currency === 'Euro' ? '€' : service.currency === 'Kwanza' ? 'Kz' : '$'}
                             {service.price}
                           </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-6 pt-6 border-t border-border">
                        <div className="flex items-center gap-2 text-muted-foreground text-[10px] font-semibold bg-surface-2 px-4 py-2 rounded-sm border border-border">
                          <Clock size={16} className="text-accent" />
                          <span>{service.duration} MIN</span>
                        </div>
                        <div className="hidden lg:flex items-center gap-1.5 text-accent text-[10px] font-semibold bg-accent/5 px-3 py-1.5 rounded-sm border border-accent/10">
                           <Briefcase size={14} />
                           {t('professionalVerified') || 'PROFISSIONAL VERIFICADO'}
                        </div>
                      </div>
                   </div>

                   {/* Action */}
                   <div className="lg:w-1/4 flex flex-col gap-4 justify-center">
                      <button 
                        onClick={() => openBooking(service.business_id, service.id)}
                        className="group flex items-center justify-center gap-3 px-4 py-4 md:px-8 md:py-5 bg-milk text-slate-900 rounded-sm transition-all hover:opacity-90 active:scale-95 text-[11px] font-semibold tracking-[0.2em] shadow-sm"
                      >
                         <Calendar size={18} className="shrink-0" />
                         <span className="hidden md:inline">{t('bookNow') || 'RESERVAR'}</span>
                         <ArrowRight size={18} className="group-hover:translate-x-2 transition-transform hidden md:inline-block" />
                      </button>
                      <Link 
                        to={`/specialists/${service.business_id}?tab=menu`}
                        className="flex items-center justify-center gap-2 px-8 py-4 bg-surface border border-border hover:bg-surface-2 text-foreground rounded-sm transition-all font-semibold text-[10px] shadow-sm"
                      >
                        <User size={14} className="text-accent" /> {t('viewServiceMenu')}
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
