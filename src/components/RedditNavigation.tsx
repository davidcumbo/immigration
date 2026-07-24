import React, { useState, useEffect, createContext, useContext, useCallback, useRef } from 'react';
import { useLocation, useNavigate, Routes } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { cn } from '../lib/utils';
import { supabase } from '../lib/supabase';

interface NavigationContextType {
  isPending: boolean;
  progress: number;
}

const NavigationContext = createContext<NavigationContextType>({
  isPending: false,
  progress: 0,
});

export const useRedditNavigation = () => useContext(NavigationContext);

export function RedditNavigationManager({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const isFetching = useIsFetching();
  const queryClient = useQueryClient();
  const [displayLocation, setDisplayLocation] = useState(location);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [pendingLocation, setPendingLocation] = useState<any>(null);
  const hiddenRef = useRef<HTMLDivElement>(null);

  // Handle location changes
  useEffect(() => {
    if (location.pathname !== displayLocation.pathname || location.search !== displayLocation.search) {
      setPendingLocation(location);
      setIsTransitioning(true);
      setProgress(10);
    }
  }, [location, displayLocation]);

  // Progress bar animation logic
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isTransitioning) {
      interval = setInterval(() => {
        setProgress(prev => {
          if (prev >= 98) return prev;
          // Slow down as it approaches 98%
          const increment = (98 - prev) * 0.15;
          return prev + increment;
        });
      }, 100);
    } else {
      setProgress(0);
    }
    return () => clearInterval(interval);
  }, [isTransitioning]);

  // Transition completion logic
  useEffect(() => {
    if (isTransitioning && pendingLocation) {
      // We wait for active queries to finish
      // AND for any internal loaders in the hidden pre-renderer to disappear
      const minTime = 0;
      const maxTime = 400; // Significantly reduced from 2000ms to improve responsiveness
      const startTime = Date.now();

      const checkReady = () => {
        if (!hiddenRef.current) {
          requestAnimationFrame(checkReady);
          return;
        }

        const elapsed = Date.now() - startTime;
        const queriesFinished = isFetching === 0;
        
        // Check for loaders in the hidden pre-renderer
        const hasLoader = hiddenRef.current.querySelector(
          '.animate-spin, .loader, [class*="Loader"], .loading-spinner, [role="status"], [aria-busy="true"], [data-loading="true"]'
        ) !== null;

        if ((queriesFinished && !hasLoader) || elapsed >= maxTime) {
          setProgress(100);
          setTimeout(() => {
            setDisplayLocation(pendingLocation);
            setIsTransitioning(false);
            setPendingLocation(null);
            window.scrollTo(0, 0);
          }, 50);
        } else {
          requestAnimationFrame(checkReady);
        }
      };

      // Wait a bit before starting to check, to let React initial render happen
      const rafId = setTimeout(() => {
        requestAnimationFrame(checkReady);
      }, 50);
      return () => {
        clearTimeout(rafId);
      };
    }
  }, [isTransitioning, pendingLocation, isFetching]);

  // Global click and hover interceptor
  useEffect(() => {
    const handleGlobalClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!(target instanceof Element)) return;
      const anchor = target.closest('a');

      if (
        anchor && 
        anchor.href && 
        anchor.href.startsWith(window.location.origin) && 
        !anchor.hasAttribute('download') &&
        anchor.target !== '_blank' &&
        !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey
      ) {
        // Internal link clicked
      }
    };

    const handleGlobalHover = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!(target instanceof Element)) return;
      const anchor = target.closest('a');

      if (anchor && anchor.href && anchor.href.startsWith(window.location.origin)) {
        const path = anchor.pathname;
        
        // Prefetch logic for specific routes
        if (path.startsWith('/specialists/')) {
          const id = path.split('/')[2];
          if (id && id.length > 20) { // Likely a UUID
            queryClient.prefetchQuery({
              queryKey: ['business_profile', id],
              queryFn: async () => {
                const { data } = await supabase.from('business_profiles').select('*').eq('id', id).single();
                return data;
              }
            });
          }
        }
      }
    };

    document.addEventListener('click', handleGlobalClick);
    document.addEventListener('mouseenter', handleGlobalHover, true);
    return () => {
      document.removeEventListener('click', handleGlobalClick);
      document.removeEventListener('mouseenter', handleGlobalHover, true);
    };
  }, [queryClient]);

  return (
    <NavigationContext.Provider value={{ isPending: isTransitioning, progress }}>
      {/* Progress Bar */}
      <div className="fixed top-0 left-0 right-0 z-[9999] pointer-events-none">
        <AnimatePresence>
          {isTransitioning && (
            <motion.div
              initial={{ width: '0%', opacity: 1 }}
              animate={{ width: `${progress}%`, opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ 
                width: { type: 'spring', stiffness: 50, damping: 20 },
                opacity: { duration: 0.2 }
              }}
              className="h-[3px] bg-blue-500 shadow-[0_0_10px_rgba(59,130,246,0.5)]"
            />
          )}
        </AnimatePresence>
      </div>

      {/* Hidden Pre-renderer to trigger data fetching in background */}
      {isTransitioning && pendingLocation && (
        <div ref={hiddenRef} className="hidden pointer-events-none preloading-container" aria-hidden="true" style={{ display: 'none' }}>
          <Routes location={pendingLocation}>
            {children}
          </Routes>
        </div>
      )}

      {/* Visible Content */}
      <div className={cn(
        "min-h-screen transition-opacity duration-300",
        isTransitioning ? "opacity-90" : "opacity-100",
        "bg-background"
      )}>
        <Routes location={displayLocation}>
          {children}
        </Routes>
      </div>
    </NavigationContext.Provider>
  );
}

// Prefetching helper (can be used on hover)
export function usePrefetch() {
  // This could be expanded to prefetch specific routes or data
  return useCallback((to: string) => {
    // Basic prefetch logic could go here
    console.log('Prefetching:', to);
  }, []);
}
