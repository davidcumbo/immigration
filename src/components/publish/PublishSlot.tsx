import { Suspense, lazy, useEffect, useState, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getPublishJobs, onPublished, subscribePublishJobs } from '../../lib/publishQueue/store';
import { hasOutboxFlag } from '../../lib/publishQueue/outbox';
import { storyByIdQuery } from '../../lib/storyById';
import {
  prependStoryToRanking,
  prependStoryToStrip,
  publishedStoryRow,
  replaceStoryInStrip,
  type StoryRankingCache,
} from '../../lib/publishStoryStrip';
import { HOME_STRIP_LIMIT } from '../../lib/homeStrips';
import { queryKeys } from '../../lib/queryKeys';
import type { LightboxStory } from '../StoryLightbox';

// The editors fetch this chunk while they are open (ShortComposer, StoryComposer), so a Short
// or a story published with no network still has its tray. Should it ever fail to load,
// nothing is shown — the job still runs, and the app around it must never fall over for the
// sake of a progress card.
const PublishTray = lazy(() => import('./PublishTray').catch(() => ({ default: () => null })));

/**
 * Where a Short or a story being published shows up, on every screen of the app.
 *
 * Mounted by the app shell for signed-in users, and costs nothing until there is something
 * to show: the tray (and the publishing machinery behind it) is fetched only when a job
 * exists in this tab, or when a previous visit left one in the device's outbox.
 */
export function PublishSlot({ userId }: { userId: string }) {
  const jobs = useSyncExternalStore(subscribePublishJobs, getPublishJobs, getPublishJobs);
  const queryClient = useQueryClient();
  // A story that just went live must appear on the Home carousel at once. Invalidating the
  // strip alone does nothing while the aggregator has seeded it (`mayFetch: false`). Writing
  // the row into the held cache does — no extra feed query, no strip RPC.
  useEffect(() => onPublished((job) => {
    if (job.kind !== 'story' || !job.result) return;
    const result = job.result;
    const mediaUrl = result.mediaUrl || job.thumbnailUrl;
    const profile = queryClient.getQueryData<{ full_name?: string | null; avatar_url?: string | null }>(
      queryKeys.profiles.detail(userId),
    );
    const rankingKey = queryKeys.recommendations.surface(userId, 'stories', HOME_STRIP_LIMIT);
    queryClient.setQueryData(rankingKey, (held: StoryRankingCache | undefined) =>
      prependStoryToRanking(held, result.id, HOME_STRIP_LIMIT), { updatedAt: Date.now() });

    if (mediaUrl) {
      const row = publishedStoryRow({
        id: result.id,
        userId: job.userId,
        mediaUrl,
        description: result.description,
        mediaType: result.mediaType,
        fullName: profile?.full_name ?? job.label,
        avatarUrl: profile?.avatar_url ?? null,
      });
      queryClient.setQueryData(['turismo-stories-strip'], (held: LightboxStory[] | undefined) =>
        prependStoryToStrip(held, row, HOME_STRIP_LIMIT));
    }

    // Soft sync for the /turismo grid only. The strip must not wait on this.
    void queryClient.invalidateQueries({ queryKey: ['turismo-posts'] });
    // Avatar rings everywhere — prepend this publisher into the active-authors set.
    queryClient.setQueryData(
      queryKeys.feed.activeStoryAuthors(userId),
      (held: { id: string; storyIds: string[] }[] | undefined) => {
        const rows = held ? [...held] : [];
        const idx = rows.findIndex((row) => row.id === job.userId);
        if (idx >= 0) {
          const storyIds = rows[idx].storyIds.includes(result.id)
            ? rows[idx].storyIds
            : [result.id, ...rows[idx].storyIds];
          rows[idx] = { id: job.userId, storyIds };
        } else {
          rows.unshift({ id: job.userId, storyIds: [result.id] });
        }
        return rows;
      },
    );
    void queryClient.invalidateQueries({ queryKey: queryKeys.feed.activeStoryAuthors(userId) });

    // Durable row (R2 URL, name). Replaces a blob thumbnail before the tray dismisses it.
    void queryClient.fetchQuery(storyByIdQuery(result.id, { justPublished: true })).then((story) => {
      if (!story) return;
      queryClient.setQueryData(['turismo-stories-strip'], (held: LightboxStory[] | undefined) =>
        replaceStoryInStrip(held, story) ?? prependStoryToStrip(held, story, HOME_STRIP_LIMIT));
    }).catch(() => undefined);
    void import('../StoryLightbox').catch(() => undefined);
  }), [queryClient, userId]);
  // Read once per mount: the flag only says "look in the outbox", the tray does the looking.
  const [pending] = useState(hasOutboxFlag);
  if (jobs.length === 0 && !pending) return null;
  return (
    <Suspense fallback={null}>
      <PublishTray userId={userId} restore={pending} />
    </Suspense>
  );
}
