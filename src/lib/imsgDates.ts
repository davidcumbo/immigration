/**
 * Date captions for Messages-style chat (DM + group topic).
 * Measured progression from the DM reference: today/weekday + clock, then short date.
 */

const DAY_MS = 86_400_000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export const IMSG_LOCALE_BY_LANGUAGE: Record<string, string> = {
  pt: 'pt-PT',
  en: 'en-GB',
  es: 'es-ES',
  fr: 'fr-FR',
  sw: 'sw',
};

export function imsgClock(d: Date, locale: string): string {
  return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
}

/** Inbox row date: time today, "Ontem", weekday, then dd/mm/aa. */
export function imsgInboxDate(iso: string, locale: string, yesterdayLabel: string): string {
  const d = new Date(iso);
  const days = Math.round((startOfDay(new Date()) - startOfDay(d)) / DAY_MS);
  if (days <= 0) return imsgClock(d, locale);
  if (days === 1) return yesterdayLabel;
  if (days < 7) return d.toLocaleDateString(locale, { weekday: 'long' });
  return d.toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: '2-digit' });
}

/** Centred caption above a run: "Hoje, 16:27" / weekday+time / short date+time. */
export function imsgChatSeparator(iso: string, locale: string, todayLabel: string): string {
  const d = new Date(iso);
  const days = Math.round((startOfDay(new Date()) - startOfDay(d)) / DAY_MS);
  if (days < 7) {
    const day = days <= 0 ? todayLabel : d.toLocaleDateString(locale, { weekday: 'long' });
    return `${day}, ${imsgClock(d, locale)}`;
  }
  const weekday = d.toLocaleDateString(locale, { weekday: 'short' });
  const date = `${d.getDate()}/${String(d.getMonth() + 1).padStart(2, '0')}`;
  return `${weekday}, ${date}, ${imsgClock(d, locale)}`;
}
