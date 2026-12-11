import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Loader2, Plus, Video } from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { usePathsConfigState } from '../hooks/usePaths';
import { QUERY_TIMING } from '../lib/queryPolicy';
import { DEFAULT_SHORTS_CONFIG, SHORTS_PLAYBACK } from '../lib/shortsConfig';
import type { ShortFeedItem } from '../lib/shortsClient';
import {
  fetchFollowingFeed, fetchForYouFeed, fetchShortById, fetchShortsConfig,
} from '../lib/shortsClient';
import { createChainedShortsLoader } from '../lib/shortsGlobalQueue';
import { ShortsFeed } from '../components/shorts/ShortsFeed';
import { ShortsChromeIdleProvider, useShortsChromeIdle } from '../components/shorts/ShortsChromeIdle';
import { useShortsImmersive } from '../hooks/useShortsImmersive';
import '../components/shorts/shortChrome.css';
import { cn } from '../lib/utils';

// The composer (and the camera inside it) is fetched only when someone taps to publish.
const ShortComposer = lazy(() => import('../components/shorts/ShortComposer'));

type Tab = 'for_you' | 'following';

/**
 * The Shorts surface.
 *
 * Edge-to-edge: the video canvas is the full `100dvh` viewport, drawn to the physical
 * top of the phone. On the native app the system status bar (battery, network, clock)
 * is hidden for the whole visit (`useShortsImmersive`); controls still clear the notch
 * via `env(safe-area-inset-*)`. Navbar/BottomNav are `position: fixed` overlays elsewhere
 * and do not render on this route. `dvh` rather than `vh` so an iOS address bar collapsing
 * does not leave a card cropped or a gap under it. The video fits inside the canvas
 * (shortFitMode = contain): whole clip visible, never enlarged past natural size; leftover
 * bands are a frosted reflection of the poster.
 *
 * `data-motion="off"`: the platform's route spring and scroll reveals never touch this
 * surface (lib/viewportMotion.ts). They slid the page and faded each Short in for most of
 * a second after it appeared, and a tap in that window landed beside the control it was
 * aimed at — measured on the back button, the tabs, "+" and the whole rail.
 */
export function ShortsPage() {
  const { id: deepLinkId } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  useShortsImmersive();

  const [tab, setTab] = useState<Tab>('for_you');
  const [composing, setComposing] = useState(false);
  const [feedNonce, setFeedNonce] = useState(0);

  // Resolved outside the key: the config is scoped to the viewer (publishable_pages
  // differs per account), but the query is valid for a logged-out visitor too, so it has
  // an identity rather than an enabled guard.
  const viewerKey = user ? user.id : 'anon';

  const { data: config = DEFAULT_SHORTS_CONFIG } = useQuery({
    queryKey: ['shorts-config', viewerKey],
    queryFn: fetchShortsConfig,
    staleTime: QUERY_TIMING.standardStaleTime,
  });
  // Asked for with the page, not by the first card: started in the same tick as the Shorts
  // config, both go out as ONE config-bundle request (lib/configBundle.ts), and the answer is
  // usually back before the first card is drawn — so the rail is drawn final from the start.
  usePathsConfigState();

  // A deep-linked short opens first and then the normal feed continues beneath it.
  const { data: deepLinkShort = null } = useQuery({
    queryKey: ['shorts-one', deepLinkId ?? ''],
    queryFn: () => fetchShortById(deepLinkId as string),
    enabled: Boolean(deepLinkId),
    staleTime: QUERY_TIMING.standardStaleTime,
  });

  // Anonymous visitors have no follow graph, so the Following tab is meaningless for them.
  useEffect(() => {
    if (!user && tab === 'following') setTab('for_you');
  }, [user, tab]);

  const loadForYou = useCallback(
    ({ excludeIds }: { excludeIds: string[]; before: string | null }) =>
      fetchForYouFeed(SHORTS_PLAYBACK.feedPageSize, excludeIds),
    []
  );

  // Notification / share deep link (`/shorts/:id`): same global chain as Home/Profile
  // (viral → for_you → browse), not a For-You-only loop that can feel carousel-stuck.
  const deepLinkLoadPage = useMemo(() => createChainedShortsLoader(), []);

  const loadFollowing = useCallback(
    ({ before }: { excludeIds: string[]; before: string | null }) =>
      fetchFollowingFeed(SHORTS_PLAYBACK.feedPageSize, before),
    []
  );

  const canPublish = config.publishing_enabled && config.publishable_pages.some((page) => !page.suspended);

  const initialShort: ShortFeedItem | null = useMemo(
    () => (tab === 'for_you' ? deepLinkShort : null),
    [tab, deepLinkShort]
  );

  if (!config.enabled) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 px-8 text-center">
        <Video size={28} className="text-muted-foreground" />
        <h1 className="text-base font-semibold text-foreground">Shorts</h1>
        <p className="text-sm font-semibold leading-relaxed text-muted-foreground">
          Os Shorts estão temporariamente indisponíveis.
        </p>
      </div>
    );
  }

  return (
    <ShortsChromeIdleProvider enabled={!composing}>
      <ShortsPageChrome
        tab={tab}
        setTab={setTab}
        feedNonce={feedNonce}
        setFeedNonce={setFeedNonce}
        deepLinkId={deepLinkId}
        navigate={navigate}
        user={user}
        canPublish={canPublish}
        setComposing={setComposing}
        composing={composing}
        loadForYou={loadForYou}
        deepLinkLoadPage={deepLinkLoadPage}
        loadFollowing={loadFollowing}
        initialShort={initialShort}
        config={config}
      />
    </ShortsChromeIdleProvider>
  );
}

