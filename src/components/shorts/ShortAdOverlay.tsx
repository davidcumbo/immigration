import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Megaphone } from 'lucide-react';
import { SHORT_AD_DISPLAY, shortAdDisplaySeconds } from '../../lib/shortsAds';
import type { ShortAd } from '../../lib/shortsAds';
import { cn } from '../../lib/utils';

interface ShortAdOverlayProps {
  ad: ShortAd;
  /** Only the card the viewer is actually watching runs its timers. */
  isActive: boolean;
}

/**
 * The sponsored card over a playing Short.
 *
 * Two rows, stacked: a translucent panel carrying the thumbnail and the message, and a
 * solid accent call-to-action beneath it. Tapping either opens the ad's detail page.
 *
 * PLAYBACK IS NEVER INTERRUPTED. The card times itself out of the way and never calls
 * into the player — a viewer who ignores it just watches the Short.
 *
 * It hides with `visibility`, not by unmounting, and it renders inside the caption block
 * rather than floating over it. Both are deliberate: the slot keeps its height for the
 * whole clip, so the creator's name and caption never jump when the ad arrives or leaves,
 * and a long caption can never end up underneath the card.
 */
export function ShortAdOverlay({ ad, isActive }: ShortAdOverlayProps) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // A card scrolled away from resets, so swiping back to it shows the ad again from the
    // top rather than a card frozen mid-fade.
    if (!isActive) {
      setVisible(false);
      return;
    }

    const seconds = shortAdDisplaySeconds(ad);
    const show = window.setTimeout(() => setVisible(true), SHORT_AD_DISPLAY.appearAfterMs);
    const hide = window.setTimeout(
      () => setVisible(false),
      SHORT_AD_DISPLAY.appearAfterMs + seconds * 1000
    );
    return () => {
      window.clearTimeout(show);
      window.clearTimeout(hide);
    };
  }, [isActive, ad]);

  const title = ad.title?.trim() || 'Publicidade';
  const subtitle = ad.content?.trim() || null;
  const cta = ad.cta_label?.trim() || 'Saber mais';
  const hasImage = ad.type === 'image' && !!ad.image_url;

  return (
    // mb-4, not mb-3: 12px left the card close enough to the creator row that the two read
    // as touching on a phone.
    <div className="mb-4 w-full max-w-md">
      <Link
        to={`/publicidade/${ad.id}`}
        // `invisible` is visibility:hidden — it keeps the slot's height (no layout jump)
        // while taking the card out of the tab order and the accessibility tree, so a
        // hidden ad can never be tabbed into or announced.
        //
        // Opacity ONLY, no transform. The entrance used to start at `translate-y-2`, which
        // moved the card 8px DOWN — straight into the avatar and page name below it — for
        // the length of the fade. A card that animates toward the content it must not cover
        // is the wrong shape of animation no matter how large the gap above it is.
        className={cn(
          'block overflow-hidden rounded-sm border border-white/15',
          'transition-opacity duration-300 ease-out motion-reduce:transition-none',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80',
          visible ? 'visible opacity-100' : 'invisible opacity-0'
        )}
        aria-label={`Publicidade: ${title}`}
      >
        <div className="flex items-center gap-2.5 bg-black/60 p-2 backdrop-blur-sm sm:gap-3 sm:p-2.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-sm border border-white/15 bg-black/40 sm:h-12 sm:w-12">
            {hasImage ? (
              <img
                src={ad.image_url as string}
                alt=""
                aria-hidden="true"
                className="h-full w-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <Megaphone size={18} className="text-white/80" />
            )}
          </span>
          <span className="min-w-0 flex-1">
            {/* Rendered as text, never as HTML — same rule the caption follows. */}
            <span className="block truncate text-xs font-semibold text-white sm:text-sm">{title}</span>
            {subtitle && (
              <span className="mt-0.5 block truncate text-[11px] font-semibold text-white/70 sm:text-xs">
                {subtitle}
              </span>
            )}
          </span>
        </div>

        <div className="flex items-center justify-between gap-3 bg-accent px-3 py-2 text-accent-foreground sm:py-2.5">
          <span className="truncate text-xs font-semibold">{cta}</span>
          <ChevronRight size={16} className="shrink-0" />
        </div>
      </Link>
    </div>
  );
}

export default ShortAdOverlay;
