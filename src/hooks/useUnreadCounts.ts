import { refreshSessionPulse, useSessionPulse } from '../lib/sessionPulse';

/**
 * The "unread" badges for the navigation surfaces (Navbar, BottomNav, Sidebar).
 *
 * WHERE THE VALUES COME FROM
 * ---------------------------
 * The session pulse (lib/sessionPulseStore.ts): one small request per visible tab per
 * minute, plus one whenever the tab is returned to. Booleans light the classic dot;
 * optional precomputed counts (Redis/KV via himmih-unread-counters) show a digit
 * when the edge has one — never a COUNT(*) on Postgres for the badge.
 *
 * WHAT THIS REPLACED, AND WHY IT MUST NOT COME BACK
 * --------------------------------------------------
 * This hook used to own a Realtime channel with six `postgres_changes` subscriptions —
 * INSERT and UPDATE on admin_user_messages, direct_messages and notifications — mounted
 * for every signed-in user on every page. Before that it was worse: each of the three
 * navigation surfaces opened its own, and `realtime.apply_rls` became the single largest
 * consumer of database CPU (38.8% of total execution time, measured 2026-08-14).
 *
 * Collapsing them to one channel fixed the multiplier but kept the shape: one Realtime
 * connection held open per online user, to light a dot. Realtime authorises every database
 * change once per subscriber on a single thread and caps concurrent connections per plan,
 * so that shape is the first thing to break as the platform grows — and it broke for users
 * who were only reading a feed. The owner's rule (2026-10-05): Realtime is for chats only.
 *
 * So: consume this hook for these badges. Do not open a `postgres_changes` channel for
 * them, here or anywhere else — src/lib/realtimeChatOnly.test.ts fails the build if one appears.
 */

interface UnreadCounts {
  hasNewMessages: boolean;
  hasNewNotifications: boolean;
  unreadMessagesCount: number | null;
  unreadNotificationsCount: number | null;
  /** Asks the server again now (e.g. after marking things read). */
  refresh: () => void;
}

function refresh(): void {
  // After marking things read: from the database, not from the edge's cache of the old answer.
  void refreshSessionPulse({ force: true, fresh: true });
}

export function useUnreadCounts(): UnreadCounts {
  const pulse = useSessionPulse();
  return {
    hasNewMessages: pulse.unreadMessages,
    hasNewNotifications: pulse.unreadNotifications,
    unreadMessagesCount: pulse.unreadMessagesCount,
    unreadNotificationsCount: pulse.unreadNotificationsCount,
    refresh,
  };
}
