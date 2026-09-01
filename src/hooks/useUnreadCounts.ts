import { createContext, createElement, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { queryClient } from '../lib/queryClient';
import { queryKeys } from '../lib/queryKeys';
import { appendRealtimeMessage } from '../lib/messagePagination';

/**
 * One Realtime channel per session for the "unread" badges.
 *
 * The three navigation surfaces (Navbar, BottomNav, Sidebar) all render at the
 * same time and all need the same two booleans. Each used to open its own
 * channel, so a single user held 3 subscriptions on admin_user_messages and 2
 * on notifications. Realtime evaluates that table's RLS policies once per WAL
 * record *per subscription*, which made realtime.apply_rls the single largest
 * consumer of database CPU (38.8% of total exec time, 366k calls over 7 days —
 * measured with pg_stat_statements).
 *
 * Collapsing them into one shared channel cuts that work proportionally. Keep
 * it that way: consume this hook, don't open another channel for these counts.
 */

interface UnreadCounts {
  hasNewMessages: boolean;
  hasNewNotifications: boolean;
  /** Re-reads both counts from the database (e.g. after marking things read). */
  refresh: () => void;
}

const UnreadContext = createContext<UnreadCounts>({
  hasNewMessages: false,
  hasNewNotifications: false,
  refresh: () => {},
});

export function UnreadCountsProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user?.id;
  const [hasNewMessages, setHasNewMessages] = useState(false);
  const [hasNewNotifications, setHasNewNotifications] = useState(false);

  const patchMessageCaches = useCallback((uid: string, row: any, type: 'admin' | 'direct') => {
    const otherId = row.sender_id === uid ? row.receiver_id : row.sender_id;
    if (!otherId) return;
    const normalized = { ...row, type, message: type === 'direct' ? row.content : row.message };
    queryClient.setQueryData<any>(queryKeys.messages.thread(uid, otherId), (current: any) => {
      if (!current?.messages) return current;
      return { ...current, messages: appendRealtimeMessage(current.messages, normalized) };
    });
    queryClient.setQueryData<any[]>(queryKeys.messages.conversations(uid), current => {
      if (!current) return current;
      return current.map(item => item.id === otherId
        ? {
            ...item,
            lastMessage: normalized.message || '',
            lastMessageTime: row.created_at,
            unreadCount: row.receiver_id === uid ? (item.unreadCount || 0) + 1 : item.unreadCount,
          }
        : item);
    });
  }, []);

  const countMessages = useCallback(async (uid: string) => {
    const [adminResult, directResult] = await Promise.all([
      supabase
        .from('admin_user_messages')
        .select('*', { count: 'exact', head: true })
        .eq('receiver_id', uid)
        .eq('is_read', false),
      supabase
        .from('direct_messages')
        .select('*', { count: 'exact', head: true })
        .eq('receiver_id', uid)
        .eq('is_read', false),
    ]);
    setHasNewMessages((adminResult.count || 0) + (directResult.count || 0) > 0);
  }, []);

  const countNotifications = useCallback(async (uid: string) => {
    const { count } = await supabase
      .from('notifications')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', uid)
      .eq('is_read', false);
    setHasNewNotifications((count || 0) > 0);
  }, []);

  const refresh = useCallback(() => {
    if (!userId) return;
    countMessages(userId);
    countNotifications(userId);
  }, [userId, countMessages, countNotifications]);

  useEffect(() => {
    if (!userId) {
      setHasNewMessages(false);
      setHasNewNotifications(false);
      return;
    }

    countMessages(userId);
    countNotifications(userId);

    // Both tables on one channel. INSERT flips the badge on without a round
    // trip; UPDATE has to re-count, because it's how a message/notification
    // gets marked read and the badge must be able to go back off.
    const channel = supabase
      .channel(`unread_${userId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'admin_user_messages',
        filter: `receiver_id=eq.${userId}`,
      }, payload => {
        setHasNewMessages(true);
        patchMessageCaches(userId, payload.new, 'admin');
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'admin_user_messages',
        filter: `receiver_id=eq.${userId}`,
      }, () => countMessages(userId))
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'direct_messages',
        filter: `receiver_id=eq.${userId}`,
      }, payload => {
        setHasNewMessages(true);
        patchMessageCaches(userId, payload.new, 'direct');
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'direct_messages',
        filter: `receiver_id=eq.${userId}`,
      }, () => countMessages(userId))
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      }, payload => {
        setHasNewNotifications(true);
        queryClient.setQueryData<any[]>(queryKeys.notifications.list(userId), current => {
          if (!current || current.some(item => item.id === payload.new.id)) return current;
          return [payload.new, ...current];
        });
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      }, () => countNotifications(userId))
      .subscribe();

    return () => {
      // removeChannel, not unsubscribe(): unsubscribe closes the socket topic but
      // leaves the channel object registered on the client, so a sign-out/sign-in
      // cycle (which re-runs this effect on a new userId) left the previous
      // account's channel behind. This does not change the "one shared channel
      // per session" guarantee above — it is what makes it true over time.
      void supabase.removeChannel(channel);
    };
  }, [userId, countMessages, countNotifications, patchMessageCaches]);

  return createElement(
    UnreadContext.Provider,
    { value: { hasNewMessages, hasNewNotifications, refresh } },
    children
  );
}

export function useUnreadCounts() {
  return useContext(UnreadContext);
}
