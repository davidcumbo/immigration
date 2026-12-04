import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, ArrowRight, Check, Clock, Film, Globe, Hash, ImagePlus, Loader2, Play, Smartphone, Upload,
  Users, Video, Volume2, VolumeX, X, Zap,
} from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useAuth } from '../../lib/AuthContext';
import { SHORTS_FORMAT, formatShortDuration, shortFitMediaClass, shortFitMode } from '../../lib/shortsConfig';
import type { ShortsConfig } from '../../lib/shortsConfig';
import { ShortUploadError, inspectVideoFile } from '../../lib/shortsUpload';
import { preloadShortCompression, prepareShortForUpload } from '../../lib/shortsCompression';
import { enqueueShortPublish } from '../../lib/publishQueue/engine';
import { cn } from '../../lib/utils';
import { useArticleMentionComposer } from '../../hooks/useArticleMentionComposer';
import { Modal } from '../ui/Modal';
import { useScrollLock } from '../../lib/scrollLock';
import { Avatar } from '../Avatar';
import { MentionSuggest } from '../MentionSuggest';
import { ContentTagFields } from '../paths/ContentTagFields';
import { cleanRoutePhrase, hashtagsError, parseHashtags, routePhraseError } from '../../lib/paths/contentTags';
import type { RecordedClip } from './ShortCamera';
import { ShortMediaReflect } from './ShortMediaReflect';

// The camera is its own chunk, fetched only when someone actually opens it.
const ShortCamera = lazy(() => import('./ShortCamera'));

interface ShortComposerProps {
  config: ShortsConfig;
  onClose: () => void;
}

type Stage = 'camera' | 'pick' | 'details';
type Visibility = 'public' | 'followers';

const VISIBILITIES: readonly Visibility[] = ['public', 'followers'];
const MB = 1024 * 1024;

/** The browser can open a camera and record from it. Whether it can also convert is asked by the camera. */
const canRecord = () =>
  typeof window !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== 'undefined';

/** On a phone the composer opens on the camera, as the camera apps do; elsewhere on the file picker. */
const firstStage = (): Stage =>
  canRecord() && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches ? 'camera' : 'pick';

/** The blue pill of the platform: black, heavy lettering on #1d9bf0 (AGENTS.md). */
const PRIMARY = 'inline-flex items-center justify-center gap-2 rounded-full bg-accent px-5 text-sm !font-black !text-black transition-colors hover:bg-accent-hover disabled:opacity-50';
const SECONDARY = 'inline-flex items-center justify-center gap-2 rounded-full border border-border bg-surface-2 px-5 text-sm font-bold text-foreground transition-colors hover:border-muted-foreground disabled:opacity-50';
/** The editor sits on black in every theme, like the Shorts player and the camera. */
const RAIL = 'flex h-12 w-12 items-center justify-center rounded-full bg-black/45 !p-0 text-white backdrop-blur-sm transition-colors hover:bg-black/65';
const PILL = 'flex h-12 min-w-0 flex-1 items-center gap-2 rounded-full border border-[#34353A] bg-[#131315] !py-0 pl-2 pr-3 text-left text-sm !font-bold !text-white transition-colors hover:border-[#818384]';
/** The page that publishes: the same shape as the pills, but it is information, not a control. */
const PAGE_CHIP = 'flex h-12 min-w-0 flex-1 items-center gap-2 rounded-full border border-[#34353A] bg-[#131315] py-0 pl-2 pr-3 text-sm font-bold text-white';
const SHEET_ROW = 'flex w-full items-center gap-3 !rounded-none border-b border-border !px-4 !py-3 text-left transition-colors last:border-b-0 hover:bg-surface-2';

/**
 * Publish flow for a business page: the video (camera or gallery), then its details.
 *
 * Publishing itself is handed to the background queue (lib/shortsPublish): the editor
 * closes at once and the creator keeps using the app while the Short is optimised, sent and
 * published; the tray shows its progress and the outcome. Publication is still never faked
 * — the tray only says "published" once the server has assembled the object, re-measured the
 * real bytes and accepted the row, and it says whether the Short is live or in review.
 */
