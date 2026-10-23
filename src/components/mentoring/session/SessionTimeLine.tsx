import React from 'react';
import { formatRemaining, sessionPhaseAt, sessionProgress, type SessionTimes } from '../../../lib/nextSession';
import { cn } from '../../../lib/utils';
import { useSecondTick } from './useSessionPhase';
import './session.css';

/**
 * The story's progress line as a session's own clock (the owner, 2026-10-22: "no vídeo a contagem
 * vai ser daquela barra de story com tempo no final da barra"; the session's chat counts the same
 * way): the share of the session gone and, at the end of the line, the time — until the start
 * before it, left until the end during it. Line and time turn the warning red in the last minutes
 * ("a barra deve ficar vermelha quando começar a terminar"). It ticks once a second on its own, so
 * nothing around it re-renders. Where it sits is the caller's `className`.
 */
export function SessionTimeLine({ startsAt, endsAt, className }: SessionTimes & { className?: string }) {
  const now = useSecondTick(true);
  const times = { startsAt, endsAt };
  const progress = sessionProgress(times, now);
  if (progress === null) return null;
  const phase = sessionPhaseAt(times, now);
  const ending = phase === 'ending' || phase === 'over';
  const started = phase !== 'idle' && phase !== 'countdown';
  const time = formatRemaining((started ? Date.parse(endsAt) : Date.parse(startsAt)) - now);
  return (
    <div className={cn('flex items-center gap-2', className)} aria-hidden="true">
      <div className="h-0.5 flex-1 overflow-hidden rounded-full bg-white/30">
        <div className="session-bar-fill h-full" data-ending={ending ? 'true' : undefined} style={{ width: `${progress * 100}%` }} />
      </div>
      <span className={cn('shrink-0 text-[11px] font-bold leading-none tabular-nums', ending ? 'text-error' : 'text-white')}>{time}</span>
    </div>
  );
}
