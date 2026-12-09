import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ZoomIn, ZoomOut, Move, Check, X, RotateCcw } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { CropAspect, cropRatioLabel } from '../lib/imageCropPresets';
import { mediaSrc } from '../lib/platform';

interface ImageCropperModalProps {
  imageFile: File;
  /**
   * The shape of the container this image will be displayed in — 16/9, 1, 9/16 — or
   * 'original' for a surface that renders images at their natural shape. In 'original'
   * mode the frame adopts the photo's own ratio, so the user reframes and zooms without
   * anything being cut off by default.
   */
  aspectRatio: CropAspect;
  targetWidth?: number; // default 1200; ignored when aspectRatio is 'original'
  targetHeight?: number; // default 675; ignored when aspectRatio is 'original'
  /** 'original' mode only: longest output edge, so a 12MP phone photo still shrinks. */
  maxDimension?: number;
  onCrop: (croppedFile: File) => void;
  onCancel: () => void;
}

export function ImageCropperModal({
  imageFile,
  aspectRatio,
  targetWidth = 1200,
  targetHeight = 675,
  maxDimension = 2000,
  onCrop,
  onCancel,
}: ImageCropperModalProps) {
  const { t } = useLanguage();
  const [imageUrl, setImageUrl] = useState<string>('');
  const [zoom, setZoom] = useState<number>(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  /** Pixel frame size — Safari can fail dual-% cover boxes; preview uses the same px math as crop. */
  const [framePx, setFramePx] = useState<{ width: number; height: number } | null>(null);

  // The ratio the crop frame actually uses. Fixed presets impose theirs; 'original'
  // borrows the photo's, which is only known once the file has decoded.
  const frameAspect = aspectRatio === 'original'
    ? (natural ? natural.width / natural.height : 1)
    : aspectRatio;

  // The canvas the crop is rendered into. 'original' keeps the source resolution,
  // capped so a huge upload doesn't sail through untouched.
  const output = useMemo(() => {
    if (aspectRatio !== 'original') return { width: targetWidth, height: targetHeight };
    if (!natural) return null;
    const scale = Math.min(1, maxDimension / Math.max(natural.width, natural.height));
    return {
      width: Math.max(1, Math.round(natural.width * scale)),
      height: Math.max(1, Math.round(natural.height * scale)),
    };
  }, [aspectRatio, targetWidth, targetHeight, maxDimension, natural]);

  const ratioLabel = output
    ? cropRatioLabel({ aspectRatio, targetWidth: output.width, targetHeight: output.height })
    : null;

  // Load image file into an object URL
  useEffect(() => {
    const url = URL.createObjectURL(imageFile);
    setImageUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [imageFile]);

  // Measure the crop frame in pixels so the cover preview never relies on dual %.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => {
      const width = el.clientWidth;
      const height = el.clientHeight;
      if (width > 0 && height > 0) setFramePx({ width, height });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [frameAspect, imageUrl]);

  // Handle image load to center it and compute aspect ratio
  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    if (img.naturalWidth && img.naturalHeight) {
      setNatural({ width: img.naturalWidth, height: img.naturalHeight });
    }
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  };

  // Drag handlers
  const handleStart = (clientX: number, clientY: number) => {
    setIsDragging(true);
    setDragStart({
      x: clientX - offset.x,
      y: clientY - offset.y,
    });
  };

  const handleMove = (clientX: number, clientY: number) => {
    if (!isDragging) return;
    
    // We can constrain the panning so the image doesn't go completely out of the crop window.
    // However, letting the user arrange freely gives the most control.
    setOffset({
      x: clientX - dragStart.x,
      y: clientY - dragStart.y,
    });
  };

  const handleEnd = () => {
    setIsDragging(false);
  };

  // Mouse event wrappers
  const onMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    handleStart(e.clientX, e.clientY);
  };

  const onMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;
    e.preventDefault();
    handleMove(e.clientX, e.clientY);
  };

  // Touch event wrappers
  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      handleStart(e.touches[0].clientX, e.touches[0].clientY);
    }
  };

  const onTouchMove = (e: React.TouchEvent) => {
    if (!isDragging) return;
    if (e.touches.length === 1) {
      handleMove(e.touches[0].clientX, e.touches[0].clientY);
    }
  };

  // Reset adjustments
  const handleReset = () => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  };

  // Crop calculation and save
  const handleConfirmCrop = () => {
    if (!imageRef.current || !containerRef.current || !output) return;

    const { width: outWidth, height: outHeight } = output;
    const img = imageRef.current;
    const viewRect = containerRef.current.getBoundingClientRect();

    const viewWidth = viewRect.width;
    const viewHeight = viewRect.height;

    // Base dimensions mapping
    const imgAspect = img.naturalWidth / img.naturalHeight;
    const cropAspect = frameAspect;

    let baseWidth = viewWidth;
    let baseHeight = viewHeight;

    if (imgAspect > cropAspect) {
      // Image is wider than crop box
      baseHeight = viewHeight;
      baseWidth = viewHeight * imgAspect;
    } else {
      // Image is taller than crop box
      baseWidth = viewWidth;
      baseHeight = viewWidth / imgAspect;
    }

    // Scale factor from screen viewport to high-res target canvas
    const S = outWidth / viewWidth;

    const canvas = document.createElement('canvas');
    canvas.width = outWidth;
    canvas.height = outHeight;
    const ctx = canvas.getContext('2d');

    if (!ctx) return;

    // Fill background (just in case)
    ctx.fillStyle = '#0a0a0b';
    ctx.fillRect(0, 0, outWidth, outHeight);

    ctx.save();
    // 1. Move origin to the center of the crop canvas
    ctx.translate(outWidth / 2, outHeight / 2);
    // 2. Apply scaled offsets
    ctx.translate(offset.x * S, offset.y * S);
    // 3. Apply zoom
    ctx.scale(zoom, zoom);

    // 4. Draw image centered
    const drawW = baseWidth * S;
    const drawH = baseHeight * S;
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    // Convert canvas to File and callback. The canvas always encodes JPEG, so the name
    // has to lose the source extension too: the Worker keys the stored object off the
    // filename (extFromName), and Supabase Storage derives its path extension the same
    // way — a "photo.png" holding JPEG bytes would be served under the wrong type.
    canvas.toBlob(
      (blob) => {
        if (blob) {
          const baseName = imageFile.name.replace(/\.[^./\\]+$/, '') || 'image';
          const croppedFile = new File([blob], `${baseName}.jpg`, {
            type: 'image/jpeg',
            lastModified: Date.now(),
          });
          onCrop(croppedFile);
        }
      },
      'image/jpeg',
      0.9
    );
  };

  const imageAspect = natural ? natural.width / natural.height : frameAspect;
  const isWider = imageAspect > frameAspect;
  // Prefer pixel cover box (Safari-safe). Fall back to % only before the first measure.
  const coverBox =
    framePx && framePx.width > 0 && framePx.height > 0
      ? isWider
        ? { width: framePx.height * imageAspect, height: framePx.height }
        : { width: framePx.width, height: framePx.width / imageAspect }
      : null;
  const imgWidthStyle = coverBox ? coverBox.width : isWider ? `${(imageAspect / frameAspect) * 100}%` : '100%';
  const imgHeightStyle = coverBox ? coverBox.height : isWider ? '100%' : `${(frameAspect / imageAspect) * 100}%`;

  return (
    <div className="fixed inset-0 z-[200] bg-black/90 backdrop-blur-sm flex flex-col items-center justify-center p-4">
      <div className="ui-card ui-card--flush ui-liquid-dialog w-full max-w-2xl flex flex-col">
        {/* Modal Header */}
        <div className="p-4 border-b border-surface-2 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-semibold text-accent">{t('organiseCropImage')}</span>
            {/* The shape being framed to, so the ratio is never a surprise after upload.
                Digits and a colon read the same in all four languages. */}
            <span className="ui-chip ui-chip--sm font-mono">
              {ratioLabel ?? 'Original'}
            </span>
          </div>
          <button
            onClick={onCancel}
            className="p-1 hover:bg-surface-2 text-muted-foreground hover:text-foreground rounded-sm transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        {/* Crop Viewport Box */}
        <div className="p-6 flex flex-col items-center justify-center">
          <p className="ui-row-desc mb-4 flex items-center gap-1.5">
            <Move size={12} className="text-accent" />
            {t('dragToAdjustPhoto')}
          </p>

          {/* Outer container to bound the overflow/background image with transparent mask walls.
              Its own ratio is fixed at 4/3, which is what lets the frame below decide whether
              width or height is its limiting edge without having to measure anything. */}
          <div className="w-full max-w-lg aspect-[4/3] p-3 bg-[#050506] border border-surface-2 rounded-sm flex items-center justify-center overflow-hidden relative">

            {/* Aspect-ratio parent container (not overflow-hidden!). A frame narrower than the
                4/3 box — a 9:16 story, a portrait document — is bounded by the height instead,
                so it never gets clipped by the mask walls. */}
            <div
              ref={containerRef}
              style={{ aspectRatio: frameAspect }}
              className={`relative cursor-move select-none z-10 ${
                frameAspect < 4 / 3 ? 'h-full w-auto' : 'w-full max-w-md'
              }`}
              onMouseDown={onMouseDown}
              onMouseMove={onMouseMove}
              onMouseUp={handleEnd}
              onMouseLeave={handleEnd}
              onTouchStart={onTouchStart}
              onTouchMove={onTouchMove}
              onTouchEnd={handleEnd}
            >
              {/* Layer 1: Out-of-bounds dimmed image (overflow-visible) */}
              <div className="absolute inset-0 pointer-events-none select-none opacity-30 overflow-visible flex items-center justify-center">
                {imageUrl && (
                  <img
                    src={mediaSrc(imageUrl)}
                    alt={t('outOfBoundsPreviewAlt')}
                    style={{
                      width: imgWidthStyle,
                      height: imgHeightStyle,
                      objectFit: 'cover',
                      transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
                      transformOrigin: 'center center',
                    }}
                    className="max-w-none max-h-none pointer-events-none transition-transform duration-75 ease-out"
                  />
                )}
              </div>

              {/* Layer 2: Highlighted Crop Box (overflow-hidden) */}
              <div className="absolute inset-0 bg-transparent border-2 border-dashed border-accent rounded-sm overflow-hidden z-20 pointer-events-none">
                <div className="absolute inset-0 flex items-center justify-center">
                  {imageUrl && (
                    <img
                      ref={imageRef}
                      src={mediaSrc(imageUrl)}
                      alt={t('toCropAlt')}
                      onLoad={handleImageLoad}
                      style={{
                        width: imgWidthStyle,
                        height: imgHeightStyle,
                        objectFit: 'cover',
                        transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
                        transformOrigin: 'center center',
                      }}
                      className="max-w-none max-h-none pointer-events-none transition-transform duration-75 ease-out"
                    />
                  )}
                </div>

                {/* Viewfinder Grid lines ("delimitações corretas") */}
                <div className="absolute inset-0 pointer-events-none flex flex-col justify-between">
                  <div className="border-b border-dashed border-white/25 h-1/3 w-full" />
                  <div className="border-b border-dashed border-white/25 h-1/3 w-full" />
                </div>
                <div className="absolute inset-0 pointer-events-none flex justify-between">
                  <div className="border-r border-dashed border-white/25 w-1/3 h-full" />
                  <div className="border-r border-dashed border-white/25 w-1/3 h-full" />
                </div>
              </div>

              {/* Layer 3: Corner Indicators & UI (above the crop box, z-30) */}
              <div className="absolute inset-0 pointer-events-none z-30">
                <div className="absolute top-0 left-0 w-3 h-3 border-t-2 border-l-2 border-accent" />
                <div className="absolute top-0 right-0 w-3 h-3 border-t-2 border-r-2 border-accent" />
                <div className="absolute bottom-0 left-0 w-3 h-3 border-b-2 border-l-2 border-accent" />
                <div className="absolute bottom-0 right-0 w-3 h-3 border-b-2 border-r-2 border-accent" />
              </div>
            </div>
          </div>
        </div>

        {/* Controls Panel */}
        <div className="p-5 border-t border-surface-2 space-y-4">
          {/* Zoom Control Slider */}
          <div className="flex items-center gap-4">
            <span className="text-sm font-semibold text-muted-foreground min-w-[40px]">{t('zoomLabelPlain')}</span>
            <ZoomOut size={14} className="text-muted-foreground" />
            <input
              type="range"
              min="1"
              max="4"
              step="0.05"
              value={zoom}
              onChange={(e) => setZoom(parseFloat(e.target.value))}
              className="flex-1 h-1 bg-surface-2 rounded-lg appearance-none cursor-pointer accent-accent"
            />
            <ZoomIn size={14} className="text-muted-foreground" />
            <span className="text-xs font-mono text-muted-foreground font-bold w-12 text-right">
              {Math.round(zoom * 100)}%
            </span>
          </div>

          {/* Action buttons */}
          <div className="flex justify-between items-center pt-2">
            <button
              onClick={handleReset}
              className="ui-pill ui-pill--keep-label hover:text-foreground flex items-center gap-1.5 transition-colors"
            >
              <RotateCcw size={12} />
              <span>{t('resetBtn')}</span>
            </button>

            <div className="flex gap-3">
              <button
                onClick={onCancel}
                className="ui-pill ui-pill--keep-label transition-colors"
              >
                {t('cancel')}
              </button>
              <button
                onClick={handleConfirmCrop}
                className="ui-pill ui-pill--primary ui-pill--keep-label flex items-center gap-1.5 hover:opacity-95 transition-all"
              >
                <Check size={12} />
                <span>{t('cropAndApply')}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
