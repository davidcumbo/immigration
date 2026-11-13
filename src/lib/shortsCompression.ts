/**
 * Video compression on the creator's device, before upload — Shorts, video stories and any
 * clip sent through the generic upload route.
 *
 * Workers cannot run a transcoder and Cloudflare's Media Transformations was measured
 * against this catalogue and ruled out (60-second cap, internal errors on the larger
 * sources, output bigger than its input and with the index at the END of the file). So the
 * one place a video can be made light is here, before it is sent — which is also the only
 * arrangement where the creator's own data plan benefits: a 70 MB camera clip leaves the
 * phone as roughly 10 MB.
 *
 * Two outcomes, decided from the file's real contents:
 *
 *   TRANSCODE  the frame is larger than the target, the bitrate is above what the size
 *              budget or mobile data allows, the frame rate is above 30, or the video is
 *              not H.264. Re-encoded with the platform's hardware encoder (WebCodecs).
 *   REPACKAGE  already light enough. The encoded samples are copied untouched into a new
 *              fast-start, non-fragmented MP4 — no quality loss, and it takes milliseconds.
 *              This is what turns a fragmented or index-at-the-end file into one every
 *              player starts instantly, and it needs no encoder at all.
 *
 * THE SIZE BUDGET DRIVES QUALITY. A caller with a byte limit passes it as `maxBytes`, and
 * the bitrate — and, below certain bitrates, the resolution — is chosen so the result fits.
 * That is what lets a long video be accepted at all: the limit that matters to the platform
 * is megabytes, and a thirty-minute clip can meet it by being smaller on screen rather than
 * by being refused.
 *
 * NOTHING HERE IS A SECURITY CONTROL. The Worker re-measures the uploaded bytes and rejects
 * anything outside the delivery profile, so skipping or defeating this step gets a client
 * nothing but a refused upload.
 *
 * The library is imported dynamically: it is only ever needed by someone publishing, and
 * must not weigh on the bundle of everyone who is just watching.
 */

import { SHORTS_DELIVERY } from './shortsConfig';
import { uploadVideoShortSideCap } from './dataUsage';

export interface CompressionPlan {
  mode: 'transcode' | 'repackage';
  width: number;
  height: number;
  videoBitrate: number;
  frameRate: number | null;
  /**
   * False when even the smallest acceptable picture cannot fit the byte budget — the video
   * is simply too long for the limit, and the caller says so instead of uploading something
   * that will be refused.
   */
  fits: boolean;
}

export interface SourceVideoFacts {
  /** Display dimensions, i.e. after rotation metadata is applied. */
  width: number;
  height: number;
  codec: string | null;
  /** Bits per second of the video track alone; 0 when it could not be measured. */
  averageBitrate: number;
  frameRate: number;
  /** Seconds. Only needed when a byte budget is given. */
  durationSeconds?: number;
  hasAudio?: boolean;
}

export interface PreparedShort {
  file: File;
  mode: CompressionPlan['mode'] | 'original';
  sourceBytes: number;
  outputBytes: number;
  /**
   * Set when the video SHOULD have been re-encoded and was not — no usable encoder on this
   * device, or the encode failed. The reason is technical, kept for diagnosis; what matters
   * to the caller is that the file may still be over its limits.
   */
  notCompressed?: string;
  /** The plan judged the video too long to fit the byte budget at any acceptable quality. */
  exceedsBudget?: boolean;
}

/**
 * The picture sizes a video steps down through as its bitrate budget shrinks, with the
 * lowest video bitrate at which each still looks acceptable. Below the last one there is no
 * setting worth uploading.
 */
const QUALITY_LADDER = Object.freeze([
  { shortSide: 720, minBitrate: 1_100_000 },
  { shortSide: 540, minBitrate: 650_000 },
  { shortSide: 432, minBitrate: 400_000 },
  { shortSide: 360, minBitrate: 220_000 },
]);

/** What the audio track is assumed to cost when working a byte budget back into a bitrate. */
const AUDIO_BUDGET_BITRATE = 128_000;
/** Container overhead and encoder overshoot: the budget is aimed at, not grazed. */
const BUDGET_SAFETY = 0.92;

const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);

/**
 * Decides what to do with a source, and the exact output shape if it is re-encoded.
 * Pure — the whole policy is here, so it is tested without a browser or a video.
 */