/** Top chrome reads the shared idle flag so tabs/back/publish leave upward with the card chrome. */
function ShortsPageChrome({
  tab, setTab, feedNonce, setFeedNonce, deepLinkId, navigate, user, canPublish, setComposing,
  composing, loadForYou, deepLinkLoadPage, loadFollowing, initialShort, config,
}: {
  tab: Tab;
  setTab: (tab: Tab) => void;
  feedNonce: number;
  setFeedNonce: React.Dispatch<React.SetStateAction<number>>;
  deepLinkId: string | undefined;
  navigate: ReturnType<typeof useNavigate>;
  user: ReturnType<typeof useAuth>['user'];
  canPublish: boolean;
  setComposing: (open: boolean) => void;
  composing: boolean;
  loadForYou: (cursor: { excludeIds: string[]; before: string | null }) => Promise<ShortFeedItem[]>;
  deepLinkLoadPage: (cursor: { excludeIds: string[]; before: string | null }) => Promise<ShortFeedItem[]>;
  loadFollowing: (cursor: { excludeIds: string[]; before: string | null }) => Promise<ShortFeedItem[]>;
  initialShort: ShortFeedItem | null;
  config: typeof DEFAULT_SHORTS_CONFIG;
}) {
  const chromeIdle = useShortsChromeIdle();
  const chromeTop = cn('short-chrome', 'short-chrome--top', chromeIdle && 'short-chrome--idle');

  return (
    <div data-motion="off" className="flex h-[100dvh] w-full justify-center overflow-hidden bg-[#1a1a1b]">
      <div className="relative h-full w-full overflow-hidden bg-black md:w-auto md:aspect-[9/16] md:border-x md:border-white/10">
      {/* Tabs float over the canvas rather than pushing it down, so the video keeps the
          whole canvas to be fitted into. They used to clear the fixed Navbar's 2rem; the
          Navbar no longer draws on this route, so they sit directly under the safe-area
          inset, level with the back and publish controls beside them. */}
      <div className={cn(
        'pointer-events-none absolute inset-x-0 top-[env(safe-area-inset-top)] z-30 flex items-center justify-center gap-1 p-3',
        chromeTop,
      )}>
        <div className="pointer-events-auto flex items-center gap-1 rounded-full bg-black/40 p-1 backdrop-blur-sm">
          {(user ? (['for_you', 'following'] as Tab[]) : (['for_you'] as Tab[])).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                // The tab already showing stays as it is. Tapping it used to throw the
                // feed away and start a new one, so the Short being watched vanished for a
                // different one. A deep link still gives way to the plain feed.
                if (value === tab && !deepLinkId) return;
                setTab(value);
                // Switching tabs starts a genuinely fresh stream rather than appending to
                // the previous one.
                setFeedNonce((nonce) => nonce + 1);
                if (deepLinkId) navigate('/shorts', { replace: true });
              }}
              aria-pressed={tab === value}
              className={cn(
                'rounded-full px-3 py-1 fs-11 font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70',
                tab === value ? 'bg-white/90 text-black' : 'text-white/80 hover:text-white'
              )}
            >
              {value === 'for_you' ? 'Para ti' : 'A seguir'}
            </button>
          ))}
        </div>
      </div>

      {/* The way out. Neither the Navbar nor the BottomNav draws over this surface any
          more — it is a full-bleed video canvas — so this floating control is the only
          thing standing between a viewer and the browser's own back gesture, which a
          standalone iOS PWA does not have. Same liquid-glass material as the comment
          pill on the card (`ui-liquid`, surface.css), so the overlay controls read as one
          system. */}
      <button
        type="button"
        onClick={() => navigate(-1)}
        aria-label="Voltar"
        className={cn(
          'ui-liquid ui-liquid--dark absolute left-3 top-[calc(env(safe-area-inset-top)+0.75rem)] z-30 flex h-9 w-9 items-center justify-center rounded-full text-white',
          chromeTop,
        )}
      >
        <ArrowLeft size={18} strokeWidth={2.6} />
      </button>

      {canPublish && (
        <button
          type="button"
          onClick={() => setComposing(true)}
          data-guide="shorts-create"
          aria-label="Publicar um Short"
          className={cn(
            'ui-liquid ui-liquid--dark absolute right-3 top-[calc(env(safe-area-inset-top)+0.75rem)] z-30 flex h-9 w-9 items-center justify-center rounded-full text-white',
            chromeTop,
          )}
        >
          <Plus size={17} strokeWidth={2.8} />
        </button>
      )}

      {tab === 'for_you' ? (
        <ShortsFeed
          key={`for_you-${feedNonce}`}
          surface="for_you"
          loadPage={deepLinkId ? deepLinkLoadPage : loadForYou}
          initialShort={initialShort}
          recycleWhenEmpty={!deepLinkId}
          resetKey={`for_you-${feedNonce}-${deepLinkId ?? ''}`}
          emptyMessage="Ainda não há Shorts para mostrar. Volta em breve."
        />
      ) : (
        <ShortsFeed
          key={`following-${feedNonce}`}
          surface="following"
          loadPage={loadFollowing}
          resetKey={`following-${feedNonce}`}
          emptyMessage="Segue páginas para veres os Shorts delas aqui."
        />
      )}

      {composing && (
        <Suspense fallback={(
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70">
            <Loader2 size={28} className="animate-spin text-white" aria-hidden="true" />
          </div>
        )}>
          <ShortComposer
            config={config}
            onClose={() => setComposing(false)}
          />
        </Suspense>
      )}
      </div>
    </div>
  );
}

export default ShortsPage;
