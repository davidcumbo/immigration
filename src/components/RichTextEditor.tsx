import { useEditor, EditorContent, Editor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import StarterKit from '@tiptap/starter-kit';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { TableCell } from '@tiptap/extension-table-cell';
import { TableHeader } from '@tiptap/extension-table-header';
import { Subscript } from '@tiptap/extension-subscript';
import { Superscript } from '@tiptap/extension-superscript';
import Placeholder from '@tiptap/extension-placeholder';
import { BubbleMenu as BubbleMenuExtension } from '@tiptap/extension-bubble-menu';
import { 
  Bold, 
  Italic, 
  List, 
  ListOrdered, 
  Table as TableIcon, 
  Subscript as SubscriptIcon,
  Superscript as SuperscriptIcon,
  Trash2,
  X,
  Undo2,
  Redo2,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../lib/LanguageContext';
import { MentionSuggest } from './MentionSuggest';
import { useArticleMentionComposer } from '../hooks/useArticleMentionComposer';
import { blogMentionQueryAtCaret } from '../lib/blogMentions';
import { mentionQueryAtCaret } from '../lib/commentMentions';

interface RichTextEditorProps {
  content: string;
  onChange: (content: string) => void;
  placeholder?: string;
  onEditorReady?: (editor: Editor) => void;
  /** Suppress the built-in toolbar when the parent already shows one in its header. */
  hideToolbar?: boolean;
  /**
   * Paints the writing surface — used by the slide editor so the author types
   * directly on the slide's own colour instead of a generic editor box.
   */
  surfaceStyle?: React.CSSProperties;
  /** Extra classes for the ProseMirror content area (typography, min-height). */
  editorClassName?: string;
}

export function RichTextToolbar({ editor }: { editor: Editor | null }) {
  const { t } = useLanguage();
  const [showTableConfig, setShowTableConfig] = useState(false);
  const [tableRows, setTableRows] = useState(2);
  const [tableCols, setTableCols] = useState(2);
  const [, refreshToolbar] = useState(0);
  const tableMenuRef = useRef<HTMLDivElement>(null);
  const tablePopoverRef = useRef<HTMLDivElement>(null);
  // The toolbar itself now scrolls horizontally (see its own container below),
  // which forces the browser to also clip vertical overflow — an ancestor can't
  // have one axis "visible" and the other "auto" per the CSS overflow spec. A
  // plain `absolute` popover would get clipped to the toolbar's own short height,
  // so this is portaled to <body> and positioned from the trigger's own
  // measured position instead. Opens ABOVE the trigger (compose format bar sits
  // near the bottom; opening below was clipped by the screen edge).
  const [tablePopoverPos, setTablePopoverPos] = useState<{ top: number; left: number } | null>(null);
  const TABLE_POPOVER_WIDTH = 224;
  const TABLE_POPOVER_EST_HEIGHT = 280;

  const placeTablePopover = useCallback(() => {
    const rect = tableMenuRef.current?.getBoundingClientRect();
    if (!rect) return;
    const popover = tablePopoverRef.current;
    const height = popover?.offsetHeight || TABLE_POPOVER_EST_HEIGHT;
    const width = popover?.offsetWidth || TABLE_POPOVER_WIDTH;
    const gap = 8;
    // Prefer above the trigger so the 6×6 grid is fully visible on phones.
    let top = rect.top - height - gap;
    if (top < gap) {
      // Not enough room above either — pin under the status/safe area instead of
      // dropping below the bottom toolbar where it was getting cut off.
      top = gap + (window.visualViewport?.offsetTop ?? 0);
    }
    const maxLeft = window.innerWidth - width - gap;
    const left = Math.min(Math.max(gap, rect.right - width), Math.max(gap, maxLeft));
    setTablePopoverPos((prev) => (
      prev && prev.top === top && prev.left === left ? prev : { top, left }
    ));
  }, []);

  // Tiptap keeps the same Editor instance while the selection changes. Listen to
  // its transactions so pressed/disabled states behave like a desktop ribbon.
  useEffect(() => {
    if (!editor) return;
    const refresh = () => refreshToolbar((value) => value + 1);
    editor.on('selectionUpdate', refresh);
    editor.on('transaction', refresh);
    return () => {
      editor.off('selectionUpdate', refresh);
      editor.off('transaction', refresh);
    };
  }, [editor]);

  useEffect(() => {
    if (!showTableConfig) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!tableMenuRef.current?.contains(target) && !tablePopoverRef.current?.contains(target)) {
        setShowTableConfig(false);
      }
    };
    // Closes rather than tracking the trigger's position on scroll — the
    // toolbar row itself scrolls horizontally, so keeping the popover glued to
    // a button that just moved under the user's finger would be worse than
    // just dismissing it, same as most anchored menus do.
    const closeOnScroll = () => setShowTableConfig(false);
    document.addEventListener('pointerdown', closeOnOutsideClick);
    window.addEventListener('scroll', closeOnScroll, true);
    window.addEventListener('resize', placeTablePopover);
    window.visualViewport?.addEventListener('resize', placeTablePopover);
    window.visualViewport?.addEventListener('scroll', placeTablePopover);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      window.removeEventListener('scroll', closeOnScroll, true);
      window.removeEventListener('resize', placeTablePopover);
      window.visualViewport?.removeEventListener('resize', placeTablePopover);
      window.visualViewport?.removeEventListener('scroll', placeTablePopover);
    };
  }, [showTableConfig, placeTablePopover]);

  // After the portaled grid mounts, remeasure so `top` uses the real height.
  useLayoutEffect(() => {
    if (!showTableConfig) return;
    placeTablePopover();
  }, [showTableConfig, placeTablePopover]);

  if (!editor) return null;

  const insertTable = (rows: number, cols: number) => {
    editor.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();
    setShowTableConfig(false);
    setTablePopoverPos(null);
  };

  const toolButtonClass = (active = false) => cn(
    'w-7 h-7 sm:w-8 sm:h-8 flex items-center justify-center shrink-0 rounded-sm border transition-colors',
    active
      ? 'bg-cta border-cta text-cta-foreground'
      : 'bg-surface border-transparent text-muted-foreground hover:text-foreground hover:border-border hover:bg-border',
  );

  const groupLabelClass = 'hidden sm:block px-1 fs-9 leading-none font-bold uppercase tracking-[0.12em] text-muted-foreground';

  return (
    <div className="relative flex flex-nowrap items-end gap-1 sm:gap-1.5 p-1.5 sm:p-2 bg-surface-2 rounded-[14px] overflow-x-auto scrollbar-hide">
      <div className="shrink-0 space-y-1">
        <span className={groupLabelClass}>{t('editorHistory')}</span>
        <div className="flex items-center gap-0.5">
          <button type="button" onClick={() => editor.chain().focus().undo().run()} disabled={!editor.can().chain().focus().undo().run()} className={cn(toolButtonClass(), 'disabled:opacity-35 disabled:pointer-events-none')} title={t('undo')} aria-label={t('undo')}>
            <Undo2 size={15} />
          </button>
          <button type="button" onClick={() => editor.chain().focus().redo().run()} disabled={!editor.can().chain().focus().redo().run()} className={cn(toolButtonClass(), 'disabled:opacity-35 disabled:pointer-events-none')} title={t('redo')} aria-label={t('redo')}>
            <Redo2 size={15} />
          </button>
        </div>
      </div>

      <div className="h-8 w-px bg-border shrink-0" />

      <div className="shrink-0 space-y-1">
        <span className={groupLabelClass}>{t('editorText')}</span>
        <div className="flex items-center gap-0.5">
          <button type="button" aria-pressed={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()} className={toolButtonClass(editor.isActive('bold'))} title={t('bold')}>
            <Bold size={16} />
          </button>
          <button type="button" aria-pressed={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()} className={toolButtonClass(editor.isActive('italic'))} title={t('italic')}>
            <Italic size={16} />
          </button>
          <button type="button" aria-pressed={editor.isActive('subscript')} onClick={() => editor.chain().focus().toggleSubscript().run()} className={toolButtonClass(editor.isActive('subscript'))} title={t('subscript')}>
            <SubscriptIcon size={16} />
          </button>
          <button type="button" aria-pressed={editor.isActive('superscript')} onClick={() => editor.chain().focus().toggleSuperscript().run()} className={toolButtonClass(editor.isActive('superscript'))} title={t('superscript')}>
            <SuperscriptIcon size={16} />
          </button>
        </div>
      </div>

      <div className="h-8 w-px bg-border shrink-0" />

      <div className="shrink-0 space-y-1">
        <span className={groupLabelClass}>{t('editorParagraph')}</span>
        <div className="flex items-center gap-0.5">
          <button type="button" aria-pressed={editor.isActive('bulletList')} onClick={() => editor.chain().focus().toggleBulletList().run()} className={toolButtonClass(editor.isActive('bulletList'))} title={t('bulletList')}>
            <List size={16} />
          </button>
          <button type="button" aria-pressed={editor.isActive('orderedList')} onClick={() => editor.chain().focus().toggleOrderedList().run()} className={toolButtonClass(editor.isActive('orderedList'))} title={t('orderedList')}>
            <ListOrdered size={16} />
          </button>
        </div>
      </div>

      <div className="h-8 w-px bg-border shrink-0" />

      <div ref={tableMenuRef} className="relative shrink-0 space-y-1">
        <span className={groupLabelClass}>{t('editorInsert')}</span>
        <button
          type="button"
          aria-expanded={showTableConfig}
          onClick={() => {
            setShowTableConfig((open) => {
              const next = !open;
              if (next) placeTablePopover();
              else setTablePopoverPos(null);
              return next;
            });
          }}
          className={toolButtonClass(showTableConfig)}
          title={t('insertTable')}
        >
          <TableIcon size={16} />
        </button>

        {showTableConfig && tablePopoverPos && createPortal(
          <div
            ref={tablePopoverRef}
            data-table-size-popover="true"
            style={{ top: tablePopoverPos.top, left: tablePopoverPos.left }}
            className="ui-card ui-card--flush ui-card--padded fixed z-[120] w-56 shadow-xl shadow-black/30"
          >
            <div className="flex items-center justify-between gap-3 mb-3">
              <p className="text-xs font-bold text-foreground">{t('insertTable')}</p>
              <span className="text-xs font-bold tabular-nums text-accent">{tableRows} × {tableCols}</span>
            </div>
            <div className="grid grid-cols-6 gap-1" role="grid" aria-label={t('tableSize')}>
              {Array.from({ length: 36 }, (_, index) => {
                const row = Math.floor(index / 6) + 1;
                const col = (index % 6) + 1;
                const selected = row <= tableRows && col <= tableCols;
                return (
                  <button
                    key={`${row}-${col}`}
                    type="button"
                    onPointerEnter={() => { setTableRows(row); setTableCols(col); }}
                    onFocus={() => { setTableRows(row); setTableCols(col); }}
                    onClick={() => insertTable(row, col)}
                    className={cn(
                      'aspect-square rounded-[2px] border transition-colors',
                      selected ? 'bg-accent border-accent' : 'bg-surface-2 border-border hover:border-accent',
                    )}
                    aria-label={`${row} × ${col}`}
                  />
                );
              })}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{t('tableSize')}</p>
          </div>,
          document.body
        )}
      </div>

      <div className="h-8 w-px bg-border shrink-0" />

      <div className="shrink-0 space-y-1">
        <span className={groupLabelClass}>{t('clearFormatting')}</span>
        <button type="button" onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()} className={toolButtonClass()} title={t('clearFormatting')}>
          <X size={16} />
        </button>
      </div>
    </div>
  );
}

