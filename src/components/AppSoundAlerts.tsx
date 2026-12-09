import { useEffect, useRef } from 'react';
import { useSyncExternalStore } from 'react';
import { alertArrived, playAppAlert, type AlertFlags } from '../lib/appSounds';
import { usePendingCompliance } from '../lib/complianceFlag';
import {
  getUnreadCountsUpdatedAt,
  subscribeToUnreadCounts,
  useUnreadCountsState,
} from '../lib/unreadCounts';

/**
 * Plays the in-app tone when a message, a notification or a compliance demand
 * arrives while the app is open. The first reading after sign-in is the baseline,
 * so an alert that was already waiting does not sound on every visit.
 */
export function AppSoundAlerts() {
  const counts = useUnreadCountsState();
  const pendingCompliance = usePendingCompliance();
  const updatedAt = useSyncExternalStore(
    subscribeToUnreadCounts,
    getUnreadCountsUpdatedAt,
    getUnreadCountsUpdatedAt,
  );
  const previous = useRef<AlertFlags | null>(null);
  const flags: AlertFlags = {
    unreadMessages: counts.messages > 0,
    unreadNotifications: counts.notifications > 0,
    pendingCompliance,
  };

  useEffect(() => {
    if (updatedAt === 0 && !pendingCompliance) {
      previous.current = null;
      return;
    }
    const prior = previous.current;
    previous.current = flags;
    if (alertArrived(prior, flags)) playAppAlert();
  }, [counts.messages, counts.notifications, pendingCompliance, updatedAt]);

  return null;
}
