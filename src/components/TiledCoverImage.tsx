import React from 'react';
import { cn } from '../lib/utils';

interface TiledCoverImageProps {
  src: string;
  alt?: string;
  className?: string;
  referrerPolicy?: React.ImgHTMLAttributes<HTMLImageElement>['referrerPolicy'];
  /** Above-the-fold cover (first feed card): loads eager/high-priority instead of lazy. */
  priority?: boolean;
}

function tileCountFor(width: number, height: number): number {
  const pixels = width * height;
  if (pixels <= 300_000) return 2;
  if (pixels <= 500_000) return 3;
  if (pixels <= 1_000_000) return 4;
  if (pixels <= 2_000_000) return 5;
  return 6;
}

function tilePlacement(count: number, index: number): React.CSSProperties {
  if (count === 1) return { gridColumn: 'span 6' };
  if (count === 2) return { gridColumn: 'span 3' };
  if (count === 3) return { gridColumn: 'span 2' };
  if (count === 4) return { gridColumn: 'span 3' };
  if (count === 5) return index < 3 ? { gridColumn: 'span 2' } : { gridColumn: 'span 3' };
  return { gridColumn: 'span 2' };
}

/**
 * Repeats the complete source photo as a compact gallery. Resolution chooses
 * between two and six tiles, while every layout fills the cover edge to edge.
 */
export const TiledCoverImage: React.FC<TiledCoverImageProps> = ({
  src,
  alt = '',
  className,
  referrerPolicy = 'no-referrer',
  priority = false,
}) => {
  const [naturalSize, setNaturalSize] = React.useState({ width: 0, height: 0 });
  const tileCount = naturalSize.width && naturalSize.height
    ? tileCountFor(naturalSize.width, naturalSize.height)
    : 1;
  const rows = tileCount > 3 ? 2 : 1;

  return (
    <div
      className={cn('grid h-full w-full grid-cols-6 gap-0 overflow-hidden bg-transparent p-0', className)}
      style={{ gridTemplateRows: 'repeat(' + rows + ', minmax(0, 1fr))' }}
    >
      {Array.from({ length: tileCount }, (_, index) => (
        <div
          key={index}
          className="relative min-h-0 min-w-0 overflow-hidden bg-surface-2"
          style={tilePlacement(tileCount, index)}
        >
          <img
            src={src}
            alt=""
            aria-hidden="true"
            referrerPolicy={referrerPolicy}
            loading={priority ? 'eager' : 'lazy'}
            decoding="async"
            className="absolute inset-0 h-full w-full scale-110 object-cover opacity-45 blur-sm"
          />
          <img
            src={src}
            alt={index === 0 ? alt : ''}
            aria-hidden={index === 0 ? undefined : true}
            referrerPolicy={referrerPolicy}
            loading={priority ? 'eager' : 'lazy'}
            decoding="async"
            onLoad={index === 0 ? (event) => {
              const image = event.currentTarget;
              setNaturalSize({ width: image.naturalWidth, height: image.naturalHeight });
            } : undefined}
            className="relative h-full w-full object-contain"
          />
        </div>
      ))}
    </div>
  );
};