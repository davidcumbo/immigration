import { Clapperboard, Play } from 'lucide-react';
import { useCanvasEntry } from '../../hooks/useCanvasCatalog';
import { resolveCanvasUrls } from '../../lib/canvas/catalog';
import { hubLatestPostPreview } from '../../lib/hubLatestPostPreview';
import { mediaSrc } from '../../lib/platform';
import { isPickedCover } from '../../lib/postCovers';
import type { HubAnalyticsLatestPost } from '../../lib/professionalHub';
import { sanitizeHtml } from '../../lib/sanitize';
import { shortMediaUrl, type ShortPlaybackToken } from '../../lib/shortsClient';
import { PostCoverView } from '../PostCoverView';

/**
 * Content › Latest post media face.
 * - Short → cover only (token poster / thumbnail).
 * - Post → same feed face as PostCard (`feed-post-face` + PostCoverView / image),
 *   no remorphed caption strip on top of an already-composed cover.
 */
export function HubLatestPostFace({
  latest,
  shortToken,
  emptyLabel,
}: {
  latest: HubAnalyticsLatestPost | null;
  shortToken: ShortPlaybackToken | undefined;
  emptyLabel: string;
}) {
  const preview = hubLatestPostPreview(latest);
  const isShort = latest?.kind === 'short' || preview?.kind === 'short';
  const backgroundId = !isShort ? (latest?.background_id ?? null) : null;
  const { data: canvasEntry } = useCanvasEntry(backgroundId);
  const canvasUrls = canvasEntry ? resolveCanvasUrls(canvasEntry, 'preview') : null;

  if (isShort && preview?.kind === 'short') {
    const cover = shortMediaUrl(preview.shortId, preview.posterPath, shortToken)
      || shortMediaUrl(preview.shortId, preview.thumbnailPath, shortToken);
    return (
      <div className="dash-creator-latest-face dash-creator-latest-face--short">
        {cover ? (
          <img
            src={mediaSrc(cover)}
            alt=""
            className="dash-creator-latest-media dash-creator-latest-media--short"
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
          />
        ) : (
          <div className="dash-creator-latest-media dash-creator-latest-media--short dash-creator-latest-media--text" aria-hidden="true">
            {preview.excerpt
              ? <span>{preview.excerpt}</span>
              : <Clapperboard className="h-8 w-8" aria-hidden="true" />}
          </div>
        )}
        <span className="dash-creator-latest-badge" aria-hidden="true">
          <Play className="h-3 w-3" fill="currentColor" />
        </span>
      </div>
    );
  }

  const imageUrl = latest?.image_url ? mediaSrc(latest.image_url) : null;
  const coverImage = canvasUrls?.webp
    || (imageUrl && isPickedCover(latest?.image_url) ? imageUrl : null);
  const title = (latest?.title || '').trim() || undefined;
  const plainContent = (latest?.content || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const contentHtml = plainContent
    ? sanitizeHtml(`<p>${plainContent
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')}</p>`)
    : undefined;
  const slideCount = Math.max(0, Number(latest?.slide_count ?? 0));
  const textAlign = latest?.text_align === 'left' || latest?.text_align === 'right'
    ? latest.text_align
    : 'center';
  const verticalAlign = latest?.vertical_align === 'top' || latest?.vertical_align === 'bottom'
    ? latest.vertical_align
    : 'center';

  return (
    <div className="ui-card ui-card--flush feed-post-face aspect-[4/5] flex flex-col relative isolate dash-creator-latest-face dash-creator-latest-face--post">
      {coverImage ? (
        <PostCoverView
          image={coverImage}
          imageAvif={canvasUrls?.avif}
          title={title}
          contentHtml={contentHtml}
          textAlign={textAlign}
          verticalAlign={verticalAlign}
          fillHeight
          clamped
          reserveIndicatorSpace={slideCount > 1}
        />
      ) : preview?.kind === 'image' ? (
        <>
          {title ? (
            <div className="space-y-2 px-[14px] pb-2 pt-[14px]">
              <p className="ui-row-title">{title}</p>
            </div>
          ) : null}
          <div className="relative flex-1 min-h-0 overflow-hidden">
            <img
              src={mediaSrc(preview.src)}
              alt=""
              className="h-full w-full object-cover"
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
            />
          </div>
        </>
      ) : preview?.kind === 'video' ? (
        <div className="relative flex-1 min-h-0 overflow-hidden bg-black">
          <img
            src={mediaSrc(preview.src)}
            srcSet={preview.srcSet}
            sizes="(max-width: 640px) 55vw, 220px"
            alt=""
            className="h-full w-full object-cover opacity-90"
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
          />
          <span className="dash-creator-latest-badge" aria-hidden="true">
            <Play className="h-3 w-3" fill="currentColor" />
          </span>
        </div>
      ) : preview?.kind === 'background' ? (
        <div className="dash-creator-latest-media dash-creator-latest-media--text" style={{ background: preview.css }} aria-hidden="true">
          {(title || plainContent) ? <span>{title || plainContent}</span> : null}
        </div>
      ) : preview?.kind === 'text' ? (
        <div className="dash-creator-latest-media dash-creator-latest-media--text" aria-hidden="true">
          <span>{preview.excerpt}</span>
        </div>
      ) : (
        <div className="dash-creator-latest-media dash-creator-latest-media--text" aria-hidden="true">
          <span>{emptyLabel}</span>
        </div>
      )}
      {slideCount > 1 ? (
        <div className="dash-creator-latest-dots" aria-hidden="true">
          {Array.from({ length: Math.min(slideCount, 5) }, (_, i) => (
            <span key={i} className={i === 0 ? 'is-active' : undefined} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
