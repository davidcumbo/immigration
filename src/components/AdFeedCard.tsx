import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import type { Session } from '@supabase/supabase-js';
import { ChevronRight, Megaphone } from 'lucide-react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { adEvents } from '../lib/adEvents';
import type { FeedAd } from '../lib/feedAds';

interface AdFeedCardProps {
  ad: FeedAd;
  session: Session | null;
  className?: string;
}

/** How long, and how much of the card, counts as a real look rather than a pixel scrolling
 *  past — the common "viewable impression" definition (IAB/MRC: ≥50% for ≥1s). */
const VIEWABLE_THRESHOLD = 0.5;
const VIEWABLE_DWELL_MS = 1000;

/**
 * Reports this exposure to the server: IMPRESSION once the card is in the DOM (mount), VIEWABLE
 * once it has actually been looked at, CLICK when the reader follows it. `ad.id` is the ad
 * UNIT's id (see `public_feed_ads()`), which is what `ads_ingest_events` attributes against.
 * All three are fire-and-forget from the caller's side — see adEvents.ts for why nothing here
 * ever throws or blocks rendering.
 */
function useAdReporting(session: Session | null, unitId: string) {
  const rootRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    adEvents.impression(session, unitId);
  }, [session, unitId]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    let dwellTimer: ReturnType<typeof setTimeout> | null = null;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          if (dwellTimer) return;
          dwellTimer = setTimeout(() => {
            adEvents.viewable(session, unitId);
            observer.disconnect(); // One viewable report per mount is enough.
          }, VIEWABLE_DWELL_MS);
        } else if (dwellTimer) {
          clearTimeout(dwellTimer); // Scrolled past before the dwell threshold — not a view.
          dwellTimer = null;
        }
      },
      { threshold: VIEWABLE_THRESHOLD },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (dwellTimer) clearTimeout(dwellTimer);
    };
  }, [session, unitId]);

  return { rootRef, onClick: () => adEvents.click(session, unitId) };
}

/**
 * The sponsored card interleaved between posts in the home feed.
 *
 * Two shapes, chosen by whether the campaign has an image:
 *
 *   - WITH a photo: matches a media post's own card — same height, border and rounding as
 *     PostCard's single-image "Reels" layout, full-bleed image with the identity/CTA
 *     overlaid on it, so it reads as one more post while scrolling rather than as a
 *     visually foreign block.
 *   - WITHOUT one: matches EventFeedCard's compact, centered layout, recolored red via the
 *     `--color-ad` token so it is still unmistakably marked as sponsored content rather than
 *     a real platform event.
 *
 * Always links to the ad's own detail page (`/publicidade/:id`), never straight to the
 * advertiser's site — the click is a page navigation the viewer can back out of, and the
 * detail page is where the actual external link, promo code and related ads live.
 */
export function AdFeedCard({ ad, session, className }: AdFeedCardProps) {
  const { t } = useLanguage();
  const title = ad.title?.trim() || t('sponsored');
  const subtitle = ad.content?.trim() || null;
  const cta = ad.cta_label?.trim() || t('visitAdvertiser');
  const hasImage = ad.type === 'image' && !!ad.image_url;
  const { rootRef, onClick } = useAdReporting(session, ad.id);

  if (hasImage) {
    return (
      <Link
        ref={rootRef}
        onClick={onClick}
        to={`/publicidade/${ad.id}`}
        className={cn(
          'group relative mb-4 block h-[560px] overflow-hidden rounded-sm border border-border bg-surface transition-colors hover:border-muted-foreground md:h-[600px]',
          className
        )}
      >
        <img
          src={ad.image_url as string}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover"
          referrerPolicy="no-referrer"
        />

        {/* Same top/bottom scrim PostCard uses over its own media, so the overlaid text
            gets a guaranteed contrast ratio over any image. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10"
          style={{
            boxShadow: [
              'inset 0 92px 58px -46px rgba(0, 0, 0, 0.92)',
              'inset 0 -160px 90px -50px rgba(0, 0, 0, 0.94)',
            ].join(', '),
          }}
        />

        <div className="absolute inset-x-0 top-0 z-10 flex items-center gap-2 p-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/50 bg-black/40">
            <Megaphone size={14} className="text-white" />
          </span>
          <span className="text-sm font-bold text-white drop-shadow-sm">{t('sponsored')}</span>
        </div>

        <div className="absolute inset-x-0 bottom-0 z-10 p-4">
          {/* Rendered as text, never as HTML — same rule every other feed card follows. */}
          <p className="ui-row-title mb-1 line-clamp-2 font-semibold text-white drop-shadow-sm">
            {title}
          </p>
          {subtitle && (
            <p className="mb-3 line-clamp-2 text-sm font-semibold text-white/80 drop-shadow-sm">
              {subtitle}
            </p>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-sm bg-accent px-3 py-1.5 text-xs font-semibold text-accent-foreground">
            {cta}
            <ChevronRight size={14} />
          </span>
        </div>
      </Link>
    );
  }

  return (
    <Link
      ref={rootRef}
      onClick={onClick}
      to={`/publicidade/${ad.id}`}
      className={cn(
        'relative mb-4 flex flex-col items-center justify-center gap-1.5 overflow-hidden rounded-sm border border-ad/30 bg-surface p-4 text-center transition-colors hover:border-ad/60',
        className
      )}
    >
      <span className="ui-chip ui-chip--sm absolute top-3 right-3 border-ad/30 bg-ad/10 font-bold uppercase tracking-wide text-ad">
        {t('sponsored')}
      </span>

      <div className="flex max-w-full items-center gap-1.5 px-8">
        <Megaphone size={14} className="shrink-0 text-ad" />
        <p className="ui-row-title min-w-0 truncate">{title}</p>
      </div>

      {subtitle && (
        <p className="max-w-full px-8 text-xs font-semibold text-muted-foreground line-clamp-2">
          {subtitle}
        </p>
      )}

      <span className="flex items-center gap-1 text-xs font-bold text-ad">
        {cta}
        <ChevronRight size={12} />
      </span>
    </Link>
  );
}

export default AdFeedCard;
