import { Link } from 'react-router-dom';
import { MonitorPlay, Play } from 'lucide-react';
import { Avatar } from '../Avatar';
import { useLanguage } from '../../lib/LanguageContext';
import { cn, formatRelativeTime } from '../../lib/utils';
import { youtubeIdOf, youtubeThumbnail, youtubeThumbnailSrcSet, type VideoWatchState } from '../../lib/youtube';
import { Skeleton } from '../ui/Skeleton';

/**
 * One approved post carrying a YouTube link, as the grid needs it.
 *
 * Shaped by the caller's select, not by a table type: only these columns are read, and the
 * author/business join is the same one every author byline on the platform uses.
 */
export interface YouTubeVideoPost {
  id: string;
  title: string | null;
  youtube_url: string;
  created_at: string | null;
  author_id: string | null;
  business_id: string | null;
  author: { full_name: string | null; avatar_url: string | null } | null;
  business: { id: string; business_name: string | null; logo_url: string | null; public_id: string | null } | null;
}

interface YouTubeVideoGridProps {
  videos: YouTubeVideoPost[];
  loading: boolean;
  isError?: boolean;
  errorMessage: string;
  emptyMessage: string;
  anonymousLabel: string;
  /** Title fallback for a post published with a link and no title. */
  videoLabel: string;
}

/**
 * Two columns at every width — on a phone as on the computer (the owner, 2026-10-09: "2 colunas
 * no telemóvel", exactly as the desktop screen shows them). Below 360px a column is ~145px, so
 * the avatar, the gap beside it and the play badge step down one size to leave the title room.
 */
const GRID = 'grid grid-cols-2 gap-x-4 gap-y-6 px-1 sm:px-0';
const INFO_ROW = 'mt-2.5 flex min-w-0 gap-2 px-0.5 min-[360px]:gap-3';
const AVATAR = 'h-7 w-7 shrink-0 rounded-full min-[360px]:h-9 min-[360px]:w-9';

/** The cards' shape while the first page is on its way — nothing moves when it lands. */
function VideoCardSkeleton() {
  return (
    <div aria-hidden="true">
      <Skeleton className="aspect-video w-full rounded-2xl" />
      <div className={INFO_ROW}>
        <Skeleton className={AVATAR} />
        <div className="flex-1 space-y-2 pt-0.5">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-3 w-2/3" />
        </div>
      </div>
    </div>
  );
}

/**
 * The community's YouTube videos, as a list of videos — not of players.
 *
 * Each card is YouTube's still of the video (a few kilobytes, lazily loaded), the title and
 * who posted it. No YouTube player is created here: one weighs close to a megabyte of script,
 * shows YouTube's own logo and title bar, and paints a blank box until it has loaded — six of
 * them made this tab heavy and blank on opening. A tap opens the video's own page
 * (/post/:id), which starts it straight away (PostPage, router state) with its description
 * and related videos around it.
 */
export function YouTubeVideoGrid({
  videos, loading, isError, errorMessage, emptyMessage, anonymousLabel, videoLabel,
}: YouTubeVideoGridProps) {
  const { language } = useLanguage();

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
        const videoId = youtubeIdOf(video.youtube_url);
        if (!videoId) return null;
        const business = video.business;
        const authorName = business?.business_name || video.author?.full_name || anonymousLabel;
        const avatar = business?.logo_url || video.author?.avatar_url || '';
        const authorPath = business
          ? '/specialists/' + (business.public_id || business.id)
          : '/profile/' + video.author_id;
        const title = video.title?.trim() || videoLabel;
        const watchState: VideoWatchState = { video: { youtubeUrl: video.youtube_url, title: video.title, autoplay: true } };

        return (
          <article key={video.id} className="min-w-0">
            <Link
              to={'/post/' + video.id}
              state={watchState}
              aria-label={title}
              className="group relative block aspect-video overflow-hidden rounded-2xl bg-surface-2"
            >
              <img
                src={youtubeThumbnail(videoId, 'hq')}
                srcSet={youtubeThumbnailSrcSet(videoId)}
                sizes="(min-width: 640px) 240px, 50vw"
                alt=""
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
              />
              <span className="absolute bottom-2 right-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-sm transition-colors group-hover:bg-[#1d9bf0] group-hover:text-black min-[360px]:h-9 min-[360px]:w-9" aria-hidden="true">
                <Play size={15} fill="currentColor" strokeWidth={0} className="ml-0.5" />
              </span>
            </Link>
            <div className={INFO_ROW}>
              <Link to={authorPath} className={cn(AVATAR, 'overflow-hidden border border-border')} aria-label={authorName}>
                <Avatar src={avatar} className="h-full w-full object-cover" />
              </Link>
              <div className="min-w-0 flex-1">
                <Link
                  to={'/post/' + video.id}
                  state={watchState}
                  className="line-clamp-2 text-[14px] font-bold leading-snug text-foreground hover:text-accent min-[360px]:text-[15px]"
                >
                  {title}
                </Link>
                {/* A div, not a <p>: the page's `text-wrap: pretty` on paragraphs (index.css)
                    outranks `truncate`, and a narrow column then broke this line in two. */}
                <div className="mb-3 mt-1 truncate text-xs font-semibold text-muted-foreground">
                  <Link to={authorPath} className="text-muted-foreground hover:text-foreground">{authorName}</Link>
                  {video.created_at && <> · {formatRelativeTime(video.created_at, language)}</>}
                </div>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

export default YouTubeVideoGrid;
