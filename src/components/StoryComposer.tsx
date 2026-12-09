import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { AlertCircle, ArrowRight, BarChart3, ChevronDown, ChevronUp, ImagePlus, Loader2, Type, Volume2, VolumeX, Wallpaper, X } from 'lucide-react';
import {
  STORY_VIDEO_FORMAT,
  StoryUploadError,
  prepareStoryVideo,
  type PreparedStoryVideo,
} from '../lib/storyVideoUpload';
import { enqueueStoryPublish } from '../lib/publishQueue/engine';
import { prepareImageForUpload } from '../lib/imageCompression';
import { checkPickedImage, type PickedImageProblem } from '../lib/storage';
import { containsDisallowedTextControls } from '../lib/textSecurity';
import {
  STORY_SEQUENCE_MAX_IMAGES,
  planStorySequence,
  storySequencePublishOrder,
} from '../lib/storySequence';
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
import {
  PollDraft,
  createEmptyPollDraft,
  isPollDraftValid,
  pollDraftOptions,
  toCreatePollParams,
} from '../lib/pollDraft';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { useArticleMentionComposer } from '../hooks/useArticleMentionComposer';
import { Avatar } from './Avatar';
import { ReflectiveMediaWash } from './media/ReflectiveMediaWash';
import { StorySharpImage, StorySharpVideo } from './media/StorySharpMedia';
import { MentionSuggest } from './MentionSuggest';
import { StoryTextLayer } from './story/StoryTextLayer';
import { StoryTextEditor, type StoryEditorBox } from './story/StoryTextEditor';
import { STORY_BAR_GAP, STORY_BAR_HEIGHT, useStoryLayout } from './story/useStoryLayout';
import './story/storyEditor.css';
import { mediaSrc } from '../lib/platform';
import { guideSignal } from '../guide/core';

const STORY_PHOTO_ERROR_KEYS: Record<PickedImageProblem, string> = {
  not_image: 'authErrPhotoNotImage',
  unsupported: 'authErrPhotoUnsupported',
  too_large: 'authErrPhotoTooLarge',
  corrupt: 'authErrPhotoCorrupt',
  undecodable: 'storyPhotoUndecodable',
  dimensions: 'authErrPhotoDimensions',
};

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

/** One photo in a multi-pick sequence — each becomes its own story on publish. */
interface SequenceSlide {
  id: string;
  file: File;
  url: string;
  caption: string;
  overlays: StoryTextOverlay[];
}

/**
 * The background of a Canvas story. `auto` follows the library's first popular photo once the
 * manifest loads; `photo` is one the author picked (its thumbnail rides along so it shows the
 * instant it is tapped); `plain` is the picker's "clean" choice, the default dark gradient.
 */
type CanvasChoice =
  | { kind: 'auto' }
  | { kind: 'photo'; id: string; thumb: CanvasVariant | null }
  | { kind: 'plain' };

