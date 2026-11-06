import { requestCurrentPosition, requestUserMedia, type PermissionAskContext } from './permissionAsk';

/**
 * The device's front camera and its location, the way every feature that takes them asks for them: behind HIMMIH TRIP's
 * own question (lib/permissionAsk.ts). Framework-free, so the compliance gate on immitrip.com and the bank-transfer
 * evidence in all three apps (lib/transferEvidenceCapture.ts) share one implementation.
 */

/** The front camera, video only. Rejects when the device has none, or when the member refused (NotAllowedError). */
export async function openFrontCamera(context?: PermissionAskContext): Promise<MediaStream> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
  return requestUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false }, context);
}

/**
 * The live frame of a playing video, centre-cropped to a square and mirrored like the preview the member sees, at most
 * `maxSide` pixels a side, as a JPEG. Null when the video has no frame yet.
 */
export function captureSquareFrame(video: HTMLVideoElement, maxSide = 1280, quality = 0.9): Promise<Blob | null> {
  if (!video.videoWidth || !video.videoHeight) return Promise.resolve(null);
  const crop = Math.min(video.videoWidth, video.videoHeight);
  const size = Math.min(crop, maxSide);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  ctx.translate(size, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(video, (video.videoWidth - crop) / 2, (video.videoHeight - crop) / 2, crop, crop, 0, 0, size, size);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality));
}

export interface DevicePosition {
  latitude: number;
  longitude: number;
  /** Metres, as the device reports it; null when it does not. */
  accuracy: number | null;
  /** When the device took the fix (ISO). */
  at: string;
}

/** Why a location could not be read: the member refused, the device could not tell, it took too long, or there is none. */
export type DevicePositionFailure = 'denied' | 'unavailable' | 'timeout' | 'unsupported';

/** One fix of the device's location; rejects with the failure's reason. */
export function locateDevice(options: PositionOptions, context?: PermissionAskContext): Promise<DevicePosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      reject('unsupported' satisfies DevicePositionFailure);
      return;
    }
    requestCurrentPosition(
      (position) => resolve({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
        at: new Date(position.timestamp || Date.now()).toISOString(),
      }),
      (error) => reject((error.code === error.PERMISSION_DENIED ? 'denied' : error.code === error.TIMEOUT ? 'timeout' : 'unavailable') satisfies DevicePositionFailure),
      options,
      context,
    );
  });
}
