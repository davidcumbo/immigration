import React, { createContext, useCallback, useContext } from 'react';
import { Routes } from 'react-router-dom';
import { RouteScrollRestoration } from './RouteScrollRestoration';

interface NavigationContextType {
  isPending: boolean;
  progress: number;
}

const NavigationContext = createContext<NavigationContextType>({
  isPending: false,
  progress: 0,
});

export const useRedditNavigation = () => useContext(NavigationContext);

/**
 * Owns the application's single route tree.
 *
 * The previous implementation kept the old page mounted while rendering the
 * destination in a hidden second <Routes>. That doubled queries, subscriptions
 * and effects, and an exception in the invisible page replaced the page the
 * visitor was still using. React.lazy and React Query already provide route and
 * data loading, so a second mounted tree is both slower and unsafe.
 */
export function RedditNavigationManager({ children }: { children: React.ReactNode }) {
  return (
    <NavigationContext.Provider value={{ isPending: false, progress: 0 }}>
      <RouteScrollRestoration />
      <Routes>{children}</Routes>
    </NavigationContext.Provider>
  );
}

export function usePrefetch() {
  return useCallback((_to: string) => undefined, []);
}
