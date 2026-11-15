import React from 'react';
import { sanitizeHtml } from '../lib/sanitize';
import { cn } from '../lib/utils';
import { TextAlign, VerticalAlign, textAlignClass, verticalAlignClass } from '../lib/postSlides';
import { mediaSrc } from '../lib/platform';

/**
 * Deliberately tight — near the font's own line box, almost touching. Cover copy
 * sits in a fixed 3:2 frame with no room to grow, so every bit of leading costs a
 * visible line rather than air. Shared with `PostCoverEditor` so what the author
 * types is spaced exactly like the feed.
 */
export const COVER_TEXT_LINE_HEIGHT = 'leading-[1.05]';

/**
 * The templates run from near-white to night photography, so the copy always
 * needs a scrim under it — but a fixed bottom-up gradient only gives good
 * contrast when the text actually sits at the bottom. The dark side has to
 * follow wherever verticalAlign puts the text, or moving it to "top" would land
 * white text on the gradient's lightest, most transparent end.
 */
export function coverScrimClass(verticalAlign: VerticalAlign): string {
  if (verticalAlign === 'top') return 'bg-gradient-to-b from-black/85 via-black/35 to-transparent';
  if (verticalAlign === 'center') return 'bg-black/55';
  return 'bg-gradient-to-t from-black/90 via-black/45 to-black/10';
}

/**
 * A picked cover template with the post's title and description set over it.
 *
 * Shared by the feed card, the full-post modal and the composer preview so the
 * author sees exactly what readers will get — there is no second implementation
 * to drift out of sync.
 *
 * The bottom-up scrim is what makes this safe across every template: they run
 * from near-white (the minimal set) to night photography, and text alone would
 * be unreadable on roughly half of them. Anchoring the copy to the bottom over
 * an opaque-to-transparent gradient gives the same contrast on every one.
 */
export const PostCoverView: React.FC<{
  image: string;
  title?: string;
  /** Sanitised HTML. */
  contentHtml?: string;
  textAlign?: TextAlign;
  verticalAlign?: VerticalAlign;
  /** Fill the parent instead of using the cover's own 3:2 box. */
  fillHeight?: boolean;
  /** Clamp the description — feed cards, not the modal. */
  clamped?: boolean;
  /** Lift the copy clear of the carousel's page indicator, which is absolutely
   *  positioned over the bottom of the panel and would otherwise sit on the text. */
  reserveIndicatorSpace?: boolean;
  className?: string;
  /** Above-the-fold cover (first card in the feed): load eager, not lazy. */
  priority?: boolean;
  /** Optional AVIF twin — `<picture>` lets the browser pick once, without a probe reload. */
  imageAvif?: string | null;
}> = ({
  image,
  title,
  contentHtml,
  textAlign = 'center',
  verticalAlign = 'center',
  fillHeight = false,
  clamped = false,
  reserveIndicatorSpace = false,
  className,
  priority = false,
  imageAvif = null,
}) => (
  <div
    className={cn(
      "relative w-full overflow-hidden bg-background",
      fillHeight ? "h-full" : "aspect-[4/5]",
      className
    )}
  >
    <div className="absolute inset-0">
      {imageAvif ? (
        <picture>
          <source type="image/avif" srcSet={mediaSrc(imageAvif)} />
          <img
            src={mediaSrc(image)}
            alt=""
            loading={priority ? 'eager' : 'lazy'}
            fetchPriority={priority ? 'high' : 'auto'}
            referrerPolicy="no-referrer"
            decoding="async"
            className="h-full w-full object-cover"
          />
        </picture>
      ) : (
        <img
          src={mediaSrc(image)}
          alt=""
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : 'auto'}
          referrerPolicy="no-referrer"
          decoding="async"
          className="h-full w-full object-cover"
        />
      )}
    </div>
    <div className={cn("absolute inset-0", coverScrimClass(verticalAlign))} />

    {(title || contentHtml) && (
      // Full-height flex box: verticalAlign packs the copy against top/center/
      // bottom, and the inner max-h-full + clamp keep a long description inside
      // the frame instead of spilling past it, wherever it's anchored.
      <div
        className={cn(
          "absolute inset-0 flex flex-col p-4 md:p-6",
          verticalAlignClass(verticalAlign),
          reserveIndicatorSpace && "pb-12 md:pb-12"
        )}
      >
        <div className={cn("max-h-full overflow-hidden", textAlignClass(textAlign))}>
          {title && (
            // White in every look: the title sits on the photo's dark scrim, which is the same in
            // Claro and Pink. `.ui-row-title` (surface.css, outside Tailwind's layers) paints the
            // theme's text colour and outweighs a plain `text-white` — dark on the photo in Claro.
            <p className="ui-row-title !text-white text-xl md:text-2xl font-semibold leading-[1.05] mb-1 drop-shadow-sm line-clamp-2">
              {title}
            </p>
          )}
          {contentHtml && (
            <div
              className={cn(
                // `prose-invert` keeps lists/bold/links readable on the scrim; the
                // colour overrides stop prose from reasserting its own dark text.
                "prose prose-invert max-w-none text-sm md:text-base",
                COVER_TEXT_LINE_HEIGHT,
                "[&_p]:mb-1 [&_ul]:my-1 [&_ol]:my-1 [&_li]:my-0",
                "text-white/90 [&_*]:text-white/90 [&_strong]:text-white [&_a]:text-white [&_a]:underline",
                clamped && "line-clamp-3"
              )}
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(contentHtml) }}
            />
          )}
        </div>
      </div>
    )}
  </div>
);