/** React style object → a `style` attribute string, preserving `--custom-props`. */
function cssText(style: React.CSSProperties): string {
  return Object.entries(style)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => {
      const prop = k.startsWith('--') ? k : k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
      return `${prop}:${v}`;
    })
    .join(';');
}

export function RichTextEditor({
  content,
  onChange,
  placeholder,
  onEditorReady,
  hideToolbar = false,
  surfaceStyle,
  editorClassName,
}: RichTextEditorProps) {
  const articles = useArticleMentionComposer();
  const articlesRef = useRef(articles);
  articlesRef.current = articles;
  const editorRef = useRef<Editor | null>(null);

  const syncArticleSuggest = useCallback((ed: Editor) => {
    const { from } = ed.state.selection;
    const before = ed.state.doc.textBetween(Math.max(0, from - 120), from, '\n', '\n');
    articlesRef.current.refresh(before, before.length);
  }, []);

  const insertArticleMention = useCallback((slug: string) => {
    const ed = editorRef.current;
    if (!ed) return;
    const { from } = ed.state.selection;
    const before = ed.state.doc.textBetween(Math.max(0, from - 120), from, '\n', '\n');
    const active = blogMentionQueryAtCaret(before, before.length)
      || mentionQueryAtCaret(before, before.length);
    if (!active) return;
    const startPos = from - (active.end - active.start);
    ed.chain().focus().deleteRange({ from: startPos, to: from }).insertContent(`&${slug} `).run();
    articlesRef.current.clear();
  }, []);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: false,
      }),
      Table.configure({
        resizable: true,
        allowTableNodeSelection: true,
      }),
      TableRow,
      TableHeader,
      TableCell,
      Subscript,
      Superscript,
      BubbleMenuExtension,
      Placeholder.configure({
        placeholder: placeholder || 'Escreva algo...',
      }),
    ],
    content: content,
    onUpdate: ({ editor: ed }) => {
      editorRef.current = ed;
      onChange(ed.getHTML());
      syncArticleSuggest(ed);
    },
    onSelectionUpdate: ({ editor: ed }) => {
      editorRef.current = ed;
      syncArticleSuggest(ed);
    },
    onCreate: ({ editor: ed }) => {
      editorRef.current = ed;
    },
    editorProps: {
      attributes: {
        class: cn(
          'prose prose-sm max-w-none focus:outline-none min-h-[150px] px-4 py-3',
          // A custom surface supplies its own prose colours; otherwise follow the theme.
          surfaceStyle ? '' : 'dark:prose-invert',
          editorClassName
        ),
        // The --tw-prose-* overrides have to sit on this node, not on a wrapper:
        // Tailwind Typography redeclares those variables on whatever element
        // carries `.prose`, and a value declared on the element always beats an
        // inherited one. Setting them on the surrounding div left body text at
        // Typography's default grey on dark slides. Tiptap owns this node, so the
        // only way in is editorProps.attributes.
        ...(surfaceStyle ? { style: cssText(surfaceStyle) } : {}),
      },
      handleKeyDown: (_view, event) => {
        const api = articlesRef.current;
        if (!api.open || api.items.length === 0) return false;
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          api.setActiveIndex((i) => Math.min(i + 1, api.items.length - 1));
          return true;
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          api.setActiveIndex((i) => Math.max(i - 1, 0));
          return true;
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          event.preventDefault();
          const pick = api.items[api.activeIndex] ?? api.items[0];
          if (pick?.kind === 'article') insertArticleMention(pick.article.token);
          return true;
        }
        if (event.key === 'Escape') {
          api.clear();
          return true;
        }
        return false;
      },
    },
  }, [surfaceStyle && cssText(surfaceStyle)]);

  const { t } = useLanguage();

  useEffect(() => {
    if (editor && onEditorReady) {
      onEditorReady(editor);
    }
  }, [editor, onEditorReady]);

  // Hydrate when content arrives after mount (e.g. `/compose?edit=` async load).
  // Only fill a still-blank editor so we never clobber in-progress typing.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const incoming = content || '';
    const current = editor.getHTML();
    const incomingBlank = !incoming.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
    const currentBlank = !current.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
    if (incomingBlank || !currentBlank) return;
    if (incoming === current) return;
    editor.commands.setContent(incoming, { emitUpdate: false });
  }, [editor, content]);

  if (!editor) {
    return null;
  }

  return (
    <div
      className="ui-card ui-card--flush relative"
      style={surfaceStyle}
    >
      {!hideToolbar && <RichTextToolbar editor={editor} />}

      <BubbleMenu editor={editor} shouldShow={({ editor }) => editor.isActive('table')}>
        <button
          onClick={() => editor.chain().focus().deleteTable().run()}
          className="bg-cta text-cta-foreground p-1.5 rounded-sm hover:bg-accent-hover transition-colors"
          title={t('deleteTable')}
        >
          <Trash2 size={16} />
        </button>
      </BubbleMenu>

      <MentionSuggest
        open={articles.open}
        items={articles.items}
        activeIndex={articles.activeIndex}
        onPick={(item) => {
          if (item.kind === 'article') insertArticleMention(item.article.token);
        }}
        label={t('blogArticles') || 'Artigos'}
        emptyLabel={t('mentionNoArticle') || 'Nenhum artigo com este nome'}
        tone="blog"
      />

      <EditorContent editor={editor} />
      
      {/* Table/placeholder chrome is drawn from currentColor, so it stays visible
          on a dark theme surface and on a light slide colour alike. */}
      <style>{`
        .ProseMirror p.is-editor-empty:first-child::before {
          content: attr(data-placeholder);
          float: left;
          color: currentColor;
          opacity: 0.5;
          pointer-events: none;
          height: 0;
        }
        .ProseMirror table {
          border-collapse: collapse;
          table-layout: fixed;
          width: 100%;
          margin: 1rem 0;
          overflow: hidden;
          position: relative;
          border: 1px solid currentColor;
        }
        .ProseMirror table td,
        .ProseMirror table th {
          min-width: 1em;
          border: 1px solid currentColor;
          padding: 8px;
          vertical-align: top;
          box-sizing: border-box;
          position: relative;
        }
        .ProseMirror table th {
          font-weight: bold;
          text-align: left;
          background-color: color-mix(in srgb, currentColor 12%, transparent);
        }
        .ProseMirror .selectedCell:after {
          z-index: 2;
          position: absolute;
          content: "";
          left: 0; right: 0; top: 0; bottom: 0;
          background: color-mix(in srgb, currentColor 18%, transparent);
          pointer-events: none;
        }
        .ProseMirror .column-resize-handle {
          position: absolute;
          right: -2px;
          top: 0;
          bottom: -2px;
          width: 4px;
          background-color: currentColor;
          opacity: 0.6;
          pointer-events: none;
        }
      `}</style>
    </div>
  );
}