export function ShortComposer({ config, onClose }: ShortComposerProps) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const fill = (key: string, values: Record<string, string | number>) =>
    Object.entries(values).reduce((text, [name, value]) => text.replace(`{${name}}`, String(value)), t(key));

  const pages = useMemo(
    () => config.publishable_pages.filter((page) => !page.suspended),
    [config.publishable_pages]
  );
  // A user has one business page (owner, 2026-10-09): the Short is published by it, so there is
  // nothing to choose. Should the server ever list more, the first is the one shown — and named on
  // screen, so where the Short goes is never a guess.
  const page = pages[0] ?? null;
  const pageId = page?.id ?? '';
  const [stage, setStage] = useState<Stage>(firstStage);
  // Where the camera's X leads: back to what the creator came from, or out when it opened first.
  const [cameraReturn, setCameraReturn] = useState<'close' | 'pick' | 'details'>('close');
  const cameraAvailable = useMemo(canRecord, []);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [meta, setMeta] = useState<{ durationSeconds: number; width: number; height: number } | null>(null);
  const [caption, setCaption] = useState('');
  const [captionCaret, setCaptionCaret] = useState(0);
  const articleMentions = useArticleMentionComposer();
  const [category, setCategory] = useState('');
  // The two required Paths fields (owner, 2026-10-06). Errors appear only after a first
  // attempt to publish, so an empty form does not open shouting.
  const [hashtags, setHashtags] = useState('');
  const [routePhrase, setRoutePhrase] = useState('');
  const [tagsTouched, setTagsTouched] = useState(false);
  const tagsValid = !hashtagsError(hashtags) && !routePhraseError(routePhrase);
  // "private" was removed from the product on 2026-10-09 (owner: "remova privado no codigo"). The
  // database column still accepts it and one Short published before the removal still carries it:
  // that Short stays visible only to its author and to moderators, which is the correct behaviour
  // and is why nothing was migrated away. Nothing can create a new one.
  const [visibility, setVisibility] = useState<Visibility>('public');
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [playing, setPlaying] = useState(false);
  // The preview starts silent (browsers only autoplay muted); the creator can turn the sound on.
  const [muted, setMuted] = useState(true);
  // Which of the editor's choices is open as a sheet over it.
  const [sheet, setSheet] = useState<'discovery' | 'audience' | null>(null);
  // The video in hand was recorded here, not picked from the gallery.
  const [recorded, setRecorded] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  // Publishing continues in the background after this editor closes — possibly with no
  // network by then. Everything it will need is fetched now, while there is one: the tray at
  // once (it is small), the encoder once a video is chosen (it is not, and is only worth it
  // to someone about to publish).
  useEffect(() => {
    void import('../publish/PublishTray').catch(() => undefined);
  }, []);
  const hasVideo = Boolean(file);
  useEffect(() => {
    if (hasVideo) void preloadShortCompression();
  }, [hasVideo]);

  const limits = config.limits;

  const handleFile = useCallback(async (picked: File | null) => {
    if (!picked) return;
    setError(null);
    // A file chosen from the camera's gallery button that cannot be used is explained on the
    // picker — the camera has nowhere to show it.
    const fail = (message: string) => {
      setError(message);
      setStage((current) => (current === 'camera' ? 'pick' : current));
    };

    if (!SHORTS_FORMAT.acceptedMimeTypes.includes(picked.type as 'video/mp4' | 'video/quicktime')) {
      fail(t('shortComposerErrFormat'));
      return;
    }
    // The camera original — it is compressed before upload, and the configured limit is
    // applied to that result in handlePublish, not to what was picked.
    if (picked.size > SHORTS_FORMAT.maxPickBytes) {
      fail(t('shortComposerErrTooBig').replace('{mb}', String(Math.round(SHORTS_FORMAT.maxPickBytes / MB))));
      return;
    }

    try {
      // Local pre-flight only — the server re-measures everything after assembly. This is
      // here so a 4-minute clip fails in a second instead of after a 90 MB upload.
      const inspected = await inspectVideoFile(picked);
      if (inspected.durationSeconds > limits.max_duration_seconds) {
        fail(t('shortComposerErrTooLong').replace('{duration}', formatShortDuration(limits.max_duration_seconds)));
        return;
      }
      if (inspected.durationSeconds <= 0) {
        fail(t('shortComposerErrDuration'));
        return;
      }
      setMeta(inspected);
      setFile(picked);
      setRecorded(false);
      setPlaying(false);
      setMuted(true);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(URL.createObjectURL(picked));
      setStage('details');
    } catch (err) {
      fail(err instanceof ShortUploadError ? err.message : t('shortComposerErrRead'));
    }
  }, [limits, previewUrl, t]);

  /**
   * A take from the camera. Its length and frame come from the recorder itself: a browser's
   * WebM recording carries no duration a <video> element can read, and the camera already
   * stopped it at the platform's limit. The conversion before upload is the same as for any
   * other file, and the server measures the result as it measures everything.
   */
  const handleRecorded = useCallback((clip: RecordedClip) => {
    setError(null);
    setMeta({ durationSeconds: clip.durationSeconds, width: clip.width, height: clip.height });
    setFile(clip.file);
    setRecorded(true);
    setPlaying(false);
    setMuted(true);
    setPreviewUrl(URL.createObjectURL(clip.file));
    setStage('details');
  }, []);

  const openCamera = useCallback((from: 'pick' | 'details') => {
    setError(null);
    videoRef.current?.pause();
    setPlaying(false);
    setCameraReturn(from);
    setStage('camera');
  }, []);

  const handlePublish = useCallback(() => {
    if (!file || !pageId || !user?.id) return;
    // Checked BEFORE anything else: a Short that cannot be published must not cost the
    // creator a compression pass and an upload first.
    setTagsTouched(true);
    if (!tagsValid) {
      // Take the creator to what is missing: the sheet with the fields, on the first one.
      setSheet('discovery');
      requestAnimationFrame(() => requestAnimationFrame(() => {
        document.querySelector<HTMLElement>('[data-testid="short-composer"] [aria-invalid="true"]')?.focus();
      }));
      return;
    }
    const source = file;
    const wasRecorded = recorded;
    const maxBytes = limits.max_source_bytes;
    // Compressed before a single byte is sent: the upload is smaller for the creator and the
    // result is the one format the feed plays instantly. The queue runs this step first and
    // only ever uploads what it returns. The server re-measures whatever arrives and refuses
    // anything outside the delivery profile, so this is a convenience — never the control.
    const prepare: Parameters<typeof enqueueShortPublish>[0]['prepare'] = async ({ signal, onProgress }) => {
      const prepared = await prepareShortForUpload(source, { onProgress, signal });
      // A camera recording that needed converting (WebM, or Opus sound) and could not be
      // converted would only be refused by the server after the whole upload; say so now.
      if (wasRecorded && (prepared.mode === 'original' || prepared.notCompressed)) {
        throw new ShortUploadError(t('shortComposerErrRecording'));
      }
      if (prepared.file.size > maxBytes) {
        throw new ShortUploadError(t('shortComposerErrCompressedTooBig').replace('{mb}', String(Math.round(maxBytes / MB))));
      }
      return prepared.file;
    };
    videoRef.current?.pause();
    enqueueShortPublish({
      userId: user.id,
      source,
      prepare,
      draft: {
        pageId,
        pageName: page?.name ?? null,
        caption: caption.trim() || null,
        category: category.trim() || null,
        visibility,
        hashtags: parseHashtags(hashtags).tags,
        routePhrase: cleanRoutePhrase(routePhrase),
      },
    });
    // Like the camera apps: back to the app at once; the tray carries the rest.
    onClose();
  }, [file, recorded, pageId, user, page, caption, category, visibility, tagsValid, hashtags, routePhrase, limits, onClose, t]);

  /** Closing never loses work silently: a chosen video asks first. */
  const requestClose = useCallback(() => {
    if (stage === 'details' && !window.confirm(t('shortComposerDiscardConfirm'))) return;
    onClose();
  }, [stage, onClose, t]);

  const toggleSound = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
    if (video.paused) void video.play().catch(() => undefined);
  }, []);

  // The editor is the whole screen: it holds the page still and answers Escape — unless a
  // sheet is open over it, which closes itself first.
  const editorOpen = stage === 'details';
  useScrollLock(editorOpen, 'ShortComposer');
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const requestCloseRef = useRef(requestClose);
  requestCloseRef.current = requestClose;
  useEffect(() => {
    if (!editorOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !sheetRef.current) requestCloseRef.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [editorOpen]);
  // Nothing stays open over a stage that no longer has those choices.
  useEffect(() => {
    if (stage !== 'details') setSheet(null);
  }, [stage]);

  const togglePreview = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) void video.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    else {
      video.pause();
      setPlaying(false);
    }
  }, []);

  if (pages.length === 0) {
    return (
      <Modal title={t('shortComposerNoPagesTitle')} onClose={onClose}
        footer={<button type="button" onClick={onClose} className={cn(PRIMARY, 'h-10')}>{t('close')}</button>}>
        <p className="text-sm font-semibold leading-relaxed text-muted-foreground">{t('shortComposerNoPagesBody')}</p>
      </Modal>
    );
  }

  // The camera is the whole screen; the gallery button needs a file input to click.
  if (stage === 'camera') {
    return (
      <>
        <Suspense fallback={(
          <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black text-white">
            <Loader2 size={32} className="animate-spin" aria-label={t('shortCameraStarting')} />
          </div>
        )}>
          <ShortCamera
            maxSeconds={limits.max_duration_seconds}
            onCaptured={handleRecorded}
            onPickFile={() => fileInputRef.current?.click()}
            onClose={() => (cameraReturn === 'close' ? onClose() : setStage(cameraReturn))}
          />
        </Suspense>
        <input
          ref={fileInputRef}
          type="file"
          accept={SHORTS_FORMAT.acceptAttribute}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            void handleFile(event.target.files?.[0] ?? null);
            event.target.value = '';
          }}
        />
      </>
    );
  }

  const horizontal = Boolean(meta && meta.width > meta.height);
  // The preview fits the video as the feed does: always whole, never cropped or stretched;
  // what the frame does not cover stays empty.
  const fit = shortFitMode(meta?.width ?? null, meta?.height ?? null);
  const errorBanner = error && (
    <div role="alert" className="flex items-start gap-2 rounded-[var(--ui-radius)] border border-error bg-surface p-3">
      <AlertCircle size={16} className="mt-0.5 shrink-0 text-error" aria-hidden="true" />
      <p className="text-sm font-semibold text-error">{error}</p>
    </div>
  );

  const fileInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept={SHORTS_FORMAT.acceptAttribute}
      className="sr-only"
      tabIndex={-1}
      aria-hidden="true"
      onChange={(event) => {
        void handleFile(event.target.files?.[0] ?? null);
        event.target.value = '';
      }}
    />
  );

  if (stage === 'pick') {
    return (
      <Modal title={t('shortComposerTitle')} onClose={requestClose}>
        <div className="flex flex-col gap-5" data-testid="short-composer">
          {/* Where the creator is: the video, its details, then publishing. */}
          <ol className="flex items-center gap-2" aria-label={t('shortComposerTitle')}>
            {(['shortComposerStepVideo', 'shortComposerStepDetails', 'shortComposerStepPublish'] as const).map((key, index) => (
              <li key={key} className="flex min-w-0 flex-1 items-center gap-2" aria-current={index === 0 ? 'step' : undefined}>
                <span className={cn(
                  'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-black',
                  index === 0 ? 'border-2 border-accent text-foreground' : 'border border-border text-muted-foreground',
                )}>
                  {index + 1}
                </span>
                <span className={cn('truncate text-xs font-bold', index === 0 ? 'text-foreground' : 'text-muted-foreground')}>{t(key)}</span>
                {index < 2 && <span className="h-px min-w-3 flex-1 bg-border" aria-hidden="true" />}
              </li>
            ))}
          </ol>

          {errorBanner}

        {stage === 'pick' && (
          <>
            <label
              className={cn(
                'flex cursor-pointer flex-col items-center justify-center gap-3 rounded-[var(--ui-radius)] border-2 border-dashed px-6 py-10 text-center transition-colors',
                dragging ? 'border-accent bg-accent/10' : 'border-border hover:border-accent/60',
              )}
              onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                void handleFile(event.dataTransfer.files?.[0] ?? null);
              }}
            >
              <span className="flex h-16 w-11 items-center justify-center rounded-lg border-2 border-accent text-accent" aria-hidden="true">
                <Film size={20} />
              </span>
              <span className="text-base font-bold text-foreground">{t('shortComposerPickTitle')}</span>
              <span className={cn(PRIMARY, 'h-10')}>
                <Upload size={16} aria-hidden="true" />{t('shortComposerPickCta')}
              </span>
              <span className="text-xs font-semibold text-muted-foreground">{t('shortComposerDropHint')}</span>
              <input
                ref={fileInputRef}
                type="file"
                accept={SHORTS_FORMAT.acceptAttribute}
                className="sr-only"
                onChange={(event) => {
                  void handleFile(event.target.files?.[0] ?? null);
                  event.target.value = '';
                }}
              />
            </label>
            {cameraAvailable && (
              <div className="flex flex-col items-center gap-3">
                <span className="text-xs font-bold uppercase text-muted-foreground">{t('shortComposerOr')}</span>
                <button type="button" onClick={() => openCamera('pick')} className={cn(SECONDARY, 'h-10')}>
                  <Video size={16} aria-hidden="true" />{t('shortComposerRecord')}
                </button>
              </div>
            )}
            <ul className="grid gap-2 text-sm font-semibold text-muted-foreground sm:grid-cols-2">
              <li className="flex items-center gap-2"><Film size={16} className="shrink-0 text-accent" aria-hidden="true" />{t('shortComposerReqFormat')}</li>
              <li className="flex items-center gap-2"><Clock size={16} className="shrink-0 text-accent" aria-hidden="true" />
                {t('shortComposerReqDuration').replace('{duration}', formatShortDuration(limits.max_duration_seconds))}</li>
              <li className="flex items-center gap-2"><Smartphone size={16} className="shrink-0 text-accent" aria-hidden="true" />
                {fill('shortComposerReqVertical', { min: SHORTS_FORMAT.recommendedMinSeconds, max: SHORTS_FORMAT.recommendedMaxSeconds })}</li>
              <li className="flex items-center gap-2"><Zap size={16} className="shrink-0 text-accent" aria-hidden="true" />{t('shortComposerReqCompress')}</li>
            </ul>
          </>
        )}

        </div>
      </Modal>
    );
  }

  // From here on the video is chosen: a full-screen editor, the way the camera apps present
  // it — the video, the caption on it, and the remaining choices as buttons along the bottom.
  const tags = parseHashtags(hashtags).tags;
  const tagsInvalid = tagsTouched && !tagsValid;
  const pageName = page?.name ?? t('shortComposerPageFallback');
  const audienceLabel = t(visibility === 'public' ? 'shortComposerPublic' : 'shortComposerFollowers');
  const AudienceIcon = visibility === 'public' ? Globe : Users;
  const pageContent = (
    <>
      <Avatar src={page?.logo_url} alt="" className="h-8 w-8 rounded-full" />
      <span className="truncate">{pageName}</span>
    </>
  );

  return (
    <div className="fixed inset-0 z-[200] flex flex-col bg-black text-white" role="dialog" aria-modal="true"
      aria-label={t('shortComposerTitle')} data-testid="short-composer">
      <div className="flex min-h-0 flex-1 justify-center px-2 pt-[calc(env(safe-area-inset-top)+8px)]">
        <div className="relative aspect-[9/16] h-full max-w-full overflow-hidden rounded-2xl bg-[#131315]">
          {previewUrl && (fit === 'contain' ? (
            <ShortMediaReflect
              as="video"
              src={previewUrl}
              sharpClassName={shortFitMediaClass(fit)}
              videoRef={videoRef}
              videoProps={{
                autoPlay: true,
                muted,
                loop: true,
                playsInline: true,
                preload: 'metadata',
                onPlay: () => setPlaying(true),
                onPause: () => setPlaying(false),
              }}
            />
          ) : (
            <video
              ref={videoRef}
              src={previewUrl}
              className={`${shortFitMediaClass(fit)} relative z-[1]`}
              autoPlay
              muted={muted}
              loop
              playsInline
              preload="metadata"
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
            />
          ))}
          {stage === 'details' && (
            <button
              type="button"
              onClick={togglePreview}
              aria-label={playing ? t('shortComposerPreviewPause') : t('shortComposerPreviewPlay')}
              className="absolute inset-0 flex items-center justify-center !rounded-none !p-0"
            >
              {!playing && (
                <span className="flex h-16 w-16 items-center justify-center rounded-full bg-black/55" aria-hidden="true">
                  <Play size={30} className="ml-1" />
                </span>
              )}
            </button>
          )}

          {/* Top: leave · what the video is · the tools. */}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-2 p-3">
            <button type="button" onClick={requestClose} aria-label={t('close')} className={cn(RAIL, 'pointer-events-auto')}>
              <X size={26} />
            </button>
            {meta && (
              <div className="flex min-w-0 flex-col items-center gap-1 pt-2.5">
                <span className="max-w-full truncate rounded-full bg-black/55 px-3 py-1 text-xs font-bold tabular-nums">
                  {formatShortDuration(meta.durationSeconds)} · {meta.width}×{meta.height}{file ? ` · ${(file.size / MB).toFixed(1)} MB` : ''}
                </span>
                {recorded && <span className="rounded-full bg-black/55 px-2 py-0.5 fs-11 font-bold">{t('shortComposerRecorded')}</span>}
              </div>
            )}
            {stage === 'details' ? (
              <div className="pointer-events-auto flex flex-col items-center gap-3">
                <button type="button" onClick={toggleSound} aria-pressed={!muted}
                  aria-label={t(muted ? 'shortComposerSoundOn' : 'shortComposerSoundOff')} className={RAIL}>
                  {muted ? <VolumeX size={24} /> : <Volume2 size={24} />}
                </button>
                <button type="button" onClick={() => fileInputRef.current?.click()} aria-label={t('shortComposerChange')}
                  title={t('shortComposerChange')} className={RAIL}>
                  <ImagePlus size={24} />
                </button>
                {cameraAvailable && (
                  <button type="button" onClick={() => openCamera('details')}
                    aria-label={t(recorded ? 'shortComposerRecordAgain' : 'shortComposerRecord')}
                    title={t(recorded ? 'shortComposerRecordAgain' : 'shortComposerRecord')} className={RAIL}>
                    <Video size={24} />
                  </button>
                )}
              </div>
            ) : <span className="w-12 shrink-0" aria-hidden="true" />}
          </div>

          {/* On the video: the caption, then who it is for. */}
          {stage === 'details' && (
            <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col gap-2.5 bg-black/50 px-4 pb-4 pt-3">
              {horizontal && <p className="text-xs font-semibold text-white/85">{t('shortComposerHorizontal')}</p>}
              <label htmlFor="short-caption" className="sr-only">{t('shortComposerSectionCaption')}</label>
              {/* Written on the video itself: the platform's field background (index.css) is set
                  through --color-input, so this one field sets it to transparent. */}
              <div className="relative">
                <MentionSuggest
                  open={articleMentions.open}
                  items={articleMentions.items}
                  activeIndex={articleMentions.activeIndex}
                  onPick={(item) => {
                    const next = articleMentions.applyPick(item, caption, captionCaret);
                    setCaption(next.text.slice(0, limits.caption_max_chars));
                    setCaptionCaret(next.caret);
                  }}
                  label={t('blogArticles') || 'Artigos'}
                  emptyLabel={t('mentionNoArticle') || 'Nenhum artigo com este nome'}
                  tone="blog"
                />
                <textarea
                  id="short-caption"
                  value={caption}
                  onChange={(event) => {
                    const value = event.target.value.slice(0, limits.caption_max_chars);
                    const caret = event.target.selectionStart ?? value.length;
                    setCaption(value);
                    setCaptionCaret(caret);
                    articleMentions.refresh(value, caret);
                  }}
                  onSelect={(event) => {
                    const caret = event.currentTarget.selectionStart ?? 0;
                    setCaptionCaret(caret);
                    articleMentions.refresh(caption, caret);
                  }}
                  onKeyDown={(event) => {
                    if (!articleMentions.open || articleMentions.items.length === 0) return;
                    if (event.key === 'ArrowDown') {
                      event.preventDefault();
                      articleMentions.setActiveIndex((i) => Math.min(i + 1, articleMentions.items.length - 1));
                      return;
                    }
                    if (event.key === 'ArrowUp') {
                      event.preventDefault();
                      articleMentions.setActiveIndex((i) => Math.max(i - 1, 0));
                      return;
                    }
                    if (event.key === 'Enter' || event.key === 'Tab') {
                      event.preventDefault();
                      const pick = articleMentions.items[articleMentions.activeIndex] ?? articleMentions.items[0];
                      if (pick) {
                        const next = articleMentions.applyPick(pick, caption, captionCaret);
                        setCaption(next.text.slice(0, limits.caption_max_chars));
                        setCaptionCaret(next.caret);
                      }
                      return;
                    }
                    if (event.key === 'Escape') articleMentions.clear();
                  }}
                  onBlur={() => articleMentions.clear()}
                  rows={2}
                  placeholder={t('shortComposerAddCaption')}
                  className="block max-h-28 w-full resize-none border-0 p-0 text-base font-bold leading-snug text-white shadow-none outline-none [--color-input:transparent] placeholder:text-white/90 focus:outline-none focus:ring-0"
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setSheet('discovery')}
                  aria-label={`${t('shortComposerSectionDiscovery')}: ${tags.length ? tags.map((tag) => `#${tag}`).join(' ') : t('shortComposerDiscoveryPill')}`}
                  className={cn(
                    'inline-flex h-9 min-w-0 items-center gap-1.5 rounded-full border bg-black/45 !px-3 !py-0 text-sm !font-bold !text-white',
                    tagsInvalid ? 'border-error' : 'border-white/40',
                  )}
                >
                  {tagsInvalid
                    ? <AlertCircle size={15} className="shrink-0 text-error" aria-hidden="true" />
                    : <Hash size={15} className="shrink-0" aria-hidden="true" />}
                  <span className="truncate">{tags.length ? tags.map((tag) => `#${tag}`).join(' ') : `${t('shortComposerDiscoveryPill')} *`}</span>
                </button>
                {caption.length > 0 && (
                  <span className="shrink-0 text-xs font-bold tabular-nums text-white/75">{caption.length}/{limits.caption_max_chars}</span>
                )}
              </div>
            </div>
          )}

        </div>
      </div>

      {/* Bottom: where it is published, who sees it, and publish. */}
      {stage === 'details' ? (
        <div className="mx-auto flex w-full max-w-[480px] flex-col gap-2 px-2 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
          {errorBanner}
          <div className="flex items-center gap-2">
            {/* Who publishes it: the creator's page, shown, not chosen. */}
            <div className={PAGE_CHIP} aria-label={`${t('shortComposerSectionPage')}: ${pageName}`} role="group">{pageContent}</div>
            <button type="button" onClick={() => setSheet('audience')} aria-label={`${t('shortComposerSectionAudience')}: ${audienceLabel}`} className={PILL}>
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-black" aria-hidden="true">
                <AudienceIcon size={17} strokeWidth={2.5} />
              </span>
              <span className="truncate">{audienceLabel}</span>
            </button>
            <button
              type="button"
              onClick={() => void handlePublish()}
              disabled={!pageId}
              aria-label={t('shortComposerPublish')}
              title={t('shortComposerPublish')}
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent !p-0 text-black transition-colors hover:bg-accent-hover disabled:opacity-50"
            >
              <ArrowRight size={26} strokeWidth={3} />
            </button>
          </div>
        </div>
      ) : (
        <div className="h-[max(12px,env(safe-area-inset-bottom))] shrink-0" aria-hidden="true" />
      )}

      {sheet === 'discovery' && (
        <Modal
          title={t('shortComposerSectionDiscovery')}
          onClose={() => setSheet(null)}
          layer="z-[210]"
          footer={(
            <>
              <p className="mr-auto self-center text-xs font-semibold text-muted-foreground">{t('shortComposerRequiredHint')}</p>
              <button type="button" onClick={() => setSheet(null)} className={cn(PRIMARY, 'h-10')}>{t('shortComposerDone')}</button>
            </>
          )}
        >
          <div className="flex flex-col gap-4">
            <p className="text-xs font-semibold text-muted-foreground">{t('shortComposerDiscoveryHint')}</p>
            <ContentTagFields
              hashtags={hashtags}
              onHashtagsChange={setHashtags}
              route={routePhrase}
              onRouteChange={setRoutePhrase}
              showErrors={tagsTouched}
              inputClassName="ui-input"
            />
            <div>
              <label htmlFor="short-category" className="ui-field-label mb-1.5 block !pt-0">{t('shortComposerCategory')}</label>
              <input
                id="short-category"
                value={category}
                onChange={(event) => setCategory(event.target.value.slice(0, 100))}
                placeholder={t('shortComposerCategoryPlaceholder')}
                className="ui-input"
              />
            </div>
          </div>
        </Modal>
      )}

      {sheet === 'audience' && (
        <Modal title={t('shortComposerSectionAudience')} onClose={() => setSheet(null)} layer="z-[210]" flush>
          <div role="radiogroup" aria-label={t('shortComposerSectionAudience')}>
            {VISIBILITIES.map((value) => {
              const Icon = value === 'public' ? Globe : Users;
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={visibility === value}
                  onClick={() => { setVisibility(value); setSheet(null); }}
                  className={SHEET_ROW}
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-black" aria-hidden="true">
                    <Icon size={20} strokeWidth={2.5} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold text-foreground">{t(value === 'public' ? 'shortComposerPublic' : 'shortComposerFollowers')}</span>
                    <span className="block text-xs font-semibold text-muted-foreground">
                      {t(value === 'public' ? 'shortComposerPublicHint' : 'shortComposerFollowersHint')}
                    </span>
                  </span>
                  {visibility === value && <Check size={18} strokeWidth={3} className="shrink-0 text-accent" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </Modal>
      )}

      {fileInput}
    </div>
  );
}

export default ShortComposer;
