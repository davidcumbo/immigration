import { useEffect, useRef, useState } from 'react';
import { decode } from 'blurhash';
import { mediaBlurhashUrl } from '../../lib/mediaVariants';
import { platformUrl } from '../../lib/platform';
import { cn } from '../../lib/utils';

/**
 * Paints a BlurHash under a media frame in ~20ms. Uses the colours of THIS image
 * (not a flat neutral gray). Same box / radius as the parent — no layout change.
 */
export function BlurhashPlaceholder({
  src,
  className,
  hash: hashProp,
}: {
  /** Canonical `/media/…` URL — fetches `uuid.blurhash` sidecar once. */
  src?: string | null;
  /** Known hash (from upload response); skips the sidecar fetch. */
  hash?: string | null;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hash, setHash] = useState<string | null>(hashProp ?? null);

  useEffect(() => {
    if (hashProp) {
      setHash(hashProp);
      return;
    }
    const url = mediaBlurhashUrl(src);
    if (!url) {
      setHash(null);
      return;
    }
    let cancelled = false;
    void fetch(platformUrl(url))
      .then((res) => (res.ok ? res.text() : null))
      .then((text) => {
        if (cancelled) return;
        const next = text?.trim();
        setHash(next && next.length >= 6 ? next : null);
      })
      .catch(() => {
        if (!cancelled) setHash(null);
      });
    return () => { cancelled = true; };
  }, [src, hashProp]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !hash) return;
    try {
      const width = 32;
      const height = 32;
      const pixels = decode(hash, width, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const imageData = ctx.createImageData(width, height);
      imageData.data.set(pixels);
      ctx.putImageData(imageData, 0, 0);
    } catch {
      /* invalid hash — leave blank; parent still shows the real image */
    }
  }, [hash]);

  if (!hash) return null;

  return (
    <canvas
      ref={canvasRef}
      width={32}
      height={32}
      aria-hidden
      className={cn('pointer-events-none absolute inset-0 h-full w-full object-cover', className)}
    />
  );
}
