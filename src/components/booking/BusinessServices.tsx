import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Video } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { localeTag } from '../../lib/i18n/language';
import { bookingErrorMessageKey, fetchBookingMenu } from '../../lib/bookings';
import { queryKeys } from '../../lib/queryKeys';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { fetchMyServices, type ServiceOwner, type ServicePublic } from '../../lib/serviceCatalog';
import { Modal } from '../ui/Modal';
import { ServiceCard, serviceFacts } from './ServiceCard';

/**
 * The services as a list (the owner, 2026-10-29): one row each — the title, "30 min · Grátis ·
 * 3 dias", a camera when it can be held by video — and the whole card (description, how it is
 * confirmed, Marcar) only in a dialog, for the one service tapped. A page with many services draws
 * a few lines of text, not a card each.
 */
function ServiceList<S extends ServicePublic | ServiceOwner>({ services, videoOpen, onOpen }: {
  services: S[];
  videoOpen: boolean;
  onOpen: (service: S) => void;
}) {
  const { t, language } = useLanguage();
  const locale = localeTag(language);
  return (
    <div className="ui-card ui-card--flush service-list">
      {services.map((service) => (
        <button
          key={service.id}
          type="button"
          className="ui-row w-full text-left transition-colors hover:bg-foreground/5"
          onClick={() => onOpen(service)}
          aria-haspopup="dialog"
        >
          <span className="min-w-0">
            <span className="ui-row-title block truncate">{service.title}</span>
            <span className="ui-row-desc block truncate">{serviceFacts(service, t, locale)}</span>
          </span>
          <span className="flex items-center gap-2 text-muted-foreground">
            {videoOpen && service.videoMode !== 'off' && <Video size={15} aria-label={t('serviceFaceOptional')} />}
            <ChevronRight size={16} aria-hidden="true" />
          </span>
        </button>
      ))}
    </div>
  );
}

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
  // The one service open in the dialog, by id: its card is drawn only while it is open.
  const [openId, setOpenId] = useState<string | null>(null);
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
    const opened = catalogue.services.find((service) => service.id === openId) ?? null;
    return (
      <>
        <ServiceList services={catalogue.services} videoOpen={catalogue.videoAvailable} onOpen={(service) => setOpenId(service.id)} />
        {opened && (
          <Modal title={opened.title} onClose={() => setOpenId(null)}>
            <ServiceCard plain variant="owner" service={opened} videoOpen={catalogue.videoAvailable} manageTo="/dashboard?section=services" />
          </Modal>
        )}
      </>
    );
  }

  // A service the menu does not offer is shown with the reason, and the customer can write instead.
  const notice = menu.bookable ? null : t(menu.reason === 'no_schedule' ? 'bookingNoSchedule' : 'bookingUnavailableLine');
  const opened = menu.services.find((service) => service.id === openId) ?? null;
  return (
    <>
      <ServiceList services={menu.services} videoOpen={menu.videoAvailable} onOpen={(service) => setOpenId(service.id)} />
      {opened && (
        <Modal title={opened.title} onClose={() => setOpenId(null)}>
          <ServiceCard
            plain
            variant="public"
            service={opened}
            videoOpen={menu.videoAvailable}
            notice={notice}
            // The booking opens in place of the dialog, never over it.
            onBook={() => { setOpenId(null); onBook(opened.id); }}
            onMessage={onMessage ? () => { setOpenId(null); onMessage(); } : undefined}
          />
        </Modal>
      )}
    </>
  );
}
