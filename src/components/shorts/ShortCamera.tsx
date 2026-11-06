import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Grid3x3, ImagePlus, Loader2, RefreshCcw, RotateCcw, Timer, Zap, ZapOff, X } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useScrollLock } from '../../lib/scrollLock';
import { cn } from '../../lib/utils';
import { canDeliverRecording, cameraDurationOptions, pickRecorderMimeType, recordedFileName } from '../../lib/shortsCamera';
import { requestUserMedia } from '../../lib/permissionAsk';

export interface RecordedClip {
  file: File;
  durationSeconds: number;
  width: number;
  height: number;
}

interface ShortCameraProps {
  /** The longest Short the platform accepts (shorts_settings), in seconds. */
  maxSeconds: number;
  onCaptured: (clip: RecordedClip) => void;
  /** Leave the camera for the device's gallery (the composer's file picker). */
  onPickFile: () => void;
  onClose: () => void;
}

type Status = 'starting' | 'ready' | 'countdown' | 'recording' | 'paused' | 'finishing' | 'denied' | 'unavailable';
type Facing = 'user' | 'environment';
const TIMERS = [0, 3, 10] as const;
const MIN_CLIP_MS = 1000;
/** Container query units (cqw/cqh): iOS 16 and later. Without them the grid covers the viewfinder. */
const CONTAINER_UNITS = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('width', '1cqw');

/**
 * The Shorts camera: record in the app, the way creators expect from TikTok — full screen,
 * flip, flash, countdown, grid, a duration limit and recording in parts (tap to pause, tap to
 * carry on). It is loaded only when someone opens the composer, and it adds no library: the
 * browser records (MediaRecorder) and the composer's existing pipeline turns the result into
 * the delivery profile before upload, exactly as it does for a file from the gallery.
 *
 * Effects, filters and music are deliberately absent: each would mean processing every frame
 * on the phone (or a licensed catalogue), which is weight this platform does not carry.
 */
