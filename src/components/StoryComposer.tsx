import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'motion/react';
import { AlertCircle, BarChart3, Camera, Loader2, Plus, Type, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { uploadToR2 } from '../lib/storage';
import { captureStoryPosition } from '../lib/turismoStoriesClient';
import {
  STORY_VIDEO_FORMAT,
  StoryUploadError,
  isVideoFile,
  publishStoryVideo,
  type UploadProgress,
} from '../lib/storyVideoUpload';
import {
  DEFAULT_STORY_BACKGROUND,
  STORY_TEXT_MAX_LENGTH,
  renderStoryTextToBlob,
  storyTextScale,
} from '../lib/storyBackgrounds';
import { renderStoryPhotoTextToBlob } from '../lib/canvas/renderStoryCanvas';
import { resolveVariantUrls } from '../lib/canvas/catalog';
import { useCanvasEntry, useCanvasManifest } from '../hooks/useCanvasCatalog';
import { CanvasPicker } from './canvas/CanvasPicker';
import { PollComposer } from './PollComposer';
import { PollDraft, createEmptyPollDraft, isPollDraftValid, toCreatePollParams } from '../lib/pollDraft';
import { useLanguage } from '../lib/LanguageContext';

interface StoryComposerProps {
  open: boolean;
  onClose: () => void;
  /** A file the caller already had the user pick; loaded as soon as the composer opens. */
  initialFile?: File | null;
  /** Fires after the story is stored, before the composer closes itself. */
  onPosted?: () => void;
  /**
   * OPTIONAL extra reporting on top of the composer's own inline message — /turismo passes
   * its themed alert. It is not how the user finds out something went wrong: the composer
   * always shows the reason itself.
   *
   * It used to be the only channel, and two of the three mount sites (Feed.tsx,
   * StoriesCoverflow.tsx) never passed one — so a failed video upload printed to the console
   * and showed the user nothing at all. An optional callback is the wrong place for the only
   * copy of an error message.
   */
  onError?: (message: string) => void;
}

/**
 * "Post on Turismo" — the story composer.
 *
 * Handles both kinds of story, and the two paths are deliberately different:
 *
 *   PHOTO — cropped 9:16, straight through /api/upload to R2, then one INSERT into
 *           `turismo_posts`. Unchanged, except that it now writes to the `stories/` prefix
 *           so the R2 lifecycle rule can expire it (see docs/story-media-lifecycle.md).
 *   VIDEO — the Shorts pipeline: a resumable multipart upload, the Worker probing the bytes
 *           that actually landed, then a separate publish step. Never cropped — a video is
 *           not sent to a canvas; it is letterboxed at render time instead.
 *
 * A video story is still a STORY: same reactions, same views, same map pin, same 48h
 * expiry, and no comments. The only thing the rest of the app has to know is that
 * `media_type` is 'video'; `media_url` still holds a poster image, so every surface that
 * just renders a thumbnail keeps working untouched.
 */
export function StoryComposer({ open, onClose, onPosted, onError, initialFile }: StoryComposerProps) {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const [media, setMedia] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [isVideo, setIsVideo] = useState(false);
  const [description, setDescription] = useState('');
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 'media' is the photo/video path; 'text' is a message on a coloured background; 'poll'
  // is a question with options. Chosen from the empty state and never switched under a
  // selected file.
  const [mode, setMode] = useState<'media' | 'text' | 'poll'>('media');
  const [text, setText] = useState('');
  // null = not chosen yet; auto-defaults to the catalog's first "popular" photo once it
  // loads (see the effect below). Falls back to the legacy flat-colour default if the
  // Canvas catalog never resolves (offline, etc.) — the composer never looks broken.
  const [canvasBackgroundId, setCanvasBackgroundId] = useState<string | null>(null);
  const [showCanvasPicker, setShowCanvasPicker] = useState(false);
  const { data: manifest } = useCanvasManifest();
  const { data: canvasEntry } = useCanvasEntry(canvasBackgroundId);
  useEffect(() => {
    if (mode === 'text' && canvasBackgroundId === null && manifest?.popular?.length) {
      setCanvasBackgroundId(manifest.popular[0].id);
    }
  }, [mode, canvasBackgroundId, manifest]);
  const [pollDraft, setPollDraft] = useState<PollDraft>(createEmptyPollDraft());

  /** Shows the reason in the composer AND hands it to the optional callback. */
  const reportError = (message: string) => {
    setError(message);
    onError?.(message);
  };

  // One key per composed story, so a retry after a dropped connection resumes the same
  // upload session instead of starting a second one (and a second R2 object).
  const idempotencyKey = useRef<string>(crypto.randomUUID());

  // Object URLs are used for the video preview because a 30 MB clip read through
  // FileReader as a data: URL would be base64'd into memory for no reason.
  const previewUrl = useRef<string | null>(null);
  const releasePreview = () => {
    if (previewUrl.current) {
      URL.revokeObjectURL(previewUrl.current);
      previewUrl.current = null;
    }
  };
  useEffect(() => releasePreview, []);

  const reset = () => {
    releasePreview();
    setMedia(null);
    setFile(null);
    setIsVideo(false);
    setDescription('');
    setProgress(null);
    setError(null);
    setMode('media');
    setText('');
    setCanvasBackgroundId(null);
    setPollDraft(createEmptyPollDraft());
    idempotencyKey.current = crypto.randomUUID();
  };

  const close = () => {
    reset();
    onClose();
  };

  const uploadMutation = useMutation({
    mutationFn: async (
      input:
        | { kind: 'media'; file: File; description: string; isVideo: boolean }
        | { kind: 'text'; text: string }
        | { kind: 'poll'; draft: PollDraft }
    ) => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not authenticated');

      // Tags the story so it can surface as an avatar pin on the HIMMIH map. Resolves to
      // null when location is refused or unavailable — the story is still published, it
      // just never appears on the map.
      const position = await captureStoryPosition();

      if (input.kind === 'poll') {
        // Reuses the exact text-story trick: the question is rendered into the same 9:16
        // canvas every thumbnail surface already knows how to display as a plain <img> —
        // no new rendering code needed. The live, interactive voting UI only exists in the
        // full-screen story viewer (StoryPoll), fetched separately from `polls`; this
        // stored image is just a static preview.
        const rendered = await renderStoryTextToBlob(`\u{1F4CA} ${input.draft.question}`, DEFAULT_STORY_BACKGROUND);
        if (!rendered) throw new Error(t('storyTextRenderFailed'));

        const extension = rendered.type === 'image/webp' ? 'webp' : 'jpg';
        const { url: publicUrl } = await uploadToR2('stories', rendered, {
          filename: `story-poll.${extension}`,
        });

        const { data: storyRow, error: insertError } = await supabase
          .from('turismo_posts')
          .insert({
            user_id: user.id,
            media_url: publicUrl,
            media_type: 'poll',
            description: input.draft.question.slice(0, STORY_TEXT_MAX_LENGTH),
            latitude: position?.latitude ?? null,
            longitude: position?.longitude ?? null,
          })
          .select('id')
          .single();
        if (insertError) throw insertError;

        const { error: pollError } = await supabase.rpc('create_poll', {
          // Genuinely null at the DB level (create_poll requires exactly one of
          // p_post_id/p_story_id) — the generated RPC type just doesn't know that.
          p_post_id: null as unknown as string,
          p_story_id: storyRow.id,
          ...toCreatePollParams(input.draft),
        });
        if (pollError) throw pollError;
        return;
      }

      if (input.kind === 'text') {
        // The text story is painted into a 9:16 canvas and uploaded as an ordinary image,
        // so `media_url` is a real picture and every thumbnail surface — the coverflow
        // strip, the /turismo grid, the feed card, the map pin — renders it with no changes
        // at all. The text and the background id are ALSO stored, and that is what the two
        // full viewers (StoryText) draw from, so what a reader opens is crisp and
        // selectable rather than a picture of words. Same arrangement video stories use
        // for their poster.
        //
        // Prefer the resolved Canvas photo; if the catalog never resolved (offline, a
        // transient fetch failure) fall back to the legacy flat-colour renderer rather
        // than blocking the post — the composer already showed that same gradient as its
        // placeholder while canvasEntry was loading, so this matches what was on screen.
        const rendered = canvasEntry
          ? await renderStoryPhotoTextToBlob(input.text, canvasEntry)
          : await renderStoryTextToBlob(input.text, DEFAULT_STORY_BACKGROUND);
        if (!rendered) throw new Error(t('storyTextRenderFailed'));

        const extension = rendered.type === 'image/webp' ? 'webp' : 'jpg';
        const { url: publicUrl } = await uploadToR2('stories', rendered, {
          filename: `story-text.${extension}`,
        });

        const { error: insertError } = await supabase
          .from('turismo_posts')
          .insert({
            user_id: user.id,
            media_url: publicUrl,
            description: input.text.slice(0, STORY_TEXT_MAX_LENGTH),
            media_type: 'text',
            background_id: canvasEntry ? canvasEntry.id : DEFAULT_STORY_BACKGROUND.id,
            latitude: position?.latitude ?? null,
            longitude: position?.longitude ?? null,
          });
        if (insertError) throw insertError;
        return;
      }

      const { file, description, isVideo } = input;
      if (isVideo) {
        await publishStoryVideo({
          file,
          description,
          latitude: position?.latitude ?? null,
          longitude: position?.longitude ?? null,
          idempotencyKey: idempotencyKey.current,
          onProgress: setProgress,
        });
        return;
      }

      // `stories`, not `publicity-screens`: story media is the only ephemeral thing in the
      // bucket and needs its own prefix so the R2 lifecycle rule can expire it. Writing it
      // alongside permanent publicity/journey uploads is what left every expired story's
      // image in R2 forever. See docs/story-media-lifecycle.md.
      const { url: publicUrl } = await uploadToR2('stories', file);

      const { error: insertError } = await supabase
        .from('turismo_posts')
        .insert({
          user_id: user.id,
          media_url: publicUrl,
          description,
          latitude: position?.latitude ?? null,
          longitude: position?.longitude ?? null,
        });

      if (insertError) throw insertError;
    },
    onSuccess: () => {
      // Both surfaces that read stories: the /turismo grid and the feed's strip.
      queryClient.invalidateQueries({ queryKey: ['turismo-posts'] });
      queryClient.invalidateQueries({ queryKey: ['turismo-stories-strip'] });
      onPosted?.();
      close();
    },
    onError: (err) => {
      console.error('Error posting tourism story:', err);
      setProgress(null);
      // A StoryUploadError already carries a specific reason straight from the server (too
      // long, unsupported format, quota, poster refused). Replacing it with the generic
      // message would throw away the only thing that tells the user what to do next.
      reportError(err instanceof StoryUploadError ? err.message : t('errorPostingTourismPhoto'));
    },
  });

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    acceptFile(picked);
  };

  const acceptFile = (picked: File) => {
    setError(null);
    // A different file is a different story. Without a fresh key, picking a second video
    // after a failed attempt would RESUME the first one's upload session and publish the
    // wrong video.
    idempotencyKey.current = crypto.randomUUID();

    const video = isVideoFile(picked);
    if (video) {
      if (!(STORY_VIDEO_FORMAT.acceptedMimeTypes as readonly string[]).includes(picked.type)) {
        reportError(t('storyVideoFormatUnsupported'));
        return;
      }
      if (picked.size > STORY_VIDEO_FORMAT.maxSourceBytes) {
        reportError(t('storyVideoTooLarge'));
        return;
      }
      releasePreview();
      previewUrl.current = URL.createObjectURL(picked);
      setIsVideo(true);
      setFile(picked);
      setMedia(previewUrl.current);
      return;
    }

    // The photo is posted as-is — no crop step. The preview below is `object-cover` in a
    // 9:16 frame, so a photo of any shape still reads as a normal story on screen; this
    // just stopped forcing the user through a crop dialog to get there.
    releasePreview();
    setIsVideo(false);
    setFile(picked);
    const reader = new FileReader();
    reader.onloadend = () => setMedia(reader.result as string);
    reader.readAsDataURL(picked);
  };

  // A file chosen BEFORE the composer opened (the story viewer's end-of-tray prompt picks
  // the file first, then opens the composer already holding it) goes through exactly the
  // same validation as one picked inside it.
  useEffect(() => {
    if (open && initialFile) acceptFile(initialFile);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialFile]);

  const busy = uploadMutation.isPending;
  const percent = progress ? Math.round(progress.progress * 100) : 0;

  return (
    <>
      <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[100] flex items-end justify-center bg-black/85 p-0 backdrop-blur-sm sm:items-center sm:p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            role="dialog"
            aria-modal="true"
            aria-label={t('postOnTurismo')}
            className="ui-card ui-card--flush flex max-h-[100dvh] w-full max-w-md flex-col rounded-t-[14px] text-left sm:max-h-[calc(100dvh-2rem)] sm:rounded-sm sm:border-b"
          >
            <div className="grid min-h-12 shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 border-b border-border bg-surface px-3 py-2 sm:min-h-14 sm:px-4">
              <button
                type="button"
                onClick={close}
                disabled={busy}
                aria-label={t('cancel')}
                className="inline-flex h-8 w-8 items-center justify-center whitespace-nowrap rounded-sm border border-border bg-surface p-0 text-xs font-semibold text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground disabled:opacity-40 sm:w-auto sm:px-3"
              >
                <X size={16} className="sm:hidden" />
                <span className="hidden sm:inline">{t('cancel')}</span>
              </button>
              <h3 className="ui-section-label min-w-0 truncate text-center">
                {t('postOnTurismo')}
              </h3>
              <button
                type="button"
                onClick={() => {
                  if (mode === 'poll') {
                    if (isPollDraftValid(pollDraft)) uploadMutation.mutate({ kind: 'poll', draft: pollDraft });
                    return;
                  }
                  if (mode === 'text') {
                    if (text.trim()) uploadMutation.mutate({ kind: 'text', text });
                    return;
                  }
                  if (file) uploadMutation.mutate({ kind: 'media', file, description, isVideo });
                }}
                disabled={(mode === 'poll' ? !isPollDraftValid(pollDraft) : mode === 'text' ? !text.trim() : !media) || busy}
                className="ui-pill ui-pill--primary ui-pill--keep-label whitespace-nowrap text-xs font-bold text-cta-foreground transition-colors hover:bg-[#1a8cd8] disabled:opacity-30 sm:px-3"
              >
                {busy && <Loader2 size={12} className="animate-spin" />}
                <span>{t('postNow')}</span>
              </button>
            </div>

            <div className="custom-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto bg-background p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-foreground sm:p-5">
              {/* The reason, in the composer itself. Shown whether or not a file is still
                  selected, and it stays until the next attempt so it cannot be missed. */}
              {error && (
                <div
                  role="alert"
                  aria-live="assertive"
                  className="flex items-start gap-2.5 rounded-sm border border-danger/30 bg-danger/10 p-3"
                >
                  <AlertCircle size={15} className="mt-0.5 shrink-0 text-danger" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold leading-snug text-foreground">{error}</p>
                  </div>
                  <button
                    onClick={() => setError(null)}
                    aria-label={t('close')}
                    className="shrink-0 p-0.5 text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <X size={13} />
                  </button>
                </div>
              )}

              {media ? (
                <div className="space-y-4">
                  <div className="w-full aspect-[3/4] rounded-sm overflow-hidden relative border border-border bg-black">
                    {isVideo ? (
                      // `contain`, not `cover`: a story video is never cropped, so a clip
                      // that is not 9:16 is letterboxed rather than having its subject cut.
                      <video
                        src={media}
                        className="absolute inset-0 w-full h-full object-contain"
                        controls
                        playsInline
                        muted
                        preload="metadata"
                      />
                    ) : (
                      <img src={media} alt={t('previewAlt')} className="w-full h-full object-cover" />
                    )}
                    {!busy && (
                      <button
                        onClick={() => { releasePreview(); setMedia(null); setFile(null); setIsVideo(false); }}
                        className="ui-control absolute top-3 right-3 backdrop-blur-md hover:text-foreground transition-colors"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>

                  {/* Video uploads are slow enough on mobile data that a spinner alone
                      reads as a hang. Parts land one at a time, so real progress is
                      available and worth showing. */}
                  {busy && isVideo && (
                    <div className="space-y-1.5">
                      <div className="h-1 w-full overflow-hidden rounded-full bg-surface-2">
                        <div
                          className="h-full bg-accent transition-[width] duration-300"
                          style={{ width: `${Math.max(4, percent)}%` }}
                        />
                      </div>
                      <p className="text-xs font-semibold text-muted-foreground">
                        {progress?.phase === 'finalizing' ? t('storyVideoProcessing') : `${t('storyVideoUploading')} ${percent}%`}
                      </p>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="ui-field-label ml-1">{t('whereIsThisPlace') || 'Onde é este lugar?'}</label>
                    <textarea
                      placeholder={t('whereIsThisPlace')}
                      disabled={busy}
                      className="w-full bg-surface rounded-[14px] p-3.5 text-[15px] text-foreground placeholder-muted-foreground/50 outline-accent/50 focus:border-accent/50 focus:ring-0 transition-all font-semibold min-h-[100px] resize-none disabled:opacity-60"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  </div>
                </div>
              ) : mode === 'text' ? (
                <div className="space-y-4">
                  {/* The frame the story is actually posted as. Typing happens directly on
                      the Canvas photo — the textarea is transparent and sits over it — so
                      the composer IS the preview rather than a form beside one. While the
                      catalog is still resolving (or failed to load), the legacy flat-colour
                      default fills the frame instead of a blank box — see the mutation's
                      own fallback to the same default for what actually gets posted then. */}
                  <div
                    className="relative w-full aspect-[3/4] overflow-hidden rounded-sm border border-border"
                    style={{
                      background: canvasEntry ? undefined : 'linear-gradient(180deg, #1F2430 0%, #0B0D12 100%)',
                      // The container the `cqw` below resolves against. It has to sit on the
                      // WRAPPER: container units query an ancestor container, never the
                      // element that declares one, so putting this on the textarea would
                      // leave its font-size resolving against something else entirely.
                      containerType: 'inline-size',
                    }}
                  >
                    {canvasEntry && (
                      <picture>
                        <source srcSet={resolveVariantUrls(canvasEntry.preview).avif} type="image/avif" />
                        <img
                          src={resolveVariantUrls(canvasEntry.preview).webp}
                          alt=""
                          className="absolute inset-0 h-full w-full object-cover"
                          decoding="async"
                        />
                      </picture>
                    )}
                    {canvasEntry?.overlay === 'subtle-dark' && (
                      <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent" />
                    )}
                    <textarea
                      value={text}
                      onChange={(e) => setText(e.target.value.slice(0, STORY_TEXT_MAX_LENGTH))}
                      disabled={busy}
                      autoFocus
                      placeholder={t('storyTextPlaceholder')}
                      aria-label={t('storyTextPlaceholder')}
                      style={{
                        color: canvasEntry?.textTheme === 'dark' ? '#111111' : '#FFFFFF',
                        // The same length-driven scale the canvas renderer uses, expressed
                        // against the frame's width — so what is typed here is the size that
                        // gets painted into the uploaded image.
                        fontSize: `clamp(14px, ${(storyTextScale(text) * 100).toFixed(2)}cqw, 44px)`,
                      }}
                      className="absolute inset-0 h-full w-full resize-none border-0 bg-transparent px-6 py-8 text-center font-semibold leading-snug outline-none placeholder:opacity-60 disabled:opacity-70"
                    />
                    <span
                      aria-hidden
                      className="pointer-events-none absolute bottom-2 right-3 text-xs font-bold"
                      style={{ color: canvasEntry?.textTheme === 'dark' ? '#111111' : '#FFFFFF', opacity: 0.7 }}
                    >
                      {text.length}/{STORY_TEXT_MAX_LENGTH}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setShowCanvasPicker(true)}
                    className="ui-pill ui-pill--keep-label w-full text-foreground transition-colors hover:bg-surface-2 disabled:opacity-50"
                  >
                    {t('storyTextBackground') || 'Fundo'}
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => { setMode('media'); setText(''); }}
                    className="text-xs font-semibold text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50"
                  >
                    {t('storyUsePhotoInstead')}
                  </button>
                </div>
              ) : mode === 'poll' ? (
                <div className="space-y-4">
                  <PollComposer draft={pollDraft} onDraftChange={setPollDraft} disabled={busy} />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => { setMode('media'); setPollDraft(createEmptyPollDraft()); }}
                    className="text-xs font-semibold text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50"
                  >
                    {t('storyUsePhotoInstead')}
                  </button>
                </div>
              ) : (
                <div className="flex min-h-[min(24rem,calc(100dvh-5rem))] flex-col items-center justify-center gap-4 px-2 py-5 text-center sm:min-h-0 sm:gap-5 sm:px-4 sm:py-8">
                  <div className="flex h-12 w-12 items-center justify-center rounded-sm border border-accent/20 bg-accent/10 text-accent sm:h-14 sm:w-14">
                    <Camera size={22} />
                  </div>
                  <div className="max-w-xs">
                    <p className="ui-row-title mb-1">{t('shareYourMoment')}</p>
                    <p className="text-xs font-medium leading-relaxed text-muted-foreground">{t('photoVisible48h')}</p>
                    <p className="mt-0.5 text-xs font-medium leading-relaxed text-muted-foreground/80">
                      {t('storyVideoHint')}
                    </p>
                  </div>
                  <div className="flex w-full max-w-xs flex-col gap-2">
                    <label className="ui-pill ui-pill--primary ui-pill--keep-label w-full cursor-pointer text-xs font-bold text-cta-foreground transition-colors hover:bg-[#1a8cd8] active:scale-[0.99]">
                      <Plus size={13} />
                      <span>{t('selectPhotoOrVideo')}</span>
                      <input
                        type="file"
                        accept={STORY_VIDEO_FORMAT.acceptAttributeWithImages}
                        className="hidden"
                        onChange={handleFileSelect}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => { setError(null); setMode('text'); }}
                      className="ui-pill ui-pill--keep-label w-full text-foreground transition-colors hover:bg-surface-2 active:scale-[0.99]"
                    >
                      <Type size={13} />
                      <span>{t('storyWriteText')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => { setError(null); setMode('poll'); }}
                      className="ui-pill ui-pill--keep-label w-full text-foreground transition-colors hover:bg-surface-2 active:scale-[0.99]"
                    >
                      <BarChart3 size={13} />
                      <span>{t('storyCreatePoll') || 'Criar sondagem'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      <CanvasPicker
        open={showCanvasPicker}
        value={canvasBackgroundId}
        onSelect={setCanvasBackgroundId}
        onClose={() => setShowCanvasPicker(false)}
        frame="story"
      />
    </>
  );
}
