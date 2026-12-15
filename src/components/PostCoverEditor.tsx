import React from 'react';
import {
  Image as ImageIcon,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignVerticalJustifyStart,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { RichTextEditor } from './RichTextEditor';
import type { Editor } from '@tiptap/react';
import { TextAlign, VerticalAlign, textAlignClass, verticalAlignClass } from '../lib/postSlides';
import { COVER_TEXT_LINE_HEIGHT, coverScrimClass } from './PostCoverView';
import { mediaSrc } from '../lib/platform';

/**
 * The cover, written on directly.
 *
 * Mirrors `PostSlidesEditor`'s approach: the author types on the real artwork at
 * the real text colour, so the composer IS the preview rather than a form sitting
 * above one. Layout, scrim and type scale are shared with `PostCoverView` so the
 * two cannot drift.
 *
 * Text is always white here because every cover carries the same dark scrim —
 * unlike slides, whose background is author-chosen and needs a derived colour.
 *
 * `variant="notes"` — full-bleed `/compose` cover: fills the page, no overlay
 * alignment / “Choose cover” chrome (those live on the bottom dock / actions).
 */
export const PostCoverEditor: React.FC<{
  image: string | null;
  title: string;
  onTitleChange: (title: string) => void;
  content: string;
  onContentChange: (html: string) => void;
  textAlign: TextAlign;
  onTextAlignChange: (align: TextAlign) => void;
  verticalAlign: VerticalAlign;
  onVerticalAlignChange: (align: VerticalAlign) => void;
  onEditorReady?: (editor: Editor) => void;
  onPickCover: () => void;
  variant?: 'default' | 'notes';
}> = ({
  image,
  title,
  onTitleChange,
  content,
  onContentChange,
  textAlign,
  onTextAlignChange,
  verticalAlign,
  onVerticalAlignChange,
  onEditorReady,
  onPickCover,
  variant = 'default',
}) => {
  const { t } = useLanguage();
  const notes = variant === 'notes';

  // White prose tokens: these have to ride on the `.prose` node itself, which is
  // why RichTextEditor forwards them through editorProps rather than a wrapper.
  const surfaceStyle = {
    backgroundColor: 'transparent',
    borderColor: 'transparent',
    color: '#FFFFFF',
    ['--tw-prose-body' as string]: '#FFFFFF',
    ['--tw-prose-headings' as string]: '#FFFFFF',
    ['--tw-prose-bold' as string]: '#FFFFFF',
    ['--tw-prose-links' as string]: '#FFFFFF',
    ['--tw-prose-counters' as string]: 'rgba(255,255,255,0.78)',
    ['--tw-prose-bullets' as string]: 'rgba(255,255,255,0.78)',
    ['--tw-prose-quotes' as string]: '#FFFFFF',
    ['--tw-prose-quote-borders' as string]: 'rgba(255,255,255,0.30)',
    ['--tw-prose-hr' as string]: 'rgba(255,255,255,0.30)',
    ['--tw-prose-code' as string]: '#FFFFFF',
    ['--tw-prose-th-borders' as string]: 'rgba(255,255,255,0.30)',
    ['--tw-prose-td-borders' as string]: 'rgba(255,255,255,0.30)',
  } as React.CSSProperties;

  if (!image) {
    return (
      <button
        type="button"
        onClick={onPickCover}
        className={cn(
          'post-cover-empty flex flex-col items-center justify-center gap-3 text-muted-foreground transition-colors',
          notes
            ? 'post-cover-empty--notes w-full h-full min-h-0 border-0 rounded-none bg-transparent'
            : 'w-full aspect-[4/5] rounded-[14px] border-dashed border-border bg-surface-2 hover:border-accent/40 hover:bg-border',
        )}
      >
        <div className="w-12 h-12 rounded-sm bg-accent/10 border border-accent/20 flex items-center justify-center">
          <ImageIcon size={22} className="text-accent" />
        </div>
        <span className="text-sm font-semibold">{t('chooseCover')}</span>
      </button>
    );
  }

  const alignBtnClass = (active: boolean) => cn(
    'w-6 h-6 sm:w-7 sm:h-7 flex items-center justify-center rounded-sm transition-colors',
    active ? 'bg-white/90 text-black' : 'text-white/80 hover:text-white',
  );

  return (
    <div
      className={cn(
        'post-cover-editor relative overflow-hidden',
        notes
          ? 'post-cover-editor--notes w-full h-full min-h-0 rounded-none border-0'
          : 'w-full aspect-[4/5] rounded-sm border border-border',
      )}
    >
      <div className="absolute inset-0">
        <img src={mediaSrc(image)} alt="" className="h-full w-full object-cover" decoding="async" />
      </div>
      <div className={cn('absolute inset-0', coverScrimClass(verticalAlign))} />

      {/* Copy sits wherever verticalAlign packs it — `min-h-0` plus the inner
          scroll is what keeps a long description inside the cover box instead of
          stretching it, no matter which edge it's anchored to. */}
      <div className={cn(
        'absolute inset-x-0 top-0 bottom-0 flex flex-col min-h-0',
        notes ? 'p-5 pt-16 pb-28 md:p-8 md:pt-20 md:pb-32' : 'p-4 md:p-6',
        !notes && verticalAlign === 'top' && 'pt-12 md:pt-14',
        notes && verticalAlign === 'top' && 'pt-20 md:pt-24',
        verticalAlignClass(verticalAlign),
      )}>
        <div className={cn('min-h-0', textAlignClass(textAlign))}>
          <input
            type="text"
            value={title}
            onChange={(e) => onTitleChange(e.target.value)}
            placeholder={t('postTitlePlaceholder')}
            maxLength={200}
            style={{ textAlign }}
            className={cn(
              // notes-slides-title / post-cover-title: stay out of inputPill + form glass
              // so the title sits on the artwork like the description (no white capsule).
              'notes-slides-title post-cover-title w-full bg-transparent border-0 text-white font-bold leading-[1.05] tracking-tight outline-none shadow-none ring-0 focus:outline-none focus:ring-0 focus:border-0 placeholder:text-white/70 mb-1 shrink-0',
              notes ? 'text-2xl md:text-3xl' : 'text-xl md:text-2xl',
            )}
          />

          <div className="min-h-0 overflow-y-auto scrollbar-hide">
            <RichTextEditor
              content={content}
              onChange={onContentChange}
              placeholder={t('whatsOnYourMind')}
              onEditorReady={onEditorReady}
              hideToolbar
              surfaceStyle={surfaceStyle}
              // Alignment is deliberately NOT passed here: Tiptap builds this
              // node's class once and only rebuilds it when the `useEditor` deps
              // change, so a class that varies per-click would go stale. The
              // wrapper above carries the alignment instead and `text-align`
              // inherits into the paragraphs — no editor teardown, no lost cursor.
              editorClassName={cn(
                'min-h-0 px-0 py-0',
                notes ? 'text-base md:text-lg' : 'text-sm md:text-base',
                COVER_TEXT_LINE_HEIGHT,
              )}
            />
          </div>
        </div>
      </div>

      {/* Classic modal chrome only — Notes uses the bottom actions / dock. */}
      {!notes && (
        <>
          <div className="absolute top-3 left-3 flex items-center gap-1.5">
            <div className="flex items-center gap-0.5 px-1 py-1 bg-black/60 rounded-sm backdrop-blur-sm">
              {([
                ['left', AlignLeft] as [TextAlign, typeof AlignLeft],
                ['center', AlignCenter] as [TextAlign, typeof AlignCenter],
                ['right', AlignRight] as [TextAlign, typeof AlignRight],
              ]).map(([value, Icon]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => onTextAlignChange(value)}
                  title={t(`textAlign_${value}`) || value}
                  aria-label={t(`textAlign_${value}`) || value}
                  className={alignBtnClass(textAlign === value)}
                >
                  <Icon size={13} />
                </button>
              ))}
            </div>
            <div className="flex items-center gap-0.5 px-1 py-1 bg-black/60 rounded-sm backdrop-blur-sm">
              {([
                ['top', AlignVerticalJustifyStart] as [VerticalAlign, typeof AlignVerticalJustifyStart],
                ['center', AlignVerticalJustifyCenter] as [VerticalAlign, typeof AlignVerticalJustifyCenter],
                ['bottom', AlignVerticalJustifyEnd] as [VerticalAlign, typeof AlignVerticalJustifyEnd],
              ]).map(([value, Icon]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => onVerticalAlignChange(value)}
                  title={t(`verticalAlign_${value}`) || value}
                  aria-label={t(`verticalAlign_${value}`) || value}
                  className={alignBtnClass(verticalAlign === value)}
                >
                  <Icon size={13} />
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={onPickCover}
            className="ui-chip ui-chip--sm absolute top-3 right-3 border-transparent bg-black/60 hover:bg-black/80 text-white font-semibold transition-colors backdrop-blur-sm"
          >
            <ImageIcon size={14} />
            {t('chooseCover')}
          </button>
        </>
      )}
    </div>
  );
};