export default function ShortCamera({ maxSeconds, onCaptured, onPickFile, onClose }: ShortCameraProps) {
  const { t } = useLanguage();
  useScrollLock(true, 'ShortCamera');

  const durations = cameraDurationOptions(maxSeconds);
  // One minute by default: long enough for most takes, and 15 s is one tap away.
  const [limit, setLimit] = useState<number>(durations.includes(60) ? 60 : durations[durations.length - 1]);
  const [status, setStatus] = useState<Status>('starting');
  const [facing, setFacing] = useState<Facing>('user');
  const [torch, setTorch] = useState(false);
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [timer, setTimer] = useState<(typeof TIMERS)[number]>(0);
  const [countdown, setCountdown] = useState(0);
  const [grid, setGrid] = useState(false);
  // The camera's own frame size, so the grid can be drawn over the recorded frame alone.
  const [frame, setFrame] = useState<{ w: number; h: number } | null>(null);
  const gridFrame = CONTAINER_UNITS ? frame : null;
  const [elapsedMs, setElapsedMs] = useState(0);
  const [marks, setMarks] = useState<number[]>([]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const accumulatedRef = useRef(0);
  const segmentStartRef = useRef(0);
  const countdownRef = useRef<number | null>(null);
  const mimeType = useRef<string | null>(pickRecorderMimeType());
  // Asked once: can this browser turn what it records into H.264/AAC before upload?
  const deliverable = useRef<Promise<boolean> | null>(null);
  // Bumped by every open and by unmount: a camera that answers after the creator has moved on
  // (flipped again, closed the camera) is switched off at once instead of staying lit.
  const requestRef = useRef(0);

  const started = status === 'recording' || status === 'paused' || status === 'finishing' || marks.length > 0;
  const blocked = status === 'denied' || status === 'unavailable';

  const stopTracks = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const openCamera = useCallback(async (side: Facing) => {
    const request = ++requestRef.current;
    const type = mimeType.current;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined' || !type) {
      setStatus('unavailable');
      return;
    }
    setStatus('starting');
    stopTracks();
    deliverable.current ??= canDeliverRecording(type);
    const canDeliver = await deliverable.current;
    if (request !== requestRef.current) return;
    if (!canDeliver) {
      setStatus('unavailable');
      return;
    }
    try {
      const stream = await requestUserMedia({
        video: {
          facingMode: side,
          width: { ideal: 720 },
          height: { ideal: 1280 },
          aspectRatio: { ideal: 9 / 16 },
          frameRate: { ideal: 30, max: 30 },
        },
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      if (request !== requestRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      const track = stream.getVideoTracks()[0];
      const capabilities = (track?.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean };
      setTorchAvailable(Boolean(capabilities.torch));
      setTorch(false);
      setStatus('ready');
    } catch (error) {
      if (request !== requestRef.current) return;
      const name = error instanceof DOMException ? error.name : '';
      setStatus(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable');
    }
  }, [stopTracks]);

  useEffect(() => {
    void openCamera('user');
    return () => {
      requestRef.current += 1;
      if (countdownRef.current) window.clearInterval(countdownRef.current);
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.stop();
      }
      stopTracks();
    };
  }, [openCamera, stopTracks]);

  // The clock: light (ten times a second), and only while recording.
  useEffect(() => {
    if (status !== 'recording') return undefined;
    const id = window.setInterval(() => {
      const now = accumulatedRef.current + (performance.now() - segmentStartRef.current);
      setElapsedMs(now);
    }, 100);
    return () => window.clearInterval(id);
  }, [status]);

  const finish = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;
    if (recorder.state === 'recording') accumulatedRef.current += performance.now() - segmentStartRef.current;
    const totalMs = Math.min(accumulatedRef.current, limit * 1000);
    setStatus('finishing');
    recorder.onstop = () => {
      const type = (recorder.mimeType || mimeType.current || 'video/webm').split(';')[0];
      const blob = new Blob(chunksRef.current, { type });
      chunksRef.current = [];
      recorderRef.current = null;
      const video = videoRef.current;
      const settings = streamRef.current?.getVideoTracks()[0]?.getSettings();
      const width = video?.videoWidth || settings?.width || 720;
      const height = video?.videoHeight || settings?.height || 1280;
      stopTracks();
      onCaptured({
        file: new File([blob], recordedFileName(type), { type, lastModified: Date.now() }),
        durationSeconds: Math.max(1, Math.round(totalMs / 1000)),
        width,
        height,
      });
    };
    recorder.stop();
  }, [limit, onCaptured, stopTracks]);

  // Stop exactly at the chosen length, like the camera apps do.
  useEffect(() => {
    if (status === 'recording' && elapsedMs >= limit * 1000) finish();
  }, [status, elapsedMs, limit, finish]);

  const pause = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state !== 'recording') return;
    recorder.pause();
    accumulatedRef.current += performance.now() - segmentStartRef.current;
    setElapsedMs(accumulatedRef.current);
    setMarks((list) => [...list, accumulatedRef.current]);
    setStatus('paused');
  }, []);

  // Leaving the app (a call, the home screen) pauses the take instead of recording a black gap.
  useEffect(() => {
    const onHide = () => { if (document.hidden) pause(); };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [pause]);

  const record = useCallback(() => {
    const stream = streamRef.current;
    if (!stream || !mimeType.current) return;
    let recorder = recorderRef.current;
    if (!recorder) {
      recorder = new MediaRecorder(stream, {
        mimeType: mimeType.current,
        // Already close to the delivery profile, so the phone has little left to compress.
        videoBitsPerSecond: 2_500_000,
        audioBitsPerSecond: 128_000,
      });
      chunksRef.current = [];
      recorder.ondataavailable = (event) => { if (event.data.size > 0) chunksRef.current.push(event.data); };
      recorderRef.current = recorder;
      accumulatedRef.current = 0;
      recorder.start(1000);
    } else if (recorder.state === 'paused') {
      recorder.resume();
    }
    segmentStartRef.current = performance.now();
    setStatus('recording');
  }, []);

  const startWithTimer = useCallback(() => {
    if (!timer) {
      record();
      return;
    }
    setCountdown(timer);
    setStatus('countdown');
    let left: number = timer;
    countdownRef.current = window.setInterval(() => {
      left -= 1;
      if (left <= 0) {
        if (countdownRef.current) window.clearInterval(countdownRef.current);
        countdownRef.current = null;
        setCountdown(0);
        record();
      } else {
        setCountdown(left);
      }
    }, 1000);
  }, [timer, record]);

  const cancelCountdown = useCallback(() => {
    if (countdownRef.current) window.clearInterval(countdownRef.current);
    countdownRef.current = null;
    setCountdown(0);
    setStatus(recorderRef.current ? 'paused' : 'ready');
  }, []);

  const onShutter = useCallback(() => {
    if (status === 'recording') pause();
    else if (status === 'countdown') cancelCountdown();
    else if (status === 'ready' || status === 'paused') startWithTimer();
  }, [status, pause, cancelCountdown, startWithTimer]);

  /** Throws the take away and keeps the camera open. */
  const restart = useCallback(() => {
    if (!window.confirm(t('shortCameraDiscardTake'))) return;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.stop();
    }
    recorderRef.current = null;
    chunksRef.current = [];
    accumulatedRef.current = 0;
    setElapsedMs(0);
    setMarks([]);
    setStatus(streamRef.current ? 'ready' : 'starting');
  }, [t]);

  const close = useCallback(() => {
    if (started && !window.confirm(t('shortCameraDiscardTake'))) return;
    onClose();
  }, [started, onClose, t]);

  const flip = useCallback(() => {
    const next: Facing = facing === 'user' ? 'environment' : 'user';
    setFacing(next);
    void openCamera(next);
  }, [facing, openCamera]);

  const toggleTorch = useCallback(async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torch;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setTorch(next);
    } catch {
      setTorchAvailable(false);
    }
  }, [torch]);

  const limitMs = limit * 1000;
  const progress = Math.min(1, elapsedMs / limitMs);
  const seconds = Math.floor(elapsedMs / 1000);
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const durationLabel = (value: number) => (value >= 60 && value % 60 === 0 ? `${value / 60} min` : `${value} s`);
  const railButton = 'flex h-11 w-11 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-sm transition-opacity disabled:opacity-35 !p-0';

  return (
    <div className="fixed inset-0 z-[200] flex flex-col bg-black text-white" role="dialog" aria-modal="true" aria-label={t('shortCameraTitle')}
      data-testid="short-camera">
      {/* A size container, so the grid below can work out the shown frame's size in CSS. */}
      <div className="relative min-h-0 flex-1 overflow-hidden [container-type:size]">
        {/* The whole frame, never cropped: what is shown is exactly what is recorded, and
            exactly what viewers will see (shortFitMode is always contain). A cover preview
            hid the sides of a 9:16 take on a taller phone screen. */}
        <video
          ref={videoRef}
          className={cn('h-full w-full object-contain', facing === 'user' && '-scale-x-100')}
          onLoadedMetadata={(event) => {
            const { videoWidth: w, videoHeight: h } = event.currentTarget;
            setFrame(w > 0 && h > 0 ? { w, h } : null);
          }}
          muted
          playsInline
          autoPlay
        />

        {/* Thirds of the RECORDED frame: the same contain box as the video (as wide as the
            viewfinder allows at the frame's own shape, centred), not the black bands around
            it. Until the camera reports its size — or on a browser without container units
            (iOS before 16), where the width would be dropped — the whole viewfinder. */}
        {grid && (
          <div
            className={cn(
              'pointer-events-none absolute grid grid-cols-3 grid-rows-3',
              gridFrame ? 'left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2' : 'inset-0',
            )}
            style={gridFrame ? {
              width: `min(100cqw, calc(100cqh * ${gridFrame.w} / ${gridFrame.h}))`,
              aspectRatio: `${gridFrame.w} / ${gridFrame.h}`,
            } : undefined}
            aria-hidden="true"
            data-testid="short-camera-grid"
          >
            {Array.from({ length: 9 }, (_, i) => <span key={i} className="border border-white/20" />)}
          </div>
        )}

        {/* Progress of the take, with a mark where each part ends. */}
        <div className="absolute inset-x-3 top-[calc(env(safe-area-inset-top)+8px)] h-1 overflow-hidden rounded-full bg-white/25" aria-hidden="true">
          <div className="h-full bg-[#1d9bf0]" style={{ width: `${progress * 100}%` }} />
          {marks.map((mark) => (
            <span key={mark} className="absolute top-0 h-full w-0.5 bg-white" style={{ left: `${Math.min(100, (mark / limitMs) * 100)}%` }} />
          ))}
        </div>

        {/* Above every panel, so the camera can always be left. */}
        <div className="absolute inset-x-0 top-[calc(env(safe-area-inset-top)+20px)] z-10 flex items-start justify-between px-3">
          <button type="button" onClick={close} aria-label={t('close')} className={railButton}>
            <X size={24} />
          </button>
          {started && (
            <span className="rounded-full bg-black/45 px-3 py-1 text-sm font-bold tabular-nums" aria-live="off">{clock}</span>
          )}
          {/* The tools, top right like the camera apps. */}
          {!blocked && <div className="flex flex-col items-center gap-3">
            <button type="button" onClick={flip} disabled={started || status === 'starting'} aria-label={t('shortCameraFlip')} className={railButton}>
              <RefreshCcw size={22} />
            </button>
            {torchAvailable && (
              <button type="button" onClick={() => void toggleTorch()} aria-pressed={torch} aria-label={t('shortCameraFlash')} className={railButton}>
                {torch ? <Zap size={22} className="fill-white" /> : <ZapOff size={22} />}
              </button>
            )}
            <button type="button" onClick={() => setTimer(TIMERS[(TIMERS.indexOf(timer) + 1) % TIMERS.length])}
              aria-label={`${t('shortCameraTimer')}: ${timer ? `${timer} s` : t('shortCameraTimerOff')}`} className={cn(railButton, 'relative')}>
              <Timer size={22} />
              {timer > 0 && <span className="absolute -bottom-1 -right-1 rounded-full bg-[#1d9bf0] px-1.5 text-[10px] font-black text-black">{timer}s</span>}
            </button>
            <button type="button" onClick={() => setGrid((on) => !on)} aria-pressed={grid} aria-label={t('shortCameraGrid')} className={railButton}>
              <Grid3x3 size={22} />
            </button>
          </div>}
        </div>

        {status === 'countdown' && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-live="assertive">
            <span className="text-8xl font-black drop-shadow-lg">{countdown}</span>
          </div>
        )}

        {(status === 'starting' || status === 'finishing') && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/40" aria-live="polite">
            <Loader2 size={32} className="animate-spin" aria-label={t('shortCameraStarting')} />
          </div>
        )}

        {blocked && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black px-8 text-center" role="alert">
            <p className="text-base font-bold">{t(status === 'denied' ? 'shortCameraDenied' : 'shortCameraUnavailable')}</p>
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" onClick={onPickFile}
                className="inline-flex h-10 items-center gap-2 rounded-full bg-[#1d9bf0] px-5 text-sm !font-black !text-black">
                <ImagePlus size={16} aria-hidden="true" />{t('shortCameraUpload')}
              </button>
              {status === 'denied' && (
                <button type="button" onClick={() => void openCamera(facing)}
                  className="inline-flex h-10 items-center rounded-full border border-white/40 px-5 text-sm font-bold text-white">
                  {t('shortCameraRetry')}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Bottom: the lengths, then gallery · shutter · done. */}
        {!blocked && <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-4 px-4 pb-[calc(env(safe-area-inset-bottom)+20px)] pt-6">
          {!started && durations.length > 1 && (
            <div className="flex items-center gap-1 rounded-full bg-black/45 p-1 backdrop-blur-sm" role="radiogroup" aria-label={t('shortCameraLength')}>
              {durations.map((value) => (
                <button key={value} type="button" role="radio" aria-checked={limit === value} onClick={() => setLimit(value)}
                  className={cn('h-8 rounded-full px-3.5 text-sm !font-bold', limit === value ? 'bg-white !text-black' : '!text-white/85')}>
                  {durationLabel(value)}
                </button>
              ))}
            </div>
          )}
          {!started && status === 'ready' && <p className="rounded-full bg-black/45 px-3 py-1 text-xs font-semibold text-white">{t('shortCameraHint')}</p>}

          <div className="grid w-full max-w-sm grid-cols-3 items-center">
            <div className="flex justify-start">
              {started ? (
                <button type="button" onClick={restart} disabled={status === 'recording' || status === 'finishing'} aria-label={t('shortCameraRestart')} className={railButton}>
                  <RotateCcw size={22} />
                </button>
              ) : (
                <button type="button" onClick={onPickFile} className="flex flex-col items-center gap-1 !p-0 text-[11px] font-bold text-white">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-white/80 bg-white/10">
                    <ImagePlus size={20} aria-hidden="true" />
                  </span>
                  {t('shortCameraUpload')}
                </button>
              )}
            </div>
            <div className="flex justify-center">
              <button
                type="button"
                onClick={onShutter}
                disabled={!['ready', 'recording', 'paused', 'countdown'].includes(status)}
                aria-label={status === 'recording' ? t('shortCameraPause') : t('shortCameraRecord')}
                className="flex h-20 w-20 items-center justify-center rounded-full border-4 border-white !p-0 disabled:opacity-40"
              >
                <span className={cn(
                  'block bg-[#1d9bf0] transition-all duration-200',
                  status === 'recording' ? 'h-8 w-8 rounded-lg' : 'h-[60px] w-[60px] rounded-full',
                )} />
              </button>
            </div>
            <div className="flex justify-end">
              {started && elapsedMs >= MIN_CLIP_MS && (
                <button type="button" onClick={finish} disabled={status === 'finishing'} aria-label={t('shortCameraNext')}
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1d9bf0] !p-0 text-black">
                  <Check size={24} strokeWidth={3} />
                </button>
              )}
            </div>
          </div>
        </div>}
      </div>
    </div>
  );
}
