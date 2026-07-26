import React, { useState, useEffect, useRef } from 'react';
import { ZoomIn, ZoomOut, Move, Check, X, RotateCcw } from 'lucide-react';
import { motion } from 'motion/react';
import { useLanguage } from '../lib/LanguageContext';

interface ImageCropperModalProps {
  imageFile: File;
  aspectRatio: number; // e.g. 16/9 or 2/1
  targetWidth?: number; // default 1200
  targetHeight?: number; // default 675
  onCrop: (croppedFile: File) => void;
  onCancel: () => void;
}

export function ImageCropperModal({
  imageFile,
  aspectRatio,
  targetWidth = 1200,
  targetHeight = 675,
  onCrop,
  onCancel,
}: ImageCropperModalProps) {
  const { t } = useLanguage();
  const [imageUrl, setImageUrl] = useState<string>('');
  const [zoom, setZoom] = useState<number>(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [imageAspect, setImageAspect] = useState<number>(aspectRatio);

  const containerRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);

  // Load image file into an object URL
  useEffect(() => {
    const url = URL.createObjectURL(imageFile);
    setImageUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [imageFile]);

  // Handle image load to center it and compute aspect ratio
  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    if (img.naturalWidth && img.naturalHeight) {
      setImageAspect(img.naturalWidth / img.naturalHeight);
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
    if (!imageRef.current || !containerRef.current) return;

    const img = imageRef.current;
    const viewRect = containerRef.current.getBoundingClientRect();

    const viewWidth = viewRect.width;
    const viewHeight = viewRect.height;

    // Base dimensions mapping
    const imgAspect = img.naturalWidth / img.naturalHeight;
    const cropAspect = aspectRatio;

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
    const S = targetWidth / viewWidth;

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');

    if (!ctx) return;

    // Fill background (just in case)
    ctx.fillStyle = '#0a0a0b';
    ctx.fillRect(0, 0, targetWidth, targetHeight);

    ctx.save();
    // 1. Move origin to the center of the crop canvas
    ctx.translate(targetWidth / 2, targetHeight / 2);
    // 2. Apply scaled offsets
    ctx.translate(offset.x * S, offset.y * S);
    // 3. Apply zoom
    ctx.scale(zoom, zoom);

    // 4. Draw image centered
    const drawW = baseWidth * S;
    const drawH = baseHeight * S;
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    // Convert canvas to File and callback
    canvas.toBlob(
      (blob) => {
        if (blob) {
          const croppedFile = new File([blob], imageFile.name, {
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

  const isWider = imageAspect > aspectRatio;
  const imgWidthStyle = isWider ? `${(imageAspect / aspectRatio) * 100}%` : '100%';
  const imgHeightStyle = isWider ? '100%' : `${(aspectRatio / imageAspect) * 100}%`;

  return (
    <div className="fixed inset-0 z-[200] bg-black/90 backdrop-blur-sm flex flex-col items-center justify-center p-4">
      <div className="bg-background border border-surface-2 rounded-sm w-full max-w-2xl overflow-hidden shadow-2xl flex flex-col">
        {/* Modal Header */}
        <div className="p-4 border-b border-surface-2 bg-surface flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-accent">{t('organiseCropImage')}</span>
          </div>
          <button
            onClick={onCancel}
            className="p-1 hover:bg-surface-2 text-zinc-400 hover:text-foreground rounded-sm transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        {/* Crop Viewport Box */}
        <div className="p-6 bg-background flex flex-col items-center justify-center">
          <p className="text-sm font-semibold text-zinc-500 mb-4 flex items-center gap-1.5">
            <Move size={12} className="text-accent" />
            {t('dragToAdjustPhoto')}
          </p>

          {/* Outer container to bound the overflow/background image with transparent mask walls */}
          <div className="w-full max-w-lg aspect-[4/3] bg-[#050506] border border-surface-2 rounded-sm flex items-center justify-center overflow-hidden relative shadow-inner">
            
            {/* Aspect-ratio parent container (not overflow-hidden!) */}
            <div
              ref={containerRef}
              style={{ aspectRatio }}
              className="w-full max-w-md relative cursor-move select-none z-10"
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
                    src={imageUrl}
                    alt={t('outOfBoundsPreviewAlt')}
                    style={{
                      width: imgWidthStyle,
                      height: imgHeightStyle,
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
                      src={imageUrl}
                      alt={t('toCropAlt')}
                      onLoad={handleImageLoad}
                      style={{
                        width: imgWidthStyle,
                        height: imgHeightStyle,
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
        <div className="p-5 border-t border-surface-2 bg-background space-y-4">
          {/* Zoom Control Slider */}
          <div className="flex items-center gap-4">
            <span className="text-sm font-semibold text-muted-foreground min-w-[40px]">{t('zoomLabelPlain')}</span>
            <ZoomOut size={14} className="text-zinc-500" />
            <input
              type="range"
              min="1"
              max="4"
              step="0.05"
              value={zoom}
              onChange={(e) => setZoom(parseFloat(e.target.value))}
              className="flex-1 h-1 bg-surface-2 rounded-lg appearance-none cursor-pointer accent-accent"
            />
            <ZoomIn size={14} className="text-zinc-500" />
            <span className="text-sm font-mono text-zinc-400 font-bold w-12 text-right">
              {Math.round(zoom * 100)}%
            </span>
          </div>

          {/* Action buttons */}
          <div className="flex justify-between items-center pt-2">
            <button
              onClick={handleReset}
              className="px-3 py-2 bg-surface border border-surface-2 text-zinc-400 hover:text-foreground rounded-sm text-sm font-semibold flex items-center gap-1.5 transition-colors"
            >
              <RotateCcw size={12} />
              <span>{t('resetBtn')}</span>
            </button>

            <div className="flex gap-3">
              <button
                onClick={onCancel}
                className="px-4 py-2 bg-surface border border-border text-foreground text-sm font-semibold rounded-sm transition-colors"
              >
                {t('cancel')}
              </button>
              <button
                onClick={handleConfirmCrop}
                className="px-4 py-2 bg-accent border border-accent/20 text-accent-foreground text-sm font-semibold rounded-sm flex items-center gap-1.5 hover:opacity-95 transition-all shadow-lg shadow-md"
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
