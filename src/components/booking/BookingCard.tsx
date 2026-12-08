import React, { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Sparkles, Video } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { localeTag } from '../../lib/i18n/language';
import { useAuth } from '../../lib/AuthContext';
import { useBooking } from '../../lib/BookingContext';
import {
  bookingErrorMessageKey, bookingTitle, invalidateScheduling, type BookingItem,
} from '../../lib/bookings';
import { formatBookingWhen, viewerTimeZone } from '../../lib/bookingTime';
import { CalendarError, toBookingCalendarEvent, type CalendarEvent } from '../../lib/calendar';
import { openMessages } from '../../lib/desktopMessages';
import { cn } from '../../lib/utils';
import { DashAvatar } from '../../dashboard/DashKit';
import { Avatar } from '../Avatar';
import { AddToCalendarButton } from '../AddToCalendarButton';
import { JoinSessionButton } from '../mentoring/JoinSessionButton';
import { HubButton } from '../hub/HubPrimitives';
import { BookingReasonDialog } from './BookingReasonDialog';
import {
  bookingStatusKey, messageHref, reasonAction, writtenReason, type ReasonKind,
} from './bookingCardModel';
import { useBookingAction } from './useBookings';
import { siteOrigin } from '../../lib/platform';
import { useCallState } from '../../lib/activeCall';
import { closeBookingAfterSession } from '../../lib/serviceBookingPayments';
import {
  sessionCloseNeedsHousekeeping,
  sessionClosePromptForCustomer,
} from '../../lib/mentoringSessionClose';
import { MentoringSessionCloseModal } from '../mentoring/call/MentoringSessionCloseModal';

export type BookingCardVariant = 'customer' | 'specialist' | 'compact';

/** The platform's own card, or the dashboard kit's (the specialist's Hub: `tone="dash"`). */
export type BookingCardTone = 'default' | 'dash';

/** The classes of each tone. The dash look is rows and chips of the dashboard kit (dashboard.css, hub-agenda.css). */
const LOOK = {
  default: {
    article: 'ui-card flex min-w-0 flex-col gap-3 p-3 sm:p-4',
    head: 'flex min-w-0 items-start gap-3',
    text: 'min-w-0 flex-1',
    name: 'break-words text-sm font-semibold text-foreground',
    line: 'break-words text-xs font-semibold text-muted-foreground',
    chip: 'ui-chip ui-chip--sm ui-chip--accent w-fit',
    summary: 'cursor-pointer text-xs font-semibold text-accent',
    note: 'mt-2 whitespace-pre-line break-words text-sm text-foreground',
    actions: 'flex flex-wrap items-center gap-2',
    calendar: 'ui-pill ui-pill--keep-label',
  },
  dash: {
    article: 'hubd-booking',
    head: 'hubd-booking-head',
    text: 'dash-row-main',
    name: 'dash-row-title dash-row-title--wrap',
    line: 'dash-row-desc hubd-wrap',
    chip: 'dash-chip',
    summary: 'hubd-booking-summary',
    note: 'hubd-booking-note',
    actions: 'dash-actions',
    calendar: 'dash-btn',
  },
} as const;

/** What colour a status wears in the dash look: orange asks for an answer, green is settled well, red fell through. */
const DASH_STATUS_CHIP: Record<BookingItem['status'], string> = {
  pending: 'dash-chip dash-chip--accent',
  pending_payment: 'dash-chip dash-chip--accent',
  pending_approval: 'dash-chip dash-chip--accent',
  approved: 'dash-chip dash-chip--good',
  completed: 'dash-chip',
  not_completed: 'dash-chip dash-chip--bad',
  rejected: 'dash-chip dash-chip--bad',
  cancelled: 'dash-chip dash-chip--bad',
};

