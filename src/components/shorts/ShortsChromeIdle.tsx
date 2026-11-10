import React, { createContext, useContext } from 'react';
import { usePointerIdle } from '../../hooks/usePointerIdle';

/**
 * Shared idle flag for Shorts page chrome and each ShortCard: after the same quiet window as
 * the Feed stories strip, hideable controls leave the canvas (avatar, repost and share stay).
 */
const ShortsChromeIdleContext = createContext(false);

export function ShortsChromeIdleProvider({ children, enabled = true }: {
  children: React.ReactNode;
  enabled?: boolean;
}) {
  const idle = usePointerIdle(enabled);
  return (
    <ShortsChromeIdleContext.Provider value={idle}>
      {children}
    </ShortsChromeIdleContext.Provider>
  );
}

/** True while idle chrome should be off-canvas. Outside a provider, never hides. */
export function useShortsChromeIdle(): boolean {
  return useContext(ShortsChromeIdleContext);
}
