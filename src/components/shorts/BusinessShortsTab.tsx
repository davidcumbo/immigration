import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clapperboard, Eye, Heart, LogIn, Loader2, PlusCircle, Trash2 } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { QUERY_TIMING } from '../../lib/queryPolicy';
import { DEFAULT_SHORTS_CONFIG, formatShortCount, formatShortDuration } from '../../lib/shortsConfig';
import type { ShortFeedItem, ShortStudioItem } from '../../lib/shortsClient';
import {
  deleteShort, fetchMyPageShorts, fetchPageShorts, fetchPlaybackTokens, fetchShortsConfig,
  isPlaybackTokenUsable, shortMediaUrl, shortsErrorMessage,
} from '../../lib/shortsClient';
import type { ShortPlaybackToken } from '../../lib/shortsClient';
import { ShortViewerModal } from './ShortViewerModal';
import { Skeleton } from '../ui/Skeleton';
import { cn } from '../../lib/utils';
import { onPublished } from '../../lib/publishQueue/store';

// The composer (and the camera inside it) is fetched only when someone taps to publish.
const ShortComposer = lazy(() => import('./ShortComposer'));

interface BusinessShortsTabProps {
  businessPageId: string;
  /** The page's own view of ownership; the server checks it again on every call. */
  isOwner: boolean;
}

const STATUS_LABEL: Record<string, string> = {
  moderation_pending: 'Em revisão',
  ready: 'Pronto',
  quarantined: 'A validar',
  processing: 'A processar',
  uploading: 'A enviar',
  rejected: 'Recusado',
  failed: 'Falhou',
};

/**
 * The Shorts tab on a business page.
 *
 * An owner sees every Short the page has, including the ones still in review or that
 * failed, plus the publish button. Everyone else sees only what is actually live — which
 * is enforced by using a different RPC, not by filtering a superset on the client.
 */
