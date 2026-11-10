import React, { createContext, useContext, useMemo } from 'react';
import { usePointerIdle } from '../../hooks/usePointerIdle';

/**
 * Shared idle flag for Shorts page chrome and each ShortCard: after the same quiet window as
 * the Feed stories strip, hideable controls leave the canvas (avatar, repost and share stay).
 * A tap on a remaining control runs its action first; expand follows on the bubble click.
 */
const ShortsChromeIdleContext = createContext({ idle: false, wake: () => undefined });

export function ShortsChromeIdleProvider({ children, enabled = true }: {
  children: React.ReactNode;
  enabled?: boolean;
}) {
  const { idle, wake } = usePointerIdle(enabled);
  const value = useMemo(() => ({ idle, wake }), [idle, wake]);
  return (
    <ShortsChromeIdleContext.Provider value={value}>
      {children}
    </ShortsChromeIdleContext.Provider>
  );
}

/** True while idle chrome should be off-canvas. Outside a provider, never hides. */
export function useShortsChromeIdle(): boolean {
  return useContext(ShortsChromeIdleContext).idle;
}

/** Open the chrome again after a remaining control has done its job (optional explicit wake). */
export function useShortsChromeWake(): () => void {
  return useContext(ShortsChromeIdleContext).wake;
}
