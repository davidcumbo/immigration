import React, { useState } from 'react';
import { Briefcase, Star, Clock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useBooking } from '../lib/BookingContext';
import { Skeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { PageFilterBar } from '../components/ui/PageFilters';
import { DirectoryFooter } from '../components/ui/DirectoryFooter';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { queryKeys } from '../lib/queryKeys';
import { useDirectoryList } from '../hooks/useDirectoryList';
import { fetchServicesByIds, fetchServicesPage, type ServiceListing } from '../lib/servicesDirectory';
import '../components/services/services.css';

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

      <div className="max-w-7xl mx-auto px-4 pb-8">
        {directory.isLoading ? (
          <div className="service-list" aria-busy="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="service-row" aria-hidden="true">
                <div className="service-row-logo animate-pulse" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-3.5 w-2/3" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
                <Skeleton className="h-8 w-20" />
              </div>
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
          // A list of short cards (owner, 2026-10-17: "os serviços devem estar em forma duma lista com cards de
          // altura reduzida"): the specialist's picture, the service and who offers it, the duration and the
          // rating, then the price and "Reservar". Dimmed while the answer for new text is on its way.
          <div aria-busy={directory.isUpdating} className={`service-list transition-opacity ${directory.isUpdating ? 'opacity-60' : ''}`}>
            {services.map((service) => (
              <article key={service.id} className="service-row">
                <Link to={`/specialists/${service.businessId}`} className="service-row-logo" aria-label={`${t('viewProfile') || 'Ver perfil'}: ${service.businessName}`}>
                  {service.businessLogo ? (
                    <img src={service.businessLogo} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                  ) : (
                    <span aria-hidden="true">{service.businessName.charAt(0)}</span>
                  )}
                </Link>
                <div className="min-w-0 flex-1">
                  <h3 className="service-row-title">{service.title}</h3>
                  <p className="service-row-meta">
                    <Link to={`/specialists/${service.businessId}?tab=menu`} className="service-row-business" title={t('viewServiceMenu')}>
                      {service.businessName}
                    </Link>
                    {service.businessVerified && (
                      <VerifiedBadge size={13} label={t('verified') || 'Verificado'} />
                    )}
                  </p>
                  <p className="service-row-meta">
                    {service.duration && (
                      <span className="service-row-fact"><Clock size={12} aria-hidden="true" /> {service.duration} min</span>
                    )}
                    {/* The business's own reviews — no rating when it has none. */}
                    {service.rating !== null && (
                      <span className="service-row-fact"><Star size={12} className="fill-accent text-accent" aria-hidden="true" /> {service.rating.toFixed(1)} ({service.reviews})</span>
                    )}
                  </p>
                </div>
                <div className="service-row-side">
                  {service.price !== null && (
                    <span className="service-row-price">
                      {service.currency === 'Euro' ? '€' : service.currency === 'Kwanza' ? 'Kz' : '$'}
                      {service.price}
                    </span>
                  )}
                  <button type="button" onClick={() => openBooking(service.businessId, service.id)} className="service-row-book">
                    {t('serviceBook')}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
        <DirectoryFooter {...directory} />
      </div>
    </div>
  );
}
