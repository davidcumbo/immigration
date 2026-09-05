import { useEffect, useRef, useState } from 'react';

/**
 * True while near the top or scrolling up; false once scrolling down past a
 * small threshold. Drives the fixed top Navbar's mobile hide-on-scroll-down (see
 * Navigation.tsx) and Feed's sticky mode bar, which reclaims the Navbar's 44px
 * once it's hidden (see Feed.tsx) — both read the same `window.scrollY`, so a
 * shared hook keeps them moving in lockstep instead of two independent copies of
 * the same threshold logic silently drifting apart if one changes without the
 * other. Same thresholds as BottomNav's own (separate) scroll listener, which
 * lives inside a larger effect that also drives its swipe gesture and wasn't
 * worth entangling with this.
 */
export function useHeaderScrollVisibility(): boolean {
  const [isVisible, setIsVisible] = useState(true);
  const lastScrollYRef = useRef(0);

  useEffect(() => {
    const handleScroll = () => {
      const currentY = window.scrollY;
      const lastY = lastScrollYRef.current;
      if (currentY < 80) {
        setIsVisible(true);
      } else if (currentY > lastY + 4) {
        setIsVisible(false);
      } else if (currentY < lastY - 4) {
        setIsVisible(true);
      }
      lastScrollYRef.current = currentY;
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  return isVisible;
}
