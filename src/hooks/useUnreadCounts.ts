import { refreshUnreadCounts, useUnreadCountsState } from '../lib/unreadCounts';

/**
 * Navigation unread badges — totals from the precomputed counter store only
 * (GET /api/session/unread-count + himmih-unread-counters). Session pulse is not used.
 *
 * Do not open a postgres_changes channel for badges — src/lib/realtimeChatOnly.test.ts
 * fails the build if one appears.
 */

interface UnreadCounts {
  hasNewMessages: boolean;
  hasNewNotifications: boolean;
  unreadMessagesCount: number;
  unreadNotificationsCount: number;
  refresh: () => void;
}

function refresh(): void {
  void refreshUnreadCounts({ force: true });
}

export function useUnreadCounts(): UnreadCounts {
  const counts = useUnreadCountsState();
  return {
    hasNewMessages: counts.messages > 0,
    hasNewNotifications: counts.notifications > 0,
    unreadMessagesCount: counts.messages,
    unreadNotificationsCount: counts.notifications,
    refresh,
  };
}
