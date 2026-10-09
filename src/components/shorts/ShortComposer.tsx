import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, Check, CheckCircle2, Clock, Film, Loader2, Pause, Play, RefreshCw, Smartphone, Upload, Zap,
} from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { SHORTS_FORMAT, formatShortDuration } from '../../lib/shortsConfig';
import type { ShortsConfig, ShortsPublishablePage } from '../../lib/shortsConfig';
import { publishShort, shortsErrorMessage } from '../../lib/shortsClient';
import {
  ShortUploadError, abortUpload, capturePosterFrame, inspectVideoFile, startUpload, uploadPoster,
} from '../../lib/shortsUpload';
import type { UploadProgress } from '../../lib/shortsUpload';
import { ShortCompressionCancelled, prepareShortForUpload } from '../../lib/shortsCompression';
import type { PreparedShort } from '../../lib/shortsCompression';
import { cn } from '../../lib/utils';
import { Modal } from '../ui/Modal';
import { UiSegmented } from '../ui/Surface';
import { ContentTagFields } from '../paths/ContentTagFields';
import { cleanRoutePhrase, hashtagsError, parseHashtags, routePhraseError } from '../../lib/paths/contentTags';

interface ShortComposerProps {
  config: ShortsConfig;
  onClose: () => void;
  onPublished: () => void;
}

type Stage = 'pick' | 'details' | 'uploading' | 'published';
/** What the upload is doing, shown as three steps the creator can follow. */
type Phase = 'optimize' | 'upload' | 'validate';
type Visibility = 'public' | 'followers';

const VISIBILITIES: readonly Visibility[] = ['public', 'followers'];
const PHASES: readonly Phase[] = ['optimize', 'upload', 'validate'];
const MB = 1024 * 1024;

/** The blue pill of the platform: black, heavy lettering on #1d9bf0 (AGENTS.md). */
const PRIMARY = 'inline-flex items-center justify-center gap-2 rounded-full bg-[#1d9bf0] px-5 text-sm !font-black !text-black transition-colors hover:bg-[#1a8cd8] disabled:opacity-50';
const SECONDARY = 'inline-flex items-center justify-center gap-2 rounded-full border border-border bg-surface-2 px-5 text-sm font-bold text-foreground transition-colors hover:border-muted-foreground disabled:opacity-50';

/**
 * Publish flow for a business page, in three steps: the video, its details, the upload.
 *
 * The rule this screen exists to make visible: publication is never faked. The success
 * state only appears after the server has assembled the object, re-measured the real
 * bytes and accepted the row — and even then it says whether the Short is live or waiting
 * on moderation, because those are different things and the creator needs to know which.
 */
