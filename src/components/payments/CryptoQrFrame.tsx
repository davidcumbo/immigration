import { cryptoQrSrc } from '../../lib/cryptoQr';
import { mediaSrc } from '../../lib/platform';
import { cn } from '../../lib/utils';

/** The network's QR, or the empty frame when that network has no bundled picture yet. */
export function CryptoQrFrame({
  asset,
  label,
  size = 'sm',
}: {
  asset: string | null;
  label: string;
  /** sm = list thumbnail; lg = network detail so the code can be scanned. */
  size?: 'sm' | 'lg';
}) {
  const src = cryptoQrSrc(asset);
  const box = size === 'lg' ? 'h-56 w-56' : 'h-28 w-28';
  const px = size === 'lg' ? 224 : 112;
  if (!src) {
    return (
      <div
        className={cn(
          'flex shrink-0 items-center justify-center rounded-sm border border-dashed border-border bg-input px-2 text-center font-bold leading-tight text-muted-foreground',
          box,
          size === 'lg' ? 'text-xs' : 'text-[10px]',
        )}
        role="img"
        aria-label={label}
      >
        {label}
      </div>
    );
  }
  return (
    <img
      src={mediaSrc(src)}
      alt={label}
      width={px}
      height={px}
      className={cn('shrink-0 rounded-sm border border-border bg-white object-contain', box)}
    />
  );
}
