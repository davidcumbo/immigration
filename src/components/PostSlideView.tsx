import React from 'react';
import { cn } from '../lib/utils';
import { sanitizeHtml } from '../lib/sanitize';
import { getSlidePalette } from '../lib/slideThemes';
import { textAlignClass, verticalAlignClass, type PostSlide } from '../lib/postSlides';

interface PostSlideViewProps {
  slide: PostSlide;
  /** 1-based label shown in the corner. */
  index: number;
  total: number;
  /** Feed cards clamp long slides; the full post view doesn't. */
  clamp?: boolean;
  className?: string;
  onClick?: () => void;
}

/**
 * One slide of a carousel post.
 *
 * The background is the author's choice; every other colour here is derived from
 * it (see `getSlidePalette`), so text can never land on an unreadable pairing.
 * Tailwind Typography is re-tinted through its `--tw-prose-*` variables rather
 * than `prose-invert`, because the slide background is arbitrary, not themed.
 *
 * Images are impossible inside a slide: `sanitizeHtml` has no `img` in its
 * allow-list and the editor exposes no image control for slides.
 */
export const PostSlideView: React.FC<PostSlideViewProps> = ({
  slide,
  index,
  total,
  clamp = false,
  className,
  onClick,
}) => {
  const palette = getSlidePalette(slide.backgroundColor);
  const html = React.useMemo(() => sanitizeHtml(slide.content || ''), [slide.content]);

  // These must be set on the element that carries `.prose`, not on an ancestor:
  // Tailwind Typography redeclares every --tw-prose-* variable on `.prose` itself,
  // and a value declared on the element beats an inherited one — so putting them
  // on the wrapper left body text at Typography's default grey over dark slides.
  const proseVars = {
    ['--tw-prose-body' as string]: palette.text,
    ['--tw-prose-headings' as string]: palette.text,
    ['--tw-prose-lead' as string]: palette.muted,
    ['--tw-prose-links' as string]: palette.text,
    ['--tw-prose-bold' as string]: palette.text,
    ['--tw-prose-counters' as string]: palette.muted,
    ['--tw-prose-bullets' as string]: palette.muted,
    ['--tw-prose-hr' as string]: palette.border,
    ['--tw-prose-quotes' as string]: palette.text,
    ['--tw-prose-quote-borders' as string]: palette.border,
    ['--tw-prose-captions' as string]: palette.muted,
    ['--tw-prose-code' as string]: palette.text,
    ['--tw-prose-pre-code' as string]: palette.text,
    ['--tw-prose-pre-bg' as string]: palette.fill,
    ['--tw-prose-th-borders' as string]: palette.border,
    ['--tw-prose-td-borders' as string]: palette.border,
  } as React.CSSProperties;

  return (
    <div
      onClick={onClick}
      className={cn(
        "w-full h-full flex flex-col px-6 py-8 md:px-10 md:py-12 min-h-[300px] md:min-h-[360px]",
        // In the fixed-height feed card, content past the box edge must clip,
        // never push the card taller.
        clamp && "overflow-hidden",
        onClick && "cursor-pointer",
        className
      )}
      style={{
        backgroundColor: palette.background,
        color: palette.text,
      }}
    >
      <div className="flex items-center justify-between mb-5 shrink-0">
        <span
          className="text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded-sm"
          style={{ color: palette.muted, backgroundColor: palette.fill }}
        >
          {index} / {total}
        </span>
      </div>

      {/* verticalAlign positions this whole block within the remaining space;
          textAlign applies to the title and content it wraps. Kept separate from
          the index badge above, which always stays pinned to the top. */}
      <div className={cn("flex-1 min-h-0 flex flex-col", verticalAlignClass(slide.verticalAlign), textAlignClass(slide.textAlign))}>
        {slide.title && (
          <h3
            className="text-2xl md:text-3xl font-bold leading-tight tracking-tight mb-5"
            style={{ color: palette.text }}
          >
            {slide.title}
          </h3>
        )}

        {html && (
          <div
            style={proseVars}
            className={cn(
              "prose max-w-none text-base md:text-lg leading-[1.75] font-normal",
              "prose-headings:font-semibold prose-headings:tracking-tight prose-headings:mb-3",
              "prose-p:mb-4 prose-li:my-1 prose-strong:font-semibold",
              "prose-table:text-sm prose-th:font-semibold",
              "[&_img]:hidden",
              // Matches the cover's own clamp (line-clamp-6) so cover and slides
              // read consistently at the fixed feed-card height.
              clamp && "line-clamp-6"
            )}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        )}
      </div>

      {/* Room for the carousel indicator pill so it never covers the last line. */}
      <div className="h-8 shrink-0" aria-hidden />
    </div>
  );
};
