/**
 * The related-video rail shown under an embedded video.
 *
 * This is the loop the brief cares most about (§4): watch -> related -> pick another ->
 * recommendations recalculate. Ranking happens server-side in `paths_related_videos`,
 * which blends baseline content relatedness with a bounded Path/intent boost — so this
 * component stays a pure presenter and works identically with or without intent data.
 *
 * Renders nothing when there is nothing to show. No error state, no "no results" panel:
 * an absent rail simply leaves the page as it was before Paths existed (§27).
 */

import { Link } from 'react-router-dom';
import { useEffect, useRef } from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import { externalVideoIdOf, externalVideoStill, type VideoWatchState } from '../../lib/externalVideo';
import { recordPathSignal } from '../../lib/paths/signals';
import type { RelatedVideo } from '../../lib/paths/types';
import { Skeleton } from '../ui/Skeleton';
import { mediaSrc } from '../../lib/platform';

interface RelatedVideosProps {
  videos: RelatedVideo[];
  isLoading: boolean;
  /** True when the viewer's own intent contributed to the ranking. Labelling only. */
  personalized: boolean;
}

/**
 * The video's still, straight from the video host's own image server — nothing is
 * downloaded, rehosted or proxied (§19).
 */
function thumbnailFor(videoUrl: string | null): string | null {
  const id = externalVideoIdOf(videoUrl);
  return id ? externalVideoStill(id, 'mq') : null;
}

function RelatedVideoRow({ video }: { video: RelatedVideo }) {
  const { t } = useLanguage();
  const thumbnail = thumbnailFor(video.youtube_url);
  // The viewer picked this one: its page shows the player at once and starts it (PostPage).
  const watchState: VideoWatchState | undefined = video.youtube_url
    ? { video: { videoUrl: video.youtube_url, title: video.title, autoplay: true } }
    : undefined;

  return (
    <Link
      to={`/post/${video.id}`}
      state={watchState}
      onClick={() =>
        recordPathSignal({ type: 'related_click', postId: video.id }, 'related_rail')
      }
      className="flex items-start gap-3 p-3 hover:bg-surface-2 transition-colors group"
    >
      <div className="w-28 sm:w-32 shrink-0 aspect-video bg-surface-2 rounded-sm overflow-hidden border border-border">
        {thumbnail && (
          <img
            src={mediaSrc(thumbnail)}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        )}
      </div>
      <div className="min-w-0 flex-1 pt-0.5">
        {/*
          Some video posts on this platform carry no title at all — the author pasted a
          link and nothing else. A neutral fallback is better than an empty row, and far
          better than hiding real content.
        */}
        <p className="text-sm font-semibold text-foreground line-clamp-2 group-hover:text-accent transition-colors">
          {video.title?.trim() || t('pathsUntitledVideo') || 'Vídeo'}
        </p>
        {video.topics && video.topics.length > 0 && (
          <p className="text-xs font-bold text-muted-foreground mt-1 truncate">
            {video.topics.slice(0, 2).map((topic) => t(`pathsTopic_${topic}`) || topic).join(' · ')}
          </p>
        )}
      </div>
    </Link>
  );
}

export function RelatedVideos({ videos, isLoading, personalized }: RelatedVideosProps) {
  const { t } = useLanguage();
  const impressionRef = useRef(false);

  /**
   * One impression per rail, recorded once the rail actually has content.
   *
   * Without this the rail's click-through rate has no denominator: we would know how many
   * related videos were clicked but not how often any were offered, which makes the
   * number unreadable. Fired once per mount rather than per video, so the unit is "a
   * viewer was shown the rail" — the same unit the click is measured against.
   */
  useEffect(() => {
    if (impressionRef.current || isLoading || videos.length === 0) return;
    impressionRef.current = true;
    recordPathSignal({ type: 'related_impression' }, 'related_rail');
  }, [isLoading, videos.length]);

  // Nothing to add to the page — leave it exactly as it was.
  if (!isLoading && videos.length === 0) return null;

  return (
    <section className="mt-8" aria-label={t('pathsRelatedVideos') || 'Vídeos relacionados'}>
      <h2 className="text-sm font-semibold text-foreground mb-3">
        {personalized
          ? t('pathsRelatedForYou') || 'Relacionados para ti'
          : t('pathsRelatedVideos') || 'Vídeos relacionados'}
      </h2>

      <div className="bg-surface border border-border rounded-sm divide-y divide-border overflow-hidden">
        {isLoading
          ? // Shaped placeholders matching the real rows, so nothing shifts when data
            // lands. The shell is static and renders immediately (§25, §26).
            Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="flex items-start gap-3 p-3">
                <Skeleton className="w-28 sm:w-32 shrink-0 aspect-video" />
                <div className="flex-1 space-y-2 pt-0.5">
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </div>
            ))
          : videos.map((video) => <RelatedVideoRow key={video.id} video={video} />)}
      </div>
    </section>
  );
}
