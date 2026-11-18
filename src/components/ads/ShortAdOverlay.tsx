import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, MoreHorizontal, X } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { adDetailPath, adDetailState, prefetchAdDetail } from '../../lib/ads/adDetailNav';
import { trackAdOpen, useAdExposure } from '../../lib/ads/exposure';
import type { AdSlotChoice } from '../../lib/ads/types';
import { mediaSrc } from '../../lib/platform';
import { cn } from '../../lib/utils';
import { AdShareButton } from './AdShareButton';

const AdMenu = lazy(() => import('./AdMenu').then((m) => ({ default: m.AdMenu })));

/** How long the Short plays before the in-stream banner may appear (delivery overlay). */
export const SHORT_AD_OVERLAY_DELAY_MS = 2500;

/**
 * In-stream sponsored banner over an organic Short (HIMMIH Ads, placement SHORTS) — Meta-style
 * card: still on the left, headline + advertiser + Patrocinado, dismiss and menu. The Short
 * keeps playing underneath; this is not a full-screen sponsored card (ShortAdSlide).
 */
export function ShortAdOverlay({
  choice,
  viewerId,
  isActive,
  className,
}: {
  choice: AdSlotChoice;
  viewerId: string | null;
  isActive: boolean;
  className?: string;
}) {
  const { t } = useLanguage();
  const { unit } = choice;
  const [ready, setReady] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuLoaded, setMenuLoaded] = useState(false);
  const image = unit.image;
  const visible = isActive && ready && !dismissed && !!image;
  const exposureRef = useAdExposure<HTMLDivElement>(visible ? choice : null, viewerId);

  useEffect(() => {
    if (!isActive) {
      setReady(false);
      return;
    }
    const timer = window.setTimeout(() => setReady(true), SHORT_AD_OVERLAY_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [isActive, choice.unit.id]);

  if (!image || dismissed || !isActive || !ready) return null;

  return (
    <div
      ref={exposureRef}
      data-ad-unit={unit.id}
      data-ad-overlay=""
      className={cn('pointer-events-auto absolute inset-x-3 z-30', className)}
    >
      <div className="relative overflow-hidden rounded-2xl bg-black/75 shadow-[0_8px_28px_rgba(0,0,0,0.45)] backdrop-blur-md">
        <Link
          to={adDetailPath(unit.id, choice.placement)}
          state={adDetailState(choice)}
          onPointerDown={() => prefetchAdDetail()}
          onClick={() => trackAdOpen(choice, viewerId)}
          aria-label={`${t('sponsored')} · ${unit.advertiser.name} · ${unit.headline}`}
          className="flex items-stretch gap-3 p-3 pr-16"
        >
          <div className="h-[4.5rem] w-[4.5rem] shrink-0 overflow-hidden rounded-xl bg-surface-2">
            <img
              src={mediaSrc(image.url)}
              alt=""
              className="h-full w-full object-cover"
              decoding="async"
              draggable={false}
            />
          </div>
          <div className="min-w-0 flex-1 self-center">
            <p className="line-clamp-2 text-sm font-bold leading-snug text-white">{unit.headline}</p>
            <p className="mt-1 flex min-w-0 items-center gap-1 text-xs font-semibold text-white/80">
              <span className="truncate">{unit.advertiser.name}</span>
              {unit.advertiser.verified && (
                <BadgeCheck size={13} className="shrink-0 text-accent" aria-label={t('adsVerifiedAdvertiser')} />
              )}
              <span className="shrink-0 text-white/55">·</span>
              <span className="shrink-0">{t('sponsored')}</span>
              {choice.preview && (
                <>
                  <span className="shrink-0 text-white/55">·</span>
                  <span className="shrink-0">{t('adsPreviewBadge')}</span>
                </>
              )}
            </p>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label={t('adsHide')}
          className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white"
        >
          <X size={16} strokeWidth={2.4} />
        </button>
        <AdShareButton
          unitId={unit.id}
          title={unit.headline}
          placement={choice.placement}
          iconSize={16}
          strokeWidth={2.4}
          className="absolute bottom-2 right-9 h-7 w-7 text-white/80 transition-colors hover:bg-white/10 hover:text-white"
        />
        <button
          type="button"
          onClick={() => { setMenuLoaded(true); setMenuOpen(true); }}
          aria-label={t('adsMenuTitle')}
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          className="absolute bottom-2 right-2 flex h-7 w-7 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white"
        >
          <MoreHorizontal size={16} strokeWidth={2.4} />
        </button>
      </div>
      {menuLoaded && (
        <Suspense fallback={null}>
          <AdMenu choice={choice} viewerId={viewerId} open={menuOpen} onClose={() => setMenuOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}

export default ShortAdOverlay;
