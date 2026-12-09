import React, { Suspense, lazy } from 'react';
import { useLocation } from 'react-router-dom';
import { callPath, useCallState } from '../../../lib/activeCall';
import { useNextSession } from '../../../lib/nextSessionLive';
import { useSessionPhase } from './useSessionPhase';

const SessionCountdownCard = lazy(() => import('./SessionCountdownCard').then((module) => ({ default: module.SessionCountdownCard })));

/**
 * The session countdown, on every screen (App.tsx mounts this once). It costs nothing until it
 * shows: the next session's times ride on the session pulse (lib/nextSession.ts), one timer waits
 * for the five-minute mark, and the card's own chunk is fetched only then. It steps aside where the
 * person already is in the session — its call's page, its chat, or its call minimised once the
 * session runs — since those show the time themselves. A call minimised BEFORE the start has no
 * countdown of its own (the floating window is the camera), so the card stays until then, and its
 * "Entrar" opens the call again.
 */
export function SessionCountdownHost() {
  const session = useNextSession();
  const phase = useSessionPhase(session);
  const location = useLocation();
  const { call } = useCallState();
  if (!session || !phase || phase === 'idle' || phase === 'over') return null;
  if (call?.bookingId === session.bookingId && phase !== 'countdown') return null;
  if (location.pathname.toLowerCase() === callPath(session.bookingId).toLowerCase()) return null;
  if (location.pathname === '/messages' && new URLSearchParams(location.search).get('session')?.toLowerCase() === session.bookingId) return null;
  return (
    <Suspense fallback={null}>
      <SessionCountdownCard session={session} phase={phase} />
    </Suspense>
  );
}
