import React, { createContext, useContext, useMemo } from 'react';
import { usePointerIdle } from '../../hooks/usePointerIdle';

/**
 * Shared idle flag for Shorts page chrome and each ShortCard: after the same quiet window as
 * the Feed stories strip, hideable controls leave the canvas (avatar, repost and share stay).
 * A tap on a remaining control runs its action first; expand follows on the bubble click.
 *
 * `edgeToEdge`: the surface already covers Navbar/BottomNav (viewer modal, or /shorts where
 * those bars do not render). Cards then sit chrome flush to the phone edge — same as a
 * full-bleed open — instead of reserving space for a tab bar that is not visible.
 */
const ShortsChromeIdleContext = createContext({
  idle: false,
  wake: () => undefined as void,
  edgeToEdge: false,
});

export function ShortsChromeIdleProvider({ children, enabled = true, edgeToEdge = false }: {
  children: React.ReactNode;
  enabled?: boolean;
  edgeToEdge?: boolean;
}) {
  const { idle, wake } = usePointerIdle(enabled);
  const value = useMemo(() => ({ idle, wake, edgeToEdge }), [idle, wake, edgeToEdge]);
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

/** True when overlays should sit flush (no BottomNav clearance). */
export function useShortsEdgeToEdge(): boolean {
  return useContext(ShortsChromeIdleContext).edgeToEdge;
}
