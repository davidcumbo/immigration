import { MonitorPlay } from 'lucide-react';
import { externalVideoIdOf, type VideoWatchState } from '../../lib/externalVideo';
import { VIDEO_GRID, VideoCard, VideoCardSkeleton } from '../video/VideoCard';

/**
 * One approved post carrying an external video link, as the grid needs it.
 *
 * Shaped by the caller's select, not by a table type: only these columns are read, and the
 * author join is the same one every author byline on the platform uses — the person's
 * profile, a specialist's included (one profile per person, 2026-10-23).
 */
export interface ExternalVideoPost {
  id: string;
  title: string | null;
  youtube_url: string;
  created_at: string | null;
  author_id: string | null;
  author: { full_name: string | null; avatar_url: string | null } | null;
}

interface ExternalVideoGridProps {
  videos: ExternalVideoPost[];
  loading: boolean;
  isError?: boolean;
  errorMessage: string;
  emptyMessage: string;
  anonymousLabel: string;
  /** Title fallback for a post published with a link and no title. */
  videoLabel: string;
}

/** The page's own inset on a phone; the computer's column needs none. */
const GRID = `${VIDEO_GRID} px-1 sm:px-0`;

/**
 * The community's external videos, as a list of videos — not of players.
 *
 * Each card is the video's still (a few kilobytes, lazily loaded), the title and
 * who posted it. No embedded player is created here: one weighs close to a megabyte of script,
 * shows the video host's own logo and title bar, and paints a blank box until it has loaded — six of
 * them made this tab heavy and blank on opening. A tap opens the video's own page
 * (/post/:id), which starts it straight away (PostPage, router state) with its description
 * and related videos around it.
 */
export function ExternalVideoGrid({
  videos, loading, isError, errorMessage, emptyMessage, anonymousLabel, videoLabel,
}: ExternalVideoGridProps) {
  if (loading) {
    return (
      <div className={GRID}>
        {Array.from({ length: 4 }, (_, i) => <VideoCardSkeleton key={i} />)}
      </div>
    );
  }

  if (isError) {
    return (
      <div className="ui-card ui-card--flush ui-card--padded py-8 text-center text-sm text-muted-foreground">
        {errorMessage}
      </div>
    );
  }

  if (videos.length === 0) {
    return (
      <div className="ui-card ui-card--flush ui-card--padded py-10 text-center">
        <MonitorPlay className="mx-auto mb-3 text-muted-foreground" size={34} aria-hidden="true" />
        <p className="text-sm font-semibold text-foreground">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className={GRID}>
      {videos.map((video) => {
        const videoId = externalVideoIdOf(video.youtube_url);
        if (!videoId) return null;
        const watchState: VideoWatchState = { video: { videoUrl: video.youtube_url, title: video.title, autoplay: true } };
        return (
          <VideoCard
            key={video.id}
            videoId={videoId}
            title={video.title?.trim() || videoLabel}
            authorName={video.author?.full_name || anonymousLabel}
            authorPath={'/profile/' + video.author_id}
            authorId={video.author_id}
            avatarUrl={video.author?.avatar_url || ''}
            createdAt={video.created_at}
            tap={{ to: '/post/' + video.id, state: watchState }}
          />
        );
      })}
    </div>
  );
}

export default ExternalVideoGrid;
