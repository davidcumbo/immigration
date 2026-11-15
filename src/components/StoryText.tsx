import React from 'react';
import { storyBackgroundById, storyBackgroundCss, storyTextScale, isLegacyStoryGradientId } from '../lib/storyBackgrounds';
import { useCanvasEntry } from '../hooks/useCanvasCatalog';
import { resolveVariantUrls } from '../lib/canvas/catalog';
import { mediaSrc } from '../lib/platform';

interface StoryTextProps {
  /** The story's text. For a text story this is `description` — the story itself, not a caption. */
  text: string | null;
  /** Preset id from the database. Either one of the 10 legacy gradient ids, or a Canvas
   *  photo id. An unknown/missing id degrades to the default gradient. */
  backgroundId: string | null | undefined;
  className?: string;
}

/**
 * A text story, drawn natively.
 *
 * The uploaded `media_url` image is what every THUMBNAIL surface renders — the coverflow
 * strip, the /turismo grid, the feed card, the map pin — which is why none of them needed
 * changing when text stories were added. This component is what the two full VIEWERS use
 * instead: reading a story at full size should give crisp type at any density, text that can
 * be selected and translated, and a background that scales perfectly — not an upscaled
 * picture of words.
 *
 * Two background kinds, resolved with no database query either way:
 *   - a legacy gradient id (one of the original 10 presets) -> storyBackgroundCss, unchanged
 *   - a Canvas photo id -> the static catalog (useCanvasEntry), a real photograph
 * Nothing here ever reaches a `style` attribute from an untrusted value: a gradient id is
 * looked up in a fixed table, and a Canvas id is resolved only against the static catalog.
 */
export function StoryText({ text, backgroundId, className }: StoryTextProps) {
  const isLegacy = isLegacyStoryGradientId(backgroundId);
  const { data: canvasEntry } = useCanvasEntry(isLegacy ? null : backgroundId);
  const content = (text ?? '').trim();
  const frameClassName = className ?? 'absolute inset-0 h-full w-full';

  if (!isLegacy && canvasEntry) {
    // Preview (~960 / ~70 KB), not full (~1600): the lightbox is phone-sized, and full was
    // what made Canvas stories feel heavy even when Cloudflare already had the file cached
    // (owner, 2026-11-15 — same light path as the feed). Export/rasterize still uses full.
    const urls = resolveVariantUrls(canvasEntry.preview);
    return (
      <div className={frameClassName} style={{ containerType: 'inline-size' }}>
        <picture>
          <source srcSet={urls.avif} type="image/avif" />
          <img
            src={mediaSrc(urls.webp)}
            alt=""
            className="absolute inset-0 h-full w-full object-cover"
            decoding="async"
            loading="eager"
            fetchPriority="high"
          />
        </picture>
        {canvasEntry.overlay === 'subtle-dark' && (
          <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent" />
        )}
        <div className="relative flex h-full w-full items-center justify-center px-[8%] py-[10%]">
          <p
            className="w-full whitespace-pre-wrap break-words text-center font-semibold leading-snug"
            style={{
              color: canvasEntry.textTheme === 'light' ? '#FFFFFF' : '#111111',
              textShadow: canvasEntry.textTheme === 'light' ? '0 1px 6px rgba(0,0,0,0.55)' : '0 1px 6px rgba(255,255,255,0.55)',
              fontSize: `clamp(13px, ${(storyTextScale(content) * 100).toFixed(2)}cqw, 52px)`,
            }}
          >
            {content}
          </p>
        </div>
      </div>
    );
  }

  // Legacy gradient (or a Canvas id still resolving / unrecognised) — same rendering as
  // before the Canvas library existed. Never renders a blank story.
  const background = storyBackgroundById(isLegacy ? backgroundId : null);
  return (
    <div
      className={frameClassName}
      style={{
        background: storyBackgroundCss(background),
        containerType: 'inline-size',
      }}
    >
      <div className="flex h-full w-full items-center justify-center px-[8%] py-[10%]">
        <p
          className="w-full whitespace-pre-wrap break-words text-center font-semibold leading-snug"
          style={{
            color: background.foreground,
            fontSize: `clamp(13px, ${(storyTextScale(content) * 100).toFixed(2)}cqw, 52px)`,
          }}
        >
          {content}
        </p>
      </div>
    </div>
  );
}