export function planCompression(
  source: SourceVideoFacts, limits: { maxBytes?: number; maxShortSide?: number } = {},
): CompressionPlan {
  const sourceShort = Math.min(source.width, source.height);
  const sourceLong = Math.max(source.width, source.height);
  const fullFrame = SHORTS_DELIVERY.maxShortSide * SHORTS_DELIVERY.maxLongSide;

  // The bitrate a byte budget leaves for the picture, if there is a budget at all.
  let budgetBitrate = Infinity;
  if (limits.maxBytes && source.durationSeconds && source.durationSeconds > 0) {
    const total = (limits.maxBytes * 8 * BUDGET_SAFETY) / source.durationSeconds;
    budgetBitrate = total - (source.hasAudio === false ? 0 : AUDIO_BUDGET_BITRATE);
  }

  // Step down the ladder until the picture is one the budget can actually pay for.
  let rung = QUALITY_LADDER[0];
  for (const candidate of QUALITY_LADDER) {
    rung = candidate;
    if (budgetBitrate >= candidate.minBitrate) break;
  }
  if (limits.maxShortSide && limits.maxShortSide > 0) {
    const capped = QUALITY_LADDER.find((candidate) => candidate.shortSide <= limits.maxShortSide!)
      ?? QUALITY_LADDER[QUALITY_LADDER.length - 1];
    if (capped.shortSide < rung.shortSide) rung = capped;
  }
  const fits = budgetBitrate >= rung.minBitrate;

  // Never upscale: a 360p clip stays 360p. Only ever shrink, to the chosen rung.
  const longSideLimit = Math.round(rung.shortSide * (SHORTS_DELIVERY.maxLongSide / SHORTS_DELIVERY.maxShortSide));
  const scale = Math.min(1, rung.shortSide / sourceShort, longSideLimit / sourceLong);
  const width = even(source.width * scale);
  const height = even(source.height * scale);

  // Bitrate follows the pixel count, sub-linearly: half the pixels need rather more than
  // half the bits to look the same. Then the budget caps it.
  const byPixels = Math.max(
    SHORTS_DELIVERY.minVideoBitrate,
    SHORTS_DELIVERY.videoBitrate * Math.pow((width * height) / fullFrame, 0.75),
  );
  const videoBitrate = Math.round(Math.max(
    Math.min(byPixels, budgetBitrate), Math.min(rung.minBitrate, byPixels),
  ));

  const tooLarge = scale < 1;
  const tooFast = source.frameRate > SHORTS_DELIVERY.maxFrameRate + 1;
  const wrongCodec = source.codec !== 'avc';
  // An unmeasurable bitrate is treated as too high: the server will measure it for real,
  // and guessing "fine" here is how an oversized file would get as far as a refused upload.
  // With a budget, "too heavy" also means heavier than the budget allows.
  const tooHeavy = !(source.averageBitrate > 0)
    || source.averageBitrate > Math.min(SHORTS_DELIVERY.passthroughMaxBitrate, budgetBitrate);

  return {
    mode: tooLarge || tooFast || wrongCodec || tooHeavy ? 'transcode' : 'repackage',
    width,
    height,
    videoBitrate,
    frameRate: tooFast ? SHORTS_DELIVERY.maxFrameRate : null,
    fits,
  };
}

export interface PrepareVideoOptions {
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
  /** Byte limit the result must meet; quality is lowered until it does. */
  maxBytes?: number;
  /** Short side cap. Absent means the normal delivery target. */
  maxShortSide?: number;
}

/**
 * The same preparation under the name every OTHER video upload uses — video stories and the
 * generic upload route. One pipeline, one profile: a clip is the same thing to a phone
 * whether it was posted as a Short, a story or an attachment.
 */
export function prepareVideoForDelivery(file: File, options: PrepareVideoOptions = {}): Promise<PreparedShort> {
  return prepareShortForUpload(file, options);
}

/**
 * Fetches the encoder library ahead of time. The editor calls it as soon as a video is chosen:
 * publishing then carries on in the background, and by the time it needs the library the
 * creator may have left the screen — or lost the network, when a failed download would cost
 * the whole job (and, through the stale-chunk recovery, a page reload).
 */
export function preloadShortCompression(): Promise<void> {
  return import('mediabunny').then(() => undefined, () => undefined);
}

export class ShortCompressionCancelled extends Error {
  constructor() {
    super('compression cancelled');
    this.name = 'ShortCompressionCancelled';
  }
}

