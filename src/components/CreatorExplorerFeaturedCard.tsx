import type { ReactNode } from 'react';
import { BookOpen, Eye, Play, ThumbsUp } from 'lucide-react';
import { useCanvasEntry } from '../hooks/useCanvasCatalog';
import type { CreatorExplorerContent } from '../lib/creatorExplorer';
import { resolveCanvasUrls } from '../lib/canvas/catalog';
import { externalVideoIdOf, externalVideoStill } from '../lib/externalVideo';
import { formatCount } from '../lib/formatCount';
import { mediaSrc } from '../lib/platform';
import { isPickedCover } from '../lib/postCovers';
import { sanitizeHtml } from '../lib/sanitize';
import { shortMediaUrl, type ShortPlaybackToken } from '../lib/shortsClient';
import { Avatar } from './Avatar';
import { PostCoverView } from './PostCoverView';

/**
 * Featured Content tile on /creator-explorer.
 * Keeps the existing card size (w-40 · aspect 3/4). Posts use the real feed cover
 * face; Shorts use the token cover; articles use the cover image. Creator avatars
 * are always circular.
 */
export function CreatorExplorerFeaturedCard({
  item,
  shortToken,
  language,
}: {
  item: CreatorExplorerContent;
  shortToken: ShortPlaybackToken | undefined;
  language: string;
}) {
  const isShort = item.kind === 'short';
  const isArticle = item.kind === 'article';
  const isPost = item.kind === 'post';
  const isVideo = item.kind === 'video';
  const { data: canvasEntry } = useCanvasEntry(isPost ? item.backgroundId : null);
  const canvasUrls = canvasEntry ? resolveCanvasUrls(canvasEntry, 'preview') : null;

  const shortCover = isShort
    ? (shortMediaUrl(item.id, item.posterPath, shortToken)
      || shortMediaUrl(item.id, item.thumbnailPath, shortToken))
    : null;

  const videoId = (isPost || isVideo) ? externalVideoIdOf(item.videoUrl) : null;
  const imageUrl = item.imageUrl ? mediaSrc(item.imageUrl) : null;
  const coverImage = canvasUrls?.webp
    || (imageUrl && isPickedCover(item.imageUrl) ? imageUrl : null);
  const hasPlainImage = Boolean(item.imageUrl) && !coverImage;
  const title = item.title && item.title !== '—' ? item.title : undefined;
  const plainContent = (item.content || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const contentHtml = plainContent
    ? sanitizeHtml(`<p>${plainContent
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')}</p>`)
    : undefined;
  const textAlign = item.textAlign === 'left' || item.textAlign === 'right' ? item.textAlign : 'center';
  const verticalAlign = item.verticalAlign === 'top' || item.verticalAlign === 'bottom'
    ? item.verticalAlign
    : 'center';

  let body: ReactNode;
  if (isShort) {
    body = shortCover ? (
      <img
        src={mediaSrc(shortCover)}
        alt=""
        className="h-full w-full object-cover"
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
      />
    ) : (
      <div className="flex h-full items-center justify-center px-3 text-center text-xs text-muted-foreground">
        {item.title}
      </div>
    );
  } else if (isVideo && videoId) {
    body = (
      <img
        src={mediaSrc(externalVideoStill(videoId, 'mq'))}
        alt=""
        className="h-full w-full object-cover"
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
      />
    );
  } else if (isPost && coverImage) {
    body = (
      <PostCoverView
        image={coverImage}
        imageAvif={canvasUrls?.avif}
        title={title}
        contentHtml={contentHtml}
        textAlign={textAlign}
        verticalAlign={verticalAlign}
        fillHeight
        clamped
      />
    );
  } else if (hasPlainImage && item.imageUrl) {
    body = (
      <img
        src={mediaSrc(item.imageUrl)}
        alt=""
        className="h-full w-full object-cover"
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
      />
    );
  } else if (videoId) {
    body = (
      <img
        src={mediaSrc(externalVideoStill(videoId, 'mq'))}
        alt=""
        className="h-full w-full object-cover"
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
      />
    );
  } else {
    body = (
      <div className="flex h-full items-center justify-center px-3 text-center text-xs text-muted-foreground">
        {item.title}
      </div>
    );
  }

  const count = isArticle
    ? (item.recommendYesCount || item.viewsCount)
    : (isPost || isVideo) && item.engagementScore > 0
      ? item.engagementScore
      : item.viewsCount;
  const CountIcon = isArticle ? ThumbsUp : Eye;
  const KindIcon = isShort || isVideo ? Play : isArticle ? BookOpen : Eye;

  return (
    <div className="relative aspect-[3/4] w-full bg-input">
      {body}
      <div className="absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-1 p-2">
        <span className="inline-flex max-w-[75%] items-center gap-1 rounded-full bg-black/55 px-1.5 py-0.5 text-[length:calc(10px*var(--a11y-text,1))] font-semibold !text-white">
          <Avatar
            src={item.authorAvatar ?? ''}
            className="h-5 w-5 shrink-0 overflow-hidden rounded-full"
            iconClassName="h-2.5 w-2.5"
          />
          <span className="truncate">{item.authorName}</span>
        </span>
        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white" aria-hidden="true">
          <KindIcon className="h-3.5 w-3.5" fill={isShort ? 'currentColor' : undefined} />
        </span>
      </div>
      <span className="absolute bottom-2 left-2 z-10 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[length:calc(10px*var(--a11y-text,1))] font-semibold !text-white">
        <CountIcon className="h-3 w-3" aria-hidden="true" />
        {formatCount(count, language)}
      </span>
    </div>
  );
}
