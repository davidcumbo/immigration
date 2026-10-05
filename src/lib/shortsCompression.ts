/**
 * Shorts — compression on the creator's device, before upload.
 *
 * Workers cannot run a transcoder and Cloudflare's Media Transformations was measured
 * against this catalogue and ruled out (60-second cap, internal errors on the larger
 * sources, output bigger than its input and with the index at the END of the file). So the
 * one place a Short can be made light is here, before it is sent — which is also the only
 * arrangement where the creator's own data plan benefits: a 70 MB camera clip leaves the
 * phone as roughly 10 MB.
 *
 * Two outcomes, decided from the file's real contents:
 *
 *   TRANSCODE  the frame is larger than 720p, the bitrate is above what mobile data can
 *              pull in real time, the frame rate is above 30, or the video is not H.264.
 *              Re-encoded with the platform's hardware encoder (WebCodecs).
 *   REPACKAGE  already light enough. The encoded samples are copied untouched into a new
 *              fast-start, non-fragmented MP4 — no quality loss, and it takes milliseconds.
 *              This is what turns a fragmented or index-at-the-end file into one every
 *              player starts instantly, and it needs no encoder at all.
 *
 * NOTHING HERE IS A SECURITY CONTROL. The Worker re-measures the uploaded bytes and rejects
 * anything outside the delivery profile, so skipping or defeating this step gets a client
 * nothing but a refused upload.
 *
 * The library is imported dynamically: it is only ever needed by someone publishing, and
 * must not weigh on the bundle of everyone who is just watching.
 */

import { SHORTS_DELIVERY } from './shortsConfig';

export interface CompressionPlan {
  mode: 'transcode' | 'repackage';
  width: number;
  height: number;
  videoBitrate: number;
  frameRate: number | null;
}

export interface SourceVideoFacts {
  /** Display dimensions, i.e. after rotation metadata is applied. */
  width: number;
  height: number;
  codec: string | null;
  /** Bits per second of the video track alone; 0 when it could not be measured. */
  averageBitrate: number;
  frameRate: number;
}

export interface PreparedShort {
  file: File;
  mode: CompressionPlan['mode'] | 'original';
  sourceBytes: number;
  outputBytes: number;
}

const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);

/**
 * Decides what to do with a source, and the exact output shape if it is re-encoded.
 * Pure — the whole policy is here, so it is tested without a browser or a video.
 */
export function planCompression(source: SourceVideoFacts): CompressionPlan {
  const shortSide = Math.min(source.width, source.height);
  const longSide = Math.max(source.width, source.height);
  // Never upscale: a 360p clip stays 360p. Only ever shrink to fit the 720p box.
  const scale = Math.min(
    1,
    SHORTS_DELIVERY.maxShortSide / shortSide,
    SHORTS_DELIVERY.maxLongSide / longSide,
  );
  const width = even(source.width * scale);
  const height = even(source.height * scale);

  // Bitrate follows the pixel count, sub-linearly: half the pixels need rather more than
  // half the bits to look the same.
  const fullFrame = SHORTS_DELIVERY.maxShortSide * SHORTS_DELIVERY.maxLongSide;
  const videoBitrate = Math.round(Math.max(
    SHORTS_DELIVERY.minVideoBitrate,
    SHORTS_DELIVERY.videoBitrate * Math.pow((width * height) / fullFrame, 0.75),
  ));

  const tooLarge = scale < 1;
  const tooFast = source.frameRate > SHORTS_DELIVERY.maxFrameRate + 1;
  const wrongCodec = source.codec !== 'avc';
  // An unmeasurable bitrate is treated as too high: the server will measure it for real,
  // and guessing "fine" here is how an oversized file would get as far as a refused upload.
  const tooHeavy = !(source.averageBitrate > 0)
    || source.averageBitrate > SHORTS_DELIVERY.passthroughMaxBitrate;

  return {
    mode: tooLarge || tooFast || wrongCodec || tooHeavy ? 'transcode' : 'repackage',
    width,
    height,
    videoBitrate,
    frameRate: tooFast ? SHORTS_DELIVERY.maxFrameRate : null,
  };
}

/**
 * The same preparation under the name every OTHER video upload uses — video stories and the
 * generic upload route. One pipeline, one profile: a clip is the same thing to a phone
 * whether it was posted as a Short, a story or an attachment.
 */
