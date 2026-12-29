import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check, Send, Image as ImageIcon, X, Search, BarChart3, BookOpen, Link2, Loader2, Mic,
  ChevronLeft, MoreHorizontal, ListChecks, ALargeSmall, SquarePen, SquareSplitVertical,
  Youtube, Plus, Play, Pause,
  AlignLeft, AlignCenter, AlignRight,
  AlignVerticalJustifyStart, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd,
} from 'lucide-react';
import { Session } from '@supabase/supabase-js';
import type { Editor } from '@tiptap/react';
import { RichTextEditor, RichTextToolbar } from './RichTextEditor';
import { PostSlidesEditor, COVER_KEY } from './PostSlidesEditor';
import {
  SlideDraft,
  TextAlign,
  VerticalAlign,
  DEFAULT_TEXT_ALIGN,
  DEFAULT_VERTICAL_ALIGN,
  toSlidePayload,
  mapSlideRows,
  slidesToDrafts,
  POST_SLIDES_SELECT,
  isBlankHtml,
  createSlideDraft,
  applySlideSplit,
  MAX_SLIDES_PER_POST,
  SLIDE_LENGTH_HINT,
  slideTextLength,
} from '../lib/postSlides';
import { PollComposer } from './PollComposer';
import {
  PollDraft,
  createEmptyPollDraft,
  isPollDraftValid,
  toCreatePollParams,
  mapPollRow,
  POLL_SELECT,
  MAX_POLL_OPTIONS,
} from '../lib/pollDraft';
import { ReferencedArticle, POST_REFERENCE_SELECT, mapReferencedArticle, useArticleReferenceSearch } from '../lib/postReference';
import { CanvasPicker } from './canvas/CanvasPicker';
import { PostCoverEditor } from './PostCoverEditor';
import { useCanvasEntry } from '../hooks/useCanvasCatalog';
import { resolveCanvasUrl } from '../lib/canvas/catalog';
import { cn, extractExternalVideoUrl } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { ContentTagFields } from './paths/ContentTagFields';
import { ExternalVideoLinkField } from './video/ExternalVideoLinkField';
import { VideoTitleField } from './video/VideoTitleField';
import { parseExternalVideoLink, externalVideoWatchUrl } from '../lib/externalVideo';
import {
  CONTENT_TAGS_MESSAGES, cleanRoutePhrase, contentTagsErrorFrom, hashtagsError, parseHashtags, routePhraseError,
} from '../lib/paths/contentTags';
import { audioPostApi, checkExternalVideo, requestPostLinkReview, WorkerApiError } from '../lib/socialApi';
import { uploadVoiceNote } from '../lib/voiceNote';
import { useVoiceNoteRecorder } from '../hooks/useVoiceNoteRecorder';
import { VoiceNoteComposer } from './voice/VoiceNoteComposer';
import {
  COMPOSE_EDITOR_COLORS,
  composeEditorColor,
  composeEditorColorForDocument,
  composeEditorColorIdForDocument,
  composeModeBackgroundHex,
  type ComposeEditorColorId,
} from '../lib/composeEditorColors';
import { getSlidePalette } from '../lib/slideThemes';
import {
  composeEditorFont,
  DEFAULT_COMPOSE_EDITOR_FONT_ID,
} from '../lib/composeEditorFonts';
import {
  COMPOSE_EDITOR_SIZES,
  composeEditorSize,
  DEFAULT_COMPOSE_EDITOR_SIZE_ID,
  type ComposeEditorSizeId,
} from '../lib/composeEditorSizes';
import './compose/notesCompose.css';

interface CreatePostModalProps {
  session: Session | null;
  avatarUrl?: string | null;
  onClose: () => void;
  /** Deep-link into editing an existing post (`/compose?edit=<id>`). */
  editPostId?: string | null;
  /** Deep-link from an article's "Criar post com este artigo" (`/compose?refArticle=<id>`). */
  initialReferencedArticleId?: string | null;
}

type ComposeStep = 'write' | 'cover';

/** Opening Notes canvas = first slide, filled with the active mode background. */
function openingSlideDraft(): SlideDraft {
  return createSlideDraft(
    typeof document !== 'undefined' ? composeModeBackgroundHex() : '#000000',
  );
}

/**
 * Notes-style publication composer on its own `/compose` page (owner, 2026-12-09):
 * the mode-coloured canvas that opens is already slide 1; Canva cover is optional
 * via ⋯ → Capa. Not a modal — callers navigate here; `onClose` leaves the page.
 */
