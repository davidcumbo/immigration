import { useEffect, useState } from 'react';
import { clampTimer, serverNow } from '../../../lib/mentoring';
import { nextPhaseChangeAt, sessionPhaseAt, type SessionPhase, type SessionTimes } from '../../../lib/nextSession';

/**
 * Where a session stands, by the server-corrected clock — re-evaluated when it is due to change,
 * one timer, not a ticking clock: a page left open sees idle → countdown → live → ending → over.
 */
export function useSessionPhase(session: SessionTimes | null): SessionPhase | null {
  const startsAt = session?.startsAt;
  const endsAt = session?.endsAt;
  const [phase, setPhase] = useState<SessionPhase | null>(() => (startsAt && endsAt ? sessionPhaseAt({ startsAt, endsAt }, serverNow()) : null));
  useEffect(() => {
    if (!startsAt || !endsAt) {
      setPhase(null);
      return undefined;
    }
    const times = { startsAt, endsAt };
    let timer: ReturnType<typeof setTimeout> | null = null;
    const arm = () => {
      const now = serverNow();
      setPhase(sessionPhaseAt(times, now));
      const at = nextPhaseChangeAt(times, now);
      if (at !== null) timer = setTimeout(arm, clampTimer(at - now + 50));
    };
    arm();
    return () => {
      if (timer !== null) clearTimeout(timer);
    };
  }, [startsAt, endsAt]);
  return phase;
}

/** The server-corrected time, once a second while `active` — only a visible number ticks. */
export function useSecondTick(active: boolean): number {
  const [now, setNow] = useState(() => serverNow());
  useEffect(() => {
    if (!active) return undefined;
    setNow(serverNow());
    const timer = setInterval(() => setNow(serverNow()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}
