// Calendar export layer.
//
// Providers are added by writing a generator against CalendarEvent — the UI
// never formats anything provider-specific itself. Outlook, an OAuth-backed
// Google sync or a subscription feed would each slot in beside google.ts/ics.ts
// without touching the event pages.

export type {
  CalendarDateTime,
  CalendarEvent,
  CalendarProvider,
} from './types';
export { CalendarError } from './types';

export {
  toCalendarEvent,
  toBookingCalendarEvent,
  buildEventUrl,
  buildBookingUrl,
  type EventRowForCalendar,
  type BookingRowForCalendar,
} from './normalize';
export { buildGoogleCalendarUrl } from './google';
export { buildIcs, buildIcsFilename, escapeIcsText, foldLine, buildUid } from './ics';
export { sanitizeText, safeHttpUrl, buildDescription, DEFAULT_DURATION_MINUTES } from './describe';
export {
  addMinutes,
  assertValid,
  formatDate,
  formatDateTime,
  formatUtcStamp,
  isAfter,
  parseDateAndTime,
} from './datetime';

import { buildIcs, buildIcsFilename } from './ics';
import type { CalendarEvent } from './types';

/**
 * Hands the user an .ics file for `event`.
 *
 * Uses a Blob object URL rather than a data: URI — iOS Safari refuses to open
 * a data: URI as a file, which is the platform this flow matters most on. The
 * URL is revoked on the next tick so the download is not cancelled early.
 */
export function downloadIcs(event: CalendarEvent, now?: Date): void {
  const ics = buildIcs(event, now);
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);

  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = buildIcsFilename(event);
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
