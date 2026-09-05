import React from 'react';
import { storyBackgroundById, storyBackgroundCss, storyTextScale } from '../lib/storyBackgrounds';

interface StoryTextProps {
  /** The story's text. For a text story this is `description` — the story itself, not a caption. */
  text: string | null;
  /** Preset id from the database. An unknown or missing id degrades to the default. */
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
 * Nothing here comes from the database except an id and the text. The background is looked
 * up from a fixed table, so no stored value ever reaches a style attribute.
 */
export function StoryText({ text, backgroundId, className }: StoryTextProps) {
  const background = storyBackgroundById(backgroundId);
  const content = (text ?? '').trim();

  return (
    <div
      className={className ?? 'absolute inset-0 h-full w-full'}
      style={{
        background: storyBackgroundCss(background),
        // Establishes the container the text size below resolves against, so one story reads
        // at the same proportions in the feed's small panel and in /turismo's full-height
        // reader without either needing its own font sizes.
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
