/**
 * When a notification arrived, with its date (the owner, 2026-10-24: "as notificações só mostram
 * hora, não estão mostrando a data, devem mostrar"): "23/10/2026, 05:03" in the reader's locale.
 * An unreadable timestamp gives '' so the row shows nothing rather than "Invalid Date".
 */
export function formatNotificationTime(createdAt: string, locale: string): string {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(date);
}