export function ShortComposer({ config, onClose, onPublished }: ShortComposerProps) {
  const { t } = useLanguage();
  const fill = (key: string, values: Record<string, string | number>) =>
    Object.entries(values).reduce((text, [name, value]) => text.replace(`{${name}}`, String(value)), t(key));

  const pages = useMemo(
    () => config.publishable_pages.filter((page) => !page.suspended),
    [config.publishable_pages]
  );
  const [pageId, setPageId] = useState<string>(pages[0]?.id ?? '');
  const [stage, setStage] = useState<Stage>('pick');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [meta, setMeta] = useState<{ durationSeconds: number; width: number; height: number } | null>(null);
  const [caption, setCaption] = useState('');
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
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [phase, setPhase] = useState<Phase>('optimize');
  // 0..1 while the video is being compressed on this device, null otherwise.
  const [compressing, setCompressing] = useState<number | null>(null);
  // The compressed file, kept against the source it came from, so retrying a failed upload
  // of the SAME video resumes with the same bytes instead of encoding it all over again
  // (which would also change the bytes under a resumable session that already holds parts).
  const preparedRef = useRef<{ source: File; prepared: PreparedShort } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ status: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [playing, setPlaying] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const uploadIdRef = useRef<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // Stable across retries of the SAME video, so a retry resumes rather than starting a
  // second short. Regenerated only when a different file is chosen.
  const idempotencyKeyRef = useRef<string>(crypto.randomUUID());

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const limits = config.limits;
  const busy = stage === 'uploading';

  const handleFile = useCallback(async (picked: File | null) => {
    if (!picked) return;
    setError(null);

    if (!SHORTS_FORMAT.acceptedMimeTypes.includes(picked.type as 'video/mp4' | 'video/quicktime')) {
      setError(t('shortComposerErrFormat'));
      return;
    }
    // The camera original — it is compressed before upload, and the configured limit is
    // applied to that result in handlePublish, not to what was picked.
    if (picked.size > SHORTS_FORMAT.maxPickBytes) {
      setError(t('shortComposerErrTooBig').replace('{mb}', String(Math.round(SHORTS_FORMAT.maxPickBytes / MB))));
      return;
    }

    try {
      // Local pre-flight only — the server re-measures everything after assembly. This is
      // here so a 4-minute clip fails in a second instead of after a 90 MB upload.
      const inspected = await inspectVideoFile(picked);
      if (inspected.durationSeconds > limits.max_duration_seconds) {
        setError(t('shortComposerErrTooLong').replace('{duration}', formatShortDuration(limits.max_duration_seconds)));
        return;
      }
      if (inspected.durationSeconds <= 0) {
        setError(t('shortComposerErrDuration'));
        return;
      }
      setMeta(inspected);
      setFile(picked);
      setPlaying(false);
      idempotencyKeyRef.current = crypto.randomUUID();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(URL.createObjectURL(picked));
      setStage('details');
    } catch (err) {
      setError(err instanceof ShortUploadError ? err.message : t('shortComposerErrRead'));
    }
  }, [limits, previewUrl, t]);

  const handlePublish = useCallback(async () => {
    if (!file || !pageId) return;
    // Checked BEFORE the upload: a Short that cannot be published must not cost the creator
    // a compression pass and an upload first.
    setTagsTouched(true);
    if (!tagsValid) {
      // Take the creator to what is missing instead of leaving them to scroll for it.
      requestAnimationFrame(() => {
        const field = document.querySelector<HTMLElement>('[data-testid="short-composer"] [aria-invalid="true"]');
        field?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        field?.focus({ preventScroll: true });
      });
      return;
    }
    setError(null);
    videoRef.current?.pause();
    setPlaying(false);
    setProgress(null);
    setPhase('optimize');
    setStage('uploading');
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      // Compressed HERE, before a single byte is sent: the upload is smaller for the
      // creator and the result is the one format the feed plays instantly. The server
      // re-measures whatever arrives and refuses anything outside the delivery profile, so
      // this step is a convenience — it is never what keeps a heavy file out.
      let prepared = preparedRef.current?.source === file ? preparedRef.current.prepared : null;
      if (!prepared) {
        setCompressing(0);
        prepared = await prepareShortForUpload(file, {
          onProgress: setCompressing,
          signal: controller.signal,
        });
        preparedRef.current = { source: file, prepared };
      }
      setCompressing(null);
      const upload = prepared.file;
      if (upload.size > limits.max_source_bytes) {
        throw new ShortUploadError(t('shortComposerErrCompressedTooBig').replace('{mb}', String(Math.round(limits.max_source_bytes / MB))));
      }

      setPhase('upload');
      const uploaded = await startUpload({
        file: upload,
        businessPageId: pageId,
        idempotencyKey: idempotencyKeyRef.current,
        onProgress: setProgress,
        signal: controller.signal,
      });
      uploadIdRef.current = uploaded.uploadId;
      setPhase('validate');

      // Poster is best-effort: a missing one degrades to the first video frame rather
      // than failing a publish the creator already waited through an upload for.
      const poster = await capturePosterFrame(upload);
      if (poster) await uploadPoster(uploaded.shortId, poster);

      const published = await publishShort({
        shortId: uploaded.shortId,
        caption: caption.trim() || null,
        category: category.trim() || null,
        countryId: null,
        visibility,
        language: null,
        hashtags: parseHashtags(hashtags).tags,
        routePhrase: cleanRoutePhrase(routePhrase),
      });

      setResult({ status: published.status });
      setStage('published');
      onPublished();
    } catch (err) {
      setCompressing(null);
      if (err instanceof ShortCompressionCancelled) return;
      const message = err instanceof ShortUploadError ? err.message : shortsErrorMessage(err);
      setError(message);
      setStage('details');
      if (uploadIdRef.current) {
        // Release the reserved R2 multipart upload rather than leaving it to expire.
        void abortUpload(uploadIdRef.current);
        uploadIdRef.current = null;
      }
    } finally {
      abortRef.current = null;
    }
  }, [file, pageId, caption, category, visibility, onPublished, tagsValid, hashtags, routePhrase, limits, t]);

  const stopUpload = useCallback(() => {
    abortRef.current?.abort();
    if (uploadIdRef.current) {
      void abortUpload(uploadIdRef.current);
      uploadIdRef.current = null;
    }
  }, []);

  /** Closing never loses work silently: a chosen video or a running upload asks first. */
  const requestClose = useCallback(() => {
    if (stage === 'uploading' && !window.confirm(t('shortComposerCancelConfirm'))) return;
    if (stage === 'details' && !window.confirm(t('shortComposerDiscardConfirm'))) return;
    stopUpload();
    onClose();
  }, [stage, stopUpload, onClose, t]);

  const cancelUpload = useCallback(() => {
    if (!window.confirm(t('shortComposerCancelConfirm'))) return;
    stopUpload();
    setCompressing(null);
    setProgress(null);
    setStage('details');
  }, [stopUpload, t]);

  const startAnother = useCallback(() => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setFile(null);
    setMeta(null);
    setCaption('');
    setCategory('');
    setHashtags('');
    setRoutePhrase('');
    setTagsTouched(false);
    setVisibility('public');
    setProgress(null);
    setResult(null);
    setError(null);
    preparedRef.current = null;
    idempotencyKeyRef.current = crypto.randomUUID();
    setStage('pick');
  }, [previewUrl]);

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

  const stepIndex = stage === 'pick' ? 0 : stage === 'details' ? 1 : 2;
  const page = pages.find((p) => p.id === pageId) ?? pages[0];
  const horizontal = Boolean(meta && meta.width > meta.height);
  // Upload phase from the transfer itself: the server is checking the file once every part is in.
  const currentPhase: Phase = phase === 'upload' && progress?.phase === 'finalizing' ? 'validate' : phase;
  const phasePercent = (p: Phase): number | null => {
    if (p !== currentPhase) return null;
    if (p === 'optimize') return compressing != null ? Math.round(compressing * 100) : null;
    if (p === 'upload') return progress ? Math.round(progress.progress * 100) : 0;
    return null;
  };

  const footer = stage === 'details' ? (
    <>
      <p className="mr-auto self-center text-xs font-semibold text-muted-foreground">{t('shortComposerRequiredHint')}</p>
      <button type="button" onClick={() => void handlePublish()} disabled={!pageId} className={cn(PRIMARY, 'h-10')}>
        <Upload size={16} aria-hidden="true" />{t('shortComposerPublish')}
      </button>
    </>
  ) : stage === 'uploading' ? (
    <>
      <p className="mr-auto self-center text-xs font-semibold text-muted-foreground">{t('shortComposerKeepOpen')}</p>
      <button type="button" onClick={cancelUpload} className={cn(SECONDARY, 'h-10')}>{t('shortComposerCancelUpload')}</button>
    </>
  ) : stage === 'published' ? (
    <>
      <button type="button" onClick={startAnother} className={cn(SECONDARY, 'h-10')}>{t('shortComposerAnother')}</button>
      <button type="button" onClick={onClose} className={cn(PRIMARY, 'h-10')}>{t('shortComposerDone')}</button>
    </>
  ) : undefined;

  return (
    <Modal title={t('shortComposerTitle')} onClose={requestClose} wide={stage !== 'pick'} footer={footer}>
      <div className="flex flex-col gap-5" data-testid="short-composer">
        {/* Where the creator is: the video, its details, then publishing. */}
        <ol className="flex items-center gap-2" aria-label={t('shortComposerTitle')}>
          {(['shortComposerStepVideo', 'shortComposerStepDetails', 'shortComposerStepPublish'] as const).map((key, index) => (
            <li key={key} className="flex min-w-0 flex-1 items-center gap-2" aria-current={index === stepIndex ? 'step' : undefined}>
              <span className={cn(
                'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-black',
                index < stepIndex || stage === 'published' ? 'bg-[#1d9bf0] text-black'
                  : index === stepIndex ? 'border-2 border-[#1d9bf0] text-foreground' : 'border border-border text-muted-foreground',
              )}>
                {index < stepIndex || stage === 'published' ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : index + 1}
              </span>
              <span className={cn('truncate text-xs font-bold', index === stepIndex ? 'text-foreground' : 'text-muted-foreground')}>{t(key)}</span>
              {index < 2 && <span className="h-px min-w-3 flex-1 bg-border" aria-hidden="true" />}
            </li>
          ))}
        </ol>

        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-[var(--ui-radius)] border border-error p-3">
            <AlertCircle size={16} className="mt-0.5 shrink-0 text-error" aria-hidden="true" />
            <p className="text-sm font-semibold text-error">{error}</p>
          </div>
        )}

        {stage === 'pick' && (
          <>
            <label
              className={cn(
                'flex cursor-pointer flex-col items-center justify-center gap-3 rounded-[var(--ui-radius)] border-2 border-dashed px-6 py-10 text-center transition-colors',
                dragging ? 'border-[#1d9bf0] bg-[#1d9bf0]/10' : 'border-border hover:border-[#1d9bf0]/60',
              )}
              onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                void handleFile(event.dataTransfer.files?.[0] ?? null);
              }}
            >
              <span className="flex h-16 w-11 items-center justify-center rounded-lg border-2 border-[#1d9bf0] text-[#1d9bf0]" aria-hidden="true">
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
            <ul className="grid gap-2 text-sm font-semibold text-muted-foreground sm:grid-cols-2">
              <li className="flex items-center gap-2"><Film size={16} className="shrink-0 text-[#1d9bf0]" aria-hidden="true" />{t('shortComposerReqFormat')}</li>
              <li className="flex items-center gap-2"><Clock size={16} className="shrink-0 text-[#1d9bf0]" aria-hidden="true" />
                {t('shortComposerReqDuration').replace('{duration}', formatShortDuration(limits.max_duration_seconds))}</li>
              <li className="flex items-center gap-2"><Smartphone size={16} className="shrink-0 text-[#1d9bf0]" aria-hidden="true" />
                {fill('shortComposerReqVertical', { min: SHORTS_FORMAT.recommendedMinSeconds, max: SHORTS_FORMAT.recommendedMaxSeconds })}</li>
              <li className="flex items-center gap-2"><Zap size={16} className="shrink-0 text-[#1d9bf0]" aria-hidden="true" />{t('shortComposerReqCompress')}</li>
            </ul>
          </>
        )}

        {(stage === 'details' || stage === 'uploading') && previewUrl && (
          <div className="grid gap-5 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)]">
            {/* The video, as it will be watched: 9:16, never stretched. */}
            <div className="flex items-start gap-4 md:flex-col md:items-stretch md:gap-3">
              <button
                type="button"
                onClick={togglePreview}
                disabled={busy}
                aria-label={playing ? t('shortComposerPreviewPause') : t('shortComposerPreviewPlay')}
                className="group relative aspect-[9/16] w-[112px] shrink-0 overflow-hidden rounded-[var(--ui-radius)] border border-border bg-black !p-0 md:mx-auto md:w-full md:max-w-[240px]"
              >
                <video
                  ref={videoRef}
                  src={previewUrl}
                  className="h-full w-full object-contain"
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  onEnded={() => setPlaying(false)}
                />
                {!busy && (
                  <span className={cn(
                    'absolute inset-0 flex items-center justify-center transition-opacity',
                    playing ? 'opacity-0 group-hover:opacity-100' : 'opacity-100',
                  )} aria-hidden="true">
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/60 text-white">
                      {playing ? <Pause size={22} /> : <Play size={22} className="ml-0.5" />}
                    </span>
                  </span>
                )}
              </button>
              <div className="flex min-w-0 flex-1 flex-col gap-2 md:items-center">
              {meta && (
                <ul className="flex flex-wrap gap-1.5 md:justify-center" aria-label={file?.name}>
                  <li className="ui-chip ui-chip--sm">{formatShortDuration(meta.durationSeconds)}</li>
                  <li className="ui-chip ui-chip--sm">{meta.width}×{meta.height}</li>
                  {file && <li className="ui-chip ui-chip--sm">{(file.size / MB).toFixed(1)} MB</li>}
                </ul>
              )}
              {horizontal && <p className="text-xs font-semibold text-muted-foreground md:text-center">{t('shortComposerHorizontal')}</p>}
              {stage === 'details' && (
                <button type="button" onClick={() => fileInputRef.current?.click()} className={cn(SECONDARY, 'h-9 self-start md:self-center')}>
                  <RefreshCw size={14} aria-hidden="true" />{t('shortComposerChange')}
                </button>
              )}
              </div>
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
            </div>

            <div className="flex min-w-0 flex-col gap-5">
              {stage === 'uploading' ? (
                <section aria-live="polite" className="flex flex-col gap-3">
                  <h3 className="ui-section-label">{t('shortComposerStepPublish')}</h3>
                  <ol className="flex flex-col gap-3">
                    {PHASES.map((p) => {
                      const index = PHASES.indexOf(p);
                      const current = PHASES.indexOf(currentPhase);
                      const done = index < current;
                      const active = index === current;
                      const percent = phasePercent(p);
                      return (
                        <li key={p} className="flex flex-col gap-1.5">
                          <div className="flex items-center gap-2.5">
                            <span className={cn(
                              'flex h-6 w-6 shrink-0 items-center justify-center rounded-full',
                              done ? 'bg-[#1d9bf0] text-black' : active ? 'text-[#1d9bf0]' : 'border border-border text-muted-foreground',
                            )} aria-hidden="true">
                              {done ? <Check size={13} strokeWidth={3} /> : active ? <Loader2 size={16} className="animate-spin" /> : <span className="text-[11px] font-bold">{index + 1}</span>}
                            </span>
                            <span className={cn('flex-1 text-sm font-bold', active || done ? 'text-foreground' : 'text-muted-foreground')}>
                              {t(`shortComposerPhase_${p}`)}
                              {active && p === 'upload' && progress && progress.partsTotal > 1 && (
                                <span className="ml-1.5 font-semibold text-muted-foreground">
                                  · {fill('shortComposerParts', { done: progress.partsCompleted, total: progress.partsTotal })}
                                </span>
                              )}
                            </span>
                            {percent != null && <span className="text-xs font-bold tabular-nums text-muted-foreground">{percent}%</span>}
                          </div>
                          {active && percent != null && (
                            <div className="ml-[34px] h-1.5 overflow-hidden rounded-full bg-surface-2">
                              <div className="h-full rounded-full bg-[#1d9bf0] transition-all" style={{ width: `${percent}%` }} />
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </section>
              ) : (
                <>
                  <section className="flex flex-col gap-2">
                    <h3 className="ui-section-label">{t('shortComposerSectionPage')}</h3>
                    {pages.length > 1 ? (
                      <select value={pageId} onChange={(event) => setPageId(event.target.value)} className="ui-input"
                        aria-label={t('shortComposerSectionPage')}>
                        {pages.map((option: ShortsPublishablePage) => (
                          <option key={option.id} value={option.id}>{option.name ?? t('shortComposerPageFallback')}</option>
                        ))}
                      </select>
                    ) : (
                      <p className="text-sm font-bold text-foreground">{page?.name ?? t('shortComposerPageFallback')}</p>
                    )}
                  </section>

                  <section className="flex flex-col gap-2">
                    <label htmlFor="short-caption" className="ui-section-label">{t('shortComposerSectionCaption')}</label>
                    <textarea
                      id="short-caption"
                      value={caption}
                      onChange={(event) => setCaption(event.target.value.slice(0, limits.caption_max_chars))}
                      rows={3}
                      placeholder={t('shortComposerCaptionPlaceholder')}
                      className="ui-input resize-none"
                    />
                    <span className="self-end text-xs font-bold tabular-nums text-muted-foreground">
                      {caption.length}/{limits.caption_max_chars}
                    </span>
                  </section>

                  <section className="flex flex-col gap-2">
                    <h3 className="ui-section-label">{t('shortComposerSectionDiscovery')}</h3>
                    <p className="-mt-1 mb-1 text-xs font-semibold text-muted-foreground">{t('shortComposerDiscoveryHint')}</p>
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
                  </section>

                  <section className="flex flex-col gap-2">
                    <h3 className="ui-section-label">{t('shortComposerSectionAudience')}</h3>
                    <UiSegmented<Visibility>
                      options={VISIBILITIES}
                      value={visibility}
                      onChange={setVisibility}
                      renderLabel={(value) => t(value === 'public' ? 'shortComposerPublic' : 'shortComposerFollowers')}
                      className="self-start"
                    />
                    <p className="text-xs font-semibold text-muted-foreground">
                      {t(visibility === 'public' ? 'shortComposerPublicHint' : 'shortComposerFollowersHint')}
                    </p>
                  </section>
                </>
              )}
            </div>
          </div>
        )}

        {stage === 'published' && (
          <div className="flex flex-col items-center gap-3 py-8 text-center" role="status">
            <CheckCircle2 size={40} className="text-[#1d9bf0]" aria-hidden="true" />
            <p className="text-lg font-bold text-foreground">
              {result?.status === 'published' ? t('shortComposerPublished') : t('shortComposerInReview')}
            </p>
            <p className="max-w-sm text-sm font-semibold leading-relaxed text-muted-foreground">
              {result?.status === 'published' ? t('shortComposerPublishedBody') : t('shortComposerInReviewBody')}
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
}

export default ShortComposer;
