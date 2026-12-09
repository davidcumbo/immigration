/**
 * Maps a notification type to Settings › Notificações categories.
 * Keep in step with public.notification_category() (latest: dating solo traveler migration).
 */
import type { NotificationCategory } from './notificationPreferencesClient';

export function notificationCategory(type: string | null | undefined): NotificationCategory {
  const value = type ?? '';
  if (/(journey|document|panfilo|relocation|talent|application)/i.test(value)) return 'journey';
  if (/(booking|appointment|reminder|scheduling|session|mentoring)/i.test(value)) return 'bookings';
  if (/(community|help|group|event|companion|follow|message|story|comment|mention|like|stamp|suggestion|dating|short)/i.test(value)) {
    return 'community';
  }
  if (/(business|moderation|verification|market|invitation|service|menu|accommodation|order|review|ads)/i.test(value)) {
    return 'business';
  }
  return 'other';
}