const describe = (error: unknown) =>
  (error instanceof Error ? `${error.name}: ${error.message}` : String(error)).slice(0, 160);

/**
 * Turns the picked file into the delivery profile.
 *
 * Never throws for a file it merely could not improve: a browser without a video encoder,
 * or a source the library cannot read, falls back first to a lossless repackage and then to
 * the original file — and says so in `notCompressed`, so the caller can tell the creator
 * why a heavy video is still heavy instead of leaving them with an unexplained refusal. The
 * server's verdict on whatever is uploaded is what counts.
 */
export async function prepareShortForUpload(
  file: File,
  options: PrepareVideoOptions = {},
): Promise<PreparedShort> {
  const { onProgress, signal, maxBytes } = options;
  const original = (notCompressed?: string): PreparedShort => ({
    file, mode: 'original', sourceBytes: file.size, outputBytes: file.size, notCompressed,
  });
  if (signal?.aborted) throw new ShortCompressionCancelled();

  let lib: typeof import('mediabunny');
  try {
    lib = await import('mediabunny');
  } catch (error) {
    return original(`library: ${describe(error)}`);
  }
  const {
    ALL_FORMATS, BlobSource, BufferTarget, Conversion, ConversionCanceledError, Input,
    Mp4OutputFormat, Output, canEncodeVideo,
  } = lib;

  const run = async (mode: CompressionPlan['mode'], plan: CompressionPlan): Promise<File> => {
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
    const dropped = conversion.discardedTracks.map((d) => `${d.track.type}:${d.reason}`).join(',');
    // A conversion that had to drop the picture is not a result.
    if (!conversion.isValid || !conversion.utilizedTracks.some((track) => track.type === 'video')) {
      throw new Error(`video track not usable (${dropped || 'invalid'})`);
    }
    const hadAudio = (await input.getPrimaryAudioTrack()) !== null;
    if (hadAudio && !conversion.utilizedTracks.some((track) => track.type === 'audio')) {
      // Silently publishing a clip without its sound would be worse than not compressing.
      throw new Error(`audio track not usable (${dropped})`);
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
    if (!buffer || buffer.byteLength === 0) throw new Error('empty output');
    return new File([buffer], 'short.mp4', { type: 'video/mp4' });
  };

  let plan: CompressionPlan;
  try {
    const probe = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    const track = await probe.getPrimaryVideoTrack();
    if (!track) return original('no video track');
    const stats = await track.computePacketStats(240);
    plan = planCompression({
      width: await track.getDisplayWidth(),
      height: await track.getDisplayHeight(),
      codec: track.codec,
      averageBitrate: stats.averageBitrate,
      frameRate: stats.averagePacketRate,
      durationSeconds: maxBytes ? await probe.computeDuration() : undefined,
      hasAudio: (await probe.getPrimaryAudioTrack()) !== null,
    }, { maxBytes, maxShortSide: options.maxShortSide ?? uploadVideoShortSideCap() });
  } catch (error) {
    return original(`probe: ${describe(error)}`);
  }

  // Why a re-encode that was called for did not happen, if it did not.
  let failure: string | undefined;
  const attempts: CompressionPlan['mode'][] = [];
  if (plan.mode === 'transcode') {
    const encodable = await canEncodeVideo('avc', {
      width: plan.width, height: plan.height, bitrate: plan.videoBitrate,
    }).catch(() => false);
    if (encodable) attempts.push('transcode');
    else failure = `no H.264 encoder for ${plan.width}x${plan.height}`;
  }
  // Always available as the fallback: it needs no encoder, and still fixes the container.
  attempts.push('repackage');

  for (const mode of attempts) {
    if (signal?.aborted) throw new ShortCompressionCancelled();
    try {
      const prepared = await run(mode, plan);
      onProgress?.(1);
      return {
        file: prepared, mode, sourceBytes: file.size, outputBytes: prepared.size,
        notCompressed: plan.mode === 'transcode' && mode !== 'transcode' ? failure : undefined,
        exceedsBudget: !plan.fits || undefined,
      };
    } catch (error) {
      if (error instanceof ShortCompressionCancelled) throw error;
      // Fall through to the next, cheaper attempt — remembering why the better one failed.
      if (mode === 'transcode') failure = `transcode: ${describe(error)}`;
      else failure = `${failure ? `${failure}; ` : ''}repackage: ${describe(error)}`;
    }
  }
  return { ...original(failure), exceedsBudget: !plan.fits || undefined };
}
