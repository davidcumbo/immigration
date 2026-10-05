import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'motion/react';
import { AlertCircle, ArrowRight, BarChart3, ImagePlus, Loader2, Type, Volume2, VolumeX, Wallpaper, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { uploadToR2 } from '../lib/storage';
import { captureStoryPosition } from '../lib/turismoStoriesClient';
import {
  STORY_VIDEO_FORMAT,
  StoryUploadError,
  isVideoFile,
  prepareStoryVideo,
  publishStoryVideo,
  type PreparedStoryVideo,
  type UploadProgress,
} from '../lib/storyVideoUpload';
import {
  DEFAULT_STORY_BACKGROUND,
  STORY_TEXT_MAX_LENGTH,
  renderStoryTextToBlob,
  storyBackgroundCss,
} from '../lib/storyBackgrounds';
import {
  STORY_TEXT_OVERLAY_MAX_COUNT,
  clampStoryTextOverlay,
  createStoryTextOverlay,
  hasStoryText,
  type StoryTextOverlay,
} from '../lib/storyOverlay';
import { renderStoryCompositionToBlob, type StoryCompositionBackground } from '../lib/canvas/renderStoryCanvas';
import { resolveCanvasEntry, resolveVariantUrls } from '../lib/canvas/catalog';
import type { CanvasVariant } from '../lib/canvas/types';
import { getSlidePalette, DEFAULT_SLIDE_COLOR } from '../lib/slideThemes';
import { useCanvasEntry, useCanvasManifest } from '../hooks/useCanvasCatalog';
import { CanvasPicker } from './canvas/CanvasPicker';
import { PollComposer } from './PollComposer';
import { PollDraft, createEmptyPollDraft, isPollDraftValid, toCreatePollParams } from '../lib/pollDraft';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { Avatar } from './Avatar';
import { StoryTextLayer } from './story/StoryTextLayer';
import { StoryTextEditor, type StoryEditorBox } from './story/StoryTextEditor';
import { STORY_BAR_GAP, STORY_BAR_HEIGHT, useStoryLayout } from './story/useStoryLayout';
import './story/storyEditor.css';

interface StoryComposerProps {
  open: boolean;
  onClose: () => void;
  /** A file the caller already had the user pick; loaded as soon as the composer opens. */
  initialFile?: File | null;
  /** Fires after the story is stored, before the composer closes itself. */
  onPosted?: () => void;
  /**
   * OPTIONAL extra reporting on top of the composer's own message — /turismo passes its themed
   * alert. It is not how the user finds out something went wrong: the composer always shows the
   * reason itself (two of the mount sites never passed one, and a failed video upload once
   * reached nobody but the console).
   */
  onError?: (message: string) => void;
}

type Mode = 'start' | 'photo' | 'video' | 'canvas' | 'poll';

/**
 * The background of a Canvas story. `auto` follows the library's first popular photo once the
 * manifest loads; `photo` is one the author picked (its thumbnail rides along so it shows the
 * instant it is tapped); `plain` is the picker's "clean" choice, the default dark gradient.
 */
type CanvasChoice =
  | { kind: 'auto' }
  | { kind: 'photo'; id: string; thumb: CanvasVariant | null }
  | { kind: 'plain' };

type PublishInput =
  | { kind: 'photo'; file: File; src: string; caption: string; overlays: StoryTextOverlay[] }
  | { kind: 'video'; prepared: PreparedStoryVideo; caption: string }
  | { kind: 'canvas'; canvasId: string | null; caption: string; overlays: StoryTextOverlay[] }
  | { kind: 'poll'; draft: PollDraft };

const CAPTION_LINE = 21;
const CAPTION_IDLE_LINES = 3;

function pollHasContent(draft: PollDraft): boolean {
  return Boolean(draft.question.trim() || draft.options.some((option) => option.trim()));
}

/**
 * "Post a story" — Instagram's story editor (the owner's reference screenshot, 2026-10-02).
 *
 * The story is a 9:16 card with a close disc top-left and the tools top-right; the caption is
 * typed on the card's foot; under it, "Your story" and the blue send button. The photo, the
 * video or the Canvas background is on the card the moment it is chosen, and the author writes
 * ON it with the "Aa" tool (story/StoryTextEditor + story/StoryTextLayer).
 *
 * What is stored, per kind — every surface outside the two viewers only ever shows `media_url`
 * as a picture, and that invariant is kept:
 *   PHOTO, no text  — the file as picked, straight to R2's `stories/` prefix (unchanged).
 *   PHOTO with text — the photo and the text painted into one 1080×1920 image (what Instagram
 *                     posts too), so the text is in every thumbnail as well as the story.
 *   CANVAS          — the same: the library photo (or the dark gradient) with the author's text,
 *                     painted to one image and stored as an ordinary photo story.
 *   VIDEO           — the Shorts pipeline (resumable upload, server-side probe, publish). The
 *                     text tool is not offered: words cannot be painted into a video here.
 *   POLL            — unchanged: a preview image plus the `polls` row the viewer draws from.
 * The caption is `description`, which the viewer shows on the photo's foot like Instagram's.
 *
 * Portalled to <body> and always dark, like the story viewer it opens over: an immersive
 * editor, not a dialog — only its "discard?" prompt is the platform's liquid card.
 */
export function StoryComposer({ open, onClose, onPosted, onError, initialFile }: StoryComposerProps) {
  const { t } = useLanguage();
  const { profile } = useAuth();
  const queryClient = useQueryClient();

  const [mode, setMode] = useState<Mode>('start');
  const [file, setFile] = useState<File | null>(null);
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [overlays, setOverlays] = useState<StoryTextOverlay[]>([]);
  const [editing, setEditing] = useState<StoryTextOverlay | null>(null);
  const [canvasChoice, setCanvasChoice] = useState<CanvasChoice>({ kind: 'auto' });
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pollDraft, setPollDraft] = useState<PollDraft>(createEmptyPollDraft());
  const [muted, setMuted] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [captionFocused, setCaptionFocused] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  /**
   * A picked video is prepared (checked, compressed, poster captured) the moment it lands
   * in the editor, not when "publish" is pressed. The creator sees it happen, a video that
   * cannot be posted says so at once, and by the time they have written a caption the
   * upload can start immediately.
   */
  const [prep, setPrep] = useState<
    | { status: 'working'; progress: number }
    | { status: 'ready'; prepared: PreparedStoryVideo }
    | null
  >(null);
  const [prepNote, setPrepNote] = useState<string | null>(null);
  const prepRun = useRef<AbortController | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedFullId, setLoadedFullId] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const textInputRef = useRef<HTMLTextAreaElement>(null);
  const captionRef = useRef<HTMLTextAreaElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  // The colour, style, alignment and size the author last used — a new block starts from them,
  // as on Instagram.
  const lastLook = useRef<Pick<StoryTextOverlay, 'colorId' | 'style' | 'align' | 'size'> | null>(null);
  // One key per composed story, so a retry after a dropped connection resumes the same upload
  // session instead of starting a second one (and a second R2 object).
  const idempotencyKey = useRef<string>(crypto.randomUUID());
  // Object URLs, not data: URLs — a phone photo read through FileReader is base64'd into memory
  // and arrives seconds later; an object URL shows the picture immediately.
  const objectUrl = useRef<string | null>(null);

  const layout = useStoryLayout(rootRef, open);
  const { data: manifest } = useCanvasManifest();

  const canvasId = canvasChoice.kind === 'photo'
    ? canvasChoice.id
    : canvasChoice.kind === 'auto'
      ? manifest?.popular?.[0]?.id ?? null
      : null;
  const canvasThumb = canvasChoice.kind === 'photo'
    ? canvasChoice.thumb ?? manifest?.popular?.find((entry) => entry.id === canvasChoice.id)?.thumb ?? null
    : canvasChoice.kind === 'auto'
      ? manifest?.popular?.[0]?.thumb ?? null
      : null;
  const { data: canvasEntry } = useCanvasEntry(mode === 'canvas' ? canvasId : null);

  const releaseObjectUrl = () => {
    if (objectUrl.current) {
      URL.revokeObjectURL(objectUrl.current);
      objectUrl.current = null;
    }
  };
  useEffect(() => releaseObjectUrl, []);

  /** Shows the reason on the story AND hands it to the optional callback. */
  const reportError = (message: string) => {
    setError(message);
    onError?.(message);
  };

  const stopPreparing = () => {
    prepRun.current?.abort();
    prepRun.current = null;
    setPrep(null);
    setPrepNote(null);
  };

  const startPreparing = (picked: File) => {
    prepRun.current?.abort();
    const run = new AbortController();
    prepRun.current = run;
    setPrepNote(null);
    setPrep({ status: 'working', progress: 0 });
    prepareStoryVideo(picked, {
      signal: run.signal,
      onProgress: (fraction) => {
        if (prepRun.current === run) setPrep({ status: 'working', progress: fraction });
      },
    }).then((prepared) => {
      // A newer pick, or a closed composer, owns the state now.
      if (prepRun.current !== run) return;
      setPrep({ status: 'ready', prepared });
      const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0);
      setPrepNote(
        prepared.outputBytes < prepared.sourceBytes * 0.9
          ? `${t('storyVideoReady')} · ${mb(prepared.sourceBytes)} MB → ${mb(prepared.outputBytes)} MB`
          : `${t('storyVideoReady')} · ${mb(prepared.outputBytes)} MB`
      );
    }).catch((err) => {
      if (prepRun.current !== run || run.signal.aborted) return;
      setPrep(null);
      reportError(err instanceof StoryUploadError ? err.message : t('errorPostingTourismPhoto'));
    });
  };

  // The "ready" line is a confirmation, not a fixture: it steps aside after a few seconds.
  useEffect(() => {
    if (!prepNote) return;
    const id = window.setTimeout(() => setPrepNote(null), 5000);
    return () => window.clearTimeout(id);
  }, [prepNote]);

  // Leaving the composer must not leave an encoder running behind it.
  useEffect(() => () => prepRun.current?.abort(), []);

  const reset = () => {
    releaseObjectUrl();
    setMode('start');
    setFile(null);
    setMediaUrl(null);
    setCaption('');
    setOverlays([]);
    setEditing(null);
    setCanvasChoice({ kind: 'auto' });
    setPickerOpen(false);
    setPollDraft(createEmptyPollDraft());
    setMuted(true);
    setDragging(false);
    setCaptionFocused(false);
    setConfirmDiscard(false);
    setProgress(null);
    setError(null);
    stopPreparing();
    idempotencyKey.current = crypto.randomUUID();
  };

  const close = () => {
    reset();
    onClose();
  };

  const uploadMutation = useMutation({
    mutationFn: async (input: PublishInput) => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not authenticated');

      // Tags the story so it can surface as an avatar pin on the HIMMIH map. Resolves to null
      // when location is refused or unavailable — the story is still published, just never on
      // the map.
      const position = await captureStoryPosition();
      const coordinates = { latitude: position?.latitude ?? null, longitude: position?.longitude ?? null };

      if (input.kind === 'poll') {
        // The question rendered into the same 9:16 picture every thumbnail surface already
        // shows as a plain <img>; the live voting UI only exists in the viewer (StoryPoll).
        const rendered = await renderStoryTextToBlob(`\u{1F4CA} ${input.draft.question}`, DEFAULT_STORY_BACKGROUND);
        if (!rendered) throw new Error(t('storyTextRenderFailed'));
        const extension = rendered.type === 'image/webp' ? 'webp' : 'jpg';
        const { url: publicUrl } = await uploadToR2('stories', rendered, { filename: `story-poll.${extension}` });
        const { data: storyRow, error: insertError } = await supabase
          .from('turismo_posts')
          .insert({
            user_id: user.id,
            media_url: publicUrl,
            media_type: 'poll',
            description: input.draft.question.slice(0, STORY_TEXT_MAX_LENGTH),
            ...coordinates,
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

      const description = input.caption.trim().slice(0, STORY_TEXT_MAX_LENGTH);

      if (input.kind === 'video') {
        await publishStoryVideo({
          prepared: input.prepared,
          description,
          ...coordinates,
          idempotencyKey: idempotencyKey.current,
          onProgress: setProgress,
        });
        return;
      }

      // `stories`, never `publicity-screens`: story media is the bucket's only ephemeral thing and
      // needs its own prefix for the R2 lifecycle rule to expire it (docs/story-media-lifecycle.md).
      let publicUrl: string;
      if (input.kind === 'photo' && !hasStoryText(input.overlays)) {
        publicUrl = (await uploadToR2('stories', input.file)).url;
      } else {
        let background: StoryCompositionBackground;
        if (input.kind === 'photo') {
          background = { kind: 'photo', src: input.src };
        } else {
          // The library photo at full size; if the catalog cannot be reached the story still
          // posts, on the same dark gradient the editor showed while it was loading.
          const entry = input.canvasId
            ? (canvasEntry && canvasEntry.id === input.canvasId ? canvasEntry : await resolveCanvasEntry(input.canvasId).catch(() => null))
            : null;
          background = entry ? { kind: 'canvas', entry } : { kind: 'gradient', background: DEFAULT_STORY_BACKGROUND };
        }
        const rendered = await renderStoryCompositionToBlob(background, input.overlays);
        if (!rendered) throw new Error(t('storyTextRenderFailed'));
        const extension = rendered.type === 'image/webp' ? 'webp' : 'jpg';
        publicUrl = (await uploadToR2('stories', rendered, { filename: `story.${extension}` })).url;
      }

      const { error: insertError } = await supabase
        .from('turismo_posts')
        .insert({ user_id: user.id, media_url: publicUrl, description, ...coordinates });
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
      // A StoryUploadError carries a specific reason straight from the server (too long,
      // unsupported format, quota, poster refused) — the only thing that says what to do next.
      reportError(err instanceof StoryUploadError ? err.message : t('errorPostingTourismPhoto'));
    },
  });
  const busy = uploadMutation.isPending;

  const acceptFile = (picked: File) => {
    setError(null);
    // A different file is a different story: without a fresh key, a second video picked after a
    // failed attempt would RESUME the first one's upload session and publish the wrong video.
    idempotencyKey.current = crypto.randomUUID();
    const video = isVideoFile(picked);
    if (video) {
      if (!(STORY_VIDEO_FORMAT.acceptedMimeTypes as readonly string[]).includes(picked.type)) {
        reportError(t('storyVideoFormatUnsupported'));
        return;
      }
      // The camera original, which is compressed before upload — the size limit is applied
      // to that result (in prepareStoryVideo), not to what was picked.
      if (picked.size > STORY_VIDEO_FORMAT.maxPickBytes) {
        reportError(t('storyVideoTooLarge'));
        return;
      }
    }
    releaseObjectUrl();
    objectUrl.current = URL.createObjectURL(picked);
    setFile(picked);
    setMediaUrl(objectUrl.current);
    setEditing(null);
    if (video) {
      // Words cannot be painted into a video, so a video story carries none.
      setOverlays([]);
      setMode('video');
      // Straight into the editor, and to work: the video is prepared right here, in view.
      startPreparing(picked);
    } else {
      stopPreparing();
      // Text written on a Canvas background moves onto the photo with it.
      setMode('photo');
    }
    setPollDraft(createEmptyPollDraft());
  };

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files?.[0];
    event.target.value = '';
    if (picked) acceptFile(picked);
  };

  // A file chosen BEFORE the composer opened (the story viewer's end-of-tray prompt) goes
  // through exactly the same validation as one picked inside it.
  useEffect(() => {
    if (open && initialFile) acceptFile(initialFile);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialFile]);

  useEffect(() => {
    const video = videoRef.current;
    if (video) video.muted = muted;
  }, [muted, mediaUrl]);

  /* ── text blocks ───────────────────────────────────────────────────────────────────────── */

  const textAllowed = mode === 'photo' || mode === 'canvas';

  /**
   * Opens the editor on `draft`. The focus happens HERE, inside the tap that called it — iOS
   * raises the keyboard only for a focus made during a user gesture, never from an effect.
   */
  const openEditor = (draft: StoryTextOverlay) => {
    textInputRef.current?.focus({ preventScroll: true });
    setEditing(draft);
  };

  const startNewText = () => {
    if (!textAllowed || busy || overlays.length >= STORY_TEXT_OVERLAY_MAX_COUNT) return;
    openEditor(createStoryTextOverlay(lastLook.current ?? {}));
  };

  const finishEditing = (lines: string[]) => {
    const draft = editing;
    setEditing(null);
    if (!draft) return;
    if (!draft.text.trim()) {
      setOverlays((list) => list.filter((overlay) => overlay.id !== draft.id));
      return;
    }
    const next = clampStoryTextOverlay({ ...draft, lines: lines.length ? lines : draft.text.split('\n') });
    lastLook.current = { colorId: next.colorId, style: next.style, align: next.align, size: next.size };
    setOverlays((list) => (list.some((overlay) => overlay.id === next.id)
      ? list.map((overlay) => (overlay.id === next.id ? next : overlay))
      : [...list, next]));
  };

  const updateOverlay = useCallback((next: StoryTextOverlay) => {
    setOverlays((list) => list.map((overlay) => (overlay.id === next.id ? next : overlay)));
  }, []);

  const removeOverlay = useCallback((id: string) => {
    setOverlays((list) => list.filter((overlay) => overlay.id !== id));
  }, []);

  /* ── closing ───────────────────────────────────────────────────────────────────────────── */

  const dirty = Boolean(file)
    || hasStoryText(overlays)
    || Boolean(caption.trim())
    || (mode === 'poll' && pollHasContent(pollDraft));

  const requestClose = () => {
    if (busy) return;
    if (dirty) setConfirmDiscard(true);
    else close();
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (pickerOpen) return; // the picker closes itself
      if (confirmDiscard) { setConfirmDiscard(false); return; }
      if (editing) return; // the editor's own field finishes on Escape
      if (captionFocused) { captionRef.current?.blur(); return; }
      requestClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /* ── publishing ────────────────────────────────────────────────────────────────────────── */

  const canPublish = !busy && (
    mode === 'video'
      // A video can be published once it has been prepared — the button says why it waits.
      ? Boolean(file) && prep?.status === 'ready'
      : mode === 'photo'
      ? Boolean(file)
      : mode === 'canvas'
        ? hasStoryText(overlays)
        : mode === 'poll'
          ? isPollDraftValid(pollDraft)
          : false
  );

  const publish = () => {
    if (!canPublish) return;
    setError(null);
    if (mode === 'poll') uploadMutation.mutate({ kind: 'poll', draft: pollDraft });
    else if (mode === 'canvas') uploadMutation.mutate({ kind: 'canvas', canvasId, caption, overlays });
    else if (mode === 'video' && prep?.status === 'ready') uploadMutation.mutate({ kind: 'video', prepared: prep.prepared, caption });
    else if (mode === 'photo' && file && mediaUrl) uploadMutation.mutate({ kind: 'photo', file, src: mediaUrl, caption, overlays });
  };

  /* ── caption auto-height ───────────────────────────────────────────────────────────────── */

  const captionLifted = captionFocused && layout.keyboard;
  useLayoutEffect(() => {
    const field = captionRef.current;
    if (!field) return;
    const max = captionLifted ? 5 * CAPTION_LINE + 24 : CAPTION_IDLE_LINES * CAPTION_LINE;
    field.style.height = 'auto';
    field.style.height = `${Math.min(field.scrollHeight, max)}px`;
  }, [caption, captionLifted, layout.frameW, mode]);

  /* ── rendering ─────────────────────────────────────────────────────────────────────────── */

  const { frameW, frameH, frameLeft, frameTop } = layout;
  const captionAllowed = mode === 'photo' || mode === 'video' || mode === 'canvas';
  // On a phone: the screen's width, from under the status bar down to the keyboard's edge.
  const editorTop = Math.max(layout.visibleTop, frameTop);
  const editorBox: StoryEditorBox = layout.isDesktop
    ? { left: frameLeft, top: frameTop, width: frameW, height: frameH }
    : {
        left: 0,
        top: editorTop,
        width: layout.rootW,
        height: Math.max(0, Math.min(layout.visibleTop + layout.visibleHeight, frameTop + frameH + STORY_BAR_GAP + STORY_BAR_HEIGHT) - editorTop),
      };
  const preparing = mode === 'video' && prep?.status === 'working';
  const percent = preparing
    ? Math.round((prep?.status === 'working' ? prep.progress : 0) * 100)
    : progress ? Math.round(progress.progress * 100) : 0;
  const pollPalette = getSlidePalette(DEFAULT_SLIDE_COLOR);

  const pillLabel = busy
    ? mode === 'video'
      ? progress?.phase === 'finalizing' ? t('storyVideoProcessing')
        // 'preparing' is the on-device compression pass, which has real progress of its own.
        : progress?.phase === 'preparing' ? `${t('storyVideoProcessing')} ${percent}%`
        : `${t('storyVideoUploading')} ${percent}%`
      : t('posting')
    : preparing
      ? `${t('storyVideoPreparing')} ${percent}%`
      : t('storyYourStory') || 'A sua história';

  const replaceMediaTool = (
    <label
      className="story-ed-disc ui-liquid ui-liquid--dark"
      aria-label={t('storyReplaceMedia') || t('selectPhotoOrVideo')}
      title={t('storyReplaceMedia') || t('selectPhotoOrVideo')}
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          (event.currentTarget.querySelector('input') as HTMLInputElement | null)?.click();
        }
      }}
    >
      <ImagePlus size={22} strokeWidth={2} />
      <input type="file" accept={STORY_VIDEO_FORMAT.acceptAttributeWithImages} onChange={handleFileSelect} disabled={busy} />
    </label>
  );

  const renderBackground = () => {
    if (mode === 'photo' && mediaUrl) {
      // `cover`: the viewers show a photo story cover-fitted, and the text export paints it so.
      return <img src={mediaUrl} alt={t('previewAlt')} className="story-ed-fill story-ed-fill--cover" draggable={false} />;
    }
    if (mode === 'video' && mediaUrl) {
      // `contain`: a story video is never cropped, so a clip that is not 9:16 is letterboxed.
      return (
        <video
          ref={videoRef}
          src={mediaUrl}
          className="story-ed-fill story-ed-fill--contain"
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
        />
      );
    }
    if (mode === 'canvas') {
      if (canvasChoice.kind === 'plain' || (!canvasThumb && !canvasEntry)) {
        return <div className="story-ed-fill" style={{ background: storyBackgroundCss(DEFAULT_STORY_BACKGROUND) }} />;
      }
      const thumb = canvasThumb ? resolveVariantUrls(canvasThumb) : null;
      const full = canvasEntry && canvasEntry.id === canvasId ? resolveVariantUrls(canvasEntry.full) : null;
      return (
        <>
          {/* The thumbnail the picker just showed is already cached: it fills the card the
              instant a background is chosen, and the full-size photo fades in over it. */}
          {thumb && (
            <picture key={`thumb-${canvasId}`}>
              <source srcSet={thumb.avif} type="image/avif" />
              <img src={thumb.webp} alt="" className="story-ed-fill story-ed-fill--cover" draggable={false} />
            </picture>
          )}
          {full && (
            <picture key={`full-${canvasId}`}>
              <source srcSet={full.avif} type="image/avif" />
              <img
                src={full.webp}
                alt=""
                decoding="async"
                draggable={false}
                className="story-ed-fill story-ed-fill--cover story-ed-fill--fade"
                data-loaded={loadedFullId === canvasId ? 'true' : undefined}
                onLoad={() => setLoadedFullId(canvasId)}
              />
            </picture>
          )}
          {canvasEntry?.overlay === 'subtle-dark' && <div className="story-ed-canvas-scrim" />}
        </>
      );
    }
    if (mode === 'poll') return <div className="story-ed-fill" style={{ background: pollPalette.background }} />;
    return null;
  };

  const body = (
    <AnimatePresence>
      {open && (
        <motion.div
          key="story-composer"
          ref={rootRef}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          role="dialog"
          aria-modal="true"
          aria-label={t('postOnTurismo')}
          className="story-ed"
          // Dark glass in both themes: the editor sits over a photo, like the Shorts controls.
          data-liquid="dark"
          data-compact={frameW > 0 && frameW < 320 ? 'true' : undefined}
          data-dragging={dragging ? 'true' : undefined}
          data-editing={editing ? 'true' : undefined}
          onClick={(event) => event.stopPropagation()}
        >
          {/* The page dimmed exactly as "Criar publicação" dims it; on a desktop a press on it
              beside the card is a request to close. */}
          <div
            className="story-ed-scrim"
            onPointerDown={() => { if (layout.isDesktop) requestClose(); }}
          />
          {layout.ready && (
            <>
              {/* The editor's card: the platform's liquid dialog, the same one "Criar publicação" is
                  drawn in — the whole screen on a phone, wrapped round the story on a desktop. It
                  holds nothing; the story and its controls sit on it. */}
              <div
                aria-hidden
                // `max-h-none`: the dialog anatomy caps a liquid panel at 100dvh − 24px unless it
                // states a height; this one is the whole screen on a phone.
                className="ui-card ui-card--flush ui-liquid-dialog ui-liquid-dialog--sheet max-h-none story-ed-panel"
                style={layout.isDesktop
                  ? { left: frameLeft - 12, top: frameTop - 12, width: frameW + 24, height: frameH + STORY_BAR_GAP + STORY_BAR_HEIGHT + 24 }
                  : { inset: 0 }}
              />
              <div
                className="story-ed-frame"
                data-mode={mode}
                style={{ left: frameLeft, top: frameTop, width: frameW, height: frameH }}
              >
                {renderBackground()}
                {captionAllowed && <div className="story-ed-caption-scrim" />}

                {mode === 'start' && (
                  <div className="story-ed-start">
                    <div>
                      <p className="story-ed-start-title">{t('shareYourMoment')}</p>
                      <p className="story-ed-start-hint">
                        {t('photoVisible48h')}
                        <br />
                        {t('storyVideoHint')}
                      </p>
                    </div>
                    <div className="story-ed-start-actions">
                      <label className="story-ed-choice story-ed-choice--primary">
                        <ImagePlus size={18} strokeWidth={2.4} />
                        <span>{t('selectPhotoOrVideo')}</span>
                        <input type="file" accept={STORY_VIDEO_FORMAT.acceptAttributeWithImages} onChange={handleFileSelect} />
                      </label>
                      <button
                        type="button"
                        className="story-ed-choice"
                        onClick={() => {
                          setError(null);
                          setMode('canvas');
                          // Straight into typing, like Instagram's "Create": the keyboard comes up
                          // with the first tap.
                          openEditor(createStoryTextOverlay(lastLook.current ?? {}));
                        }}
                      >
                        <Type size={18} strokeWidth={2.4} />
                        <span>{t('storyWriteText')}</span>
                      </button>
                      <button
                        type="button"
                        className="story-ed-choice"
                        onClick={() => { setError(null); setMode('poll'); }}
                      >
                        <BarChart3 size={18} strokeWidth={2.4} />
                        <span>{t('storyCreatePoll') || 'Criar sondagem'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {mode === 'poll' && (
                  <div className="story-ed-poll">
                    <PollComposer draft={pollDraft} onDraftChange={setPollDraft} disabled={busy} />
                  </div>
                )}

                {mode === 'canvas' && !hasStoryText(overlays) && !editing && (
                  <div className="story-ed-hint" aria-hidden>{t('storyTapToType') || 'Toque para escrever'}</div>
                )}

                {textAllowed && (
                  <StoryTextLayer
                    overlays={overlays}
                    frameW={frameW}
                    frameH={frameH}
                    hiddenId={editing?.id ?? null}
                    onChange={updateOverlay}
                    onRemove={removeOverlay}
                    onEdit={(overlay) => { if (!busy) openEditor({ ...overlay }); }}
                    onTapEmpty={mode === 'canvas' && !hasStoryText(overlays) ? startNewText : undefined}
                    onDraggingChange={setDragging}
                    labelFor={(overlay) => `${t('storyEditText') || 'Editar texto'}: ${overlay.text}`}
                    trashLabel={t('storyDragToDelete') || 'Arraste para aqui para apagar'}
                  />
                )}

                <button
                  type="button"
                  onClick={requestClose}
                  disabled={busy}
                  aria-label={t('cancel')}
                  title={t('cancel')}
                  className="story-ed-disc ui-liquid ui-liquid--dark story-ed-close story-ed-chrome"
                >
                  <X size={26} strokeWidth={2} />
                </button>

                {mode !== 'start' && (
                  <div className="story-ed-tools story-ed-chrome">
                    {textAllowed && (
                      <button
                        type="button"
                        className="story-ed-disc ui-liquid ui-liquid--dark"
                        onClick={startNewText}
                        disabled={busy || overlays.length >= STORY_TEXT_OVERLAY_MAX_COUNT}
                        aria-label={t('storyAddText') || 'Texto'}
                        title={t('storyAddText') || 'Texto'}
                      >
                        <span className="story-ed-aa">Aa</span>
                      </button>
                    )}
                    {mode === 'canvas' && (
                      <button
                        type="button"
                        className="story-ed-disc ui-liquid ui-liquid--dark"
                        onClick={() => setPickerOpen(true)}
                        disabled={busy}
                        aria-label={t('storyTextBackground') || 'Fundo'}
                        title={t('storyTextBackground') || 'Fundo'}
                      >
                        <Wallpaper size={22} strokeWidth={2} />
                      </button>
                    )}
                    {mode === 'video' && (
                      <button
                        type="button"
                        className="story-ed-disc ui-liquid ui-liquid--dark"
                        onClick={() => setMuted((value) => !value)}
                        aria-label={muted ? t('unmute') : t('mute')}
                        title={muted ? t('unmute') : t('mute')}
                        aria-pressed={!muted}
                      >
                        {muted ? <VolumeX size={22} strokeWidth={2} /> : <Volume2 size={22} strokeWidth={2} />}
                      </button>
                    )}
                    {replaceMediaTool}
                  </div>
                )}

                {/* Preparation, in the middle of the frame where it cannot be missed: what is
                    happening to the video and how far along it is. */}
                {(preparing || (mode === 'video' && prepNote)) && (
                  <div
                    role="status"
                    aria-live="polite"
                    style={{ position: 'absolute', left: 0, right: 0, top: '42%', display: 'flex', justifyContent: 'center', pointerEvents: 'none', zIndex: 5 }}
                  >
                    <div
                      className="ui-liquid ui-liquid--dark"
                      style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', borderRadius: 999, color: '#fff', fontSize: 14, fontWeight: 700, maxWidth: '86%' }}
                    >
                      {preparing && <Loader2 size={18} className="animate-spin" style={{ flexShrink: 0 }} />}
                      <span>{preparing ? `${t('storyVideoPreparing')} ${percent}%` : prepNote}</span>
                    </div>
                  </div>
                )}

                {error && (
                  <div className="story-ed-banner ui-liquid ui-liquid--dark" role="alert" aria-live="assertive">
                    <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                    <p>{error}</p>
                    <button type="button" onClick={() => setError(null)} aria-label={t('close')}>
                      <X size={14} />
                    </button>
                  </div>
                )}

                {/* Video uploads are slow enough on mobile data that a spinner alone reads as a
                    hang; parts land one at a time, so real progress is shown. */}
                {(preparing || (busy && mode === 'video')) && (
                  <div className="story-ed-progress" aria-hidden>
                    <span style={{ width: `${Math.max(4, percent)}%` }} />
                  </div>
                )}
              </div>

              {captionAllowed && (
                <>
                  {captionLifted && <div className="story-ed-dim" onPointerDown={(event) => { event.preventDefault(); captionRef.current?.blur(); }} />}
                  <textarea
                    ref={captionRef}
                    className="story-ed-caption story-ed-chrome"
                    data-lifted={captionLifted ? 'true' : undefined}
                    value={caption}
                    rows={1}
                    maxLength={STORY_TEXT_MAX_LENGTH}
                    disabled={busy}
                    placeholder={t('storyCaptionPlaceholder') || 'Adicione uma legenda…'}
                    aria-label={t('storyCaptionPlaceholder') || 'Adicione uma legenda…'}
                    onChange={(event) => setCaption(event.target.value.slice(0, STORY_TEXT_MAX_LENGTH))}
                    onFocus={() => setCaptionFocused(true)}
                    onBlur={() => setCaptionFocused(false)}
                    style={captionLifted
                      ? { left: 10, width: layout.rootW - 20, bottom: layout.rootH - (layout.visibleTop + layout.visibleHeight) + 10 }
                      : { left: frameLeft + 20, width: Math.max(40, frameW - 40), bottom: layout.rootH - (frameTop + frameH) + 16 }}
                  />
                </>
              )}

              <div
                className="story-ed-bar story-ed-chrome"
                style={{ left: frameLeft, top: frameTop + frameH + STORY_BAR_GAP, width: frameW, height: STORY_BAR_HEIGHT }}
              >
                <button
                  type="button"
                  className="story-ed-pill"
                  onClick={publish}
                  disabled={!canPublish}
                  data-idle={!canPublish && !busy ? 'true' : undefined}
                  aria-label={`${t('publish')} — ${t('storyYourStory') || 'A sua história'}`}
                >
                  <Avatar src={profile?.avatar_url} alt="" className="story-ed-avatar" />
                  <span className="story-ed-pill-label">{pillLabel}</span>
                </button>
                <button
                  type="button"
                  className="story-ed-send"
                  onClick={publish}
                  disabled={!canPublish}
                  data-busy={busy ? 'true' : undefined}
                  aria-label={t('publish')}
                  title={t('publish')}
                >
                  {busy ? <Loader2 size={22} strokeWidth={2.75} className="animate-spin" /> : <ArrowRight size={24} strokeWidth={2.75} />}
                </button>
              </div>

              {/* Mounted on the start screen too: "Write a text" focuses its field inside the
                  tap itself, before the Canvas story exists, or iOS would not raise the keyboard. */}
              {(textAllowed || mode === 'start') && (
                <StoryTextEditor
                  open={editing !== null}
                  draft={editing}
                  box={editorBox}
                  frameW={frameW}
                  inputRef={textInputRef}
                  onChange={setEditing}
                  onDone={finishEditing}
                  labels={{
                    done: t('done'),
                    placeholder: t('storyTextPlaceholder'),
                    style: t('storyTextStyle') || 'Estilo do texto',
                    align: t('storyTextAlign') || 'Alinhamento',
                    size: t('storyTextSize') || 'Tamanho do texto',
                    color: t('storyTextColor') || 'Cor',
                  }}
                />
              )}

              {confirmDiscard && (
                <div className="story-ed-confirm" onPointerDown={(event) => { if (event.target === event.currentTarget) setConfirmDiscard(false); }}>
                  <div
                    role="alertdialog"
                    aria-modal="true"
                    aria-label={t('discardChanges')}
                    className="ui-card ui-card--flush ui-card--padded ui-liquid-dialog"
                  >
                    <h3 className="ui-section-label">{t('discardChanges')}</h3>
                    <p className="ui-row-desc">{t('storyDiscardBody') || 'Se sair agora, a história não é publicada e perde as alterações.'}</p>
                    {/* Stacked, as on Instagram — and so neither label wraps on a 320px phone. */}
                    <div className="ui-dialog-foot" style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 16 }}>
                      <button type="button" className="ui-pill ui-pill--danger ui-pill--keep-label" onClick={close}>
                        {t('storyDiscard') || 'Descartar'}
                      </button>
                      <button type="button" className="ui-pill ui-pill--keep-label" onClick={() => setConfirmDiscard(false)}>
                        {t('storyKeepEditing') || 'Continuar a editar'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return null;
  return (
    <>
      {createPortal(body, document.body)}
      {/* Beside the composer in <body>, so it opens above it wherever the composer was mounted. */}
      {createPortal(
        <CanvasPicker
          open={pickerOpen}
          value={canvasId}
          onSelect={(id, entry) => {
            if (id === null) setCanvasChoice({ kind: 'plain' });
            else setCanvasChoice({ kind: 'photo', id, thumb: entry?.thumb ?? null });
          }}
          onClose={() => setPickerOpen(false)}
          frame="story"
        />,
        document.body,
      )}
    </>
  );
}
