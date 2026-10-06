import { Suspense, lazy } from 'react';
import { useLocation } from 'react-router-dom';
import { AUTH_STORAGE_KEY } from '../../lib/supabase';
import { JourneySkeleton, PostSkeleton, StaticRouteShell } from './Skeleton';

// The profile shell brings contactProfile.css, which is not in the entry stylesheet: a small chunk
// of its own, fetched only on a profile route and shared with the two profile pages.
const ProfilePageSkeleton = lazy(() => import('../ProfilePageSkeleton').then((m) => ({ default: m.ProfilePageSkeleton })));

export type RouteShellKind = 'home' | 'blank' | 'journey' | 'member' | 'specialist' | 'page';

/** Which shape a route draws before its code or its data is there. */
export function routeShellKind(pathname: string, signedIn: boolean): RouteShellKind {
  // Home without a session is the landing view, which has none of the feed's shapes.
  if (pathname === '/') return signedIn ? 'home' : 'blank';
  if (pathname === '/my-journey') return 'journey';
  if (pathname === '/profile' || (/^\/profile\/[^/]+$/.test(pathname) && pathname !== '/profile/edit' && pathname !== '/profile/community')) return 'member';
  if (/^\/specialists\/[^/]+$/.test(pathname)) return 'specialist';
  return 'page';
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
export function ProfileRouteSkeleton({ variant }: { variant: 'member' | 'specialist' }) {
  return (
    <Suspense fallback={null}>
      <ProfilePageSkeleton variant={variant} />
    </Suspense>
  );
}

/**
 * Home's post list while the session or the Feed's code is on its way: the Feed's own container
 * and post cards (Feed.tsx's loading branch). Interim — the Home Feed's full shape (stories band,
 * mode bar, side rail) is being rebuilt as HomeFeedShell on arch/phase-1-realtime-reads, which
 * replaces this when it lands.
 */
function HomeListShell() {
  return (
    <div data-static-shell="home-feed" aria-busy="true" className="max-w-6xl mx-auto px-1 sm:px-4 lg:px-8 py-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-4">
          <div className="-mx-1 space-y-4 sm:mx-0 lg:max-w-[480px] lg:mx-auto">
            <PostSkeleton />
            <PostSkeleton />
            <PostSkeleton />
          </div>
        </div>
      </div>
    </div>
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
    case 'home': return <HomeListShell />;
    case 'blank': return <div data-static-shell="route" aria-busy="true" className="min-h-[70vh]" />;
    case 'journey': return <JourneySkeleton />;
    case 'member': return <ProfileRouteSkeleton variant="member" />;
    case 'specialist': return <ProfileRouteSkeleton variant="specialist" />;
    default: return <StaticRouteShell />;
  }
}
