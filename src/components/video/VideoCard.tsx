import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Play } from 'lucide-react';
import { Avatar } from '../Avatar';
import { useLanguage } from '../../lib/LanguageContext';
import { cn, formatRelativeTime } from '../../lib/utils';
import { externalVideoStill, externalVideoStillSrcSet, type VideoWatchState } from '../../lib/externalVideo';
import { Skeleton } from '../ui/Skeleton';
import { mediaSrc } from '../../lib/platform';

/**
 * A list of videos: two columns at every width — on a phone as on the computer (the owner,
 * 2026-10-09: "2 colunas no telemóvel", exactly as the desktop screen shows them; and the same
 * in the groups). Below 360px a column is ~145px, so the avatar, the gap beside it and the play
 * badge step down one size to leave the title room.
 */
export const VIDEO_GRID = 'grid grid-cols-2 gap-x-4 gap-y-6';
const INFO_ROW = 'mt-2.5 flex min-w-0 gap-2 px-0.5 min-[360px]:gap-3';
const AVATAR = 'h-7 w-7 shrink-0 rounded-full min-[360px]:h-9 min-[360px]:w-9';

interface VideoCardProps {
  /** A validated id (lib/externalVideo): the still is rebuilt from it, never taken from a link. */
  videoId: string;
  /** What the card reads — the caller's fallback already applied to an untitled post. */
  title: string;
  authorName: string;
  authorPath: string;
  /** Member id for the live-story ring on the author's face. */
  authorId?: string | null;
  avatarUrl: string;
  createdAt: string | null;
  /**
   * What a tap does: open the video's own page — started at once, PostPage reads `state` — or
   * `onOpen`, which plays it where the reader is (a group keeps them in the group).
   */
  tap: { to: string; state?: VideoWatchState } | { onOpen: () => void };
}

/**
 * One video in a list: the video's still (a few kilobytes, lazily loaded) with the platform's
 * play badge, the author's picture, the title and "author · when". No player is created here
 * — see components/video/ExternalVideoPlayer for the page or the panel a tap opens.
 */
export function VideoCard({
  videoId, title, authorName, authorPath, authorId, avatarUrl, createdAt, tap,
}: VideoCardProps) {
  const { language } = useLanguage();

  // The still and the title both open the video, the same way.
  const opener = (className: string, children: ReactNode, label?: string) => ('onOpen' in tap
    ? <button type="button" onClick={tap.onOpen} aria-label={label} className={cn(className, 'w-full text-left')}>{children}</button>
    : <Link to={tap.to} state={tap.state} aria-label={label} className={className}>{children}</Link>);

  return (
    <article className="min-w-0">
      {opener('group relative block aspect-video overflow-hidden rounded-2xl bg-surface-2', (
        <>
          <img
            src={mediaSrc(externalVideoStill(videoId, 'hq'))}
            srcSet={externalVideoStillSrcSet(videoId)}
            sizes="(min-width: 640px) 240px, 50vw"
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
          <span className="absolute bottom-2 right-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-sm transition-colors group-hover:bg-accent group-hover:text-black min-[360px]:h-9 min-[360px]:w-9" aria-hidden="true">
            <Play size={15} fill="currentColor" strokeWidth={0} className="ml-0.5" />
          </span>
        </>
      ), title)}
      <div className={INFO_ROW}>
        <Link to={authorPath} className={cn(AVATAR, 'overflow-hidden border border-border')} aria-label={authorName}>
          <Avatar src={avatarUrl} userId={authorId} className="h-full w-full object-cover" />
        </Link>
        <div className="min-w-0 flex-1">
          {opener('block text-foreground hover:text-accent', (
            <span className="line-clamp-2 fs-14 font-bold leading-snug min-[360px]:fs-15">{title}</span>
          ))}
          {/* A div, not a <p>: the page's `text-wrap: pretty` on paragraphs (index.css)
              outranks `truncate`, and a narrow column then broke this line in two. */}
          <div className="mb-3 mt-1 truncate text-xs font-semibold text-muted-foreground">
            <Link to={authorPath} className="text-muted-foreground hover:text-foreground">{authorName}</Link>
            {createdAt && <> · {formatRelativeTime(createdAt, language)}</>}
          </div>
        </div>
      </div>
    </article>
  );
}

/** The cards' shape while a list is on its way — nothing moves when it lands. */
export function VideoCardSkeleton() {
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

export default VideoCard;
