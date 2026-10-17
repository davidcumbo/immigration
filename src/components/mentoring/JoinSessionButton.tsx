import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Video } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { localeTag } from '../../lib/i18n/language';
import { cn } from '../../lib/utils';
import { formatSessionTime, useMentoringUpcoming, useSessionPhase } from '../../lib/mentoring';

/**
 * The ONE control that opens a video mentoring session, wherever a booking is listed: the Hub's
 * schedule and the reservations page (the mentor), the personal dashboard and the profile's
 * reservations tab (the client). It draws from the one `useMentoringUpcoming` request a page
 * makes, so a list of bookings costs no request per row, and it draws nothing while the feature
 * is off or the booking has no session — the lists look exactly as they did.
 *
 * Before the window (ten minutes before the booked time) it is a quiet line with the start in the
 * viewer's own zone; inside it, the platform's primary button — the X blue with BLACK, bold type
 * (AGENTS.md), 38px pill like every control, opting out of surface.css's pill rule with its own
 * height so `font-bold` survives — and after the window a muted "Ended". `compact` is the
 * icon-only control of a dense row (the profile's reservations): the button alone, nothing before
 * or after, since the row already prints the time. `fill` makes it take a slot of an action row
 * like the buttons beside it (the reservations page: full width on a phone, its own width from
 * md up), the line included, so nothing sits loose among the buttons.
 */
export function JoinSessionButton({ bookingId, compact = false, fill = false, className }: {
  bookingId: string;
  compact?: boolean;
  fill?: boolean;
  className?: string;
}) {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const { enabled, byBooking } = useMentoringUpcoming();
  const session = enabled ? byBooking.get(bookingId) : undefined;
  const phase = useSessionPhase(session);
  if (!session || phase === 'hidden') return null;

  const label = t('mentoringJoin');
  const open = () => navigate(`/session/${encodeURIComponent(bookingId)}`);
  const slot = fill && 'flex-1 md:flex-none justify-center';

  if (phase === 'open') {
    if (compact) {
      return (
        <button
          type="button"
          onClick={open}
          aria-label={label}
          title={label}
          className={cn(
            'grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full bg-[#1d9bf0] text-black transition-colors hover:bg-[#1a8cd8] active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
            className,
          )}
        >
          <Video size={16} aria-hidden="true" />
        </button>
      );
    }
    return (
      <div className={cn('flex items-center', slot, className)}>
        <button
          type="button"
          onClick={open}
          className={cn(
            'inline-flex h-[38px] shrink-0 items-center justify-center gap-2 rounded-full bg-[#1d9bf0] px-[18px] text-[13px] font-bold text-black transition-colors hover:bg-[#1a8cd8] active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
            fill && 'w-full md:w-auto',
          )}
        >
          <Video size={14} aria-hidden="true" />
          {label}
        </button>
      </div>
    );
  }

  if (compact) return null;

  return (
    <div className={cn('flex items-center gap-1.5 text-xs font-semibold text-muted-foreground', slot, className)}>
      <Video size={12} aria-hidden="true" />
      <span>
        {phase === 'upcoming'
          ? t('mentoringStartsAt').replace('{time}', formatSessionTime(session.startsAt, localeTag(language)))
          : t('mentoringEnded')}
      </span>
    </div>
  );
}

export default JoinSessionButton;
