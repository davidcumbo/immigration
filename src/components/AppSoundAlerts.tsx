import { useEffect, useRef } from 'react';
import { useSyncExternalStore } from 'react';
import { alertArrived, playAppAlert, type AlertFlags } from '../lib/appSounds';
import { getSessionPulseUpdatedAt, subscribeToSessionPulse, useSessionPulse } from '../lib/sessionPulse';

/**
 * Plays the in-app tone when a message, a notification or a compliance demand
 * arrives while the app is open. The first reading after sign-in is the baseline,
 * so an alert that was already waiting does not sound on every visit.
 */
export function AppSoundAlerts() {
  const pulse = useSessionPulse();
  const updatedAt = useSyncExternalStore(subscribeToSessionPulse, getSessionPulseUpdatedAt, getSessionPulseUpdatedAt);
  const previous = useRef<AlertFlags | null>(null);

  useEffect(() => {
    if (updatedAt === 0) {
      previous.current = null;
      return;
    }
    const prior = previous.current;
    previous.current = pulse;
    if (alertArrived(prior, pulse)) playAppAlert();
  }, [pulse, updatedAt]);

  return null;
}
