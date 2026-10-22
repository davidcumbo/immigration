import React, { useState } from 'react';
import { openSafeExternalUrl } from '../lib/openSafeExternalUrl';
import { CalendarPlus, Apple, Calendar as CalendarIcon } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { Modal } from './ui/Modal';
import { buildGoogleCalendarUrl, downloadIcs, type CalendarEvent } from '../lib/calendar';

/**
 * "Add to calendar" for one confirmed event or booking.
 *
 * Takes an already-normalized CalendarEvent — callers build it with
 * toCalendarEvent()/toBookingCalendarEvent() from whatever they already
 * loaded, so this component stays content-agnostic and issues no query of
 * its own. It is purely an export: it never touches participation,
 * contributions, QR attendance, check-in or booking status, and using it
 * does not mark anyone as attending.
 *
 * Callers decide WHEN to render this — it is meant to appear only once a
 * registration/booking is actually confirmed, not while still pending.
 */
export function AddToCalendarButton({
  event,
  className,
  compact,
}: {
  event: CalendarEvent | null | undefined;
  className?: string;
  /** Smaller inline trigger, for use inside a list row instead of a full-width button. */
  compact?: boolean;
}) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [open, setOpen] = useState(false);

  if (!event) return null;

  const handleGoogle = () => {
    try {
      const url = buildGoogleCalendarUrl(event);
      // noopener/noreferrer: the new tab must not get a handle on this window.
      openSafeExternalUrl(url);
      setOpen(false);
    } catch (error) {
      console.error('Google Calendar export failed:', error);
      addToast(t('calendarAddFailed'), 'error');
    }
  };

  const handleApple = () => {
    try {
      downloadIcs(event);
      setOpen(false);
    } catch (error) {
      console.error('ICS generation failed:', error);
      addToast(t('calendarFileFailed'), 'error');
    }
  };

  // A choice in a dialog is a row, not a boxed tile: the reference's list format, one hairline
  // between rows (the wrapper's `divide-y`).
  const itemClass = 'ui-row w-full text-left transition-colors hover:bg-foreground/5';

  return (
    <>
      <button
        type="button"
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); }}
        className={
          className ||
          (compact
            ? 'inline-flex items-center gap-1.5 rounded-sm border border-border bg-surface px-3 py-2 text-xs font-semibold text-foreground transition-colors hover:border-accent/40 focus:outline-none focus:ring-1 focus:ring-accent'
            : 'flex h-11 w-full items-center justify-center gap-2 rounded-sm border border-border bg-surface px-4 text-sm font-semibold text-foreground transition-colors hover:border-accent/40 focus:outline-none focus:ring-1 focus:ring-accent')
        }
      >
        <CalendarPlus size={compact ? 14 : 16} />
        {t('addToCalendar')}
      </button>

      {open && (
        <Modal title={t('addToCalendar')} onClose={() => setOpen(false)} flush>
          <div className="divide-y divide-border">
            <button type="button" onClick={handleGoogle} className={itemClass}>
              <span className="ui-row-title flex items-center gap-3">
                <CalendarIcon size={18} className="shrink-0 text-accent" />
                {t('googleCalendar')}
              </span>
            </button>
            <button type="button" onClick={handleApple} className={itemClass}>
              <span className="ui-row-title flex items-center gap-3">
                <Apple size={18} className="shrink-0 text-accent" />
                {t('appleCalendar')}
              </span>
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
