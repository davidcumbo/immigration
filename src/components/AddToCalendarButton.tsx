import React, { useEffect, useId, useRef, useState } from 'react';
import { CalendarPlus, Apple, Calendar as CalendarIcon } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import {
  buildGoogleCalendarUrl,
  downloadIcs,
  toCalendarEvent,
  type EventRowForCalendar,
} from '../lib/calendar';

/**
 * "Add to calendar" for a single event.
 *
 * Purely an export: it never touches participation, contributions, QR
 * attendance or check-in, and adding an event to a calendar does not mark
 * anyone as attending. The event data is whatever the page already loaded —
 * this issues no query of its own, so it adds no request and no new data
 * exposure. Everything provider-specific lives in src/lib/calendar.
 */
export function AddToCalendarButton({
  event,
  className,
}: {
  event: EventRowForCalendar | null | undefined;
  className?: string;
}) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  // Close on outside click and on Escape, and return focus to the trigger so
  // keyboard users are not dropped at the top of the document.
  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!event) return null;

  const handleGoogle = () => {
    try {
      const url = buildGoogleCalendarUrl(toCalendarEvent(event));
      // noopener/noreferrer: the new tab must not get a handle on this window.
      window.open(url, '_blank', 'noopener,noreferrer');
      setOpen(false);
    } catch (error) {
      console.error('Google Calendar export failed:', error);
      addToast(t('calendarAddFailed'), 'error');
    }
  };

  const handleApple = () => {
    try {
      downloadIcs(toCalendarEvent(event));
      setOpen(false);
    } catch (error) {
      console.error('ICS generation failed:', error);
      addToast(t('calendarFileFailed'), 'error');
    }
  };

  const itemClass =
    'flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-semibold text-foreground ' +
    'transition-colors hover:bg-surface-2 focus:bg-surface-2 focus:outline-none min-h-11';

  return (
    <div ref={containerRef} className={`relative ${className || ''}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        className="flex h-11 w-full items-center justify-center gap-2 rounded-sm border border-border bg-surface px-4 text-sm font-semibold text-foreground transition-colors hover:border-accent/40 focus:outline-none focus:ring-1 focus:ring-accent"
      >
        <CalendarPlus size={16} />
        {t('addToCalendar')}
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={t('addToCalendar')}
          className="absolute left-0 right-0 z-40 mt-2 overflow-hidden rounded-sm border border-border bg-surface"
        >
          <button type="button" role="menuitem" onClick={handleGoogle} className={itemClass}>
            <CalendarIcon size={16} className="shrink-0 text-accent" />
            {t('googleCalendar')}
          </button>
          <button type="button" role="menuitem" onClick={handleApple} className={`${itemClass} border-t border-border`}>
            <Apple size={16} className="shrink-0 text-accent" />
            {t('appleCalendar')}
          </button>
        </div>
      )}
    </div>
  );
}