function newSlideId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `slide-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/** A video being prepared: the editor shows it, and publishing can take it over unfinished. */
interface PrepRun {
  controller: AbortController;
  promise: Promise<PreparedStoryVideo>;
  /** Whoever else follows its progress — the background publisher, once it has taken over. */
  listeners: Set<(fraction: number) => void>;
  last: number;
}

const CAPTION_LINE = 21;
const CAPTION_IDLE_LINES = 3;

function pollHasContent(draft: PollDraft): boolean {
  return Boolean(draft.question.trim() || draft.options.some((option) => option.trim()));
}

/**
 * "Post a story" — the story editor (measured from the owner's reference screenshot, 2026-10-02).
 *
 * The story is a 9:16 card with a close disc top-left and the tools top-right; the caption is
 * typed on the card's foot; under it, "Your story" and the blue send button. The photo, the
 * video or the Canvas background is on the card the moment it is chosen, and the author writes
 * ON it with the "Aa" tool (story/StoryTextEditor + story/StoryTextLayer).
 *
 * What is stored, per kind — every surface outside the two viewers only ever shows `media_url`
 * as a picture, and that invariant is kept:
 *   PHOTO, no text  — natural-aspect re-encode (`prepareImageForUpload`) only. Never bake a
 *                     9:16 reflective frame into the file — editor and viewer both apply the
 *                     live `ReflectiveMediaWash` on the same pixels (owner 2026-12-09).
 *   PHOTO with text — the photo and the text painted into one 1080×1920 image (wash + contain
 *                     + overlays), so the text is in every thumbnail as well as the story.
 *   CANVAS          — the same: the library photo (or the dark gradient) with the author's text,
 *                     painted to one image and stored as an ordinary photo story.
 *   VIDEO           — the Shorts pipeline (resumable upload, server-side probe, publish). The
 *                     text tool is not offered: words cannot be painted into a video here.
 *   POLL            — unchanged: a preview image plus the `polls` row the viewer draws from.
 * The caption is `description`, which the viewer shows on the photo's foot.
 *
 * Portalled to <body> and always dark, like the story viewer it opens over: an immersive
 * editor, not a dialog — only its "discard?" prompt is the platform's liquid card.
 */
export function StoryComposer({ open, onClose, onPosted, onError, initialFile }: StoryComposerProps) {
  const { t } = useLanguage();
  const { profile, user } = useAuth();

  const [mode, setMode] = useState<Mode>('start');
  const [file, setFile] = useState<File | null>(null);
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [sequence, setSequence] = useState<SequenceSlide[]>([]);
  const [sequenceIndex, setSequenceIndex] = useState(0);
  const [caption, setCaption] = useState('');
  const [captionCaret, setCaptionCaret] = useState(0);
  const articleMentions = useArticleMentionComposer();
  const [overlays, setOverlays] = useState<StoryTextOverlay[]>([]);
  const [editing, setEditing] = useState<StoryTextOverlay | null>(null);
  const [canvasChoice, setCanvasChoice] = useState<CanvasChoice>({ kind: 'auto' });
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pollDraft, setPollDraft] = useState<PollDraft>(createEmptyPollDraft());
  const [muted, setMuted] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [captionFocused, setCaptionFocused] = useState(false);
  /** Multi-photo filmstrip tucked away until the author asks for it again. */
  const [sequenceCollapsed, setSequenceCollapsed] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  // The moment between "publish" and the editor closing: a picture story is painted here
  // (the canvas lives in this page), then handed to the background publisher.
  const [handingOff, setHandingOff] = useState(false);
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
  /** Poster URL for ReflectiveMediaWash under video (same system as the viewer). */
  const [videoWashUrl, setVideoWashUrl] = useState<string | null>(null);
  const videoWashObjectUrl = useRef<string | null>(null);
  const [prepNote, setPrepNote] = useState<string | null>(null);
  const prepRun = useRef<PrepRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedFullId, setLoadedFullId] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const textInputRef = useRef<HTMLTextAreaElement>(null);
  const captionRef = useRef<HTMLTextAreaElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  // The colour, style, alignment and size the author last used — a new block starts from them.
  const lastLook = useRef<Pick<StoryTextOverlay, 'colorId' | 'style' | 'align' | 'size'> | null>(null);
  // Object URLs, not data: URLs — a phone photo read through FileReader is base64'd into memory
  // and arrives seconds later; an object URL shows the picture immediately.
  const objectUrl = useRef<string | null>(null);
  const sequenceUrls = useRef<string[]>([]);
  /** Blocks a double tap from enqueueing the same story twice before the editor closes. */
  const publishStarted = useRef(false);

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
  const releaseVideoWashUrl = () => {
    if (videoWashObjectUrl.current) {
      URL.revokeObjectURL(videoWashObjectUrl.current);
      videoWashObjectUrl.current = null;
    }
    setVideoWashUrl(null);
  };
  const adoptVideoWashBlob = (blob: Blob) => {
    if (videoWashObjectUrl.current) URL.revokeObjectURL(videoWashObjectUrl.current);
    videoWashObjectUrl.current = URL.createObjectURL(blob);
    setVideoWashUrl(videoWashObjectUrl.current);
  };
  const captureVideoWashFrame = () => {
    if (videoWashObjectUrl.current) return;
    const video = videoRef.current;
    if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    try {
      ctx.drawImage(video, 0, 0);
      canvas.toBlob((blob) => {
        if (blob && !videoWashObjectUrl.current) adoptVideoWashBlob(blob);
      }, 'image/jpeg', 0.72);
    } catch {
      // Cross-origin or empty frame — wash waits for the prepared poster.
    }
  };
  const releaseSequenceUrls = () => {
    for (const url of sequenceUrls.current) URL.revokeObjectURL(url);
    sequenceUrls.current = [];
  };
  useEffect(() => () => {
    releaseObjectUrl();
    releaseSequenceUrls();
  }, []);

  /** Persist the open caption / overlays onto the active sequence slide. */
  const snapshotActiveSlide = useCallback((
    slides: SequenceSlide[],
    index: number,
    nextCaption: string,
    nextOverlays: StoryTextOverlay[],
  ): SequenceSlide[] => {
    if (slides.length === 0) return slides;
    const i = Math.max(0, Math.min(index, slides.length - 1));
    return slides.map((slide, at) => (
      at === i ? { ...slide, caption: nextCaption, overlays: nextOverlays } : slide
    ));
  }, []);

  /** Shows the reason on the story AND hands it to the optional callback. */
  const reportError = (message: string) => {
    setError(message);
    onError?.(message);
  };

  const stopPreparing = () => {
    prepRun.current?.controller.abort();
    prepRun.current = null;
    setPrep(null);
    setPrepNote(null);
  };

  const startPreparing = (picked: File) => {
    prepRun.current?.controller.abort();
    const controller = new AbortController();
    const run: PrepRun = { controller, promise: Promise.resolve(null as unknown as PreparedStoryVideo), listeners: new Set(), last: 0 };
    prepRun.current = run;
    setPrepNote(null);
    setPrep({ status: 'working', progress: 0 });
    run.promise = prepareStoryVideo(picked, {
      signal: controller.signal,
      onProgress: (fraction) => {
        run.last = fraction;
        run.listeners.forEach((listener) => listener(fraction));
        if (prepRun.current === run) setPrep({ status: 'working', progress: fraction });
      },
    });
    run.promise.then((prepared) => {
      // A newer pick, a closed composer, or the background publisher owns it now.
      if (prepRun.current !== run) return;
      setPrep({ status: 'ready', prepared });
      adoptVideoWashBlob(prepared.poster);
      const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0);
      setPrepNote(
        prepared.outputBytes < prepared.sourceBytes * 0.9
          ? `${t('storyVideoReady')} · ${mb(prepared.sourceBytes)} MB → ${mb(prepared.outputBytes)} MB`
          : `${t('storyVideoReady')} · ${mb(prepared.outputBytes)} MB`
      );
    }).catch((err) => {
      if (prepRun.current !== run || controller.signal.aborted) return;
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

  // Leaving the composer must not leave an encoder running behind it — unless publishing took
  // it over (then `prepRun` was handed on and is null here).
  useEffect(() => () => prepRun.current?.controller.abort(), []);

  // Publishing carries on in the background tray after this editor closes — possibly with no
  // network by then. Its code is fetched now, while there is one.
  useEffect(() => {
    if (open) void import('./publish/PublishTray').catch(() => undefined);
  }, [open]);

  const reset = () => {
    releaseObjectUrl();
    releaseSequenceUrls();
    releaseVideoWashUrl();
    setMode('start');
    setFile(null);
    setMediaUrl(null);
    setSequence([]);
    setSequenceIndex(0);
    setCaption('');
    setOverlays([]);
    setEditing(null);
    setCanvasChoice({ kind: 'auto' });
    setPickerOpen(false);
    setPollDraft(createEmptyPollDraft());
    setMuted(true);
    setDragging(false);
    setCaptionFocused(false);
    setSequenceCollapsed(false);
    setConfirmDiscard(false);
    setHandingOff(false);
    publishStarted.current = false;
    setError(null);
    stopPreparing();
  };

  const close = () => {
    reset();
    onClose();
  };

  /** After the caption, bring the multi-photo filmstrip back (center tap or avatar). */
  const revealSequenceChrome = () => {
    captionRef.current?.blur();
    setCaptionFocused(false);
    setSequenceCollapsed(false);
  };

  const busy = handingOff;

  const openVideo = (picked: File) => {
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
    releaseObjectUrl();
    releaseSequenceUrls();
    releaseVideoWashUrl();
    setSequence([]);
    setSequenceIndex(0);
    objectUrl.current = URL.createObjectURL(picked);
    setFile(picked);
    setMediaUrl(objectUrl.current);
    setCaption('');
    setOverlays([]);
    setEditing(null);
    setMode('video');
    setPollDraft(createEmptyPollDraft());
    // Straight into the editor, and to work: the video is prepared right here, in view.
    startPreparing(picked);
  };

  const openImageSequence = (files: File[]) => {
    releaseObjectUrl();
    releaseSequenceUrls();
    const slides: SequenceSlide[] = files.map((picked) => {
      const url = URL.createObjectURL(picked);
      sequenceUrls.current.push(url);
      return { id: newSlideId(), file: picked, url, caption: '', overlays: [] };
    });
    const first = slides[0]!;
    setSequence(slides);
    setSequenceIndex(0);
    setFile(first.file);
    setMediaUrl(first.url);
    setCaption('');
    setOverlays([]);
    setEditing(null);
    setMode('photo');
    setPollDraft(createEmptyPollDraft());
    stopPreparing();
  };

  const acceptFiles = async (list: File[]) => {
    setError(null);
    const plan = planStorySequence(list);
    if (plan.ok === false) {
      reportError(t(plan.key));
      return;
    }
    if (plan.mode === 'video') {
      openVideo(plan.file);
      return;
    }
    // Refuse a bad photo in the editor — before publish (owner 2026-11-30).
    const accepted: File[] = [];
    let photoProblem: string | null = null;
    for (const picked of plan.files) {
      const problem = await checkPickedImage(picked);
      if (problem) {
        photoProblem = t(STORY_PHOTO_ERROR_KEYS[problem]) || t('authErrPhotoCorrupt');
        // Keep any photos already validated so a later bad file does not wipe a good sequence.
        if (accepted.length === 0) {
          reportError(photoProblem);
          return;
        }
        break;
      }
      accepted.push(picked);
    }
    if (accepted.length === 0) return;
    openImageSequence(accepted);
    if (photoProblem) reportError(photoProblem);
    else if (plan.truncated) reportError(t('storySequenceTooMany'));
  };

  const acceptFile = async (picked: File) => {
    await acceptFiles([picked]);
  };

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (picked.length) void acceptFiles(picked);
  };

  const selectSequenceSlide = (index: number) => {
    if (mode !== 'photo' || sequence.length === 0) return;
    const nextIndex = Math.max(0, Math.min(index, sequence.length - 1));
    if (nextIndex === sequenceIndex) return;
    const saved = snapshotActiveSlide(sequence, sequenceIndex, caption, overlays);
    const next = saved[nextIndex]!;
    setSequence(saved);
    setSequenceIndex(nextIndex);
    setFile(next.file);
    setMediaUrl(next.url);
    setCaption(next.caption);
    setOverlays(next.overlays);
    setEditing(null);
    setCaptionFocused(false);
    articleMentions.clear();
  };

  // A file chosen BEFORE the composer opened (the story viewer's end-of-tray prompt) goes
  // through exactly the same validation as one picked inside it.
  useEffect(() => {
    if (open && initialFile) void acceptFile(initialFile);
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
    if (!draft) return;
    if (!draft.text.trim()) {
      setEditing(null);
      setOverlays((list) => list.filter((overlay) => overlay.id !== draft.id));
      return;
    }
    if (containsDisallowedTextControls(draft.text)) {
      // Keep the text editor open so the author can fix the rule violation in place.
      reportError(t('storySecurityTextControls'));
      return;
    }
    setEditing(null);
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
    || sequence.length > 0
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
      // A video can be published while it is still being prepared: the background publisher
      // takes the preparation over and the creator does not have to wait here for it.
      ? Boolean(file) && (prep?.status === 'ready' || prep?.status === 'working')
      : mode === 'photo'
      ? sequence.length > 0 || Boolean(file)
      : mode === 'canvas'
        ? hasStoryText(overlays)
        : mode === 'poll'
          ? isPollDraftValid(pollDraft)
          : false
  );

  const asStoryFile = (blob: Blob, base: string) =>
    new File([blob], `${base}.${blob.type === 'image/webp' ? 'webp' : 'jpg'}`, { type: blob.type });

  /** The picture a photo, Canvas or poll story is published as — painted here, where the canvas is. */
  const renderPicture = async (
    photo?: { src: string; overlays: StoryTextOverlay[] },
  ): Promise<File> => {
    if (mode === 'poll') {
      // The question rendered into the same 9:16 picture every thumbnail surface already
      // shows as a plain <img>; the live voting UI only exists in the viewer (StoryPoll).
      const rendered = await renderStoryTextToBlob(`\u{1F4CA} ${pollDraft.question}`, DEFAULT_STORY_BACKGROUND);
      if (!rendered) throw new Error(t('storyTextRenderFailed'));
      return asStoryFile(rendered, 'story-poll');
    }
    // Always paint through the composition path so HEIC / odd MIME become a real
    // JPEG/WebP before enqueue — a raw iPhone library file used to die on the
    // client magic-byte check and never reach R2 (owner 2026-11-30).
    let background: StoryCompositionBackground;
    let revoke: (() => void) | null = null;
    const paintOverlays = photo?.overlays ?? overlays;
    if (photo) {
      background = { kind: 'photo', src: photo.src };
    } else if (mode === 'photo' && mediaUrl) {
      background = { kind: 'photo', src: mediaUrl };
    } else if (mode === 'photo' && file) {
      const src = URL.createObjectURL(file);
      revoke = () => URL.revokeObjectURL(src);
      background = { kind: 'photo', src };
    } else {
      // The library photo at full size; if the catalog cannot be reached the story still
      // posts, on the same dark gradient the editor showed while it was loading.
      const entry = canvasId
        ? (canvasEntry && canvasEntry.id === canvasId ? canvasEntry : await resolveCanvasEntry(canvasId).catch(() => null))
        : null;
      background = entry ? { kind: 'canvas', entry } : { kind: 'gradient', background: DEFAULT_STORY_BACKGROUND };
    }
    try {
      const rendered = await renderStoryCompositionToBlob(background, paintOverlays);
      if (!rendered) throw new Error(t('storyTextRenderFailed'));
      return asStoryFile(rendered, 'story');
    } finally {
      revoke?.();
    }
  };

  /**
   * Hands the story to the background publisher and closes at once — on a computer the card
   * must leave the screen when Publish is pressed (no lingering "A publicar…" panel). The tray
   * shows send progress; a video still being prepared is handed over unfinished.
   */
  const publish = async () => {
    if (!canPublish || !user?.id || publishStarted.current) return;
    setError(null);

    if (mode === 'photo') {
      const slides = snapshotActiveSlide(
        sequence.length > 0
          ? sequence
          : (file && mediaUrl
            ? [{ id: 'solo', file, url: mediaUrl, caption, overlays }]
            : []),
        sequenceIndex,
        caption,
        overlays,
      );
      if (slides.length === 0) return;
      const textParts = slides.flatMap((slide) => [
        slide.caption,
        ...slide.overlays.map((overlay) => overlay.text),
      ]);
      if (textParts.some((part) => containsDisallowedTextControls(part))) {
        reportError(t('storySecurityTextControls'));
        return;
      }
      publishStarted.current = true;
      // Paint each slide in the background publisher so the editor can close immediately.
      // Object URLs from the editor are revoked on close — prepare reads from the File.
      const paintPhoto = renderPicture;
      const undecodable = t('storyPhotoUndecodable') || t('authErrPhotoCorrupt');
      for (const slide of storySequencePublishOrder(slides)) {
        const sourceFile = slide.file;
        const slideOverlays = slide.overlays;
        enqueueStoryPublish({
          userId: user.id,
          type: 'image',
          description: slide.caption.trim().slice(0, STORY_TEXT_MAX_LENGTH),
          thumbnailFrom: sourceFile,
          prepare: async ({ signal }) => {
            if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
            // No on-photo text → keep natural aspect so the viewer’s live wash matches the editor.
            // Baking a 9:16 reflective JPEG made mirrors part of the sharp layer (crisp upside-down
            // banners) while the editor still washed the original.
            if (!hasStoryText(slideOverlays)) {
              const prepared = await prepareImageForUpload(
                sourceFile,
                sourceFile.name || 'story.jpg',
                'standard',
              );
              if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
              const main = prepared.file instanceof File
                ? prepared.file
                : new File([prepared.file], prepared.name, {
                  type: prepared.file.type || 'image/jpeg',
                });
              const paintedOk = await checkPickedImage(main);
              if (paintedOk) throw new Error(undecodable);
              return { main };
            }
            const src = URL.createObjectURL(sourceFile);
            try {
              const main = await paintPhoto({ src, overlays: slideOverlays });
              if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
              const paintedOk = await checkPickedImage(main);
              if (paintedOk) throw new Error(undecodable);
              return { main };
            } finally {
              URL.revokeObjectURL(src);
            }
          },
        });
      }
      onPosted?.();
      guideSignal('story-published');
      close();
      return;
    }

    const description = (mode === 'poll' ? pollDraft.question : caption.trim()).slice(0, STORY_TEXT_MAX_LENGTH);
    // Platform text-safety rules, explained here before the insert can refuse them.
    const textParts = [
      description,
      ...overlays.map((overlay) => overlay.text),
      ...(mode === 'poll' ? [pollDraft.question, ...pollDraftOptions(pollDraft)] : []),
    ];
    if (textParts.some((part) => containsDisallowedTextControls(part))) {
      reportError(t('storySecurityTextControls'));
      return;
    }
    publishStarted.current = true;
    if (mode === 'video') {
      const run = prepRun.current;
      if (!run) {
        publishStarted.current = false;
        return;
      }
      prepRun.current = null; // the publisher owns it now: closing the editor must not stop it
      enqueueStoryPublish({
        userId: user.id,
        type: 'video',
        description,
        prepare: async ({ signal, onProgress }) => {
          signal.addEventListener('abort', () => run.controller.abort(), { once: true });
          run.listeners.add(onProgress);
          onProgress(run.last);
          const prepared = await run.promise;
          return { main: prepared.file, poster: prepared.poster };
        },
      });
    } else {
      // Canvas / poll: paint in the tray so the desktop card closes on the same click.
      const paint = renderPicture;
      const pollParams = mode === 'poll' ? toCreatePollParams(pollDraft) : null;
      const storyType = mode === 'poll' ? 'poll' as const : 'image' as const;
      const undecodable = t('storyPhotoUndecodable') || t('authErrPhotoCorrupt');
      enqueueStoryPublish({
        userId: user.id,
        type: storyType,
        description,
        poll: pollParams,
        prepare: async ({ signal }) => {
          if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
          const main = await paint();
          if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
          if (storyType === 'image') {
            const paintedOk = await checkPickedImage(main);
            if (paintedOk) throw new Error(undecodable);
          }
          return { main };
        },
      });
    }
    onPosted?.();
    guideSignal('story-published');
    close();
  };

  // The first-visit guide moves from "choose a photo" to "publish" when the story has something in it.
  useEffect(() => {
    if (open && mode !== 'start') guideSignal('story-media');
  }, [open, mode]);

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
  const percent = preparing ? Math.round((prep?.status === 'working' ? prep.progress : 0) * 100) : 0;
  const pollPalette = getSlidePalette(DEFAULT_SLIDE_COLOR);

  const sequenceCount = mode === 'photo' ? Math.max(sequence.length, file ? 1 : 0) : 0;
  const pillLabel = busy
    ? t('posting')
    : preparing
      ? `${t('storyVideoPreparing')} ${percent}%`
      : sequenceCount > 1
        ? (t('storyPublishSequence') || 'Publicar {count}').replace('{count}', String(sequenceCount))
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
      <input
        type="file"
        accept={STORY_VIDEO_FORMAT.acceptAttributeWithImages}
        multiple
        onChange={handleFileSelect}
        disabled={busy}
      />
    </label>
  );

  const renderBackground = () => {
    if (mode === 'photo' && mediaUrl) {
      // Full photo inside the card — never cropped, never enlarged past natural pixels.
      // Leftover bands inside the 9:16 card are a frosted reflection of the same photo.
      return (
        <>
          <ReflectiveMediaWash src={mediaUrl} />
          <StorySharpImage src={mediaUrl} alt={t('previewAlt')} />
        </>
      );
    }
    if (mode === 'video' && mediaUrl) {
      // Same ReflectiveMediaWash as photo editor + story viewer (poster frame as source).
      return (
        <>
          <ReflectiveMediaWash src={videoWashUrl} />
          <StorySharpVideo
            src={mediaUrl}
            probeSrc={videoWashUrl || mediaUrl}
            alt={t('previewAlt')}
            videoRef={videoRef}
            videoProps={{
              autoPlay: true,
              loop: true,
              muted: true,
              playsInline: true,
              preload: 'auto',
              onLoadedData: captureVideoWashFrame,
            }}
          />
        </>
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
              <img src={mediaSrc(thumb.webp)} alt="" className="story-ed-fill story-ed-fill--cover" draggable={false} />
            </picture>
          )}
          {full && (
            <picture key={`full-${canvasId}`}>
              <source srcSet={full.avif} type="image/avif" />
              <img
                src={mediaSrc(full.webp)}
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
                data-sequence={mode === 'photo' && sequence.length > 1 ? 'true' : undefined}
                style={{ left: frameLeft, top: frameTop, width: frameW, height: frameH }}
                onPointerDown={(event) => {
                  if (busy) return;
                  const target = event.target as HTMLElement | null;
                  // Center of the editor (the photo) — not tools, text blocks, or the caption.
                  if (target?.closest('.story-ed-chrome, .story-ed-block, .story-ed-textedit, .story-ed-poll, .story-ed-start, .story-ed-caption-wrap, button, a, input, textarea, label')) {
                    return;
                  }
                  if (captionFocused || sequenceCollapsed) revealSequenceChrome();
                }}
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
                        {t('storySequenceHint') || `Até ${STORY_SEQUENCE_MAX_IMAGES} fotos de uma vez, em sequência.`}
                        <br />
                        {t('storyVideoHint')}
                      </p>
                    </div>
                    <div className="story-ed-start-actions">
                      <label className="story-ed-choice story-ed-choice--primary" data-guide="story-media">
                        <ImagePlus size={18} strokeWidth={2.4} />
                        <span>{t('selectPhotoOrVideo')}</span>
                        <input
                          type="file"
                          accept={STORY_VIDEO_FORMAT.acceptAttributeWithImages}
                          multiple
                          onChange={handleFileSelect}
                        />
                      </label>
                      <button
                        type="button"
                        className="story-ed-choice"
                        onClick={() => {
                          setError(null);
                          setMode('canvas');
                          // Straight into typing: the keyboard comes up with the first tap.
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

                {mode === 'photo' && sequence.length > 1 && !captionFocused && (
                  <div
                    className="story-ed-sequence story-ed-chrome"
                    data-collapsed={sequenceCollapsed ? 'true' : undefined}
                    role="group"
                    aria-label={t('storySequenceLabel') || 'Sequência de fotos'}
                  >
                    {sequenceCollapsed ? (
                      <button
                        type="button"
                        className="story-ed-sequence-toggle"
                        disabled={busy}
                        onClick={() => setSequenceCollapsed(false)}
                        aria-expanded={false}
                        aria-label={t('storySequenceExpand') || 'Mostrar sequência'}
                      >
                        <ChevronUp size={16} strokeWidth={2.4} aria-hidden="true" />
                        <span>
                          {(t('storySequenceCount') || '{current} de {total}')
                            .replace('{current}', String(sequenceIndex + 1))
                            .replace('{total}', String(sequence.length))}
                        </span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="story-ed-sequence-toggle story-ed-sequence-toggle--collapse"
                          disabled={busy}
                          onClick={() => setSequenceCollapsed(true)}
                          aria-expanded={true}
                          aria-label={t('storySequenceCollapse') || 'Encolher sequência'}
                        >
                          <ChevronDown size={16} strokeWidth={2.4} aria-hidden="true" />
                        </button>
                        <div className="story-ed-sequence-track" role="listbox" aria-label={t('storySequenceLabel') || 'Sequência de fotos'}>
                          {sequence.map((slide, index) => (
                            <button
                              key={slide.id}
                              type="button"
                              role="option"
                              aria-selected={index === sequenceIndex}
                              className="story-ed-sequence-thumb"
                              data-active={index === sequenceIndex ? 'true' : undefined}
                              disabled={busy}
                              onClick={() => selectSequenceSlide(index)}
                              aria-label={(t('storySequenceCount') || '{current} de {total}')
                                .replace('{current}', String(index + 1))
                                .replace('{total}', String(sequence.length))}
                            >
                              <img src={mediaSrc(slide.url)} alt="" draggable={false} />
                            </button>
                          ))}
                        </div>
                        <span className="story-ed-sequence-count">
                          {(t('storySequenceCount') || '{current} de {total}')
                            .replace('{current}', String(sequenceIndex + 1))
                            .replace('{total}', String(sequence.length))}
                        </span>
                      </>
                    )}
                  </div>
                )}

                {/* Preparing a video is slow enough that a spinner alone reads as a hang, so real
                    progress is shown. The upload itself is the tray's, after this editor closes. */}
                {preparing && (
                  <div className="story-ed-progress" aria-hidden>
                    <span style={{ width: `${Math.max(4, percent)}%` }} />
                  </div>
                )}
              </div>

              {captionAllowed && (
                <>
                  {captionLifted && <div className="story-ed-dim" onPointerDown={(event) => { event.preventDefault(); captionRef.current?.blur(); }} />}
                  <div
                    className="story-ed-caption-wrap story-ed-chrome"
                    style={captionLifted
                      ? { left: 10, width: layout.rootW - 20, bottom: layout.rootH - (layout.visibleTop + layout.visibleHeight) + 10 }
                      : { left: frameLeft + 20, width: Math.max(40, frameW - 40), bottom: layout.rootH - (frameTop + frameH) + 16 }}
                  >
                    <MentionSuggest
                      open={articleMentions.open}
                      items={articleMentions.items}
                      activeIndex={articleMentions.activeIndex}
                      onPick={(item) => {
                        const next = articleMentions.applyPick(item, caption, captionCaret);
                        setCaption(next.text.slice(0, STORY_TEXT_MAX_LENGTH));
                        setCaptionCaret(next.caret);
                      }}
                      label={t('blogArticles') || 'Artigos'}
                      emptyLabel={t('mentionNoArticle') || 'Nenhum artigo com este nome'}
                      tone="blog"
                    />
                    <textarea
                      ref={captionRef}
                      className="story-ed-caption"
                      data-lifted={captionLifted ? 'true' : undefined}
                      value={caption}
                      rows={1}
                      maxLength={STORY_TEXT_MAX_LENGTH}
                      disabled={busy}
                      placeholder={t('storyCaptionPlaceholder') || 'Adicione uma legenda…'}
                      aria-label={t('storyCaptionPlaceholder') || 'Adicione uma legenda…'}
                      onChange={(event) => {
                        const value = event.target.value.slice(0, STORY_TEXT_MAX_LENGTH);
                        const caret = event.target.selectionStart ?? value.length;
                        setCaption(value);
                        setCaptionCaret(caret);
                        articleMentions.refresh(value, caret);
                        if (containsDisallowedTextControls(value)) {
                          reportError(t('storySecurityTextControls'));
                        } else {
                          setError((current) => (current === t('storySecurityTextControls') ? null : current));
                        }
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
                            setCaption(next.text.slice(0, STORY_TEXT_MAX_LENGTH));
                            setCaptionCaret(next.caret);
                          }
                          return;
                        }
                        if (event.key === 'Escape') {
                          articleMentions.clear();
                        }
                      }}
                      onFocus={() => setCaptionFocused(true)}
                      onBlur={() => {
                        setCaptionFocused(false);
                        articleMentions.clear();
                      }}
                    />
                  </div>
                </>
              )}

              <div
                className="story-ed-bar story-ed-chrome"
                style={{ left: frameLeft, top: frameTop + frameH + STORY_BAR_GAP, width: frameW, height: STORY_BAR_HEIGHT }}
              >
                <div
                  className="story-ed-pill"
                  data-idle={!canPublish && !busy ? 'true' : undefined}
                >
                  <button
                    type="button"
                    className="story-ed-pill-avatar"
                    onClick={revealSequenceChrome}
                    disabled={busy}
                    aria-label={t('storySequenceExpand') || 'Mostrar sequência'}
                    title={t('storySequenceExpand') || 'Mostrar sequência'}
                  >
                    <Avatar src={profile?.avatar_url} alt="" userId={profile?.id} className="story-ed-avatar" />
                  </button>
                  <button
                    type="button"
                    className="story-ed-pill-action"
                    onClick={() => void publish()}
                    disabled={!canPublish}
                    aria-label={`${t('publish')} — ${t('storyYourStory') || 'A sua história'}`}
                  >
                    <span className="story-ed-pill-label">{pillLabel}</span>
                  </button>
                </div>
                <button
                  type="button"
                  className="story-ed-send"
                  data-guide="story-publish"
                  onClick={() => void publish()}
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
                    {/* Stacked, so neither label wraps on a 320px phone. */}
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
