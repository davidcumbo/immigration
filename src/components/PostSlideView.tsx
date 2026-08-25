import React from 'react';
import { cn } from '../lib/utils';
import { sanitizeHtml } from '../lib/sanitize';
import { getSlidePalette } from '../lib/slideThemes';
import { getAdaptiveSlideFontSize, textAlignClass, verticalAlignClass, type PostSlide } from '../lib/postSlides';

const MAX_FITTED_FONT_SIZE = 25;
const MIN_FITTED_FONT_SIZE = 4;
const FITTED_FONT_STEP = 0.25;

function fittedLineHeight(size: number): number {
  return size <= 8 ? 1.18 : size <= 12 ? 1.26 : 1.38;
}

function fittedTitleSize(size: number): number {
  return Math.min(size * 1.22 + 1, 30);
}

interface PostSlideViewProps {
  slide: PostSlide;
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
  clamp = false,
  className,
  onClick,
}) => {
  const palette = getSlidePalette(slide.backgroundColor);
  const html = React.useMemo(() => sanitizeHtml(slide.content || ''), [slide.content]);
  const initialFontSize = React.useMemo(
    () => getAdaptiveSlideFontSize(slide.title, slide.content),
    [slide.title, slide.content],
  );
  const [fontSize, setFontSize] = React.useState(
    clamp ? MAX_FITTED_FONT_SIZE : initialFontSize,
  );
  const [layoutVersion, setLayoutVersion] = React.useState(0);
  const frameRef = React.useRef<HTMLDivElement>(null);
  const contentRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!clamp) setFontSize(initialFontSize);
  }, [clamp, initialFontSize]);

  React.useEffect(() => {
    if (!clamp || !frameRef.current) return;

    const observer = new ResizeObserver(() => {
      // Re-run the maximising fit whenever the card width or height changes.
      setLayoutVersion((version) => version + 1);
    });
    observer.observe(frameRef.current);

    let cancelled = false;
    document.fonts?.ready.then(() => {
      if (!cancelled) setLayoutVersion((version) => version + 1);
    });
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [clamp]);

  React.useLayoutEffect(() => {
    if (!clamp) return;

    const frame = frameRef.current;
    const content = contentRef.current;
    const body = content?.querySelector<HTMLElement>('.post-slide-rich-text');
    const title = content?.querySelector<HTMLElement>('[data-slide-title]');
    const available = frame?.clientHeight || 0;
    if (!frame || !content || available <= 0) return;

    // Try every quarter-pixel from largest to smallest and keep the first size
    // whose real rendered height fits. This maximises the occupied slide area.
    let fitted = MIN_FITTED_FONT_SIZE;
    for (
      let candidate = MAX_FITTED_FONT_SIZE;
      candidate >= MIN_FITTED_FONT_SIZE;
      candidate -= FITTED_FONT_STEP
    ) {
      if (body) {
        body.style.setProperty('--slide-font-size', candidate + 'px');
        body.style.setProperty('--slide-line-height', String(fittedLineHeight(candidate)));
      }
      if (title) title.style.fontSize = fittedTitleSize(candidate) + 'px';

      if (content.scrollHeight <= available + 1) {
        fitted = candidate;
        break;
      }
    }

    setFontSize((current) => (current === fitted ? current : fitted));
  }, [clamp, html, layoutVersion, slide.title]);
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
    ['--slide-text-color' as string]: palette.text,
  } as React.CSSProperties;

  return (
    <div
      onClick={onClick}
      className={cn(
        "w-full h-full flex flex-col px-5 py-6 md:px-7 md:py-7 min-h-[300px] md:min-h-[360px]",
        // In the fixed-height feed card, content past the box edge must clip,
        // never push the card taller.
        clamp && "overflow-hidden pt-[92px] pb-[108px]",
        onClick && "cursor-pointer",
        className
      )}
      style={{
        backgroundColor: palette.background,
        color: palette.text,
      }}
    >
      {/* verticalAlign positions this whole block within the remaining space;
          textAlign applies to the title and content it wraps. */}
      <div ref={frameRef} className={cn("flex-1 min-h-0 flex flex-col", verticalAlignClass(slide.verticalAlign), textAlignClass(slide.textAlign))}>
        <div ref={contentRef}>
        {slide.title && (
          <h3
            data-slide-title
            className="font-bold tracking-tight mb-[0.65em]"
            style={{ color: palette.text, fontFamily: 'Newsreader, Georgia, serif', fontSize: fittedTitleSize(fontSize) + 'px', lineHeight: 1.15 }}
          >
            {slide.title}
          </h3>
        )}

        {html && (
          <div
            style={{ ...proseVars, fontFamily: 'Newsreader, Georgia, serif', ['--slide-font-size' as string]: fontSize + 'px', ['--slide-line-height' as string]: fittedLineHeight(fontSize) }}
            className={cn(
              "post-slide-rich-text max-w-none font-normal",
              "prose-headings:font-semibold prose-headings:tracking-tight prose-headings:mb-3",
              "prose-p:my-[0.45em] first:prose-p:mt-0 last:prose-p:mb-0 prose-li:my-0 prose-strong:font-bold",
              "prose-table:text-sm prose-th:font-semibold",
              "[&_img]:hidden"
            )}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        )}
        </div>
      </div>

      {/* Full-page slides retain their own indicator clearance. Feed slides
          reserve the overlaid header/action bars through their padding above. */}
      {!clamp && <div className="h-6 shrink-0" aria-hidden />}
    </div>
  );
};
