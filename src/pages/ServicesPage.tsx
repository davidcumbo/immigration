import React, { useState } from 'react';
import { Briefcase, Star, Clock, ArrowRight, User, Calendar } from 'lucide-react';
import { motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useBooking } from '../lib/BookingContext';
import { ServiceCardSkeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { PageFilterBar } from '../components/ui/PageFilters';
import { DirectoryFooter } from '../components/ui/DirectoryFooter';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { queryKeys } from '../lib/queryKeys';
import { useDirectoryList } from '../hooks/useDirectoryList';
import { fetchServicesByIds, fetchServicesPage, type ServiceListing } from '../lib/servicesDirectory';

export function ServicesPage() {
  const { t } = useLanguage();
  const { openBooking } = useBooking();
  const [searchTerm, setSearchTerm] = useState('');

  // A page at a time, searched on the server (hooks/useDirectoryList.ts); see
  // lib/servicesDirectory.ts for what each card reads.
  const directory = useDirectoryList<ServiceListing>({
    queryKey: queryKeys.catalog.services(),
    search: searchTerm,
    searchType: 'service',
    browse: fetchServicesPage,
    hydrate: fetchServicesByIds,
  });
  const services = directory.items;

  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="max-w-7xl mx-auto px-4 relative z-10">
        {/* Header */}
        <PageHeader
          backTo="/"
          icon={<Briefcase className="text-accent shrink-0" size={28} />}
          title={t('availableServices') || 'Serviços Disponíveis'}
        />
        <p className="text-sm font-semibold text-muted-foreground mb-6">{t('bookProfessionalServices') || 'Reserva serviços profissionais verificados pela nossa rede de especialistas.'}</p>

        <PageFilterBar
          searchValue={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder={t('searchServices') || 'Procurar serviços ou empresas...'}
          className="mb-6"
        />
      </div>

      <div className="max-w-7xl mx-auto px-1 sm:px-4 py-8">
        {directory.isLoading ? (
          <div className="flex flex-col gap-8">
            {Array.from({ length: 3 }).map((_, i) => (
              <ServiceCardSkeleton key={i} />
            ))}
          </div>
        ) : services.length === 0 && !directory.isError ? (
          <div className="py-32 text-center flex flex-col items-center justify-center bg-surface rounded-sm border border-dashed border-border">
            <div className="w-24 h-24 rounded-sm bg-surface-2 flex items-center justify-center text-muted-foreground mb-8 opacity-40 border border-border">
              <Briefcase size={64} />
            </div>
            <h3 className="text-xl font-semibold text-foreground mb-2">{t('noServicesFound')}</h3>
            <p className="text-muted-foreground text-sm font-semibold opacity-70">{t('tryDifferentSearchDesc')}</p>
          </div>
        ) : (
          // Dimmed while the answer for new text is on its way; the cards stay put.
          <div aria-busy={directory.isUpdating} className={`flex flex-col gap-8 transition-opacity ${directory.isUpdating ? 'opacity-60' : ''}`}>
            {services.map((service, index) => (
              <motion.div
                key={service.id}
                initial={{ opacity: 0, x: -30 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: Math.min(index, 6) * 0.05 }}
                className="group bg-surface border border-border rounded-sm overflow-hidden hover:border-accent/30 transition-all p-8 flex flex-col lg:flex-row gap-8"
              >
                   {/* Business Side */}
                   <div className="lg:w-1/4 flex flex-col items-center text-center lg:items-start lg:text-left border-b lg:border-b-0 lg:border-r border-border pb-8 lg:pb-0 lg:pr-8">
                      <div className="w-20 h-20 rounded-sm bg-surface border border-border overflow-hidden mb-4 group-hover:scale-105 transition-transform duration-500">
                         {service.businessLogo ? (
                           <img src={service.businessLogo} alt="" className="w-full h-full object-cover" />
                         ) : (
                           <div className="w-full h-full flex items-center justify-center font-semibold text-2xl text-muted-foreground">
                             {service.businessName.charAt(0)}
                           </div>
                         )}
                      </div>
                      <div className="flex items-center gap-2 mb-2 max-w-full">
                        <h4 className="font-semibold text-sm text-foreground truncate max-w-full">
                          {service.businessName}
                        </h4>
                        {service.businessVerified && <VerifiedBadge size={15} label={t('verified') || 'Verificado'} />}
                      </div>
                      <Link
                        to={`/specialists/${service.businessId}`}
                        className="text-xs font-semibold tracking-[0.2em] text-accent hover:text-foreground transition-colors"
                      >
                        {t('viewProfile') || 'VER PERFIL'}
                      </Link>
                   </div>

                   {/* Service Details */}
                   <div className="flex-1 space-y-6">
                      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                        <div className="space-y-4">
                          <div className="flex items-center gap-4">
                            <span className="text-sm font-semibold text-accent bg-accent/10 px-3 py-1 rounded-sm border border-accent/20">
                              {t('service')}
                            </span>
                            {/* The business's own reviews — no rating when it has none. */}
                            {service.rating !== null && (
                              <div className="px-2 py-1 bg-surface rounded-sm text-sm font-semibold flex items-center gap-1 border border-border">
                                <Star size={10} className="fill-accent text-accent" /> {service.rating.toFixed(1)} ({service.reviews})
                              </div>
                            )}
                          </div>
                          <h3 className="text-xl font-semibold text-foreground group-hover:text-accent transition-colors leading-tight">
                            {service.title}
                          </h3>
                        </div>
                        <div className="bg-surface-2 border border-border px-8 py-4 rounded-sm text-center min-w-[140px]">
                           <p className="text-sm font-semibold text-muted-foreground mb-1 opacity-90">{t('price') || 'PREÇO'}</p>
                           <p className="text-xl font-semibold text-foreground">
                             {service.currency === 'Euro' ? '€' : service.currency === 'Kwanza' ? 'Kz' : '$'}
                             {service.price}
                           </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-6 pt-6 border-t border-border">
                        <div className="flex items-center gap-2 text-muted-foreground text-sm font-semibold bg-surface-2 px-4 py-2 rounded-sm border border-border">
                          <Clock size={16} className="text-accent" />
                          <span>{service.duration} MIN</span>
                        </div>
                        {service.businessVerified && (
                          <div className="hidden lg:flex items-center gap-1.5 text-foreground text-sm font-semibold bg-surface-2 px-3 py-1.5 rounded-sm border border-border">
                             <VerifiedBadge size={14} />
                             {t('professionalVerified') || 'PROFISSIONAL VERIFICADO'}
                          </div>
                        )}
                      </div>
                   </div>

                   {/* Action */}
                   <div className="lg:w-1/4 flex flex-col gap-4 justify-center">
                      <button
                        onClick={() => openBooking(service.businessId, service.id)}
                        className="group flex items-center justify-center gap-3 px-4 py-4 md:px-8 md:py-5 bg-cta text-cta-foreground rounded-sm transition-all hover:opacity-90 active:scale-95 text-sm font-semibold tracking-[0.2em]"
                      >
                         <Calendar size={18} className="shrink-0" />
                         <span className="hidden md:inline">{t('bookNow') || 'RESERVAR'}</span>
                         <ArrowRight size={18} className="group-hover:translate-x-2 transition-transform hidden md:inline-block" />
                      </button>
                      <Link
                        to={`/specialists/${service.businessId}?tab=menu`}
                        className="flex items-center justify-center gap-2 px-8 py-4 bg-surface border border-border hover:bg-surface-2 text-foreground rounded-sm transition-all font-semibold text-sm"
                      >
                        <User size={14} className="text-accent" /> {t('viewServiceMenu')}
                      </Link>
                   </div>
              </motion.div>
            ))}
          </div>
        )}
        <DirectoryFooter {...directory} />
      </div>
    </div>
  );
}
