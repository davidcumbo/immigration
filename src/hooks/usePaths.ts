/**
 * Paths — React Query hooks.
 *
 * Every hook here is a PROGRESSIVE ENHANCEMENT of a page that already works. They are
 * gated on the feature flag, they never block a render, and they resolve to an empty
 * result rather than an error when Paths is off, unavailable or simply has nothing to say
 * (§26, §27). Nothing in this file should ever be the reason a video fails to play.
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useAuth } from '../lib/AuthContext';
import { freshAccessToken } from '../lib/freshAccessToken';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import {
  fetchContextualPath,
  fetchContextualPathForShort,
  fetchMyPaths,
  fetchPathDetail,
  fetchPathsConfig,
  fetchRelatedVideos,
  isPathsConfigFallback,
  setPathState,
} from '../lib/paths/pathsClient';
import { setPathSignalsDisabled } from '../lib/paths/signals';
import { fetchShortHub, type ShortHub } from '../lib/paths/shortHub';
import {
  DEFAULT_PATHS_CONFIG,
  type ContextualPath,
  type PathDetail,
  type PathStatus,
  type PathSummary,
  type PathsConfig,
  type RelatedVideosResult,
} from '../lib/paths/types';

/**
 * Resolved feature flags for this viewer.
 *
 * Also the place signal collection is switched off: if Paths is not enabled for this
 * account there is no reason to buffer behavioural events the server would discard.
 */
export function usePathsConfig(): PathsConfig {
  return usePathsConfigState().config;
}

/**
 * The same flags, plus whether the server has really answered (`known`). Until then — and
 * after a read that failed, which fetchPathsConfig answers with the all-off default —
 * `config` is all-off, and a layout that must not move later (the Shorts rail) has to tell
 * that apart from a real "off".
 */
export function usePathsConfigState(): { config: PathsConfig; known: boolean } {
  const { session } = useAuth();
  const viewerId = session?.user.id;

  const { data } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.paths.config(viewerId),
    enabled: Boolean(session),
    queryFn: fetchPathsConfig,
    // Keep the fetcher's own object: structural sharing would copy a fallback after an earlier
    // real answer into a fresh object, and isPathsConfigFallback could no longer see it.
    structuralSharing: false,
  });

  const config = data ?? DEFAULT_PATHS_CONFIG;

  useEffect(() => {
    setPathSignalsDisabled(!config.paths_enabled);
  }, [config.paths_enabled]);

  return { config, known: data !== undefined && !isPathsConfigFallback(data) };
}

/** The viewer's eligible Paths. Empty whenever suggestions are not enabled for them. */
export function useMyPaths(): { paths: PathSummary[]; isLoading: boolean } {
  const { session } = useAuth();
  const config = usePathsConfig();

  const { data, isLoading } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.paths.myState(session?.user.id),
    enabled: Boolean(session) && config.path_suggestions_enabled,
    queryFn: fetchMyPaths,
  });

  return { paths: data ?? [], isLoading };
}

/**
 * Related videos for one video post.
 *
 * Deliberately NOT gated on intent existing: the rail is useful with pure content
 * relatedness and no personalization at all, which is exactly what makes it a safe
 * fallback when the intent layer has nothing to contribute.
 */
export function useRelatedVideos(
  postId: string | null | undefined,
  limit = 6
): { result: RelatedVideosResult; isLoading: boolean } {
  const { session } = useAuth();
  const config = usePathsConfig();

  const { data, isLoading } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.paths.related(session?.user.id, postId ?? ''),
    enabled: Boolean(session) && Boolean(postId) && config.related_videos_enabled,
    queryFn: () => fetchRelatedVideos(postId as string, limit),
  });

  return {
    result: data ?? { videos: [], personalized: false },
    isLoading,
  };
}

/**
 * The thematic Path for the video being watched.
 *
 * Independent of the viewer's history by design: a brand new account gets exactly the
 * same answer as a long-standing one, because the question is "what is this video about",
 * not "what does this person want".
 */
