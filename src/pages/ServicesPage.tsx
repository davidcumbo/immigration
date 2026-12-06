import { useEffect, useRef, useState } from 'react';
import { Briefcase } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { localeTag } from '../lib/i18n/language';
import { formatServicePrice, formatSession } from '../lib/serviceCatalog';
import { useBooking } from '../lib/BookingContext';
import { Skeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { UiEmptyState } from '../components/ui/Surface';
import { FilterDialog, filterSelectClassName } from '../components/ui/PageFilters';
import { DirectoryFooter } from '../components/ui/DirectoryFooter';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { queryKeys } from '../lib/queryKeys';
import { useDirectoryList } from '../hooks/useDirectoryList';
import {
  DEFAULT_SERVICE_FILTERS, SERVICE_SORTS, fetchServicesByIds, fetchServicesPage, matchesServiceFilters,
  type ServiceFilters, type ServiceListing, type ServiceSort,
} from '../lib/servicesDirectory';
import '../components/ui/listRows.css';
import './contentPages.css';
import { mediaSrc } from '../lib/platform';

export function ServicesPage() {
  const { t, language } = useLanguage();
  const locale = localeTag(language);
  const { openBooking } = useBooking();
  const [searchTerm, setSearchTerm] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [filters, setFilters] = useState<ServiceFilters>(DEFAULT_SERVICE_FILTERS);
  const setFilter = <K extends keyof ServiceFilters>(key: K, value: ServiceFilters[K]) => setFilters((current) => ({ ...current, [key]: value }));
  // The results heading: where a submitted search sends the focus.
  const resultsHeading = useRef<HTMLHeadingElement>(null);

  // A page at a time, searched on the server (hooks/useDirectoryList.ts); see lib/servicesDirectory.ts
  // for what each card reads. Browsing, the database applies what it can of the filters; every filter
  // is applied again to what was read (a search's results, the duration, the rating).
  const directory = useDirectoryList<ServiceListing>({
    queryKey: [...queryKeys.catalog.services(), filters],
    search: searchTerm,
    searchType: 'service',
    browse: (range) => fetchServicesPage(range, filters),
    hydrate: fetchServicesByIds,
  });
  const services = directory.items.filter((service) => matchesServiceFilters(service, filters));

  // The filters' options: every category, place and currency seen while browsing without a filter (a
  // filtered list would otherwise shrink its own options to the one chosen).
  const [facets, setFacets] = useState<{ categories: string[]; locations: string[]; currencies: string[] }>({ categories: [], locations: [], currencies: [] });
  const filtered = JSON.stringify(filters) !== JSON.stringify(DEFAULT_SERVICE_FILTERS);
  useEffect(() => {
    if (filtered || directory.searching) return;
    setFacets((current) => {
      const categories = new Set(current.categories);
      const locations = new Set(current.locations);
      const currencies = new Set(current.currencies);
      for (const service of directory.items) {
        service.businessCategories.forEach((category) => categories.add(category));
        if (service.businessLocation) locations.add(service.businessLocation);
        if (service.currency) currencies.add(service.currency);
      }
      return categories.size === current.categories.length && locations.size === current.locations.length && currencies.size === current.currencies.length
        ? current
        : { categories: [...categories], locations: [...locations], currencies: [...currencies] };
    });
  }, [directory.items, directory.searching, filtered]);
  const withChosen = (list: string[], chosen: string | null) => (chosen && !list.includes(chosen) ? [...list, chosen] : list);
  const sortLabel: Record<ServiceSort, string> = { newest: t('serviceSortNewest'), price_asc: t('serviceSortPriceAsc'), price_desc: t('serviceSortPriceDesc') };
  const numberOrNull = (value: string) => (value === '' ? null : Number(value));

  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="ui-shell">
        <PageHeader
          backTo="/"
          title={t('availableServices') || 'Serviços Disponíveis'}
          search={{
            open: showSearch,
            value: searchTerm,
            onValueChange: setSearchTerm,
            onOpenChange: (open) => {
              setShowSearch(open);
              if (!open) resultsHeading.current?.focus({ preventScroll: true });
            },
            placeholder: t('searchServices') || 'Procurar serviços ou empresas...',
            label: t('searchServices') || 'Pesquisar',
            closeLabel: t('close') || 'Close',
          }}
        />
        <div className="ui-list-page content-page">
          {/* Every filter, in the dialog behind the round control at the bar's top right corner. */}
          <FilterDialog title={t('filters')} triggerLabel={t('filters')}>
            <select value={filters.sort} onChange={(e) => setFilter('sort', SERVICE_SORTS.find((sort) => sort === e.target.value) ?? 'newest')} className={filterSelectClassName} aria-label={t('serviceSortLabel')}>
              {SERVICE_SORTS.map((sort) => <option key={sort} value={sort}>{sortLabel[sort]}</option>)}
            </select>
            <select value={filters.category ?? ''} onChange={(e) => setFilter('category', e.target.value || null)} className={filterSelectClassName} aria-label={t('category')}>
              <option value="">{t('allCategories') || 'Qualquer Categoria'}</option>
              {withChosen(facets.categories, filters.category).map((category) => <option key={category} value={category}>{t(category) || category}</option>)}
            </select>
            <select value={filters.location ?? ''} onChange={(e) => setFilter('location', e.target.value || null)} className={filterSelectClassName} aria-label={t('location')}>
              <option value="">{t('allLocations') || 'Qualquer Localização'}</option>
              {withChosen(facets.locations, filters.location).map((location) => <option key={location} value={location}>{location}</option>)}
            </select>
            <select value={filters.currency ?? ''} onChange={(e) => setFilter('currency', e.target.value || null)} className={filterSelectClassName} aria-label={t('serviceAnyCurrency')}>
              <option value="">{t('serviceAnyCurrency')}</option>
              {withChosen(facets.currencies, filters.currency).map((currency) => <option key={currency} value={currency}>{currency}</option>)}
            </select>
            <select value={filters.maxPrice ?? ''} onChange={(e) => setFilter('maxPrice', numberOrNull(e.target.value))} className={filterSelectClassName} aria-label={t('serviceAnyPrice')}>
              <option value="">{t('serviceAnyPrice')}</option>
              {[50, 100, 250, 500, 1000, 2500].map((value) => <option key={value} value={value}>{t('serviceUpToPrice').replace('{value}', String(value))}</option>)}
            </select>
            <select value={filters.maxDuration ?? ''} onChange={(e) => setFilter('maxDuration', numberOrNull(e.target.value))} className={filterSelectClassName} aria-label={t('serviceAnyDuration')}>
              <option value="">{t('serviceAnyDuration')}</option>
              {[30, 60, 90, 120].map((n) => <option key={n} value={n}>{t('serviceUpToMinutes').replace('{n}', String(n))}</option>)}
            </select>
            <select value={filters.minRating ?? ''} onChange={(e) => setFilter('minRating', numberOrNull(e.target.value))} className={filterSelectClassName} aria-label={t('serviceAnyRating')}>
              <option value="">{t('serviceAnyRating')}</option>
              {[4, 3].map((n) => <option key={n} value={n}>{t('serviceRatingAtLeast').replace('{n}', String(n))}</option>)}
            </select>
            <select value={filters.verifiedOnly ? 'verified' : ''} onChange={(e) => setFilter('verifiedOnly', e.target.value === 'verified')} className={filterSelectClassName} aria-label={t('serviceVerifiedOnly')}>
              <option value="">{t('serviceAllSpecialists')}</option>
              <option value="verified">{t('serviceVerifiedOnly')}</option>
            </select>
          </FilterDialog>

          {directory.isLoading ? (
            <div className="ui-card" aria-busy="true">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="ui-list-row content-skeleton-row" aria-hidden="true">
                  <Skeleton className="size-11 shrink-0" />
                  <div className="ui-list-main">
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-3 w-1/2" />
                    <Skeleton className="h-3 w-1/3" />
                  </div>
                  <Skeleton className="h-8 w-16" />
                </div>
              ))}
            </div>
          ) : services.length === 0 && !directory.isError ? (
            <UiEmptyState
              icon={<Briefcase size={26} />}
              title={t('noServicesFound')}
              desc={t('tryDifferentSearchDesc')}
              // Modo PANFILO.ai: no listed service fits — Panfilo.ai can ask specialists for quotes, in the member's
              // own chat, from what they tell it there (the flag opens the chat; no search text travels).
              action={<Link to="/my-journey?tab=overview&panfilo=1" className="ui-pill ui-pill--primary">{t('servicesEmptyAskPanfilo')}</Link>}
            />
          ) : (
            // The services as one list (owner, 2026-10-17: "os serviços devem estar em forma duma lista com cards de
            // altura reduzida"; 2026-11-01: the list rows of Settings): the specialist's picture, the service and who
            // offers it, the duration and the rating, then the price and "Marcar". Dimmed while the answer for new
            // text is on its way.
            <section>
              <h2 ref={resultsHeading} tabIndex={-1} className="ui-list-heading content-count">{t('services')}</h2>
              <div aria-busy={directory.isUpdating} className={`ui-card transition-opacity ${directory.isUpdating ? 'opacity-60' : ''}`}>
                {services.map((service) => (
                  <article key={service.id} className="ui-list-row">
                    <Link to={`/profile/${service.businessOwnerId}`} className="ui-row-thumb" aria-label={`${t('viewProfile') || 'Ver perfil'}: ${service.businessName}`}>
                      {service.businessLogo ? (
                        <img src={mediaSrc(service.businessLogo)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                      ) : (
                        <span aria-hidden="true">{service.businessName.charAt(0)}</span>
                      )}
                    </Link>
                    <div className="ui-list-main">
                      <span className="ui-list-title content-clamp-2">{service.title}</span>
                      <span className="ui-list-desc content-meta">
                        <Link to={`/profile/${service.businessOwnerId}?tab=services`} className="content-meta-link" title={t('viewServiceMenu')}>
                          {service.businessName}
                        </Link>
                        {service.businessVerified && (
                          <VerifiedBadge size={13} label={t('verified') || 'Verificado'} />
                        )}
                      </span>
                      <span className="ui-list-desc">
                        {formatSession(service.sessionMinutes, locale)}
                        {/* The business's own reviews — no rating when it has none. */}
                        {service.rating !== null && <> · {service.rating.toFixed(1)} ({service.reviews})</>}
                      </span>
                    </div>
                    <div className="content-aside">
                      <span className="ui-list-value">{formatServicePrice(service.price, service.currency, locale, t('serviceFree'))}</span>
                      <button type="button" onClick={() => openBooking(service.businessId, service.id)} className="ui-pill ui-pill--primary" data-guide="service-book">
                        {t('serviceBook')}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}
          <DirectoryFooter {...directory} />
        </div>
      </div>
    </div>
  );
}
