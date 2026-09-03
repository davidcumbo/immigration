import React, { useCallback, useRef, useState } from 'react';
import { ImageCropperModal } from './ImageCropperModal';
import { IMAGE_CROP_PRESETS, ImageCropPreset, ImageCropPresetName } from '../lib/imageCropPresets';

/**
 * One line to put the "Organizar & Cortar Imagem" step in front of any upload:
 *
 *   const { requestCrop, cropper } = useImageCropper();
 *   const file = await requestCrop(picked, 'avatar');
 *   if (!file) return;            // user cancelled
 *   ...upload(file)
 *   return <>{...}{cropper}</>    // render the modal somewhere in the tree
 *
 * The promise settles when the user confirms (the cropped File) or cancels (null), so
 * a call site keeps its existing shape — pick a file, get a file, upload it — instead of
 * every screen growing its own pending-file state, its own aspect ratio and its own copy
 * of the modal's wiring. Concurrent requests queue and are presented one at a time, which
 * is what makes multi-file pickers (accommodation galleries) work without extra code.
 *
 * Files the cropper cannot faithfully round-trip pass through untouched.
 */

// A canvas crop flattens an animated GIF to one frame and rasterises an SVG; neither is
// something a user asking to reframe a photo would expect to happen to their file.
const UNCROPPABLE_TYPES = ['image/gif', 'image/svg+xml'];

interface PendingCrop {
  id: number;
  file: File;
  preset: ImageCropPreset;
  resolve: (file: File | null) => void;
}

function resolvePreset(preset: ImageCropPresetName | ImageCropPreset): ImageCropPreset {
  return typeof preset === 'string' ? IMAGE_CROP_PRESETS[preset] : preset;
}

export function useImageCropper() {
  // The queue lives in refs so requestCrop can enqueue without depending on render
  // ordering — `current` is only the mirror React needs to draw the modal.
  const currentRef = useRef<PendingCrop | null>(null);
  const queueRef = useRef<PendingCrop[]>([]);
  const nextIdRef = useRef(0);
  const [current, setCurrent] = useState<PendingCrop | null>(null);

  const requestCrop = useCallback(
    (file: File, preset: ImageCropPresetName | ImageCropPreset): Promise<File | null> =>
      new Promise((resolve) => {
        if (!file.type?.startsWith('image/') || UNCROPPABLE_TYPES.includes(file.type)) {
          resolve(file);
          return;
        }
        const pending: PendingCrop = {
          id: nextIdRef.current++,
          file,
          preset: resolvePreset(preset),
          resolve,
        };
        if (currentRef.current) {
          queueRef.current.push(pending);
        } else {
          currentRef.current = pending;
          setCurrent(pending);
        }
      }),
    []
  );

  /**
   * Crops a batch one file after another, dropping the ones the user cancelled.
   * Returns the files to upload, in the order they were picked.
   */
  const requestCropMany = useCallback(
    async (files: File[], preset: ImageCropPresetName | ImageCropPreset): Promise<File[]> => {
      const accepted: File[] = [];
      for (const file of files) {
        const cropped = await requestCrop(file, preset);
        if (cropped) accepted.push(cropped);
      }
      return accepted;
    },
    [requestCrop]
  );

  const settle = useCallback((result: File | null) => {
    const finished = currentRef.current;
    currentRef.current = null;
    finished?.resolve(result);
    const next = queueRef.current.shift() ?? null;
    currentRef.current = next;
    setCurrent(next);
  }, []);

  // `key` on the id so a queued file gets a fresh modal rather than inheriting the
  // previous file's zoom and pan.
  const cropper = current ? (
    <ImageCropperModal
      key={current.id}
      imageFile={current.file}
      aspectRatio={current.preset.aspectRatio}
      targetWidth={current.preset.targetWidth}
      targetHeight={current.preset.targetHeight}
      maxDimension={current.preset.maxDimension}
      onCrop={(cropped) => settle(cropped)}
      onCancel={() => settle(null)}
    />
  ) : null;

  return { requestCrop, requestCropMany, cropper };
}
