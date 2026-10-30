import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles, Video } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { localeTag } from '../../lib/i18n/language';
import { useBooking } from '../../lib/BookingContext';
import { bookingErrorMessageKey, bookingTitle, type BookingItem } from '../../lib/bookings';
import { formatBookingWhen, viewerTimeZone } from '../../lib/bookingTime';
import { CalendarError, toBookingCalendarEvent, type CalendarEvent } from '../../lib/calendar';
import { openMessages } from '../../lib/desktopMessages';
import { cn } from '../../lib/utils';
import { Avatar } from '../Avatar';
import { AddToCalendarButton } from '../AddToCalendarButton';
import { JoinSessionButton } from '../mentoring/JoinSessionButton';
import { HubButton } from '../hub/HubPrimitives';
import { BookingReasonDialog } from './BookingReasonDialog';
import {
  bookingStatusKey, messageHref, reasonAction, writtenReason, type ReasonKind,
} from './bookingCardModel';
import { useBookingAction } from './useBookings';

export type BookingCardVariant = 'customer' | 'specialist' | 'compact';

/**
 * The booking as a calendar event, or null when there is nothing to put in a calendar. An old booking
 * can come back with neither a service title nor a business name; that costs the calendar action, not
 * the whole page.
 */
function bookingCalendarEvent(item: BookingItem, t: (key: string) => string): CalendarEvent | null {
  try {
    return toBookingCalendarEvent(item, { origin: window.location.origin, t });
  } catch (err) {
    if (!(err instanceof CalendarError)) console.error('Calendar normalization failed:', err);
    return null;
  }
}

/**
 * One booking as a card, from the server's booking_item. The variant names whose view it is: a
 * customer sees the business, a specialist the customer and the note. `compact` follows the viewer's
 * own role instead, since a conversation lists bookings of both kinds. Every action follows the
 * server's `can` flags, so a button appears only where the server allows the action.
 * `onBookAgain` runs as "Book again" opens the booking dialog, so a sheet holding the card can close
 * first instead of covering that dialog.
 */
export function BookingCard({ item, variant, onBookAgain }: {
  item: BookingItem;
  variant: BookingCardVariant;
  onBookAgain?: () => void;
}) {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const { openBooking } = useBooking();
  const action = useBookingAction(item.id);
  const [reasonKind, setReasonKind] = useState<ReasonKind | null>(null);
  const role = variant === 'compact' ? item.viewerRole : variant;
  const { can, service } = item;
  const counterpart = role === 'customer'
    ? { name: item.business.name, avatar: item.business.logoUrl, fallback: t('specialist') }
    : { name: item.customer?.name ?? null, avatar: item.customer?.avatarUrl ?? null, fallback: t('hubUnknownClient') };
  const href = messageHref(item);
  const reason = writtenReason(item);
  const errorKey = action.isError ? bookingErrorMessageKey(action.error) : null;
  const pendingKind = action.isPending ? action.variables?.kind : undefined;
  const calendarEvent = useMemo(() => (can.calendar ? bookingCalendarEvent(item, t) : null), [can.calendar, item, t]);

  return (
    <article className={cn('ui-card flex min-w-0 flex-col gap-3 p-3 sm:p-4', variant === 'compact' && 'gap-2 p-3')}>
      <div className="flex min-w-0 items-start gap-3">
        <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full border border-border">
          <Avatar src={counterpart.avatar ?? ''} className="h-full w-full" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-semibold text-foreground">{counterpart.name || counterpart.fallback}</p>
          <p className="break-words text-xs font-semibold text-muted-foreground">
            {bookingTitle(item) ?? t(item.panfilo ? 'bookingPanfiloTitleFallback' : 'hubNoService')}
          </p>
          <p className="break-words text-xs font-semibold text-muted-foreground">
            {formatBookingWhen(item, role, viewerTimeZone(), localeTag(language), t)}
          </p>
        </div>
        <span className={cn('ui-chip ui-chip--sm shrink-0', item.status === 'approved' && 'ui-chip--accent')}>
          {t(bookingStatusKey(item))}
        </span>
      </div>

      {item.mode === 'video' && (
        <span role="img" aria-label={t('serviceFaceAria')} className="ui-chip ui-chip--sm ui-chip--accent w-fit">
          <Video size={12} aria-hidden="true" />
          {t('bookingFaceBadge')}
        </span>
      )}

      {/* A booking Panfilo.ai negotiated from a quote (Modo PANFILO.ai): both sides see where it came from. */}
      {item.panfilo && (
        <span role="img" aria-label={t('bookingPanfiloChip')} className="ui-chip ui-chip--sm ui-chip--accent w-fit">
          <Sparkles size={12} aria-hidden="true" />
          {t('bookingPanfiloChip')}
        </span>
      )}

      {role === 'specialist' && item.customerNote && (
        <details className="text-sm">
          <summary className="cursor-pointer text-xs font-semibold text-accent">{t('bookingNoteSummary')}</summary>
          <p className="mt-2 whitespace-pre-line break-words text-sm text-foreground">{item.customerNote}</p>
        </details>
      )}

      {reason && (
        <p className="break-words text-xs font-semibold text-muted-foreground">
          {t('bookingReasonLabel')}: {reason}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {item.mode === 'video' && <JoinSessionButton bookingId={item.id} compact={variant === 'compact'} />}
        {role === 'specialist' && can.approve && (
          <HubButton variant="primary" disabled={action.isPending} onClick={() => action.mutate({ kind: 'approve' })}>
            {pendingKind === 'approve' ? t('bookingSending') : t('approve')}
          </HubButton>
        )}
        {role === 'specialist' && can.reject && (
          <HubButton disabled={action.isPending} onClick={() => setReasonKind('reject')}>
            {t('bookingActionReject')}
          </HubButton>
        )}
        {calendarEvent && <AddToCalendarButton event={calendarEvent} compact className="ui-pill ui-pill--keep-label" />}
        {href && <HubButton onClick={() => openMessages(navigate, href)}>{t('message')}</HubButton>}
        {can.cancel && (
          <HubButton
            disabled={action.isPending}
            onClick={() => setReasonKind(role === 'customer' ? 'cancel_customer' : 'cancel_specialist')}
          >
            {t('cancel')}
          </HubButton>
        )}
        {role === 'customer' && can.bookAgain && service && (
          <HubButton
            onClick={() => {
              onBookAgain?.();
              openBooking(item.business.id, service.id);
            }}
          >
            {t('bookingActionBookAgain')}
          </HubButton>
        )}
      </div>

      {errorKey && reasonKind === null && (
        <p role="alert" className="text-sm font-semibold text-error">{t(errorKey)}</p>
      )}

      {reasonKind && (
        <BookingReasonDialog
          kind={reasonKind}
          pending={action.isPending}
          error={errorKey ? t(errorKey) : null}
          onConfirm={(text) => action.mutate(reasonAction(reasonKind, text), { onSuccess: () => setReasonKind(null) })}
          onClose={() => setReasonKind(null)}
        />
      )}
    </article>
  );
}
