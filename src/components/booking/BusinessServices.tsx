import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLanguage } from '../../lib/LanguageContext';
import { bookingErrorMessageKey, fetchBookingMenu } from '../../lib/bookings';
import { queryKeys } from '../../lib/queryKeys';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { fetchMyServices } from '../../lib/serviceCatalog';
import { ServiceCard } from './ServiceCard';

/**
 * A business's services on its public page. A client sees what the booking menu offers, and books
 * from each card. The owner sees their own services with their status and the way to manage them.
 * Services are read for a signed-in viewer only: the menu is authenticated (A63), so a signed-out
 * visitor makes no request and is asked to sign in.
 */
export function BusinessServices({ businessId, viewerId, onBook, onMessage, onSignIn }: {
  businessId: string;
  viewerId: string | null;
  onBook: (serviceId: string) => void;
  /** Writes to the specialist. Omitted where the business has no owner to write to. */
  onMessage?: () => void;
  onSignIn: () => void;
}) {
  const { t } = useLanguage();
  const menuQuery = useQuery({
    queryKey: queryKeys.bookings.menu(viewerId, businessId),
    queryFn: () => fetchBookingMenu(businessId),
    enabled: viewerId !== null,
    ...sensitiveQueryOptions(),
  });
  const menu = menuQuery.data;
  const own = menu?.reason === 'own_service';
  const mine = useQuery({
    queryKey: queryKeys.bookings.myServices(viewerId),
    queryFn: fetchMyServices,
    enabled: own,
    ...sensitiveQueryOptions(),
  });

  if (viewerId === null) {
    return (
      <div className="ui-card ui-card--padded space-y-3 text-sm">
        <p>{t('signInToSeeServices')}</p>
        <button type="button" onClick={onSignIn} className="ui-pill ui-pill--primary ui-pill--keep-label">{t('signIn')}</button>
      </div>
    );
  }
  if (menuQuery.isPending) return <p className="ui-row-desc">{t('loading')}</p>;
  if (menuQuery.isError) return <p role="alert" className="text-error text-sm">{t(bookingErrorMessageKey(menuQuery.error))}</p>;
  if (!menu) return null;

  if (own) {
    if (mine.isPending) return <p className="ui-row-desc">{t('loading')}</p>;
    if (mine.isError) return <p role="alert" className="text-error text-sm">{t(bookingErrorMessageKey(mine.error))}</p>;
    const catalogue = mine.data;
    if (!catalogue) return null;
    return (
      <div className="grid grid-cols-1 gap-[14px] md:grid-cols-2">
        {catalogue.services.map((service) => (
          <ServiceCard
            key={service.id}
            variant="owner"
            service={service}
            videoOpen={catalogue.videoAvailable}
            manageTo="/dashboard?section=services"
          />
        ))}
      </div>
    );
  }

  // A service the menu does not offer is shown with the reason, and the customer can write instead.
  const notice = menu.bookable ? null : t(menu.reason === 'no_schedule' ? 'bookingNoSchedule' : 'bookingUnavailableLine');
  return (
    <div className="grid grid-cols-1 gap-[14px] md:grid-cols-2">
      {menu.services.map((service) => (
        <ServiceCard
          key={service.id}
          variant="public"
          service={service}
          videoOpen={menu.videoAvailable}
          notice={notice}
          onBook={() => onBook(service.id)}
          onMessage={onMessage}
        />
      ))}
    </div>
  );
}