export function BusinessShortsTab({ businessPageId, isOwner }: BusinessShortsTabProps) {
  const { user } = useAuth();
  const { t } = useLanguage();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [composing, setComposing] = useState(false);
  const [tokens, setTokens] = useState<Record<string, ShortPlaybackToken>>({});
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [selectedShortId, setSelectedShortId] = useState<string | null>(null);

  /**
   * Both Shorts queries below used to carry a `nonce` counter in their key,
   * bumped after a publish or delete purely to force a refetch. Each bump
   * minted a brand-new cache entry and left the previous one to sit until
   * gcTime — an unbounded number of stale entries accumulating over a tab
   * session. `invalidateThisPagesShorts` replaces it: same trigger, but it
   * refetches the existing entries in place instead of orphaning them.
   */
  const invalidateThisPagesShorts = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['business-shorts-live', businessPageId] });
    queryClient.invalidateQueries({ queryKey: ['business-shorts', businessPageId] });
  }, [queryClient, businessPageId]);

  // Publishing runs in the background (lib/shortsPublish) and may finish after the editor —
  // or this tab — has closed. When a Short of THIS page goes live, its grid refreshes in place.
  useEffect(() => onPublished((job) => {
    if (job.kind === 'short' && job.pageId === businessPageId) invalidateThisPagesShorts();
  }), [businessPageId, invalidateThisPagesShorts]);

  // Every RPC this tab calls (shorts_get_config, shorts_page_feed, shorts_my_page_shorts)
  // requires a session — the 2026-08-27 lockdown revoked anon's EXECUTE on all of them.
  // `enabled: Boolean(user)` stops an anonymous visitor to a public specialist profile
  // (`/specialists/:id` is on the public-route allowlist; this tab is not) from firing
  // three requests that can only ever 401. The sign-in panel below is the honest version
  // of what used to render instead: a misleading "this page has no Shorts yet".
  const { data: config = DEFAULT_SHORTS_CONFIG } = useQuery({
    queryKey: ['shorts-config', 'business-tab', businessPageId],
    queryFn: fetchShortsConfig,
    staleTime: QUERY_TIMING.standardStaleTime,
    enabled: Boolean(user),
  });

  // The publish button appears only if the SERVER says this account may publish for this
  // specific page. Page ownership in the surrounding component is a UI hint; this is the
  // authoritative list, and it is empty for anyone who is not a publisher here.
  const canPublishHere = useMemo(
    () =>
      config.publishing_enabled &&
      config.publishable_pages.some((page) => page.id === businessPageId && !page.suspended),
    [config, businessPageId]
  );

  // Keep the full public rows beside the studio rows. They let the viewer open with no
  // details round trip, while the studio list still includes drafts and moderation state.
  const liveQuery = {
    queryKey: ['business-shorts-live', businessPageId],
    queryFn: (): Promise<ShortFeedItem[]> => fetchPageShorts(businessPageId, 30, null),
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
  };
  const { data: liveItems = [] } = useQuery({ ...liveQuery, enabled: Boolean(user) });

  const { data: items = [], isLoading } = useQuery({
    queryKey: ['business-shorts', businessPageId, canPublishHere ? 'owner' : 'public'],
    queryFn: async (): Promise<ShortStudioItem[]> => {
      if (canPublishHere) return fetchMyPageShorts(businessPageId);
      // A visitor's list IS the live list: reuse it (in flight or cached) rather than asking
      // the database for the same 30 Shorts a second time.
      const live = await queryClient.ensureQueryData(liveQuery);
      return live.map((item) => ({
        id: item.id,
        caption: item.caption,
        status: 'published',
        moderation_status: 'approved',
        moderation_reason: null,
        failure_reason: null,
        visibility: 'public',
        poster_path: item.poster_path,
        video_path: item.video_path,
        playback_type: item.playback_type,
        duration_seconds: item.duration_seconds,
        views_count: item.views_count,
        likes_count: item.likes_count,
        comments_count: item.comments_count,
        shares_count: item.shares_count,
        saves_count: item.saves_count,
        quality_score: 0,
        created_at: item.published_at ?? '',
        published_at: item.published_at,
      }));
    },
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
    enabled: Boolean(user),
  });

  // Posters live behind the same tokenized media route as the videos, so the bucket is
  // never addressable directly — not even for a thumbnail.
  useEffect(() => {
    // Re-mint anything whose token is missing or already past its lifetime, so a tab left
    // open longer than the token TTL keeps showing posters instead of decaying to black
    // placeholders. Tokens are held here only; nothing writes one down.
    const ids = items
      .filter((item) => (item.poster_path || item.video_path) && !isPlaybackTokenUsable(tokens[item.id]))
      .map((item) => item.id);
    if (ids.length === 0) return;
    let cancelled = false;
    fetchPlaybackTokens(ids)
      .then((minted) => {
        if (!cancelled) setTokens((current) => ({ ...current, ...minted }));
      })
      .catch(() => {
        // A poster that cannot be fetched falls back to the placeholder icon already
        // rendered below. Not worth a toast on a grid the viewer did not explicitly ask
        // to load, and the viewer opens the Short to get a real error.
      });
    return () => { cancelled = true; };
    // `tokens` is deliberately absent: including it would re-run this on every mint and
    // the guard above would then have to carry the loop-breaking, not the dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  // Swiping on inside the viewer continues through THIS page's Shorts, which is what makes
  // the modal feel like part of the profile rather than a detour into the global feed.
  const loadPageShorts = useCallback(
    ({ before }: { excludeIds: string[]; before: string | null }) =>
      fetchPageShorts(businessPageId, 30, before),
    [businessPageId]
  );

  const handleDelete = useCallback(async (shortId: string) => {
    setDeletingId(shortId);
    try {
      await deleteShort(shortId);
      addToast('Short removido.', 'success');
      // Was `refetch()`, which only re-ran the studio (`items`) query — a
      // delete never refreshed `liveItems`, so a viewer without publish rights
      // kept seeing the removed Short until something else invalidated it.
      invalidateThisPagesShorts();
    } catch (error) {
      addToast(shortsErrorMessage(error), 'error');
    } finally {
      setDeletingId(null);
    }
  }, [addToast, invalidateThisPagesShorts]);

  if (!config.enabled) return null;

  // Nothing Shorts-related is reachable without a session — see the `enabled: Boolean(user)`
  // guards above. Told honestly here rather than as a silent, misleading "no Shorts yet".
  if (!user) {
    return (
      <div className="flex w-full max-w-2xl flex-col items-center gap-3 rounded-sm border border-border bg-surface p-8 text-center">
        <Clapperboard size={28} className="text-accent" />
        <p className="text-sm font-semibold text-foreground">
          {t('signInToAccessFeatures')}
        </p>
        <Link
          to="/auth"
          className="mt-1 flex items-center gap-2 rounded-sm border border-border bg-surface-2 px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-border"
        >
          <LogIn size={16} className="text-accent" />
          {t('signInNow')}
        </Link>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col gap-0">
      {canPublishHere && (
        <div className="border-b border-border px-3 py-3 sm:px-0">
          <button
            type="button"
            onClick={() => setComposing(true)}
            className="flex w-full items-center justify-center gap-2 rounded-sm border border-border bg-surface px-4 py-2.5 text-sm font-bold text-foreground transition-colors hover:bg-surface-2"
          >
            <PlusCircle size={16} className="text-accent" />
            Criar Short
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-3 gap-[2px] bg-background sm:gap-1">
          {[0, 1, 2].map((index) => (
            <Skeleton key={index} className="aspect-square w-full" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-sm border border-border bg-surface p-8 text-center">
          <Clapperboard size={28} className="text-accent" />
          <p className="text-sm font-semibold text-foreground">
            {canPublishHere ? 'Ainda não publicaste nenhum Short.' : 'Esta página ainda não tem Shorts.'}
          </p>
          {canPublishHere && (
            <p className="text-xs font-bold text-muted-foreground">
              Vídeo vertical MP4, até {formatShortDuration(config.limits.max_duration_seconds)}.
            </p>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-[2px] bg-background sm:gap-1">
          {items.map((item) => {
            const posterUrl = shortMediaUrl(item.id, item.poster_path, tokens[item.id]);
            const isLive = item.status === 'published';
            return (
              <div key={item.id} className="group relative aspect-square overflow-hidden bg-surface-2">
                {/* Only a live Short is a link: a draft or a rejected one has nowhere
                    public to go, and offering the link would 404 for its own author. */}
                {isLive ? (
                  <button
                    type="button"
                    onClick={() => setSelectedShortId(item.id)}
                    className="block h-full w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                    aria-label={`Abrir Short${item.caption ? `: ${item.caption}` : ''}`}
                  >
                    {posterUrl ? (
                      <img src={posterUrl} alt={item.caption ?? ''} className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <Clapperboard size={20} className="text-white/40" />
                      </div>
                    )}
                  </button>
                ) : (
                  <div className="h-full w-full">
                    {posterUrl ? (
                      <img src={posterUrl} alt="" aria-hidden="true" className="h-full w-full object-cover opacity-60" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <Clapperboard size={20} className="text-white/40" />
                      </div>
                    )}
                  </div>
                )}

                {!isLive && (
                  <span
                    className={cn(
                      'absolute left-2 top-2 rounded-sm border px-1.5 py-0.5 text-[10px] font-bold',
                      item.status === 'rejected' || item.status === 'failed'
                        ? 'border-white/30 bg-black/70 text-white/85'
                        : 'border-accent/40 bg-black/70 text-accent'
                    )}
                  >
                    {STATUS_LABEL[item.status] ?? item.status}
                  </span>
                )}

                <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-3 bg-black/55 px-2 py-1.5">
                  <span className="flex items-center gap-1 text-[10px] font-bold text-white/90">
                    <Eye size={10} /> {formatShortCount(item.views_count)}
                  </span>
                  <span className="flex items-center gap-1 text-[10px] font-bold text-white/90">
                    <Heart size={10} /> {formatShortCount(item.likes_count)}
                  </span>
                  <span className="ml-auto text-[10px] font-bold text-white/70">
                    {formatShortDuration(item.duration_seconds)}
                  </span>
                </div>

                {canPublishHere && (
                  <button
                    type="button"
                    onClick={() => void handleDelete(item.id)}
                    disabled={deletingId === item.id}
                    aria-label="Remover Short"
                    className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100 disabled:opacity-60"
                  >
                    {deletingId === item.id
                      ? <Loader2 size={12} className="animate-spin" />
                      : <Trash2 size={12} />}
                  </button>
                )}

                {item.moderation_reason && (
                  <p className="absolute inset-x-0 bottom-6 line-clamp-2 bg-black/70 px-2 py-1 text-[10px] font-bold text-white/85">
                    {item.moderation_reason}
                  </p>
                )}
              </div>
            );
          })}
        </div>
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

      {selectedShortId && (
        <ShortViewerModal
          shortId={selectedShortId}
          surface="page"
          loadPage={loadPageShorts}
          resetKey={`${businessPageId}-${selectedShortId}`}
          initialShort={liveItems.find((item) => item.id === selectedShortId)}
          initialToken={tokens[selectedShortId]}
          onClose={() => setSelectedShortId(null)}
        />
      )}

      {/* An owner whose page cannot publish deserves to know why, rather than just not
          seeing a button. */}
      {isOwner && !canPublishHere && (
        <p className="rounded-sm border border-border bg-surface p-4 text-xs font-bold text-muted-foreground">
          {config.publishing_enabled
            ? 'A publicação de Shorts está suspensa para esta página. Contacta a administração.'
            : 'A publicação de Shorts está temporariamente desativada na plataforma.'}
        </p>
      )}
    </div>
  );
}

export default BusinessShortsTab;