export function prepareVideoForDelivery(
  file: File,
  options: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<PreparedShort> {
  return prepareShortForUpload(file, options);
}

export class ShortCompressionCancelled extends Error {
  constructor() {
    super('compression cancelled');
    this.name = 'ShortCompressionCancelled';
  }
}

/**
 * Turns the picked file into the delivery profile.
 *
 * Never throws for a file it merely could not improve: a browser without a video encoder,
 * or a source the library cannot read, falls back first to a lossless repackage and then to
 * the original file. The server's verdict on whatever is uploaded is what counts, and it
 * answers a file it will not serve with a message the composer shows as-is.
 */
export async function prepareShortForUpload(
  file: File,
  options: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<PreparedShort> {
  const { onProgress, signal } = options;
  const original: PreparedShort = {
    file, mode: 'original', sourceBytes: file.size, outputBytes: file.size,
  };
  if (signal?.aborted) throw new ShortCompressionCancelled();

  let lib: typeof import('mediabunny');
  try {
    lib = await import('mediabunny');
  } catch {
    return original;
  }
  const {
    ALL_FORMATS, BlobSource, BufferTarget, Conversion, ConversionCanceledError, Input,
    Mp4OutputFormat, Output, canEncodeVideo,
  } = lib;

  const run = async (mode: CompressionPlan['mode'], plan: CompressionPlan): Promise<File | null> => {
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    const target = new BufferTarget();
    const output = new Output({
      // 'in-memory' is what puts the index FIRST. The alternative layouts are exactly the
      // two this pipeline exists to remove: index-at-the-end and fragmented.
      format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
      target,
    });
    const conversion = await Conversion.init({
      input,
      output,
      showWarnings: false,
      video: mode === 'transcode'
        ? {
            codec: 'avc',
            width: plan.width,
            height: plan.height,
            fit: 'contain',
            bitrate: plan.videoBitrate,
            keyFrameInterval: SHORTS_DELIVERY.keyFrameIntervalSeconds,
            // Rotation is baked into the pixels. A player that ignores the rotation flag
            // (and the server's own dimension check) then cannot see the frame sideways.
            allowTransformationMetadata: false,
            forceTranscode: true,
            ...(plan.frameRate ? { frameRate: plan.frameRate } : {}),
          }
        : {},
      // AAC is copied as-is; anything else is re-encoded to AAC where the browser can.
      audio: { codec: 'aac' },
    });
    // A conversion that had to drop the picture is not a result.
    if (!conversion.isValid || !conversion.utilizedTracks.some((track) => track.type === 'video')) {
      return null;
    }
    const hadAudio = (await input.getPrimaryAudioTrack()) !== null;
    if (hadAudio && !conversion.utilizedTracks.some((track) => track.type === 'audio')) {
      // Silently publishing a clip without its sound would be worse than not compressing.
      return null;
    }

    conversion.onProgress = (fraction) => onProgress?.(Math.min(1, Math.max(0, fraction)));
    const onAbort = () => { void conversion.cancel(); };
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      await conversion.execute();
    } catch (error) {
      if (error instanceof ConversionCanceledError || signal?.aborted) throw new ShortCompressionCancelled();
      throw error;
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
    const buffer = target.buffer;
    if (!buffer || buffer.byteLength === 0) return null;
    return new File([buffer], 'short.mp4', { type: 'video/mp4' });
  };

  let plan: CompressionPlan;
  try {
    const probe = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    const track = await probe.getPrimaryVideoTrack();
    if (!track) return original;
    const stats = await track.computePacketStats(240);
    plan = planCompression({
      width: await track.getDisplayWidth(),
      height: await track.getDisplayHeight(),
      codec: track.codec,
      averageBitrate: stats.averageBitrate,
      frameRate: stats.averagePacketRate,
    });
  } catch {
    return original;
  }

  const attempts: CompressionPlan['mode'][] = [];
  if (plan.mode === 'transcode') {
    const encodable = await canEncodeVideo('avc', {
      width: plan.width, height: plan.height, bitrate: plan.videoBitrate,
    }).catch(() => false);
    if (encodable) attempts.push('transcode');
  }
  // Always available as the fallback: it needs no encoder, and still fixes the container.
  attempts.push('repackage');

  for (const mode of attempts) {
    if (signal?.aborted) throw new ShortCompressionCancelled();
    try {
      const prepared = await run(mode, plan);
      if (prepared) {
        onProgress?.(1);
        return { file: prepared, mode, sourceBytes: file.size, outputBytes: prepared.size };
      }
    } catch (error) {
      if (error instanceof ShortCompressionCancelled) throw error;
      // Fall through to the next, cheaper attempt.
    }
  }
  return original;
}
