import { Suspense, lazy } from 'react';
import { useLocation } from 'react-router-dom';
import { AUTH_STORAGE_KEY } from '../../lib/supabase';
import { JourneySkeleton, StaticRouteShell } from './Skeleton';
import { HomeFeedShell } from '../HomeFeedShell';

// The profile shell brings contactProfile.css, which is not in the entry stylesheet: a small chunk
// of its own, fetched only on a profile route and shared with the profile page.
const ProfilePageSkeleton = lazy(() => import('../ProfilePageSkeleton').then((m) => ({ default: m.ProfilePageSkeleton })));

export type RouteShellKind = 'home' | 'blank' | 'journey' | 'member' | 'page' | 'call';

/** Which shape a route draws before its code or its data is there. */
export function routeShellKind(pathname: string, signedIn: boolean): RouteShellKind {
  // Home without a session is the landing view, which has none of the feed's shapes.
  if (pathname === '/') return signedIn ? 'home' : 'blank';
  if (pathname === '/my-journey') return 'journey';
  if (pathname === '/profile' || (/^\/profile\/[^/]+$/.test(pathname) && pathname !== '/profile/edit' && pathname !== '/profile/community')) return 'member';
  // A specialist's old address only redirects to their profile: it waits as that profile does.
  if (/^\/specialists\/[^/]+$/.test(pathname)) return 'member';
  // The video session is a full-screen black canvas with no bars; its wait is a spinner on black.
  if (/^\/session\/[^/]+$/.test(pathname)) return 'call';
  // Ad detail: the unit is already on the card/slide — never a StaticRouteShell flash before it.
  if (/^\/publicidade(\/|$)/.test(pathname)) return 'blank';
  return 'page';
}

/** The call page's wait: a muted ring on the black canvas, the same inside the page (its lobby) and before it. */
export function CallShellSpinner() {
  return <div aria-hidden="true" className="h-8 w-8 animate-spin rounded-full border-2 border-[#34353A] border-t-[#818384]" />;
}

/** A video session while its code or its ticket loads: the whole screen black, nothing but the ring. */
export function CallRouteShell() {
  return (
    <div data-static-shell="call" aria-busy="true" className="fixed inset-0 z-[60] grid place-items-center bg-black">
      <CallShellSpinner />
    </div>
  );
}

/** Whether this browser holds a session — readable before the auth client has answered. */
export function hasStoredSession(): boolean {
  try {
    return !!window.localStorage.getItem(AUTH_STORAGE_KEY);
  } catch {
    return false;
  }
}

/** A profile while it loads, the same for the route's first moment and for the page's own wait. */
export function ProfileRouteSkeleton() {
  return (
    <Suspense fallback={null}>
      <ProfilePageSkeleton />
    </Suspense>
  );
}

/**
 * What a route shows before it can draw itself — while the session is checked (App.tsx draws this
 * inside the bare Layout) and while the route's code downloads (the routes' Suspense). One shape per
 * page for both moments, and the page's own loading state draws the same one, so a page is not
 * three different skeletons in a row. It used to be a dashboard from before the redesign — six
 * sidebar rows and two side cards stacked on a phone — and then a header with an "Opções" button.
 */
export function RouteShell({ signedIn }: { signedIn: boolean }) {
  const { pathname } = useLocation();
  switch (routeShellKind(pathname, signedIn)) {
    // The Home Feed's full shape — stories band, mode bar, post cards, side rail — from the
    // same layout the Feed draws into (HomeFeedShell.tsx), so nothing moves when it arrives.
    case 'home': return <HomeFeedShell />;
    case 'blank': return <div data-static-shell="route" aria-busy="true" className="min-h-[70vh]" />;
    case 'journey': return <JourneySkeleton />;
    case 'member': return <ProfileRouteSkeleton />;
    case 'call': return <CallRouteShell />;
    default: return <StaticRouteShell />;
  }
}