export function CreatePostModal({ session, avatarUrl: _avatarUrl, onClose, editPostId, initialReferencedArticleId }: CreatePostModalProps) {
  const sessionUser = session?.user;
  const { t } = useLanguage();
  const { addToast } = useToast();
  const queryClient = useQueryClient();

  // New note: open on slide 1 (mode fill). Edit deep-links still load then jump as before.
  const [openingDeck] = useState(() => {
    const slide = openingSlideDraft();
    return { slides: [slide] as SlideDraft[], key: slide.key };
  });
  // Notes image posts live on the cover/slides stage — edit must open there too
  // (write is for video/poll/audio; opening edit on write showed an empty "What's on your mind?").
  const [step, setStep] = useState<ComposeStep>('cover');
  const [editorColorId, setEditorColorId] = useState<ComposeEditorColorId>(() => (
    typeof document !== 'undefined' ? composeEditorColorIdForDocument() : 'black'
  ));
  // Default fill tracks the mode page canvas; a manual pick uses the swatch as-is.
  const editorColor = useMemo(
    () => (typeof document !== 'undefined'
      ? composeEditorColorForDocument(document.documentElement, editorColorId)
      : composeEditorColor(editorColorId)),
    [editorColorId],
  );
  // Typeface stays system; Aa panel only picks size.
  const editorFont = useMemo(() => composeEditorFont(DEFAULT_COMPOSE_EDITOR_FONT_ID), []);
  const [editorSizeId, setEditorSizeId] = useState<ComposeEditorSizeId>(DEFAULT_COMPOSE_EDITOR_SIZE_ID);
  const editorSize = useMemo(() => composeEditorSize(editorSizeId), [editorSizeId]);
  /** Colour swatches — opened from the current-colour circle (share slot). */
  const [showColorMenu, setShowColorMenu] = useState(false);
  /** Vertical Capa / Slide 1… / + rail — opened from ⋯. */
  const [showPagesMenu, setShowPagesMenu] = useState(false);
  const [showFormatBar, setShowFormatBar] = useState(false);
  const [showTypeMenu, setShowTypeMenu] = useState(false);
  const [keyboardInset, setKeyboardInset] = useState(0);
  /** Real soft-keyboard occlusion (visualViewport), not mere field focus / iOS accessory. */
  const [viewportKeyboardPx, setViewportKeyboardPx] = useState(0);

  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [newPostContent, setNewPostContent] = useState('');
  const [newPostTitle, setNewPostTitle] = useState('');
  const [newPostImage, setNewPostImage] = useState<string | null>(null);
  const [newPostBackgroundId, setNewPostBackgroundId] = useState<string | null>(null);
  const { data: newPostCanvasEntry } = useCanvasEntry(newPostBackgroundId);
  const [newPostTextAlign, setNewPostTextAlign] = useState<TextAlign>(DEFAULT_TEXT_ALIGN);
  const [newPostVerticalAlign, setNewPostVerticalAlign] = useState<VerticalAlign>(DEFAULT_VERTICAL_ALIGN);
  const [showCoverPicker, setShowCoverPicker] = useState(false);
  const [newPostVideoUrl, setNewPostVideoUrl] = useState('');
  // Required on an external video post (Paths, owner 2026-10-06); enforced by the database.
  const [videoHashtags, setVideoHashtags] = useState('');
  const [videoRoute, setVideoRoute] = useState('');
  // Set by the first publish attempt: from then on every required field says what is missing.
  const [videoAttempted, setVideoAttempted] = useState(false);
  const videoTagsValid = !hashtagsError(videoHashtags) && !routePhraseError(videoRoute);
  const [videoSubmitting, setVideoSubmitting] = useState(false);
  // The state above is what the screen shows; this is what stops a second tap that lands
  // before the button has re-rendered disabled from sending the same post twice.
  const videoSubmittingRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [postType, setPostType] = useState<'image' | 'video' | 'poll' | 'audio'>('image');
  const voice = useVoiceNoteRecorder({
    onMicrophoneError: () => addToast(t('toastErrMicrophone'), 'error'),
  });
  const [audioSubmitting, setAudioSubmitting] = useState(false);
  /** Header play control for the recorded clip (replaces unused colour swatch on Audio). */
  const [audioPreviewPlaying, setAudioPreviewPlaying] = useState(false);
  const audioPreviewRef = useRef<HTMLAudioElement | null>(null);
  const [pollDraft, setPollDraft] = useState<PollDraft>(createEmptyPollDraft());
  const [newPostSlides, setNewPostSlides] = useState<SlideDraft[]>(() => (
    editPostId ? [] : openingDeck.slides
  ));
  const [activeSlideKey, setActiveSlideKey] = useState<string>(() => (
    editPostId ? COVER_KEY : openingDeck.key
  ));
  // "Read more" link to one of the author's own published articles. Available on every
  // post type — it is one field on `posts`, independent of content type — collapsed by
  // default like the group picker below, since attaching one is optional.
  const [showArticlePicker, setShowArticlePicker] = useState(false);
  const [articleQuery, setArticleQuery] = useState('');
  const [referencedArticle, setReferencedArticle] = useState<ReferencedArticle | null>(null);
  const { results: articleResults, loading: articleSearchLoading } = useArticleReferenceSearch(
    articleQuery,
    showArticlePicker && !referencedArticle
  );
  const [editor, setEditor] = useState<Editor | null>(null);
  /** Non-empty text range — show the dock so bold / italic / size stay reachable. */
  const [hasTextSelection, setHasTextSelection] = useState(false);
  /** Leave sheet — Discard / Keep editing (never a draft option). */
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);

  // Switching tabs unmounts whichever RichTextEditor was active, but the Tiptap
  // instance it handed up via onEditorReady stays in this state until something
  // overwrites it — the poll tab never calls onEditorReady at all, so without
  // this the header toolbar (bold/italic/table/...) kept showing on the Poll
  // tab, still wired to a now-destroyed editor from whichever tab came before it.
  useEffect(() => {
    setEditor(null);
  }, [postType]);

  // Detect soft keyboard / field focus so we can hide the glass dock while
  // typing — the bar must not rise with the keyboard; the writing surface stays
  // centred in the visible viewport.
  useEffect(() => {
    const vv = window.visualViewport;
    const appleTouch =
      /iP(hone|ad|od)/i.test(navigator.userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const IOS_ACCESSORY_PX = 52;

    const editingInCompose = () => {
      const el = document.activeElement;
      if (!(el instanceof HTMLElement)) return false;
      if (!el.closest('.notes-compose')) return false;
      return (
        el.isContentEditable
        || el.tagName === 'TEXTAREA'
        || el.tagName === 'INPUT'
        || !!el.closest('.ProseMirror')
      );
    };

    const sync = () => {
      const raw = vv
        ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop)
        : 0;
      setViewportKeyboardPx(raw);
      const open = raw > 40 || editingInCompose();
      const accessory = open && appleTouch ? IOS_ACCESSORY_PX : 0;
      setKeyboardInset(raw > 40 ? raw + accessory : (open ? accessory : 0));
    };

    sync();
    vv?.addEventListener('resize', sync);
    vv?.addEventListener('scroll', sync);
    document.addEventListener('focusin', sync);
    document.addEventListener('focusout', sync);
    return () => {
      vv?.removeEventListener('resize', sync);
      vv?.removeEventListener('scroll', sync);
      document.removeEventListener('focusin', sync);
      document.removeEventListener('focusout', sync);
    };
  }, []);

  // Accessory-only focus must NOT hide the dock — only a real soft keyboard does.
  // Otherwise selection mode (inputmode=none, still focused) looks like "typing"
  // and the glass bar disappears while handles are still on screen.
  const softKeyboardOpen = viewportKeyboardPx > 40;
  const keyboardOpen = softKeyboardOpen;
  const hideDockForTyping = softKeyboardOpen && !hasTextSelection;

  // TipTap + DOM selection → format affordances. Empty caret = typing; range = format.
  // While a range is selected (and after), soft keyboard must stay dismissed —
  // format via the glass dock / Aa, not the system keyboard. Dock must stay up.
  useEffect(() => {
    if (!editor) {
      setHasTextSelection(false);
      return;
    }
    const dom = editor.view.dom as HTMLElement;
    let pointerDown = false;
    let dismissRaf = 0;
    /** Avoid blur/focus loops on every selectionUpdate for the same range. */
    let keyboardSuppressedForSelection = false;

    const softKeyboardVisible = () => {
      const vv = window.visualViewport;
      if (!vv) return false;
      return Math.max(0, window.innerHeight - vv.height - vv.offsetTop) > 40;
    };

    const domHasRangeInEditor = () => {
      const sel = typeof window !== 'undefined' ? window.getSelection() : null;
      if (!sel || sel.isCollapsed || sel.rangeCount < 1) return false;
      const node = sel.anchorNode;
      return !!(node && dom.contains(node));
    };

    const clearNoKeyboard = () => {
      keyboardSuppressedForSelection = false;
      if (dom.getAttribute('inputmode') === 'none') {
        dom.removeAttribute('inputmode');
      }
    };

    /** Drop the soft keyboard without wiping the native selection handles. */
    const dismissKeyboardForRange = (from: number, to: number) => {
      if (editor.isDestroyed || to <= from) return;
      dom.setAttribute('inputmode', 'none');
      const kbOpen = softKeyboardVisible();
      if (!kbOpen) {
        keyboardSuppressedForSelection = true;
        return;
      }
      if (keyboardSuppressedForSelection) return;
      keyboardSuppressedForSelection = true;
      const active = document.activeElement;
      const focused = active === dom || (active instanceof Node && dom.contains(active));
      if (dismissRaf) cancelAnimationFrame(dismissRaf);
      // Blur only while the soft keyboard is actually up; restore the TipTap range after.
      if (focused) {
        try {
          dom.blur();
        } catch {
          /* ignore */
        }
      }
      dismissRaf = requestAnimationFrame(() => {
        dismissRaf = 0;
        if (editor.isDestroyed) return;
        editor.commands.setTextSelection({ from, to });
        try {
          dom.focus({ preventScroll: true });
        } catch {
          /* ignore */
        }
      });
    };

    const syncSelection = () => {
      const { empty, from, to } = editor.state.selection;
      const tipTapRange = !empty && to > from;
      const ranged = tipTapRange || domHasRangeInEditor();
      setHasTextSelection(ranged);
      if (!ranged) {
        clearNoKeyboard();
        return;
      }
      // Do not blur mid-drag — that cancels the native selection handles.
      dom.setAttribute('inputmode', 'none');
      if (!pointerDown && tipTapRange) dismissKeyboardForRange(from, to);
    };

    const onPointerDown = () => {
      pointerDown = true;
    };
    const onPointerUp = () => {
      pointerDown = false;
      const { empty, from, to } = editor.state.selection;
      if (!empty && to > from) dismissKeyboardForRange(from, to);
      else syncSelection();
    };

    syncSelection();
    editor.on('selectionUpdate', syncSelection);
    editor.on('transaction', syncSelection);
    document.addEventListener('selectionchange', syncSelection);
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      if (dismissRaf) cancelAnimationFrame(dismissRaf);
      editor.off('selectionUpdate', syncSelection);
      editor.off('transaction', syncSelection);
      document.removeEventListener('selectionchange', syncSelection);
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      clearNoKeyboard();
    };
  }, [editor]);

  // Close Aa / menus when a real soft keyboard opens for typing. Keep them when
  // the author is selecting — dock + Aa must stay on screen.
  // Never scrollIntoView — that shifts the fixed Notes shell on iOS.
  useEffect(() => {
    if (!softKeyboardOpen || hasTextSelection) return;
    setShowFormatBar(false);
    setShowColorMenu(false);
    setShowPagesMenu(false);
    setShowTypeMenu(false);
  }, [softKeyboardOpen, hasTextSelection]);

  // Selection finished → open Aa so bold / italic / size are one tap away.
  useEffect(() => {
    if (!hasTextSelection) return;
    setShowFormatBar(true);
    setShowColorMenu(false);
    setShowPagesMenu(false);
    setShowTypeMenu(false);
  }, [hasTextSelection]);

  // Keep the caret above the soft keyboard by scrolling notes-compose-body only.
  // Never call element.scrollIntoView / window the window — that shifts the fixed
  // header chrome on iOS. Header stays put; only the writing surface moves.
  useEffect(() => {
    if (!editor || !softKeyboardOpen || hasTextSelection) return;
    const scroller = scrollRef.current;
    if (!scroller) return;

    let raf = 0;
    const ensureCaretVisible = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (editor.isDestroyed) return;
        const { from, empty } = editor.state.selection;
        if (!empty) return;
        let caretBottom: number | null = null;
        try {
          caretBottom = editor.view.coordsAtPos(from).bottom;
        } catch {
          const sel = typeof window !== 'undefined' ? window.getSelection() : null;
          if (sel?.rangeCount) {
            const rect = sel.getRangeAt(0).getBoundingClientRect();
            if (rect.height || rect.width) caretBottom = rect.bottom;
          }
        }
        if (caretBottom == null) return;
        const vv = window.visualViewport;
        const visibleBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
        // Clear the iOS focus accessory strip above the keys.
        const limit = visibleBottom - 56;
        if (caretBottom <= limit) return;
        scroller.scrollTop += caretBottom - limit;
      });
    };

    ensureCaretVisible();
    editor.on('selectionUpdate', ensureCaretVisible);
    editor.on('transaction', ensureCaretVisible);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', ensureCaretVisible);
    vv?.addEventListener('scroll', ensureCaretVisible);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      editor.off('selectionUpdate', ensureCaretVisible);
      editor.off('transaction', ensureCaretVisible);
      vv?.removeEventListener('resize', ensureCaretVisible);
      vv?.removeEventListener('scroll', ensureCaretVisible);
    };
  }, [editor, softKeyboardOpen, hasTextSelection]);

  // Pin the layout viewport while /compose is open so Safari cannot rubber-band
  // or scroll the fixed shell (the “distorted editor” look).
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    const prevHtmlOverscroll = html.style.overscrollBehavior;
    const prevBodyOverscroll = body.style.overscrollBehavior;
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    body.style.overscrollBehavior = 'none';

    const pin = () => {
      if (window.scrollX !== 0 || window.scrollY !== 0) window.scrollTo(0, 0);
      if (html.scrollTop) html.scrollTop = 0;
      if (body.scrollTop) body.scrollTop = 0;
    };
    pin();
    const vv = window.visualViewport;
    vv?.addEventListener('scroll', pin);
    vv?.addEventListener('resize', pin);
    window.addEventListener('scroll', pin, { passive: true });
    return () => {
      vv?.removeEventListener('scroll', pin);
      vv?.removeEventListener('resize', pin);
      window.removeEventListener('scroll', pin);
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
      html.style.overscrollBehavior = prevHtmlOverscroll;
      body.style.overscrollBehavior = prevBodyOverscroll;
    };
  }, []);

  // Vídeo / sondagem / áudio stay on the mode canvas — no custom colour picker.
  useEffect(() => {
    if (postType === 'image') return;
    setShowColorMenu(false);
    setShowPagesMenu(false);
    setEditorColorId(
      typeof document !== 'undefined' ? composeEditorColorIdForDocument() : 'black',
    );
  }, [postType]);

  // Paint html/body/#root with the active slide / editor fill so iOS overscroll
  // never flashes a second colour behind the full-bleed slide.
  const paintFillRef = useRef(editorColor.bg);
  paintFillRef.current = (() => {
    if (postType !== 'image') {
      return typeof document !== 'undefined' ? composeModeBackgroundHex() : '#000000';
    }
    if (step === 'cover') {
      if (activeSlideKey === COVER_KEY) {
        return typeof document !== 'undefined' ? composeModeBackgroundHex() : '#000000';
      }
      const slide = newPostSlides.find((s) => s.key === activeSlideKey);
      if (slide) return slide.backgroundColor;
    }
    return editorColor.bg;
  })();
  useEffect(() => {
    const fill = paintFillRef.current;
    const html = document.documentElement;
    const body = document.body;
    const root = document.getElementById('root');
    const prevHtml = html.style.backgroundColor;
    const prevBody = body.style.backgroundColor;
    const prevRoot = root?.style.backgroundColor ?? '';
    html.style.backgroundColor = fill;
    body.style.backgroundColor = fill;
    if (root) root.style.backgroundColor = fill;
    return () => {
      html.style.backgroundColor = prevHtml;
      body.style.backgroundColor = prevBody;
      if (root) root.style.backgroundColor = prevRoot;
    };
  }, [editorColor.bg, step, activeSlideKey, newPostSlides, postType]);

  // Notes opens ready to type — focus the canvas as soon as TipTap is ready.
  useEffect(() => {
    if (step !== 'write' || !editor) return;
    if (postType === 'audio' || postType === 'poll') return;
    const frame = requestAnimationFrame(() => {
      try {
        editor.chain().focus('end').run();
      } catch {
        /* editor may be tearing down on type switch */
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [editor, step, postType]);

  // Dismiss colour / pages / type sheets on an outside tap (Notes menus behave the same).
  useEffect(() => {
    if (!showColorMenu && !showPagesMenu && !showTypeMenu) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target) return;
      if (
        target.closest('.notes-compose-menu')
        || target.closest('.notes-compose-pill')
        || target.closest('.notes-compose-fab')
        || target.closest('.notes-compose-tools')
      ) {
        return;
      }
      setShowColorMenu(false);
      setShowPagesMenu(false);
      setShowTypeMenu(false);
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [showColorMenu, showPagesMenu, showTypeMenu]);

  useEffect(() => {
    const videoUrl = extractExternalVideoUrl(newPostContent);
    if (videoUrl && postType !== 'video') {
      setPostType('video');
      setNewPostVideoUrl(videoUrl);
    }
  }, [newPostContent, postType]);

  // Keep the header play button in sync with the local recording URL.
  useEffect(() => {
    const el = audioPreviewRef.current;
    if (el) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
    audioPreviewRef.current = null;
    setAudioPreviewPlaying(false);
  }, [voice.audioUrl, postType]);

  useEffect(() => () => {
    const el = audioPreviewRef.current;
    if (!el) return;
    el.pause();
    el.removeAttribute('src');
    el.load();
    audioPreviewRef.current = null;
  }, []);

  const toggleAudioPreview = () => {
    if (!voice.audioUrl || busy) return;
    let el = audioPreviewRef.current;
    if (!el || el.src !== voice.audioUrl) {
      el?.pause();
      el = new Audio(voice.audioUrl);
      audioPreviewRef.current = el;
      el.onended = () => setAudioPreviewPlaying(false);
      el.onpause = () => {
        if (el && el.ended === false && el.paused) setAudioPreviewPlaying(false);
      };
    }
    if (!el.paused) {
      el.pause();
      setAudioPreviewPlaying(false);
      return;
    }
    void el.play()
      .then(() => setAudioPreviewPlaying(true))
      .catch(() => setAudioPreviewPlaying(false));
  };

  // Deep-linked edit (e.g. `/profile?edit=<id>`): load the post straight into
  // this same composer instead of a second form.
  useEffect(() => {
    if (!editPostId || !sessionUser) return;

    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from('posts')
        .select(`id, title, content, image_url, background_id, youtube_url, author_id, text_align, vertical_align, ${POST_SLIDES_SELECT}, ${POLL_SELECT}, ${POST_REFERENCE_SELECT}`)
        .eq('id', editPostId)
        .maybeSingle();

      if (cancelled) return;

      if (error || !data) {
        console.error('Error loading post for editing:', error);
        addToast(t('errorLoadingPost') || 'Não foi possível carregar a publicação.', 'error');
        onClose();
        return;
      }
      if (data.author_id !== sessionUser.id) {
        addToast(t('notYourPost') || 'Só pode editar as suas próprias publicações.', 'error');
        onClose();
        return;
      }
      // Video posts are create/delete only — no edit path (see handleCreatePost).
      if (data.youtube_url) {
        addToast(t('videoPostsNotEditable') || 'Publicações de vídeo não podem ser editadas.', 'error');
        onClose();
        return;
      }
      // Polls are create/delete only too — same rule, own poll table. mapPollRow
      // normalizes the embed regardless of whether PostgREST returned it as a
      // bare object or a one-element array (see its own comment for why).
      if (mapPollRow((data as any).poll)) {
        addToast(t('pollPostsNotEditable') || 'Sondagens não podem ser editadas.', 'error');
        onClose();
        return;
      }

      setEditingPostId(data.id);
      setNewPostTitle(data.title || '');
      setNewPostContent(data.content || '');
      setNewPostImage(data.image_url || null);
      setNewPostBackgroundId((data as any).background_id || null);
      setNewPostTextAlign((data as any).text_align === 'left' || (data as any).text_align === 'right' ? (data as any).text_align : DEFAULT_TEXT_ALIGN);
      setNewPostVerticalAlign((data as any).vertical_align === 'top' || (data as any).vertical_align === 'bottom' ? (data as any).vertical_align : DEFAULT_VERTICAL_ALIGN);
      setPostType('image');
      const drafts = slidesToDrafts(mapSlideRows(data.slides as any));
      setNewPostSlides(drafts);
      // Prefer the first slide with body text so edit does not land on an empty Capa.
      const firstWithBody = drafts.find((slide) => !isBlankHtml(slide.content) || slide.title.trim());
      setActiveSlideKey(firstWithBody?.key || (drafts[0]?.key ?? COVER_KEY));
      setStep('cover');
      setReferencedArticle(mapReferencedArticle((data as any).referenced_article));
    })();

    return () => { cancelled = true; };
    // Only re-run when the target post itself changes, not on every session poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editPostId, sessionUser?.id]);

  // Deep-linked reference (`/profile?refArticle=<id>`, from BlogPage's "Criar post com
  // este artigo" button): fetch just that one article's public fields — the same shape
  // useArticleReferenceSearch already returns, so it drops straight into the same state —
  // and expand the picker so the attachment is visible, not a silent side effect. Skipped
  // entirely while editing (editPostId already populates referencedArticle from the post
  // being edited, and that takes priority).
  useEffect(() => {
    if (!initialReferencedArticleId || editPostId) return;

    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from('blog_posts')
        .select('id, title, slug, summary, cover_image, category')
        .eq('id', initialReferencedArticleId)
        .eq('is_published', true)
        .eq('is_news', false)
        .maybeSingle();
      if (cancelled) return;
      if (error || !data) {
        console.error('Error loading referenced article:', error);
        return;
      }
      setReferencedArticle(mapReferencedArticle(data));
      setShowArticlePicker(true);
    })();

    return () => { cancelled = true; };
  }, [initialReferencedArticleId, editPostId]);

  // Shared by both the success path and the modal's own close button, so
  // reopening "create" after an edit never carries over stale post state.
  const resetComposer = () => {
    setShowLeaveConfirm(false);
    setNewPostContent('');
    setNewPostTitle('');
    setNewPostImage(null);
    setNewPostBackgroundId(null);
    setNewPostTextAlign(DEFAULT_TEXT_ALIGN);
    setNewPostVerticalAlign(DEFAULT_VERTICAL_ALIGN);
    setNewPostVideoUrl('');
    setVideoHashtags('');
    setVideoRoute('');
    setVideoAttempted(false);
    {
      const slide = openingSlideDraft();
      setNewPostSlides([slide]);
      setActiveSlideKey(slide.key);
      setStep('cover');
    }
    setPostType('image');
    setPollDraft(createEmptyPollDraft());
    setReferencedArticle(null);
    setArticleQuery('');
    setShowArticlePicker(false);
    setEditingPostId(null);
    onClose();
  };

  const isComposerDirty = useMemo(() => {
    if (editingPostId) return true;
    if (newPostTitle.trim() || !isBlankHtml(newPostContent)) return true;
    if (newPostImage || newPostBackgroundId) return true;
    if (referencedArticle) return true;
    if (newPostSlides.some((slide) => slide.title.trim().length > 0 || !isBlankHtml(slide.content))) {
      return true;
    }
    if (postType === 'video' && (newPostVideoUrl.trim() || videoHashtags.trim() || videoRoute.trim())) {
      return true;
    }
    if (postType === 'poll' && (
      pollDraft.question.trim()
      || pollDraft.options.some((option) => option.trim())
    )) {
      return true;
    }
    if (postType === 'audio' && voice.audioBlob) return true;
    return false;
  }, [
    editingPostId,
    newPostTitle,
    newPostContent,
    newPostImage,
    newPostBackgroundId,
    referencedArticle,
    newPostSlides,
    postType,
    newPostVideoUrl,
    videoHashtags,
    videoRoute,
    pollDraft,
    voice.audioBlob,
  ]);

  const requestLeave = () => {
    if (!isComposerDirty) {
      resetComposer();
      return;
    }
    setShowColorMenu(false);
    setShowPagesMenu(false);
    setShowFormatBar(false);
    setShowTypeMenu(false);
    setShowLeaveConfirm(true);
  };

  const createPostMutation = useMutation({
    mutationFn: async ({ title, content, image, backgroundId, slides }: { title: string; content: string; image: string | null; backgroundId: string | null; slides: SlideDraft[] }) => {
      if (!sessionUser) return;
      let postId = editingPostId;

      if (editingPostId) {
        const { error } = await supabase
          .from('posts')
          .update({
            title, content, image_url: image, background_id: backgroundId,
            text_align: newPostTextAlign, vertical_align: newPostVerticalAlign,
            referenced_article_id: referencedArticle?.id ?? null,
          })
          .eq('id', editingPostId);
        if (error) throw error;
      } else {
        const { data, error } = await supabase
          .from('posts')
          .insert({
            author_id: sessionUser.id,
            title: title,
            content: content,
            image_url: image,
            background_id: backgroundId,
            text_align: newPostTextAlign,
            vertical_align: newPostVerticalAlign,
            referenced_article_id: referencedArticle?.id ?? null,
          })
          .select('id')
          .single();
        if (error) throw error;
        postId = data?.id ?? null;
        if (postId && /(https?:\/\/|www\.)/i.test(`${title} ${content}`)) {
          void requestPostLinkReview(postId).catch(() => undefined);
        }
      }

      // Slides are written through the RPC (the table itself is read-only to
      // clients). A failure here must not silently lose the author's deck.
      // Editing always calls it, even with zero slides — that's what clears
      // slides the author deleted; a brand-new post with none has nothing to
      // clear, so it's skipped there to save the round trip.
      const payload = toSlidePayload(slides);
      if (postId && (editingPostId || payload.length > 0)) {
        const { error: slidesError } = await supabase.rpc('save_post_slides', {
          p_post_id: postId,
          p_slides: payload,
        });
        if (slidesError) throw slidesError;
      }
    },
    onSuccess: () => {
      // Posts enter the moderation queue rather than the feed — say so, otherwise
      // the author thinks publishing failed when the post doesn't appear. An
      // edit isn't re-queued (only title/content/image_url change, status is
      // left alone), so it gets its own, non-approval-flavoured toast.
      addToast(
        editingPostId
          ? (t('postUpdated') || 'Publicação atualizada.')
          : (t('postSentForApproval') || 'Pedido enviado para aprovação da equipa.'),
        'success'
      );
      resetComposer();
      queryClient.invalidateQueries({ queryKey: ['feed'] });
      if (sessionUser) {
        queryClient.invalidateQueries({ queryKey: queryKeys.profiles.posts(sessionUser.id) });
      }
    },
    onError: (err) => {
      console.error('Error creating post:', err);
      const text = err instanceof Error ? err.message : String(err ?? '');
      addToast(text.includes('trust_l0_publish') ? (t('trustL0Publish') || 'Contas novas ainda não podem publicar.') : t('errorPosting'), 'error');
    },
  });

  // Kept separate from createPostMutation, mirroring how the video path is its
  // own inline block below rather than folded into it: a poll post has no
  // cover/slides at all, just an optional caption plus the poll itself.
  const createPollPostMutation = useMutation({
    mutationFn: async () => {
      if (!sessionUser) return;
      const { data: postData, error: postError } = await supabase
        .from('posts')
        .insert({
          author_id: sessionUser.id,
          content: newPostContent.trim() || null,
          referenced_article_id: referencedArticle?.id ?? null,
        })
        .select('id')
        .single();
      if (postError) throw postError;
      if (postData?.id && /(https?:\/\/|www\.)/i.test(newPostContent)) {
        void requestPostLinkReview(postData.id).catch(() => undefined);
      }

      const { error: pollError } = await supabase.rpc('create_poll', {
        p_post_id: postData.id,
        // Genuinely null at the DB level (create_poll requires exactly one of
        // p_post_id/p_story_id) — the generated RPC type just doesn't know that.
        p_story_id: null as unknown as string,
        ...toCreatePollParams(pollDraft),
      });
      if (pollError) throw pollError;
    },
    onSuccess: () => {
      addToast(t('postSentForApproval') || 'Pedido enviado para aprovação da equipa.', 'success');
      resetComposer();
      queryClient.invalidateQueries({ queryKey: ['feed'] });
      if (sessionUser) {
        queryClient.invalidateQueries({ queryKey: queryKeys.profiles.posts(sessionUser.id) });
      }
    },
    onError: (err) => {
      console.error('Error creating poll post:', err);
      const text = err instanceof Error ? err.message : String(err ?? '');
      addToast(text.includes('trust_l0_publish') ? (t('trustL0Publish') || 'Contas novas ainda não podem publicar.') : t('errorPosting'), 'error');
    },
  });

  const hasSlideContent = newPostSlides.length > 0 && toSlidePayload(newPostSlides).length > 0;
  const hasWritableImageBody = !isBlankHtml(newPostContent) || hasSlideContent || !!newPostTitle.trim();
  const coverImage = newPostCanvasEntry ? resolveCanvasUrl(newPostCanvasEntry, 'preview') : newPostImage;
  const activeDeckSlide = step === 'cover'
    ? newPostSlides.find((slide) => slide.key === activeSlideKey) ?? null
    : null;
  const activeDeckTooLong = !!activeDeckSlide
    && slideTextLength(activeDeckSlide.content) > SLIDE_LENGTH_HINT;
  const splitActiveDeckSlide = () => {
    if (!activeDeckSlide) return;
    const index = newPostSlides.findIndex((slide) => slide.key === activeDeckSlide.key);
    if (index < 0) return;
    const result = applySlideSplit(newPostSlides, index);
    if (!result) return;
    setNewPostSlides(result.slides);
    setActiveSlideKey(result.activeKey);
  };
  // Vídeo / sondagem / áudio: mode canvas only. Nota: colour circle paints the slide.
  // Choose-cover (COVER_KEY) always uses the mode fill — same fundo do modo as write.
  const modeLockedType = postType === 'video' || postType === 'poll' || postType === 'audio';
  const modeFill = typeof document !== 'undefined' ? composeModeBackgroundHex() : '#000000';
  const modeInk = getSlidePalette(modeFill);
  const coverChoosing = step === 'cover' && activeSlideKey === COVER_KEY;
  const pageFill = modeLockedType || coverChoosing
    ? modeFill
    : (activeDeckSlide?.backgroundColor || editorColor.bg);
  const activeSlidePalette = !modeLockedType && activeDeckSlide
    ? getSlidePalette(activeDeckSlide.backgroundColor)
    : null;
  const pageInk = modeLockedType || coverChoosing
    ? { fg: modeInk.text, muted: modeInk.muted }
    : activeSlidePalette
      ? { fg: activeSlidePalette.text, muted: activeSlidePalette.muted }
      : { fg: editorColor.fg, muted: editorColor.muted };
  const colorDotBg = pageFill;
  const showNotesDock = step === 'write'
    || (step === 'cover' && postType === 'image' && activeSlideKey !== COVER_KEY);
  const proseSurfaceStyle = {
    backgroundColor: 'transparent',
    borderColor: 'transparent',
    color: pageInk.fg,
    ['--tw-prose-body' as string]: pageInk.fg,
    ['--tw-prose-headings' as string]: pageInk.fg,
    ['--tw-prose-bold' as string]: pageInk.fg,
    ['--tw-prose-links' as string]: pageInk.fg,
    ['--tw-prose-counters' as string]: pageInk.muted,
    ['--tw-prose-bullets' as string]: pageInk.muted,
    ['--tw-prose-quotes' as string]: pageInk.fg,
    ['--tw-prose-quote-borders' as string]: pageInk.muted,
    ['--tw-prose-hr' as string]: pageInk.muted,
    ['--tw-prose-code' as string]: pageInk.fg,
    ['--tw-prose-th-borders' as string]: pageInk.muted,
    ['--tw-prose-td-borders' as string]: pageInk.muted,
  } as React.CSSProperties;

  const openDeckPage = (key: string) => {
    setPostType('image');
    setStep('cover');
    setActiveSlideKey(key);
    setShowPagesMenu(false);
    setShowColorMenu(false);
    setShowFormatBar(false);
    setShowTypeMenu(false);
  };

  const addDeckSlide = () => {
    if (newPostSlides.length >= MAX_SLIDES_PER_POST) return;
    // New slides open on the active mode canvas; author can recolour afterwards.
    const draft = createSlideDraft(
      typeof document !== 'undefined' ? composeModeBackgroundHex() : '#000000',
    );
    setNewPostSlides((prev) => [...prev, draft]);
    openDeckPage(draft.key);
  };

  const ensureOpeningSlide = () => {
    if (newPostSlides.length > 0) {
      openDeckPage(newPostSlides[0].key);
      return;
    }
    const slide = openingSlideDraft();
    setNewPostSlides([slide]);
    openDeckPage(slide.key);
  };

  const applyEditorColor = (colorId: ComposeEditorColorId) => {
    setEditorColorId(colorId);
    const next = composeEditorColor(colorId);
    if (activeDeckSlide) {
      setNewPostSlides((prev) => prev.map((slide) => (
        slide.key === activeDeckSlide.key
          ? { ...slide, backgroundColor: next.bg }
          : slide
      )));
    }
    setShowColorMenu(false);
  };

  const finishWriting = () => {
    setShowColorMenu(false);
    setShowPagesMenu(false);
    setShowFormatBar(false);
    setShowTypeMenu(false);
    if (postType === 'image') {
      if (!hasWritableImageBody) return;
      // Opening canvas is already slide 1 — ✓ publishes (or opens Capa via ⋯).
      void handleCreatePost();
      return;
    }
    void handleCreatePost();
  };

  // After a refused publish: the first field that says what is missing, in view and focused.
  const revealFirstInvalidField = () => {
    requestAnimationFrame(() => {
      const field = scrollRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
      if (!field) return;
      field.scrollIntoView({ block: 'center', behavior: 'smooth' });
      field.focus({ preventScroll: true });
    });
  };

  const handleCreatePost = async () => {
    if (!sessionUser) return;
    // A deck with slides is publishable even if the cover description is empty.
    if (postType === 'image' && !newPostContent.trim() && !hasSlideContent) return;
    if (postType === 'video' && (videoSubmitting || !newPostVideoUrl.trim())) return;
    if (postType === 'audio' && (audioSubmitting || !voice.audioBlob)) return;
    if (postType === 'poll' && !isPollDraftValid(pollDraft)) {
      addToast(t('pollInvalid') || 'Corrija a sondagem antes de publicar.', 'error');
      return;
    }

    if (postType === 'poll') {
      createPollPostMutation.mutate();
      return;
    }

    if (postType === 'audio') {
      if (!voice.audioBlob || audioSubmitting) return;
      setAudioSubmitting(true);
      try {
        const { url } = await uploadVoiceNote(voice.audioBlob);
        await audioPostApi.create({ audioUrl: url });
        voice.deleteRecording();
        addToast(t('postSentForApproval') || 'Pedido enviado para aprovação da equipa.', 'success');
        resetComposer();
        queryClient.invalidateQueries({ queryKey: ['feed'] });
        queryClient.invalidateQueries({ queryKey: queryKeys.profiles.posts(sessionUser.id) });
      } catch (err: any) {
        console.error('Error submitting audio post:', err);
        const tooLarge = err?.message === 'VOICE_NOTE_TOO_LARGE';
        const text = err instanceof Error ? err.message : String(err ?? '');
        addToast(
          tooLarge
            ? `${t('errSendAudioPrefix')} ${t('voiceNoteTooLarge')}`
            : text.includes('trust_l0_publish')
              ? (t('trustL0Publish') || 'Contas novas ainda não podem publicar.')
              : (t('errorPosting') || 'Não foi possível publicar.'),
          'error',
        );
      } finally {
        setAudioSubmitting(false);
      }
      return;
    }

    if (postType === 'video') {
      // Video posts are create/delete only — no edit path (see the composer's
      // toggle above, which is hidden while editingPostId is set). Every required
      // field is checked at once and the first one missing is brought into view;
      // each says for itself what it needs.
      const videoId = parseExternalVideoLink(newPostVideoUrl);
      setVideoAttempted(true);
      if (!videoId || !newPostTitle.trim() || !videoTagsValid) {
        revealFirstInvalidField();
        return;
      }

      if (videoSubmittingRef.current) return;
      videoSubmittingRef.current = true;
      setVideoSubmitting(true);
      try {
        await checkExternalVideo({
          videoId,
          title: newPostTitle.trim(),
          content: newPostContent,
        });
        const { data: postData, error: postError } = await supabase
          .from('posts')
          .insert({
            author_id: sessionUser.id,
            title: newPostTitle.trim(),
            content: newPostContent,
            // One stored form for every video, whatever link was pasted (lib/externalVideo).
            youtube_url: externalVideoWatchUrl(videoId),
            hashtags: parseHashtags(videoHashtags).tags,
            route_phrase: cleanRoutePhrase(videoRoute),
            referenced_article_id: referencedArticle?.id ?? null,
          })
          .select('id')
          .single();

        if (postError || !postData?.id) throw postError ?? new Error('video post insert failed');
        void requestPostLinkReview(postData.id).catch(() => undefined);
        // External video posts never attach community groups (UI + DB guard).

        addToast(t('postSentForApproval') || 'Pedido enviado para aprovação da equipa.', 'success');
        resetComposer();
        queryClient.invalidateQueries({ queryKey: ['feed'] });
        queryClient.invalidateQueries({ queryKey: queryKeys.profiles.posts(sessionUser.id) });
      } catch (err) {
        console.error('Error submitting video post:', err);
        const tagsError = contentTagsErrorFrom(err);
        if (tagsError) {
          const [key, fallback] = CONTENT_TAGS_MESSAGES[tagsError];
          addToast(t(key) || fallback, 'error');
        } else if (err instanceof WorkerApiError && err.code === 'EXTERNAL_VIDEO_MISSING') {
          addToast(t('externalVideoMissing') || 'Esse vídeo não existe ou está privado.', 'error');
        } else if (err instanceof WorkerApiError && err.code === 'EXTERNAL_VIDEO_CLAIM') {
          addToast(t('externalVideoClaim') || 'Um vídeo não pode prometer visto ou emprego garantido.', 'error');
        } else if (err instanceof WorkerApiError && err.code === 'EXTERNAL_VIDEO_UNCONFIRMED') {
          addToast(t('externalVideoUnconfirmed') || 'Não foi possível confirmar esse vídeo. Tenta de novo.', 'error');
        } else {
          const text = err instanceof Error ? err.message : String(err ?? '');
          addToast(text.includes('trust_l0_publish') ? (t('trustL0Publish') || 'Contas novas ainda não podem publicar.') : t('errorPosting'), 'error');
        }
      } finally {
        videoSubmittingRef.current = false;
        setVideoSubmitting(false);
      }
    } else {
      createPostMutation.mutate({ title: newPostTitle, content: newPostContent, image: newPostImage, backgroundId: newPostBackgroundId, slides: newPostSlides });
    }
  };

  const busy =
    createPostMutation.isPending ||
    createPollPostMutation.isPending ||
    videoSubmitting ||
    audioSubmitting;

  const canFinishWrite =
    postType === 'image'
      ? hasWritableImageBody
      : postType === 'video'
        ? !!newPostVideoUrl.trim()
        : postType === 'poll'
          ? isPollDraftValid(pollDraft)
          : postType === 'audio'
            ? !!voice.audioBlob
            : false;

  return (
    <div
      className={cn(
        'notes-compose',
        hideDockForTyping && 'notes-compose--writing',
        hasTextSelection && 'notes-compose--selecting',
      )}
      style={{
        ['--notes-bg' as string]: pageFill,
        ['--notes-fg' as string]: pageInk.fg,
        ['--notes-muted' as string]: pageInk.muted,
        ['--notes-font' as string]: editorFont.family,
        ['--notes-font-size' as string]: editorSize.rem,
        // Extra body scroll room under the caret while the soft keyboard covers the shell.
        ['--notes-kb' as string]: softKeyboardOpen ? `${Math.max(0, viewportKeyboardPx)}px` : '0px',
        background: pageFill,
        color: pageInk.fg,
        fontFamily: editorFont.family,
      }}
      role="main"
      aria-label={editingPostId ? (t('editingPostBanner') || 'A editar publicação') : t('createPost')}
    >
      <header className="notes-compose-top">
        <button
          type="button"
          className="notes-compose-circle"
          aria-label={t('back') || 'Voltar'}
          disabled={busy}
          onClick={requestLeave}
        >
          <ChevronLeft size={22} strokeWidth={2.25} />
        </button>
        <div className="notes-compose-top-right">
          {postType === 'poll' ? (
            <button
              type="button"
              className="notes-compose-circle notes-compose-poll-add"
              aria-label={t('pollAddOption') || 'Adicionar opção'}
              title={t('pollAddOption') || 'Adicionar opção'}
              disabled={busy || pollDraft.options.length >= MAX_POLL_OPTIONS}
              onClick={() => {
                setPollDraft((draft) => (
                  draft.options.length >= MAX_POLL_OPTIONS
                    ? draft
                    : { ...draft, options: [...draft.options, ''] }
                ));
              }}
            >
              <span aria-hidden="true">+</span>
            </button>
          ) : postType === 'audio' ? (
            <button
              type="button"
              className="notes-compose-circle notes-compose-audio-play"
              aria-label={audioPreviewPlaying ? (t('pause') || 'Pausa') : (t('play') || 'Play')}
              title={audioPreviewPlaying ? (t('pause') || 'Pausa') : (t('play') || 'Play')}
              disabled={busy || !voice.audioUrl}
              onClick={toggleAudioPreview}
            >
              {audioPreviewPlaying
                ? <Pause size={18} fill="currentColor" />
                : <Play size={18} fill="currentColor" className="ml-0.5" />}
            </button>
          ) : (
            <div className="notes-compose-pill">
              {postType === 'image' ? (
                <button
                  type="button"
                  className="notes-compose-color"
                  aria-label={t('composeBgColors') || 'Fundos de cor'}
                  aria-expanded={showColorMenu}
                  title={t('composeBgColors') || 'Fundos de cor'}
                  onClick={() => {
                    setShowColorMenu((o) => !o);
                    setShowPagesMenu(false);
                    setShowFormatBar(false);
                    setShowTypeMenu(false);
                  }}
                >
                  <span className="notes-compose-color-dot" style={{ background: colorDotBg }} aria-hidden="true" />
                </button>
              ) : (
                <span
                  className="notes-compose-color notes-compose-color--locked"
                  title={t('composeBgColors') || 'Fundo do modo'}
                  aria-hidden="true"
                >
                  <span className="notes-compose-color-dot" style={{ background: modeFill }} />
                </span>
              )}
              {postType === 'image' && (
                <button
                  type="button"
                  aria-label={t('slidesPlural') || 'Slides'}
                  aria-expanded={showPagesMenu}
                  title={t('slidesPlural') || 'Slides'}
                  onClick={() => {
                    setShowPagesMenu((o) => !o);
                    setShowColorMenu(false);
                    setShowFormatBar(false);
                    setShowTypeMenu(false);
                  }}
                >
                  <MoreHorizontal size={18} strokeWidth={2} />
                </button>
              )}
            </div>
          )}
          {step === 'write' && (keyboardInset > 0 || canFinishWrite) && (
            <button
              type="button"
              className="notes-compose-check"
              aria-label={t('done') || 'Concluído'}
              disabled={!canFinishWrite || busy}
              onClick={finishWriting}
            >
              <Check size={20} strokeWidth={2.5} />
            </button>
          )}
          {step === 'cover' && (
            <button
              type="button"
              className="notes-compose-check"
              aria-label={editingPostId ? (t('saveChanges') || 'Guardar') : (t('postNow') || 'Publicar')}
              disabled={busy || !hasWritableImageBody}
              onClick={() => { void handleCreatePost(); }}
            >
              <Check size={20} strokeWidth={2.5} />
            </button>
          )}
        </div>
      </header>

      {postType === 'image' && showColorMenu && (
        <div className="notes-compose-menu notes-compose-menu--colors" role="menu" aria-label={t('composeBgColors') || 'Fundos de cor'}>
          <p className="notes-compose-menu-title">{t('composeBgColors') || 'Fundos de cor'}</p>
          <div className="notes-compose-swatches">
            {COMPOSE_EDITOR_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                role="menuitemradio"
                aria-pressed={editorColorId === c.id}
                aria-label={c.id}
                className="notes-compose-swatch"
                style={{ background: c.swatch }}
                onClick={() => { applyEditorColor(c.id); }}
              />
            ))}
          </div>
        </div>
      )}

      {postType === 'image' && showPagesMenu && (
        <div
          className="notes-compose-menu notes-compose-menu--pages"
          role="menu"
          aria-label={t('slidesPlural') || 'Slides'}
        >
          <button
            type="button"
            role="menuitemradio"
            aria-pressed={step === 'cover' && activeSlideKey === COVER_KEY}
            className={cn(
              'notes-compose-page',
              step === 'cover' && activeSlideKey === COVER_KEY && 'notes-compose-page--on',
            )}
            onClick={() => openDeckPage(COVER_KEY)}
          >
            {t('slideCover') || 'Capa'}
          </button>
          {newPostSlides.map((slide, index) => (
            <button
              key={slide.key}
              type="button"
              role="menuitemradio"
              aria-pressed={step === 'cover' && activeSlideKey === slide.key}
              className={cn(
                'notes-compose-page',
                step === 'cover' && activeSlideKey === slide.key && 'notes-compose-page--on',
              )}
              onClick={() => openDeckPage(slide.key)}
            >
              {slide.title.trim() || `${t('slideSingular') || 'Slide'} ${index + 1}`}
            </button>
          ))}
          <button
            type="button"
            role="menuitem"
            className="notes-compose-page notes-compose-page--add"
            disabled={newPostSlides.length >= MAX_SLIDES_PER_POST}
            aria-label={t('newSlide') || 'Novo slide'}
            onClick={addDeckSlide}
          >
            <Plus size={16} strokeWidth={2.5} />
          </button>
        </div>
      )}

      <div
        ref={scrollRef}
        className={cn('notes-compose-body', step === 'cover' && 'notes-compose-body--cover')}
      >
        {step === 'write' ? (
          <>
            {postType === 'video' && (
              <div className="notes-compose-form space-y-5 mb-4">
                <ExternalVideoLinkField
                  value={newPostVideoUrl}
                  onChange={setNewPostVideoUrl}
                  showError={videoAttempted}
                  disabled={videoSubmitting}
                  previewTitle={newPostTitle}
                  inputClassName="notes-compose-field w-full rounded-[14px] px-3 sm:px-4 py-2.5 fs-14 font-medium outline-none transition-all"
                />
                <VideoTitleField
                  value={newPostTitle}
                  onChange={setNewPostTitle}
                  showError={videoAttempted}
                  disabled={videoSubmitting}
                  inputClassName="notes-compose-field w-full rounded-[14px] px-3 sm:px-4 py-2.5 fs-14 font-medium outline-none transition-all"
                />
                <ContentTagFields
                  hashtags={videoHashtags}
                  onHashtagsChange={setVideoHashtags}
                  route={videoRoute}
                  onRouteChange={setVideoRoute}
                  showErrors={videoAttempted}
                  disabled={videoSubmitting}
                  inputClassName="notes-compose-field w-full rounded-[14px] px-3 sm:px-4 py-2.5 fs-14 font-medium outline-none transition-all"
                />
              </div>
            )}

            {postType === 'audio' ? (
              <div className="notes-compose-form space-y-3">
                <p className="text-sm font-semibold" style={{ color: 'var(--notes-muted)' }}>
                  {t('voiceNotePostHint') || 'Grava uma nota de voz (até 2 minutos), o mesmo limite do chat do grupo.'}
                </p>
                <VoiceNoteComposer
                  recorder={voice}
                  isUploading={audioSubmitting}
                  onIdleMic={() => { void voice.startRecording(); }}
                  hidePlay
                  labels={{
                    deleteRecording: t('deleteRecording') || 'Eliminar',
                    sendAudio: t('publish') || t('post') || 'Publicar',
                    resume: t('resume') || 'Continuar',
                    pause: t('pause') || 'Pausa',
                    finishAndListen: t('finishAndListen') || 'Terminar',
                    cancel: t('cancel') || 'Cancelar',
                    recordAudio: t('recordAudioMessage') || 'Gravar áudio',
                  }}
                />
              </div>
            ) : postType === 'poll' ? (
              <div className="notes-compose-form">
                <PollComposer
                  draft={pollDraft}
                  onDraftChange={setPollDraft}
                  disabled={createPollPostMutation.isPending}
                  hideInlineAddOption
                />
              </div>
            ) : (
              <RichTextEditor
                content={newPostContent}
                onChange={setNewPostContent}
                placeholder={t('whatsOnYourMind')}
                onEditorReady={setEditor}
                hideToolbar
                surfaceStyle={proseSurfaceStyle}
                editorClassName="min-h-[50dvh] px-0 py-0"
              />
            )}

            {/* Article attach stays behind the paperclip — keeps the writing canvas Notes-clean. */}
            {showArticlePicker && (
              <div className="notes-compose-form notes-compose-panel mt-6 p-2.5 sm:p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    <Link2 size={14} />
                    {t('postReferenceLabel') || 'Referenciar um artigo'}
                  </span>
                  <button type="button" aria-label={t('close') || 'Fechar'} onClick={() => setShowArticlePicker(false)}>
                    <X size={14} />
                  </button>
                </div>
                {referencedArticle ? (
                  <div className="flex items-center justify-between gap-2 rounded-[14px] bg-black/20 px-3 py-2">
                    <span className="flex items-center gap-2 min-w-0 text-sm font-semibold">
                      <BookOpen size={14} className="shrink-0" />
                      <span className="truncate">{referencedArticle.title}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setReferencedArticle(null)}
                      aria-label={t('remove') || 'Remover'}
                      className="shrink-0 opacity-70"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-2 rounded-[14px] bg-black/20 px-3 py-1">
                      <Search size={14} className="opacity-60 shrink-0" />
                      <input
                        type="text"
                        placeholder={t('searchArticlesPlaceholder') || 'Pesquisar artigo pelo título...'}
                        value={articleQuery}
                        onChange={(e) => setArticleQuery(e.target.value)}
                        className="w-full bg-transparent border-none text-sm focus:outline-none"
                        style={{ color: editorColor.fg }}
                      />
                      {articleSearchLoading && <Loader2 size={14} className="animate-spin opacity-60 shrink-0" />}
                    </div>
                    {articleResults.length > 0 && (
                      <div className="max-h-[160px] overflow-y-auto space-y-0.5">
                        {articleResults.map((article) => (
                          <button
                            key={article.id}
                            type="button"
                            onClick={() => { setReferencedArticle(article); setArticleQuery(''); setShowArticlePicker(false); }}
                            className="w-full flex items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-sm font-semibold"
                          >
                            <BookOpen size={13} className="shrink-0" />
                            <span className="truncate">{article.title}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="notes-compose-form notes-compose-cover-stage">
            <PostSlidesEditor
              variant="notes"
              externalNav
              defaultBackgroundColor={
                typeof document !== 'undefined' ? composeModeBackgroundHex() : '#000000'
              }
              className="notes-compose-slides"
              slides={newPostSlides}
              onSlidesChange={setNewPostSlides}
              activeKey={activeSlideKey}
              onActiveKeyChange={setActiveSlideKey}
              onEditorReady={setEditor}
            >
              <PostCoverEditor
                variant="notes"
                image={coverImage}
                title={newPostTitle}
                onTitleChange={setNewPostTitle}
                content={newPostContent}
                onContentChange={setNewPostContent}
                textAlign={newPostTextAlign}
                onTextAlignChange={setNewPostTextAlign}
                verticalAlign={newPostVerticalAlign}
                onVerticalAlignChange={setNewPostVerticalAlign}
                onEditorReady={setEditor}
                onPickCover={() => setShowCoverPicker(true)}
              />
            </PostSlidesEditor>

            {activeSlideKey === COVER_KEY && (
              <div className="notes-compose-cover-actions">
                <p className="notes-compose-cover-hint">
                  {t('composeCanvaCover') || 'Capa Canva'} — {t('optionalLabel') || 'opcional'}
                </p>
                <button
                  type="button"
                  className="notes-compose-cover-btn"
                  onClick={() => setShowCoverPicker(true)}
                >
                  <ImageIcon size={16} />
                  {t('composeCanvaCover') || t('chooseCover') || 'Capa Canva'}
                </button>
                <button
                  type="button"
                  className={cn('notes-compose-cover-btn', coverImage && 'notes-compose-cover-btn--accent')}
                  disabled={busy || !hasWritableImageBody}
                  onClick={() => { void handleCreatePost(); }}
                >
                  {busy
                    ? t('posting')
                    : coverImage
                      ? (editingPostId ? (t('saveChanges') || 'Guardar Alterações') : t('postNow'))
                      : (editingPostId ? (t('saveChanges') || 'Guardar Alterações') : (t('composeSkipCover') || 'Publicar sem capa'))}
                  <Send size={16} />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {showNotesDock && showFormatBar && (
        <div className="notes-compose-format" role="dialog" aria-label="Tamanho da letra">
          <div className="notes-compose-format-head">
            <p className="notes-compose-menu-title">Tamanho</p>
            <button
              type="button"
              className="notes-compose-clear-selection"
              disabled={!editor || !hasTextSelection}
              title={t('composeClearSelection') || 'Limpar a seleção'}
              aria-label={t('composeClearSelection') || 'Limpar a seleção'}
              onClick={() => {
                if (!editor || editor.isDestroyed) return;
                const { empty } = editor.state.selection;
                if (empty) return;
                editor.chain().focus().deleteSelection().run();
                setShowFormatBar(false);
              }}
            >
              {t('composeClearSelection') || 'Limpar a seleção'}
            </button>
          </div>
          <div className="notes-compose-sizes" role="listbox" aria-label="Tamanho da letra">
            {COMPOSE_EDITOR_SIZES.map((size) => (
              <button
                key={size.id}
                type="button"
                role="option"
                aria-selected={editorSizeId === size.id}
                className={cn('notes-compose-size', editorSizeId === size.id && 'notes-compose-size--active')}
                style={{ fontSize: size.rem }}
                onClick={() => {
                  // Live-resize the Notes canvas; keep Aa open so S/M/L/XL can be compared.
                  setEditorSizeId(size.id);
                }}
              >
                {size.label}
              </button>
            ))}
          </div>
          {editor && postType !== 'audio' && postType !== 'poll' && (
            <div className="notes-compose-format-toolbar">
              <RichTextToolbar editor={editor} />
            </div>
          )}
        </div>
      )}

      {showNotesDock && (
        <footer className="notes-compose-dock">
          {/* One mixed glass bar: format + align (+ FAB). Never a second bottom strip. */}
          <div className="notes-compose-tools" role="toolbar" aria-label={t('editorText') || 'Formatação'}>
            {/* Dock keeps list + Aa + align only — table lives in the Aa panel;
                T / paperclip were redundant with Aa and unused for Notes. */}
            <button
              type="button"
              title={t('bulletList') || 'Lista'}
              aria-label={t('bulletList') || 'Lista'}
              disabled={!editor && postType === 'image'}
              onClick={() => editor?.chain().focus().toggleBulletList().run()}
            >
              <ListChecks size={18} />
            </button>
            <button
              type="button"
              title="Aa"
              aria-label={t('composeFonts') || 'Aa'}
              aria-pressed={showFormatBar}
              onClick={() => { setShowFormatBar((o) => !o); setShowColorMenu(false); setShowPagesMenu(false); setShowTypeMenu(false); }}
            >
              <ALargeSmall size={18} />
            </button>
            {activeDeckSlide && (
              <>
                <span className="notes-compose-align-sep" aria-hidden="true" />
                <div className="notes-compose-align" role="group" aria-label={t('editorAlignment') || 'Alinhamento'}>
                  {([
                    ['left', AlignLeft] as [TextAlign, typeof AlignLeft],
                    ['center', AlignCenter] as [TextAlign, typeof AlignCenter],
                    ['right', AlignRight] as [TextAlign, typeof AlignRight],
                  ]).map(([value, Icon]) => (
                    <button
                      key={`h-${value}`}
                      type="button"
                      title={t(`textAlign_${value}`) || value}
                      aria-label={t(`textAlign_${value}`) || value}
                      aria-pressed={activeDeckSlide.textAlign === value}
                      onClick={() => {
                        setNewPostSlides((prev) => prev.map((slide) => (
                          slide.key === activeDeckSlide.key
                            ? { ...slide, textAlign: value }
                            : slide
                        )));
                      }}
                    >
                      <Icon size={16} />
                    </button>
                  ))}
                </div>
                <div className="notes-compose-align" role="group" aria-label={t('editorAlignment') || 'Alinhamento'}>
                  {([
                    ['top', AlignVerticalJustifyStart] as [VerticalAlign, typeof AlignVerticalJustifyStart],
                    ['center', AlignVerticalJustifyCenter] as [VerticalAlign, typeof AlignVerticalJustifyCenter],
                    ['bottom', AlignVerticalJustifyEnd] as [VerticalAlign, typeof AlignVerticalJustifyEnd],
                  ]).map(([value, Icon]) => (
                    <button
                      key={`v-${value}`}
                      type="button"
                      title={t(`verticalAlign_${value}`) || value}
                      aria-label={t(`verticalAlign_${value}`) || value}
                      aria-pressed={activeDeckSlide.verticalAlign === value}
                      onClick={() => {
                        setNewPostSlides((prev) => prev.map((slide) => (
                          slide.key === activeDeckSlide.key
                            ? { ...slide, verticalAlign: value }
                            : slide
                        )));
                      }}
                    >
                      <Icon size={16} />
                    </button>
                  ))}
                </div>
                {activeDeckTooLong && (
                  <button
                    type="button"
                    title={t('slideSplit') || 'Dividir'}
                    aria-label={t('slideSplit') || 'Dividir'}
                    onClick={splitActiveDeckSlide}
                  >
                    <SquareSplitVertical size={18} strokeWidth={2.25} />
                  </button>
                )}
              </>
            )}
          </div>
          {/* Type switch lives only on the FAB menu — not repeated as dock icons. */}
          {!editingPostId && (
            <div className="relative">
              <button
                type="button"
                className="notes-compose-fab"
                aria-label={t('createPost') || 'Tipo'}
                aria-expanded={showTypeMenu}
                onClick={() => { setShowTypeMenu((o) => !o); setShowColorMenu(false); setShowPagesMenu(false); setShowFormatBar(false); }}
              >
                <SquarePen size={18} />
              </button>
              {showTypeMenu && (
                <div className="notes-compose-menu" style={{ top: 'auto', bottom: '52px', right: 0, left: 'auto' }} role="menu">
                  {([
                    ['image', ImageIcon, t('composePostTypeNote') || 'Texto'],
                    ['video', Youtube, t('video') || 'Vídeo'],
                    ['poll', BarChart3, t('poll') || 'Sondagem'],
                    ['audio', Mic, (t('catAudio') || 'Áudio').replace(/^\u{1F3A4}\s*/u, '')],
                  ] as const).map(([id, Icon, label]) => (
                    <button
                      key={id}
                      type="button"
                      role="menuitemradio"
                      aria-pressed={postType === id}
                      className="w-full flex items-center gap-2 rounded-sm px-2 py-2 text-left text-sm font-semibold"
                      onClick={() => {
                        setPostType(id);
                        if (id === 'image') ensureOpeningSlide();
                        else setStep('write');
                        setShowTypeMenu(false);
                      }}
                    >
                      <Icon size={16} />
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </footer>
      )}

      <CanvasPicker
        open={showCoverPicker}
        value={newPostBackgroundId}
        onSelect={(id) => { setNewPostBackgroundId(id); setNewPostImage(null); }}
        onClose={() => setShowCoverPicker(false)}
        frame="post"
      />

      {showLeaveConfirm && (
        <div
          className="notes-compose-leave"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) setShowLeaveConfirm(false);
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="notes-compose-leave-title"
            aria-describedby="notes-compose-leave-body"
            className="notes-compose-leave-card"
          >
            <h3 id="notes-compose-leave-title" className="notes-compose-leave-title">
              {t('composeLeaveTitle') || 'Descartar esta publicação?'}
            </h3>
            <p id="notes-compose-leave-body" className="notes-compose-leave-body">
              {t('composeLeaveBody') || 'Se descartar agora, perde esta publicação.'}
            </p>
            {/* Owner: discard or keep editing only — never a draft option. */}
            <div className="notes-compose-leave-actions">
              <button
                type="button"
                className="notes-compose-leave-btn notes-compose-leave-btn--danger"
                onClick={resetComposer}
              >
                {t('composeDiscardPost') || 'Descartar publicação'}
              </button>
              <button
                type="button"
                className="notes-compose-leave-btn"
                onClick={() => setShowLeaveConfirm(false)}
              >
                {t('composeKeepEditing') || 'Continuar a editar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
