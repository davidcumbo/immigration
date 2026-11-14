import { cryptoQrSrc } from '../../lib/cryptoQr';

/** The network's QR, or the empty frame when that network has no bundled picture yet. */
export function CryptoQrFrame({ asset, label }: { asset: string | null; label: string }) {
  const src = cryptoQrSrc(asset);
  if (!src) {
    return (
      <div
        className="flex h-28 w-28 shrink-0 items-center justify-center rounded-sm border border-dashed border-border bg-input px-2 text-center text-[10px] font-bold leading-tight text-muted-foreground"
        role="img"
        aria-label={label}
      >
        {label}
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={label}
      width={112}
      height={112}
      className="h-28 w-28 shrink-0 rounded-sm border border-border bg-white object-contain"
    />
  );
}
