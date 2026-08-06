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
  Plus
} from 'lucide-react';
import { cn } from '../lib/utils';
import { useState, useEffect } from 'react';
import { useLanguage } from '../lib/LanguageContext';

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

  if (!editor) return null;

  const insertTable = () => {
    editor.chain().focus().insertTable({ rows: tableRows, cols: tableCols, withHeaderRow: true }).run();
    setShowTableConfig(false);
  };

  return (
    <div className="flex items-center gap-0.5 p-1 bg-surface-2 border border-border rounded-sm overflow-x-auto scrollbar-hide">
      <button
        onClick={() => editor.chain().focus().toggleBold().run()}
        className={cn(
          "w-8 h-8 flex items-center justify-center shrink-0 rounded-sm transition-colors",
          editor.isActive('bold') ? "bg-accent/15 text-accent" : "text-muted-foreground hover:bg-foreground/5"
        )}
        title={t('bold')}
      >
        <Bold size={16} />
      </button>
      <button
        onClick={() => editor.chain().focus().toggleItalic().run()}
        className={cn(
          "w-8 h-8 flex items-center justify-center shrink-0 rounded-sm transition-colors",
          editor.isActive('italic') ? "bg-accent/15 text-accent" : "text-muted-foreground hover:bg-foreground/5"
        )}
        title={t('italic')}
      >
        <Italic size={16} />
      </button>
      
      <div className="w-px h-4 bg-border mx-0.5" />
      
      <button
        onClick={() => editor.chain().focus().toggleBulletList().run()}
        className={cn(
          "w-8 h-8 flex items-center justify-center shrink-0 rounded-sm transition-colors",
          editor.isActive('bulletList') ? "bg-accent/15 text-accent" : "text-muted-foreground hover:bg-foreground/5"
        )}
        title={t('bulletList')}
      >
        <List size={16} />
      </button>
      <button
        onClick={() => editor.chain().focus().toggleOrderedList().run()}
        className={cn(
          "w-8 h-8 flex items-center justify-center shrink-0 rounded-sm transition-colors",
          editor.isActive('orderedList') ? "bg-accent/15 text-accent" : "text-muted-foreground hover:bg-foreground/5"
        )}
        title={t('orderedList')}
      >
        <ListOrdered size={16} />
      </button>
      
      <div className="w-px h-4 bg-border mx-0.5" />
      
      <button
        onClick={() => editor.chain().focus().toggleSubscript().run()}
        className={cn(
          "w-8 h-8 flex items-center justify-center shrink-0 rounded-sm transition-colors",
          editor.isActive('subscript') ? "bg-accent/15 text-accent" : "text-muted-foreground hover:bg-foreground/5"
        )}
        title={t('subscript')}
      >
        <SubscriptIcon size={16} />
      </button>

      <button
        onClick={() => editor.chain().focus().toggleSuperscript().run()}
        className={cn(
          "w-8 h-8 flex items-center justify-center shrink-0 rounded-sm transition-colors",
          editor.isActive('superscript') ? "bg-accent/15 text-accent" : "text-muted-foreground hover:bg-foreground/5"
        )}
        title={t('superscript')}
      >
        <SuperscriptIcon size={16} />
      </button>
      
      <div className="w-px h-4 bg-border mx-0.5" />
      
      <div className="relative">
        <button
          onClick={() => setShowTableConfig(!showTableConfig)}
          className={cn(
            "w-8 h-8 flex items-center justify-center shrink-0 rounded-sm transition-colors",
            showTableConfig ? "bg-accent/15 text-accent" : "text-muted-foreground hover:bg-foreground/5"
          )}
          title={t('insertTable')}
        >
          <TableIcon size={16} />
        </button>

        {showTableConfig && (
          <div className="absolute top-full right-0 mt-2 p-3 bg-surface border border-border rounded-sm z-50 w-48">
            <div className="space-y-3">
              <div>
                <label className="text-sm font-bold text-muted-foreground block mb-1">{t('columns')} (2-4)</label>
                <input 
                   type="range" min="2" max="4" value={tableCols} 
                  onChange={(e) => setTableCols(parseInt(e.target.value))}
                  className="w-full accent-[var(--theme-accent)]"
                />
                <div className="text-center text-xs text-foreground">{tableCols}</div>
              </div>
              <div>
                <label className="text-sm font-bold text-muted-foreground block mb-1">{t('rows')} (2-20)</label>
                <input 
                  type="range" min="2" max="20" value={tableRows} 
                  onChange={(e) => setTableRows(parseInt(e.target.value))}
                  className="w-full accent-[var(--theme-accent)]"
                />
                <div className="text-center text-xs text-foreground">{tableRows}</div>
              </div>
              <button 
                onClick={insertTable}
                className="w-full py-1.5 bg-accent hover:opacity-90 text-accent-foreground text-xs font-bold rounded-sm transition-colors flex items-center justify-center gap-1"
              >
                <Plus size={14} /> {t('insert')}
              </button>
            </div>
          </div>
        )}
      </div>

      <button
        onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}
        className="w-8 h-8 flex items-center justify-center shrink-0 rounded-sm hover:bg-foreground/5 text-muted-foreground transition-colors"
        title={t('clearFormatting')}
      >
        <X size={16} />
      </button>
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
    onUpdate: ({ editor }) => {
      onChange(editor.getHTML());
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
    },
  }, [surfaceStyle && cssText(surfaceStyle)]);

  const { t } = useLanguage();

  useEffect(() => {
    if (editor && onEditorReady) {
      onEditorReady(editor);
    }
  }, [editor, onEditorReady]);

  if (!editor) {
    return null;
  }

  return (
    <div
      className="relative border border-border rounded-sm overflow-hidden bg-surface"
      style={surfaceStyle}
    >
      {!hideToolbar && <RichTextToolbar editor={editor} />}

      <BubbleMenu editor={editor} shouldShow={({ editor }) => editor.isActive('table')}>
        <button
          onClick={() => editor.chain().focus().deleteTable().run()}
          className="bg-accent text-accent-foreground p-1.5 rounded-sm hover:opacity-90 transition-opacity"
          title={t('deleteTable')}
        >
          <Trash2 size={16} />
        </button>
      </BubbleMenu>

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
