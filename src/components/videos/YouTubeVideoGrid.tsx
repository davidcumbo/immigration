import React from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Youtube } from 'lucide-react';
import { Avatar } from '../Avatar';
import { getYouTubeEmbedUrl } from '../../lib/utils';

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
 * The community's YouTube videos as a grid of embeds.
 *
 * Presentational on purpose — the query and the paging live at the call site, the same way
 * ShortsGrid leaves them to whoever mounts it. This is the Home feed's "Vídeos" tab; it
 * was a standalone page (/videos) until the two video surfaces traded places.
 *
 * Playback is YouTube's own iframe player, untouched: same embed URL, same `loading="lazy"`
 * (so a screenful below the fold costs nothing until it is scrolled to), same
 * `referrerPolicy` and same allow-list of iframe permissions it has always carried. Two
 * columns at most, because it renders inside the feed's 640px centre column.
 */
export function YouTubeVideoGrid({
  videos, loading, isError, errorMessage, emptyMessage, anonymousLabel, videoLabel,
}: YouTubeVideoGridProps) {
  if (loading) {
    return (
      <div className="flex min-h-64 items-center justify-center">
        <Loader2 className="animate-spin text-accent" size={28} />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="rounded-sm border border-border bg-surface p-8 text-center text-sm text-muted-foreground">
        {errorMessage}
      </div>
    );
  }

  if (videos.length === 0) {
    return (
      <div className="rounded-sm border border-border bg-surface p-10 text-center">
        <Youtube className="mx-auto mb-3 text-muted-foreground" size={34} />
        <p className="text-sm font-semibold text-foreground">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-4">
      {videos.map((video) => {
        const embedUrl = getYouTubeEmbedUrl(video.youtube_url);
        if (!embedUrl) return null;
        const business = video.business;
        const authorName = business?.business_name || video.author?.full_name || anonymousLabel;
        const avatar = business?.logo_url || video.author?.avatar_url || '';
        const authorPath = business
          ? '/specialists/' + (business.public_id || business.id)
          : '/profile/' + video.author_id;

        return (
          <article
            key={video.id}
            className="flex min-w-0 flex-col overflow-hidden rounded-sm border border-border bg-surface"
          >
            <div className="relative aspect-video w-full bg-black">
              <iframe
                src={embedUrl + '?rel=0'}
                title={video.title || authorName}
                className="absolute inset-0 h-full w-full border-0"
                loading="lazy"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
              />
            </div>
            <div className="min-h-[68px] border-t border-border p-3">
              <Link
                to={'/post/' + video.id}
                className="line-clamp-2 text-[13px] font-bold leading-[1.2] text-foreground hover:text-accent sm:text-sm"
              >
                {video.title || videoLabel}
              </Link>
              <div className="mt-2 flex min-w-0 items-center gap-2">
                <Link to={authorPath} className="h-6 w-6 shrink-0 overflow-hidden rounded-full border border-border">
                  <Avatar src={avatar} className="h-full w-full object-cover" />
                </Link>
                <Link to={authorPath} className="min-w-0 truncate text-[11px] leading-none text-muted-foreground hover:text-accent">
                  {authorName}
                </Link>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

export default YouTubeVideoGrid;
