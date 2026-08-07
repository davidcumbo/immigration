import React from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';
import type { TrackingMode } from '../../spatial-engine';

/**
 * Non-blocking indicator of how the device is currently tracking. Replaces the
 * old "no compass" error: a degraded mode is information, not a failure, so
 * this never blocks or interrupts.
 */
const MODE_STYLE: Record<Exclude<TrackingMode, 'UNKNOWN'>, { dot: string; labelKey: string }> = {
  WEBXR:   { dot: 'bg-emerald-400', labelKey: 'trackingWebxr' },
  ARCORE:  { dot: 'bg-emerald-400', labelKey: 'trackingArcore' },
  ARKIT:   { dot: 'bg-emerald-400', labelKey: 'trackingArkit' },
  COMPASS: { dot: 'bg-emerald-400', labelKey: 'trackingCompass' },
  VISUAL:  { dot: 'bg-amber-300',   labelKey: 'trackingVisual' },
  RADAR:   { dot: 'bg-white/70',    labelKey: 'trackingRadar' },
};

export function TrackingBadge({ mode, className }: { mode: TrackingMode | null; className?: string }) {
  const { t } = useLanguage();
  if (!mode || mode === 'UNKNOWN') return null;

  const style = MODE_STYLE[mode];
  if (!style) return null;

  return (
    <div
      className={cn(
        'flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-black/60 border border-white/15',
        className
      )}
    >
      <span className={cn('w-1.5 h-1.5 rounded-full', style.dot)} />
      <span className="text-xs font-bold text-white/90">{t(style.labelKey)}</span>
    </div>
  );
}
