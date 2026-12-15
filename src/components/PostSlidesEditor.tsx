import React, { useEffect, useRef, useState } from 'react';
import {
  Image as ImageIcon,
  Plus,
  Copy,
  Trash2,
  Pencil,
  GripVertical,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  Check,
  Palette,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignVerticalJustifyStart,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  SquareSplitVertical,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { RichTextEditor } from './RichTextEditor';
import { ConfirmDialog } from './ui/ConfirmDialog';
import type { Editor } from '@tiptap/react';
import {
  SlideDraft,
  createSlideDraft,
  applySlideSplit,
  MAX_SLIDES_PER_POST,
  SLIDE_LENGTH_HINT,
  slideTextLength,
  getAdaptiveSlideFontSize,
  notesSlideFontSizeCss,
  TextAlign,
  VerticalAlign,
  textAlignClass,
  verticalAlignClass,
} from '../lib/postSlides';
import {
  SLIDE_THEMES,
  DEFAULT_SLIDE_COLOR,
  getSlidePalette,
  gradeContrast,
  isGarishColor,
  normalizeHex,
} from '../lib/slideThemes';

export const COVER_KEY = 'cover';

interface PostSlidesEditorProps {
  slides: SlideDraft[];
  onSlidesChange: (slides: SlideDraft[]) => void;
  /** `COVER_KEY` or a slide's `key`. */
  activeKey: string;
  onActiveKeyChange: (key: string) => void;
  /** Handed the active editor so an external toolbar can drive it. */
  onEditorReady?: (editor: Editor) => void;
  /** The existing cover fields (title, image, description) — rendered as-is. */
  children: React.ReactNode;
  className?: string;
  /**
   * `notes` — full-bleed slide in the `/compose` Notes editor: no card rail,
   * + in the slide's top-right to add, compact pager instead of cards.
   * `default` — classic rail used by the older edit modal.
   */
  variant?: 'default' | 'notes';
  /**
   * When true with `variant="notes"`, hide the in-canvas pager/+ chrome —
   * `/compose` navigates Capa/slides from the header ⋯ vertical rail instead.
   */
  externalNav?: boolean;
  /**
   * Opening fill for newly added Notes slides (mode `--theme-background`).
   * Author can still recolour from the bottom palette. Ignored for `default`.
   */
  defaultBackgroundColor?: string;
}

/**
 * Turns the existing post editor into a slide deck editor.
 *
 * Default: a sidebar rail of cover/slide cards. Notes: the slide (or cover)
 * fills the compose canvas — no cards; add via the top-right +.
 */
export const PostSlidesEditor: React.FC<PostSlidesEditorProps> = ({
  slides,
  onSlidesChange,
  activeKey,
  onActiveKeyChange,
  onEditorReady,
  children,
  className,
  variant = 'default',
  externalNav = false,
  defaultBackgroundColor,
}) => {
  const { t } = useLanguage();
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [showCustomColor, setShowCustomColor] = useState(false);
  const [splitPromptOpen, setSplitPromptOpen] = useState(false);
  const dragIndex = useRef<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  /** After dismiss, stay quiet until this slide grows again (or another slide). */
  const splitDismissed = useRef<{ key: string; length: number } | null>(null);

  const activeIndex = slides.findIndex((slide) => slide.key === activeKey);
  const activeSlide = activeIndex >= 0 ? slides[activeIndex] : null;
  const atLimit = slides.length >= MAX_SLIDES_PER_POST;

  const updateSlide = (key: string, patch: Partial<SlideDraft>) => {
    onSlidesChange(slides.map((slide) => (slide.key === key ? { ...slide, ...patch } : slide)));
  };

  const addSlide = () => {
    if (atLimit) return;
    // Notes: open on the mode page colour; classic editor still cycles the palette.
    const nextColor = variant === 'notes'
      ? (defaultBackgroundColor || DEFAULT_SLIDE_COLOR)
      : (SLIDE_THEMES[slides.length % SLIDE_THEMES.length]?.hex || DEFAULT_SLIDE_COLOR);
    const draft = createSlideDraft(nextColor);
    onSlidesChange([...slides, draft]);
    onActiveKeyChange(draft.key);
  };

  const duplicateSlide = (index: number) => {
    if (atLimit) return;
    const source = slides[index];
    const copy: SlideDraft = {
      ...createSlideDraft(source.backgroundColor),
      title: source.title,
      content: source.content,
      textAlign: source.textAlign,
      verticalAlign: source.verticalAlign,
    };
    const next = [...slides];
    next.splice(index + 1, 0, copy);
    onSlidesChange(next);
    onActiveKeyChange(copy.key);
  };

  const removeSlide = (index: number) => {
    const removed = slides[index];
    const next = slides.filter((_, i) => i !== index);
    onSlidesChange(next);
    if (removed.key === activeKey) {
      const fallback = next[index] || next[index - 1];
      onActiveKeyChange(fallback ? fallback.key : COVER_KEY);
    }
  };

  const moveSlide = (from: number, to: number) => {
    if (to < 0 || to >= slides.length || from === to) return;
    const next = [...slides];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onSlidesChange(next);
  };

  const palette = getSlidePalette(activeSlide?.backgroundColor || DEFAULT_SLIDE_COLOR);
  const grade = gradeContrast(activeSlide?.backgroundColor || DEFAULT_SLIDE_COLOR);
  const garish = activeSlide ? isGarishColor(activeSlide.backgroundColor) : false;
  const textLength = activeSlide ? slideTextLength(activeSlide.content) : 0;
  const tooLong = textLength > SLIDE_LENGTH_HINT;
  const previewFontSize = activeSlide ? getAdaptiveSlideFontSize(activeSlide.title, activeSlide.content) : 16;

  // Long-slide warning is a modal with Split — not an inline footer hint.
  useEffect(() => {
    if (!activeSlide || !tooLong) {
      setSplitPromptOpen(false);
      return;
    }
    const dismissed = splitDismissed.current;
    if (dismissed && dismissed.key === activeSlide.key && textLength <= dismissed.length) return;
    setSplitPromptOpen(true);
  }, [activeSlide?.key, tooLong, textLength]);

  const dismissSplitPrompt = () => {
    if (activeSlide) {
      splitDismissed.current = { key: activeSlide.key, length: textLength };
    }
    setSplitPromptOpen(false);
  };

  /** Pack the active slide into several visible slides (title stays on the first). */
  const splitActiveSlide = () => {
    if (!activeSlide || activeIndex < 0) {
      setSplitPromptOpen(false);
      return;
    }
    const result = applySlideSplit(slides, activeIndex);
    if (!result) {
      dismissSplitPrompt();
      return;
    }
    onSlidesChange(result.slides);
    onActiveKeyChange(result.activeKey);
    splitDismissed.current = null;
    setSplitPromptOpen(false);
  };

  /** After Cancel, the modal stays quiet — this control remains at the end of the text. */
  const slideSplitControl = tooLong && activeSlide ? (
    <div className="notes-slides-split">
      <button
        type="button"
        className="notes-slides-split-btn"
        onClick={splitActiveSlide}
        title={t('slideSplit') || 'Dividir'}
        aria-label={t('slideSplit') || 'Dividir'}
      >
        <SquareSplitVertical size={18} strokeWidth={2.25} aria-hidden="true" />
        <span>{t('slideSplit') || 'Dividir'}</span>
      </button>
    </div>
  ) : null;

  // Cover + slides as one pager (Notes has no card rail).
  const pageKeys = [COVER_KEY, ...slides.map((s) => s.key)];
  const pageIndex = Math.max(0, pageKeys.indexOf(activeKey));
  const goPage = (next: number) => {
    const key = pageKeys[Math.max(0, Math.min(pageKeys.length - 1, next))];
    if (key) onActiveKeyChange(key);
  };

  // Horizontal swipe between Capa / slides (Notes chrome pager is often hidden via externalNav).
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const SWIPE_MIN_PX = 56;
  const onSlideSwipePointerDown = (event: React.PointerEvent<HTMLElement>) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;
    if (target.closest('button, a, input, textarea, [role="slider"], .notes-slides-split-btn')) return;
    swipeStart.current = { x: event.clientX, y: event.clientY };
  };
  const onSlideSwipePointerUp = (event: React.PointerEvent<HTMLElement>) => {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < SWIPE_MIN_PX) return;
    // Prefer vertical scroll / text selection over a shallow diagonal swipe.
    if (Math.abs(dx) < Math.abs(dy) * 1.2) return;
    const selection = typeof window !== 'undefined' ? window.getSelection() : null;
    if (selection && !selection.isCollapsed && (selection.toString() || '').length > 0) return;
    if (dx < 0) goPage(pageIndex + 1);
    else goPage(pageIndex - 1);
  };
  const onSlideSwipePointerCancel = () => {
    swipeStart.current = null;
  };

  // The editor sits inside the slide surface, so it stays transparent and inherits
  // the slide's colours — including the Typography tokens, which otherwise fall
  // back to theme colours and go unreadable on a light slide.
  // Notes: Aa S/M/L/XL (`--notes-font-size`) preferred, but long slides still
  // shrink via adaptive px (min()) so oversized text stays the small size it used to.
  const slideFontSize = variant === 'notes'
    ? notesSlideFontSizeCss(previewFontSize)
    : `${previewFontSize}px`;
  const slideSurfaceStyle: React.CSSProperties = {
    backgroundColor: 'transparent',
    borderColor: 'transparent',
    color: palette.text,
    fontFamily: variant === 'notes'
      ? 'var(--notes-font, var(--font-sans), system-ui, sans-serif)'
      : 'var(--font-sans)',
    fontSize: slideFontSize,
    ['--slide-font-size' as string]: slideFontSize,
    ['--notes-adaptive-font-size' as string]: `${previewFontSize}px`,
    lineHeight: variant === 'notes' ? 1.4 : 1.65,
    ['--tw-prose-body' as string]: palette.text,
    ['--tw-prose-headings' as string]: palette.text,
    ['--tw-prose-bold' as string]: palette.text,
    ['--tw-prose-links' as string]: palette.text,
    ['--tw-prose-counters' as string]: palette.muted,
    ['--tw-prose-bullets' as string]: palette.muted,
    ['--tw-prose-hr' as string]: palette.border,
    ['--tw-prose-quotes' as string]: palette.text,
    ['--tw-prose-quote-borders' as string]: palette.border,
    ['--tw-prose-code' as string]: palette.text,
    ['--tw-prose-th-borders' as string]: palette.border,
    ['--tw-prose-td-borders' as string]: palette.border,
  };

  const alignButtons = activeSlide ? (
    <>
      <div className="ui-segmented ui-segmented--icons flex items-center gap-1">
        {([
          ['left', AlignLeft] as [TextAlign, typeof AlignLeft],
          ['center', AlignCenter] as [TextAlign, typeof AlignCenter],
          ['right', AlignRight] as [TextAlign, typeof AlignRight],
        ]).map(([value, Icon]) => (
          <button
            key={value}
            type="button"
            onClick={() => updateSlide(activeSlide.key, { textAlign: value })}
            title={t(`textAlign_${value}`) || value}
            aria-label={t(`textAlign_${value}`) || value}
            className={cn(
              'w-7 h-7 flex items-center justify-center rounded-sm transition-colors',
              activeSlide.textAlign === value
                ? (variant === 'notes' ? 'bg-white/90 text-black' : 'bg-cta text-cta-foreground')
                : (variant === 'notes' ? 'text-white/80 hover:text-white' : 'text-muted-foreground hover:text-foreground'),
            )}
          >
            <Icon size={14} />
          </button>
        ))}
      </div>
      <div className="ui-segmented ui-segmented--icons flex items-center gap-1">
        {([
          ['top', AlignVerticalJustifyStart] as [VerticalAlign, typeof AlignVerticalJustifyStart],
          ['center', AlignVerticalJustifyCenter] as [VerticalAlign, typeof AlignVerticalJustifyCenter],
          ['bottom', AlignVerticalJustifyEnd] as [VerticalAlign, typeof AlignVerticalJustifyEnd],
        ]).map(([value, Icon]) => (
          <button
            key={value}
            type="button"
            onClick={() => updateSlide(activeSlide.key, { verticalAlign: value })}
            title={t(`verticalAlign_${value}`) || value}
            aria-label={t(`verticalAlign_${value}`) || value}
            className={cn(
              'w-7 h-7 flex items-center justify-center rounded-sm transition-colors',
              activeSlide.verticalAlign === value
                ? (variant === 'notes' ? 'bg-white/90 text-black' : 'bg-cta text-cta-foreground')
                : (variant === 'notes' ? 'text-white/80 hover:text-white' : 'text-muted-foreground hover:text-foreground'),
            )}
          >
            <Icon size={14} />
          </button>
        ))}
      </div>
    </>
  ) : null;

  const slideAlignTools = activeSlide ? (
    <div className="mt-3 p-2.5 bg-surface-2 rounded-[14px] space-y-2">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="hidden sm:inline text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground shrink-0">
          {t('editorAlignment')}
        </span>
        {alignButtons}
      </div>
      <div className="flex items-center gap-2 pt-2 border-t border-border">
        <Palette size={14} className="shrink-0 text-muted-foreground" />
        <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto scrollbar-hide py-0.5">
          {SLIDE_THEMES.map((theme) => {
            const selected = normalizeHex(activeSlide.backgroundColor) === normalizeHex(theme.hex);
            return (
              <button
                key={theme.key}
                type="button"
                onClick={() => updateSlide(activeSlide.key, { backgroundColor: theme.hex })}
                title={t(theme.key) || theme.label}
                aria-label={t(theme.key) || theme.label}
                className={cn(
                  'w-7 h-7 rounded-sm border transition-all flex items-center justify-center shrink-0',
                  selected
                    ? 'border-accent ring-1 ring-accent'
                    : 'border-border hover:scale-105',
                )}
                style={{ backgroundColor: theme.hex }}
              >
                {selected && <Check size={12} style={{ color: getSlidePalette(theme.hex).text }} />}
              </button>
            );
          })}
          <label
            title={t('customColor') || 'Personalizada'}
            className="w-7 h-7 rounded-sm border border-dashed border-border flex items-center justify-center transition-all cursor-pointer shrink-0 relative overflow-hidden text-muted-foreground hover:text-foreground"
          >
            <Plus size={12} />
            <input
              type="color"
              value={normalizeHex(activeSlide.backgroundColor)}
              onChange={(e) => updateSlide(activeSlide.key, { backgroundColor: e.target.value })}
              className="absolute inset-0 opacity-0 cursor-pointer"
              aria-label={t('customColor') || 'Personalizada'}
            />
          </label>
        </div>
        <span
          className={cn(
            'text-xs font-bold px-2 py-1 rounded-sm border shrink-0',
            grade === 'AAA'
              ? 'bg-accent/10 text-accent border-accent/20'
              : 'bg-surface-2 text-muted-foreground border-border',
          )}
          title={`${t('slideContrastHint') || 'Contraste entre o texto e o fundo'} — ${palette.contrast.toFixed(1)}:1`}
        >
          {grade}
        </span>
      </div>
    </div>
  ) : null;

  if (variant === 'notes') {
    return (
      <div
        className={cn('notes-slides-stage', className)}
        onPointerDown={onSlideSwipePointerDown}
        onPointerUp={onSlideSwipePointerUp}
        onPointerCancel={onSlideSwipePointerCancel}
      >
        {!externalNav && (
          <div className="notes-slides-chrome">
            <div className="notes-slides-pager" role="navigation" aria-label={t('slidesPlural') || 'Slides'}>
              <button
                type="button"
                className="notes-slides-icon"
                aria-label={t('back') || 'Anterior'}
                disabled={pageIndex <= 0}
                onClick={() => goPage(pageIndex - 1)}
              >
                <ChevronLeft size={18} strokeWidth={2.25} />
              </button>
              <span className="notes-slides-pager-label">
                {activeSlide
                  ? `${activeIndex + 1}/${Math.max(slides.length, 1)}`
                  : (t('slideCover') || 'Capa')}
              </span>
              <button
                type="button"
                className="notes-slides-icon"
                aria-label={t('next') || 'Seguinte'}
                disabled={pageIndex >= pageKeys.length - 1}
                onClick={() => goPage(pageIndex + 1)}
              >
                <ChevronRight size={18} strokeWidth={2.25} />
              </button>
              {activeSlide && (
                <>
                  <button
                    type="button"
                    className="notes-slides-icon"
                    title={t('duplicate') || 'Duplicar'}
                    aria-label={t('duplicate') || 'Duplicar'}
                    disabled={atLimit}
                    onClick={() => duplicateSlide(activeIndex)}
                  >
                    <Copy size={16} />
                  </button>
                  <button
                    type="button"
                    className="notes-slides-icon notes-slides-icon--danger"
                    title={t('delete') || 'Excluir'}
                    aria-label={t('delete') || 'Excluir'}
                    onClick={() => removeSlide(activeIndex)}
                  >
                    <Trash2 size={16} />
                  </button>
                </>
              )}
            </div>
            <button
              type="button"
              className="notes-slides-add"
              title={t('newSlide') || 'Novo slide'}
              aria-label={t('newSlide') || 'Novo slide'}
              disabled={atLimit}
              onClick={addSlide}
            >
              <Plus size={22} strokeWidth={2.5} />
            </button>
          </div>
        )}

        {activeSlide ? (
          <>
            <div
              className="notes-slides-canvas"
              style={{
                backgroundColor: palette.background,
                color: palette.text,
                ['--notes-adaptive-font-size' as string]: `${previewFontSize}px`,
              }}
            >
              <div className={cn('notes-slides-canvas-inner', verticalAlignClass(activeSlide.verticalAlign), textAlignClass(activeSlide.textAlign))}>
                <input
                  type="text"
                  value={activeSlide.title}
                  onChange={(e) => updateSlide(activeSlide.key, { title: e.target.value })}
                  placeholder={`${t('slideTitlePlaceholder') || 'Título do slide'} ${activeIndex + 1}`}
                  maxLength={200}
                  style={{
                    color: palette.text,
                    textAlign: activeSlide.textAlign,
                    fontFamily: 'var(--notes-font, var(--font-sans), system-ui, sans-serif)',
                    fontSize: `min(calc(var(--notes-font-size, 1.1875rem) + 0.2rem), ${Math.min(previewFontSize + 5, 30)}px)`,
                    lineHeight: 1.2,
                    backgroundColor: 'transparent',
                  }}
                  className="notes-slides-title w-full bg-transparent border-0 font-bold tracking-tight pb-2 outline-none shadow-none ring-0 focus:outline-none focus:ring-0 focus:border-0 placeholder:opacity-50"
                />
                <RichTextEditor
                  key={activeSlide.key}
                  content={activeSlide.content}
                  onChange={(html) => updateSlide(activeSlide.key, { content: html })}
                  placeholder={t('slideContentPlaceholder') || 'Escreva o conteúdo deste slide...'}
                  onEditorReady={onEditorReady}
                  hideToolbar
                  surfaceStyle={slideSurfaceStyle}
                  editorClassName="post-slide-editor-text min-h-0 px-0 py-0"
                />
                {slideSplitControl}
              </div>
              <span className="notes-slides-count" aria-hidden="true">
                {textLength}/{SLIDE_LENGTH_HINT}
              </span>
            </div>
            {/* Alignment lives in the shared Notes dock — no second tools bar.
                Long-slide modal can be dismissed; Dividir stays after the text. */}
            {garish && (
              <div className="notes-slides-hints">
                <p>
                  <AlertCircle size={12} />
                  {t('slideGarishHint') || 'Cor muito viva. Prefira tons sóbrios para uma leitura confortável.'}
                </p>
              </div>
            )}
          </>
        ) : (
          <div className="notes-slides-canvas notes-slides-canvas--cover">
            {children}
          </div>
        )}

        <ConfirmDialog
          open={splitPromptOpen && !!activeSlide && tooLong}
          title={t('slideTooLongTitle') || 'Este slide está longo'}
          message={t('slideTooLongHint') || 'Este slide está longo. Considere dividir o conteúdo em novos slides.'}
          confirmLabel={t('slideSplit') || 'Dividir'}
          cancelLabel={t('cancel') || 'Cancelar'}
          onConfirm={splitActiveSlide}
          onCancel={dismissSplitPrompt}
        />
      </div>
    );
  }

  return (
    <div className={cn("flex flex-col md:flex-row gap-4 lg:gap-5", className)}>
      {/* ── Slide rail ─────────────────────────────────────────────────────
          Mobile-first: a horizontal strip of tabs above the editor, so the
          editing surface keeps the full width of a phone. From md up it
          becomes the vertical sidebar. */}
      <div className="w-full md:w-60 shrink-0 md:bg-surface-2 md:rounded-[14px] md:p-3 md:self-start">
        <div className="flex items-center justify-between mb-2">
          <p className="text-xs font-bold text-muted-foreground">
            {t('slidesPlural') || 'Slides'}
          </p>
          <span className="text-xs font-bold text-muted-foreground tabular-nums">
            {slides.length}/{MAX_SLIDES_PER_POST}
          </span>
        </div>

        <div className="flex md:flex-col gap-2 md:gap-1 overflow-x-auto md:overflow-x-visible md:max-h-[420px] md:overflow-y-auto scrollbar-hide pb-1 md:pb-0">
          {/* Cover */}
          <button
            type="button"
            onClick={() => onActiveKeyChange(COVER_KEY)}
            className={cn(
              "shrink-0 md:w-full min-h-[32px] sm:min-h-[40px] flex items-center gap-2 px-3 md:px-2 rounded-sm text-sm font-semibold transition-all border text-left",
              activeKey === COVER_KEY
                ? "bg-cta border-cta text-cta-foreground font-bold"
                : "bg-surface border-border text-muted-foreground hover:bg-border"
            )}
          >
            <ImageIcon size={14} className="shrink-0" />
            <span className="truncate">{t('slideCover') || 'Capa'}</span>
          </button>

          {slides.map((slide, index) => {
            const isActive = slide.key === activeKey;
            const label = slide.title.trim() || `${t('slideSingular') || 'Slide'} ${index + 1}`;
            return (
              <div
                key={slide.key}
                draggable={renamingKey !== slide.key}
                onDragStart={() => { dragIndex.current = index; }}
                onDragOver={(e) => { e.preventDefault(); setDragOverIndex(index); }}
                onDragLeave={() => setDragOverIndex((current) => (current === index ? null : current))}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragIndex.current !== null) moveSlide(dragIndex.current, index);
                  dragIndex.current = null;
                  setDragOverIndex(null);
                }}
                onDragEnd={() => { dragIndex.current = null; setDragOverIndex(null); }}
                className={cn(
                  "shrink-0 md:w-full min-h-[32px] sm:min-h-[40px] flex items-center gap-2 px-3 md:px-2 rounded-sm border transition-all",
                  isActive
                    ? "bg-cta border-cta text-cta-foreground"
                    : "bg-surface border-border hover:bg-border",
                  dragOverIndex === index && "border-accent"
                )}
              >
                <GripVertical
                  size={12}
                  className="hidden md:block text-muted-foreground shrink-0 cursor-grab active:cursor-grabbing"
                />
                <span
                  className="w-3 h-3 rounded-sm shrink-0 border border-border"
                  style={{ backgroundColor: normalizeHex(slide.backgroundColor) }}
                />

                {renamingKey === slide.key ? (
                  <input
                    autoFocus
                    value={slide.title}
                    onChange={(e) => updateSlide(slide.key, { title: e.target.value })}
                    onBlur={() => setRenamingKey(null)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === 'Escape') setRenamingKey(null);
                    }}
                    placeholder={`${t('slideSingular') || 'Slide'} ${index + 1}`}
                    className="w-28 md:flex-1 md:w-auto min-w-0 bg-background rounded-[14px] px-1.5 py-1 fs-12 font-medium text-foreground outline-none focus:border-accent"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => onActiveKeyChange(slide.key)}
                    className={cn(
                      "flex-1 min-w-0 text-left text-sm font-semibold truncate max-w-[120px] md:max-w-none",
                      isActive ? "text-black font-bold" : "text-muted-foreground"
                    )}
                  >
                    {label}
                  </button>
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={addSlide}
            disabled={atLimit}
            title={t('newSlide') || 'Novo Slide'}
            className="shrink-0 md:w-full min-h-[32px] sm:min-h-[40px] flex items-center justify-center md:justify-start gap-2 w-8 sm:w-9 md:w-auto px-0 md:px-2 rounded-sm text-sm font-semibold border border-dashed border-border text-muted-foreground hover:text-foreground hover:border-accent/40 transition-all disabled:opacity-40 disabled:hover:border-border"
          >
            <Plus size={14} className="shrink-0" />
            {/* Icon-only on the horizontal mobile strip (a fixed square, same
                width as every other rail chip) — the label only has room once
                the rail becomes the md+ vertical sidebar, where it fills the
                full width anyway. */}
            <span className="hidden md:inline whitespace-nowrap">{t('newSlide') || 'Novo Slide'}</span>
          </button>
        </div>

        {/* Actions apply to the selected slide. Pulled out of the list so touch
            targets stay large and the rail stays readable on a phone. */}
        {activeSlide && (
          <div className="flex items-center gap-1 mt-2 md:mt-3 md:pt-3 md:border-t md:border-border">
            {[
              { icon: Pencil, label: t('rename') || 'Renomear', onClick: () => setRenamingKey(activeSlide.key), disabled: false },
              { icon: Copy, label: t('duplicate') || 'Duplicar', onClick: () => duplicateSlide(activeIndex), disabled: atLimit },
              { icon: ChevronUp, label: t('moveUp') || 'Mover para cima', onClick: () => moveSlide(activeIndex, activeIndex - 1), disabled: activeIndex === 0 },
              { icon: ChevronDown, label: t('moveDown') || 'Mover para baixo', onClick: () => moveSlide(activeIndex, activeIndex + 1), disabled: activeIndex === slides.length - 1 },
            ].map(({ icon: Icon, label, onClick, disabled }) => (
              <button
                key={label}
                type="button"
                onClick={onClick}
                disabled={disabled}
                title={label}
                aria-label={label}
                className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-sm border border-border bg-surface text-muted-foreground hover:text-foreground hover:bg-border transition-colors disabled:opacity-40"
              >
                <Icon size={14} />
              </button>
            ))}
            <button
              type="button"
              onClick={() => removeSlide(activeIndex)}
              title={t('delete') || 'Excluir'}
              aria-label={t('delete') || 'Excluir'}
              className="w-8 h-8 sm:w-9 sm:h-9 ml-auto flex items-center justify-center rounded-sm border border-border bg-surface text-muted-foreground hover:text-foreground hover:bg-border transition-colors"
            >
              <Trash2 size={14} />
            </button>
          </div>
        )}
      </div>

      {/* ── Editor pane ───────────────────────────────────────────────────── */}
      <div className="flex-1 min-w-0">
        {activeSlide ? (
          <>
          <div className="flex items-center justify-between gap-3 mb-2 px-1">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">
              {t('slideSingular') || 'Slide'} {activeIndex + 1}
            </p>
            <span className="text-xs font-bold tabular-nums text-muted-foreground">
              {textLength}/{SLIDE_LENGTH_HINT}
            </span>
          </div>
          {/* One continuous slide surface: title and body share the background, so
              the pane is a true preview rather than a form above a preview. Fixed
              min-height + flex matches PostSlideView so verticalAlign has real
              room to show top/center/bottom, not just a no-op on a shrink-wrapped box. */}
          <div
            className="rounded-sm border border-border overflow-hidden flex flex-col h-[300px] sm:h-[360px] px-4 sm:px-5 md:px-6 py-4 sm:py-5 md:py-6"
            style={{ backgroundColor: palette.background }}
          >
            <div className={cn("flex-1 min-h-0 flex flex-col", verticalAlignClass(activeSlide.verticalAlign), textAlignClass(activeSlide.textAlign))}>
              <input
                type="text"
                value={activeSlide.title}
                onChange={(e) => updateSlide(activeSlide.key, { title: e.target.value })}
                placeholder={`${t('slideTitlePlaceholder') || 'Título do slide'} ${activeIndex + 1}`}
                maxLength={200}
                style={{ color: palette.text, textAlign: activeSlide.textAlign, fontFamily: "var(--font-sans)", fontSize: Math.min(previewFontSize + 5, 30) + 'px', lineHeight: 1.2, backgroundColor: 'transparent' }}
                className="w-full bg-transparent border-0 font-bold tracking-tight pb-2 outline-none placeholder:opacity-50"
              />

              {/* The platform's existing editor, painted as the slide itself — the
                  author writes on the real background, at the real text colour, so
                  what they type is what the feed renders. Toolbar lives in the modal
                  header (hideToolbar), never duplicated here. */}
              <RichTextEditor
                key={activeSlide.key}
                content={activeSlide.content}
                onChange={(html) => updateSlide(activeSlide.key, { content: html })}
                placeholder={t('slideContentPlaceholder') || 'Escreva o conteúdo deste slide...'}
                onEditorReady={onEditorReady}
                hideToolbar
                surfaceStyle={slideSurfaceStyle}
                // Alignment lives on the wrapper, not here — Tiptap only rebuilds
                // this class when the useEditor deps change, so a per-click class
                // would go stale. `text-align` inherits into the paragraphs anyway.
                editorClassName="post-slide-editor-text min-h-0 px-0 py-0"
              />
              {slideSplitControl}
            </div>
          </div>

          {slideAlignTools}

          {garish && (
            <div className="mt-2 space-y-1">
              <p className="flex items-start gap-1.5 text-xs font-bold text-muted-foreground">
                <AlertCircle size={12} className="shrink-0 mt-0.5" />
                {t('slideGarishHint') || 'Cor muito viva. Prefira tons sóbrios para uma leitura confortável.'}
              </p>
            </div>
          )}
          </>
        ) : (
          children
        )}
      </div>

      <ConfirmDialog
        open={splitPromptOpen && !!activeSlide && tooLong}
        title={t('slideTooLongTitle') || 'Este slide está longo'}
        message={
          `${t('slideTooLongHint') || 'Este slide está longo. Considere dividir o conteúdo em novos slides.'}`
          + ` (${textLength} ${t('characters') || 'caracteres'})`
        }
        confirmLabel={t('slideSplit') || 'Dividir'}
        cancelLabel={t('cancel') || 'Cancelar'}
        onConfirm={splitActiveSlide}
        onCancel={dismissSplitPrompt}
      />
    </div>
  );
};
