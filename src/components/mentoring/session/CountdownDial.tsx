import React from 'react';
import { cn } from '../../../lib/utils';
import './session.css';

/**
 * The film-leader countdown (the owner's reference, 2026-10-22): two rings, the cross, a sector that
 * sweeps once a second, and the number in the middle — red, the platform's warning red (AGENTS.md:
 * red is for warnings, through the token; a session about to start is one). On the platform's dark
 * glass with the darker veil made for glass that carries red (ui-liquid--float ui-liquid--alert,
 * surface.css): measured over a bright camera picture, the lighter veil left the number at 1.3:1.
 * The sweep is CSS alone, so a running countdown costs one render a second for the number and
 * nothing per frame; people who ask for less motion get none.
 *
 * Above a minute it reads "4:59"; in the last minute, the seconds alone, large — as the leader does.
 */
export function CountdownDial({ remainingMs, size = 72, className, label, showNumber = true }: {
  remainingMs: number;
  size?: number;
  className?: string;
  /** The accessible reading of the time ("A sua sessão começa em 4:59"). */
  label: string;
  /** False where the time is written beside the dial (the folded pill): the leader alone, no number twice. */
  showNumber?: boolean;
}) {
  const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const lastMinute = seconds < 60;
  const text = lastMinute ? String(seconds) : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return (
    <div
      role="timer"
      aria-label={label}
      className={cn('session-dial ui-liquid ui-liquid--dark ui-liquid--float ui-liquid--alert', className)}
      style={{ width: size, height: size }}
    >
      <span className="session-dial-sweep" aria-hidden="true" />
      <svg className="session-dial-marks" viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="45" />
        <circle cx="50" cy="50" r="38" />
        <line x1="50" y1="3" x2="50" y2="97" />
        <line x1="3" y1="50" x2="97" y2="50" />
      </svg>
      {showNumber && (
        <span
          className={cn('session-dial-number text-error', lastMinute && 'session-dial-number--seconds')}
          style={{ fontSize: Math.round(size * (lastMinute ? 0.5 : 0.3)) }}
          aria-hidden="true"
        >
          {text}
        </span>
      )}
    </div>
  );
}
