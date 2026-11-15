import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence } from 'motion/react';
import { Share2 } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { siteUrl } from '../../lib/platform';
import { cn } from '../../lib/utils';
import { ShareMenu } from '../ShareMenu';
import type { AdPlacement } from '../../lib/ads/types';

/**
 * The platform's share sheet (ShareMenu) for a sponsored unit — same system posts and Shorts
 * use. Shares the public ad page (`/publicidade/:id`), never the advertiser's external URL.
 */
export function adShareUrl(unitId: string, placement?: AdPlacement | null): string {
  const path = placement
    ? `/publicidade/${unitId}?p=${placement}`
    : `/publicidade/${unitId}`;
  return siteUrl(path);
}

export function AdShareButton({
  unitId,
  title,
  placement,
  className,
  iconSize = 18,
  strokeWidth,
  label,
}: {
  unitId: string;
  title: string;
  placement?: AdPlacement | null;
  className?: string;
  iconSize?: number;
  strokeWidth?: number;
  /** Accessible name; defaults to the shared `share` string. */
  label?: string;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const shareLabel = label ?? t('share') ?? 'Partilhar';

  return (
    <>
      <button
        type="button"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOpen(true);
        }}
        className={cn(
          'inline-flex items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground',
          className,
        )}
        aria-label={shareLabel}
        title={shareLabel}
      >
        <Share2 size={iconSize} strokeWidth={strokeWidth} />
      </button>
      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {open && (
            <ShareMenu
              url={adShareUrl(unitId, placement)}
              title={title}
              onClose={() => setOpen(false)}
            />
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
