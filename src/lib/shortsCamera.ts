/**
 * The Shorts camera's decisions, kept out of the component so they are tested without a
 * camera: which lengths to offer, which format to record in, and whether this browser can
 * turn a recording into the delivery profile at all.
 */

/** The lengths the camera offers, as the camera apps do. Never more than the platform accepts. */
const CAMERA_DURATIONS = [15, 60, 180] as const;

export function cameraDurationOptions(maxSeconds: number): number[] {
  const max = Math.floor(Number(maxSeconds) || 0);
  if (max <= 0) return [CAMERA_DURATIONS[0]];
  const options = CAMERA_DURATIONS.filter((value) => value <= max);
  return options.length > 0 ? options : [max];
}

/**
 * Recording formats, best first. MP4 with H.264 and AAC is already the delivery profile's
 * codecs, so the composer only has to repackage it — no re-encode on the phone. WebM is the
 * fallback for browsers that cannot record MP4; the composer then converts it to H.264/AAC
 * before upload, exactly as it would a file from the gallery. A WebM never reaches the server.
 */
export const RECORDER_MIME_TYPES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
] as const;

type IsTypeSupported = (type: string) => boolean;

const recorderSupport = (): IsTypeSupported | null =>
  typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function'
    ? null
    : (type) => MediaRecorder.isTypeSupported(type);

export function pickRecorderMimeType(isSupported: IsTypeSupported | null = recorderSupport()): string | null {
  if (!isSupported) return null;
  for (const type of RECORDER_MIME_TYPES) {
    try {
      if (isSupported(type)) return type;
    } catch {
      // A browser that throws on a codecs string simply does not support it.
    }
  }
  return null;
}

export function recordedFileName(type: string): string {
  return type.startsWith('video/mp4') ? 'short-camera.mp4' : 'short-camera.webm';
}

/** What the conversion before upload would need from this browser for a given recording format. */
export function recordingNeeds(mimeType: string, isSupported: IsTypeSupported | null = recorderSupport()) {
  const supports = (type: string) => {
    try {
      return Boolean(isSupported?.(type));
    } catch {
      return false;
    }
  };
  const mp4 = mimeType.startsWith('video/mp4');
  const plainMp4 = mp4 && !mimeType.includes('codecs');
  // Plain "video/mp4" leaves the codecs to the browser: H.264 only where it can record H.264
  // at all, and Opus beside it wherever it can put Opus in MP4 (Chrome without an AAC encoder).
  const recordsAvc = mp4 && (!plainMp4 || supports('video/mp4;codecs=avc1'));
  const recordsAac = mp4 && (mimeType.includes('mp4a')
    || (plainMp4 && !['video/mp4;codecs=opus', 'video/mp4;codecs=avc1,opus', 'video/mp4;codecs=vp9,opus'].some(supports)));
  return {
    avcEncoder: !recordsAvc,
    aacEncoder: !recordsAac,
  };
}

export interface EncoderProbe {
  avc: () => Promise<boolean>;
  aac: () => Promise<boolean>;
}

const webCodecsProbe: EncoderProbe = {
  avc: async () => {
    if (typeof VideoEncoder === 'undefined') return false;
    const result = await VideoEncoder.isConfigSupported({ codec: 'avc1.42001f', width: 720, height: 1280, bitrate: 2_000_000 });
    return Boolean(result.supported);
  },
  aac: async () => {
    if (typeof AudioEncoder === 'undefined') return false;
    const result = await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: 48_000, numberOfChannels: 2, bitrate: 128_000 });
    return Boolean(result.supported);
  },
};

/**
 * Whether a recording in `mimeType` can become an H.264/AAC MP4 on this device. Recording
 * three minutes that the server is bound to refuse would be the worst outcome, so a browser
 * that cannot convert is told up front to upload from the gallery instead. Any doubt (a
 * probe that throws) answers "no" — the gallery path always remains.
 */
export async function canDeliverRecording(
  mimeType: string,
  probe: EncoderProbe = webCodecsProbe,
  isSupported: IsTypeSupported | null = recorderSupport(),
): Promise<boolean> {
  const needs = recordingNeeds(mimeType, isSupported);
  try {
    if (needs.avcEncoder && !(await probe.avc())) return false;
    if (needs.aacEncoder && !(await probe.aac())) return false;
    return true;
  } catch {
    return false;
  }
}