export function useContextualPath(
  postId: string | null | undefined
): { contextual: ContextualPath; isLoading: boolean } {
  const { session } = useAuth();
  const config = usePathsConfig();

  const { data, isLoading } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.paths.contextual(session?.user.id, postId ?? ''),
    enabled: Boolean(session) && Boolean(postId) && config.contextual_paths_enabled,
    queryFn: () => fetchContextualPath(postId as string),
  });

  return { contextual: data ?? { found: false }, isLoading };
}

/**
 * The thematic Path for the SHORT being watched.
 *
 * Same contract as `useContextualPath` — same-for-everyone, `found:false` when there's
 * no destination match — just wired to a different tag source (`kind='short'`) and a
 * separate query key so a post and a short with colliding uuids don't share a cache row.
 */
export function useContextualPathForShort(
  shortId: string | null | undefined,
  options: { enabled?: boolean } = {},
): { contextual: ContextualPath; isLoading: boolean } {
  const { session } = useAuth();
  const config = usePathsConfig();

  const enabled =
    Boolean(session) &&
    Boolean(shortId) &&
    config.contextual_paths_enabled &&
    (options.enabled ?? true);

  const { data, isLoading } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.paths.contextualShort(session?.user.id, shortId ?? ''),
    enabled,
    queryFn: () => fetchContextualPathForShort(shortId as string),
  });

  return { contextual: data ?? { found: false }, isLoading };
}

/**
 * The Paths hub of one Short (src/lib/paths/shortHub.ts).
 *
 * `enabled` is the load gate and the caller owns it: ShortCard turns it on only when the
 * panel is being opened, never because a card scrolled into view. Once loaded, a Short's hub
 * stays fresh for 30 minutes and in memory for an hour — swiping back to a Short already
 * opened, or reopening its panel, costs no request at all.
 */
const SHORT_HUB_STALE_MS = 30 * 60 * 1000;
const SHORT_HUB_GC_MS = 60 * 60 * 1000;

export function useShortHub(
  shortId: string | null | undefined,
  options: { enabled: boolean },
): { hub: ShortHub | undefined; isLoading: boolean; isError: boolean; retry: () => void } {
  const { session } = useAuth();
  const config = usePathsConfig();
  const viewerId = session?.user.id;

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: queryKeys.paths.shortHub(viewerId, shortId ?? ''),
    enabled: Boolean(viewerId) && Boolean(shortId) && config.paths_enabled && options.enabled,
    staleTime: SHORT_HUB_STALE_MS,
    gcTime: SHORT_HUB_GC_MS,
    refetchOnMount: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    retry: 1,
    queryFn: async () => {
      // The token supabase-js holds now (lib/freshAccessToken.ts), not React state's expired copy.
      const token = viewerId ? await freshAccessToken(viewerId) : null;
      const hub = token ? await fetchShortHub(shortId as string, token) : null;
      // Thrown, not returned: a failure must not be cached for 30 minutes as "nothing here".
      if (!hub) throw new Error('short_hub_unavailable');
      return hub;
    },
  });

  return { hub: data, isLoading: options.enabled && isLoading, isError, retry: () => void refetch() };
}

/** One Path's stages, with content resolved fresh for this viewer. */
export function usePathDetail(
  slug: string | undefined,
  perStage = 3
): { detail: PathDetail | undefined; isLoading: boolean } {
  const { session } = useAuth();
  const config = usePathsConfig();

  const { data, isLoading } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.paths.detail(session?.user.id, slug ?? ''),
    enabled: Boolean(session) && Boolean(slug) && config.paths_enabled,
    queryFn: () => fetchPathDetail(slug as string, perStage),
  });

  return { detail: data, isLoading };
}

/**
 * Open, dismiss or complete a Path.
 *
 * Invalidates the viewer's Path state on success so a dismissal disappears immediately
 * rather than lingering until the next natural refetch — being shown something you just
 * rejected is the worst failure mode this feature has (§11).
 */
export function useSetPathState() {
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const viewerId = session?.user.id;

  return useMutation({
    mutationFn: ({ pathId, status }: { pathId: string; status: PathStatus }) =>
      setPathState(pathId, status),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.paths.myState(viewerId) });
    },
  });
}