/** One action of a card: the platform's pill, or the dashboard's button (ink for the main action). */
function CardButton({ dash, primary = false, disabled, onClick, children }: {
  dash: boolean;
  primary?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  if (!dash) return <HubButton variant={primary ? 'primary' : 'secondary'} disabled={disabled} onClick={onClick}>{children}</HubButton>;
  return <button type="button" className={cn('dash-btn', primary && 'dash-btn--ink')} disabled={disabled} onClick={onClick}>{children}</button>;
}

/**
 * The booking as a calendar event, or null when there is nothing to put in a calendar. An old booking
 * can come back with neither a service title nor a business name; that costs the calendar action, not
 * the whole page.
 */
function bookingCalendarEvent(item: BookingItem, t: (key: string) => string): CalendarEvent | null {
  try {
    return toBookingCalendarEvent(item, { origin: siteOrigin(), t });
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
 * first instead of covering that dialog. `tone="dash"` draws the same card in the dashboard kit (the
 * specialist's Hub); the default is the platform's card, unchanged.
 */
export function BookingCard({ item, variant, tone = 'default', onBookAgain }: {
  item: BookingItem;
  variant: BookingCardVariant;
  tone?: BookingCardTone;
  onBookAgain?: () => void;
}) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { call } = useCallState();
  const { openBooking } = useBooking();
  const action = useBookingAction(item.id);
  const [reasonKind, setReasonKind] = useState<ReasonKind | null>(null);
  const [sessionClose, setSessionClose] = useState<{ presenceOk: boolean } | null>(null);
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
  const dash = tone === 'dash';
  const look = LOOK[tone];
  const counterpartName = counterpart.name || counterpart.fallback;

  useEffect(() => {
    if (call?.bookingId === item.id) return;
    const prompt = sessionClosePromptForCustomer(item);
    if (prompt) {
      setSessionClose(prompt);
      return;
    }
    if (!sessionCloseNeedsHousekeeping(item)) return;
    let cancelled = false;
    void closeBookingAfterSession(item.id).then((outcome) => {
      if (cancelled || !outcome.ok) return;
      const presenceOk = outcome.presence_ok === true
        || outcome.path === 'await_client_confirm'
        || outcome.path === 'free_completed';
      if (presenceOk || outcome.path === 'specialist_no_show') {
        setSessionClose({ presenceOk });
      }
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [item, call?.bookingId]);

  return (
    <article className={cn(look.article, !dash && variant === 'compact' && 'gap-2 p-3')}>
      <div className={look.head}>
        {dash ? <DashAvatar name={counterpartName} /> : (
          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full border border-border">
            <Avatar src={counterpart.avatar ?? ''} className="h-full w-full" />
          </div>
        )}
        <div className={look.text}>
          <p className={look.name}>{counterpartName}</p>
          <p className={look.line}>
            {bookingTitle(item) ?? t(item.panfilo ? 'bookingPanfiloTitleFallback' : 'hubNoService')}
          </p>
          <p className={look.line}>
            {formatBookingWhen(item, role, viewerTimeZone(), localeTag(language), t)}
          </p>
        </div>
        <span className={dash ? DASH_STATUS_CHIP[item.status] : cn('ui-chip ui-chip--sm shrink-0', item.status === 'approved' && 'ui-chip--accent')}>
          {t(bookingStatusKey(item))}
        </span>
      </div>

      {item.mode === 'video' && (
        <span role="img" aria-label={t('serviceFaceAria')} className={look.chip}>
          <Video size={12} aria-hidden="true" />
          {t('bookingFaceBadge')}
        </span>
      )}

      {/* A booking Panfilo.ai negotiated from a quote (Modo PANFILO.ai): both sides see where it came from. */}
      {item.panfilo && (
        <span role="img" aria-label={t('bookingPanfiloChip')} className={look.chip}>
          <Sparkles size={12} aria-hidden="true" />
          {t('bookingPanfiloChip')}
        </span>
      )}

      {role === 'specialist' && item.customerNote && (
        <details className="text-sm">
          <summary className={look.summary}>{t('bookingNoteSummary')}</summary>
          <p className={look.note}>{item.customerNote}</p>
        </details>
      )}

      {reason && (
        <p className={look.line}>
          {t('bookingReasonLabel')}: {reason}
        </p>
      )}

      <div className={look.actions}>
        {item.mode === 'video' && <JoinSessionButton bookingId={item.id} compact={variant === 'compact'} />}
        {role === 'specialist' && can.approve && (
          <CardButton dash={dash} primary disabled={action.isPending} onClick={() => action.mutate({ kind: 'approve' })}>
            {pendingKind === 'approve' ? t('bookingSending') : t('approve')}
          </CardButton>
        )}
        {role === 'specialist' && can.reject && (
          <CardButton dash={dash} disabled={action.isPending} onClick={() => setReasonKind('reject')}>
            {t('bookingActionReject')}
          </CardButton>
        )}
        {calendarEvent && <AddToCalendarButton event={calendarEvent} compact className={look.calendar} />}
        {href && <CardButton dash={dash} onClick={() => openMessages(navigate, href)}>{t('message')}</CardButton>}
        {can.cancel && (
          <CardButton
            dash={dash}
            disabled={action.isPending}
            onClick={() => setReasonKind(role === 'customer' ? 'cancel_customer' : 'cancel_specialist')}
          >
            {t('cancel')}
          </CardButton>
        )}
        {role === 'customer' && can.bookAgain && service && (
          <CardButton
            dash={dash}
            onClick={() => {
              onBookAgain?.();
              openBooking(item.business.id, service.id);
            }}
          >
            {t('bookingActionBookAgain')}
          </CardButton>
        )}
      </div>

      {errorKey && reasonKind === null && (
        <p role="alert" className="text-sm font-semibold text-error">{t(errorKey)}</p>
      )}

      {sessionClose && role === 'customer' && (
        <MentoringSessionCloseModal
          bookingId={item.id}
          businessId={item.business.id}
          presenceOk={sessionClose.presenceOk}
          onDone={() => {
            setSessionClose(null);
            void invalidateScheduling(queryClient, user?.id ?? '');
          }}
        />
      )}

      {reasonKind && (
        <BookingReasonDialog
          kind={reasonKind}
          pending={action.isPending}
          error={errorKey ? t(errorKey) : null}
          tone={tone}
          onConfirm={(text) => action.mutate(reasonAction(reasonKind, text), { onSuccess: () => setReasonKind(null) })}
          onClose={() => setReasonKind(null)}
        />
      )}
    </article>
  );
}
