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
    <div className="flex flex-wrap items-center gap-1 p-1 bg-surface border-b border-white/10 rounded-t-lg">
      <button
        onClick={() => editor.chain().focus().toggleBold().run()}
        className={cn(
          "p-1.5 rounded transition-colors",
          editor.isActive('bold') ? "bg-blue-900 text-foreground" : "text-muted-foreground hover:bg-foreground/5"
        )}
        title={t('bold')}
      >
        <Bold size={16} />
      </button>
      <button
        onClick={() => editor.chain().focus().toggleItalic().run()}
        className={cn(
          "p-1.5 rounded transition-colors",
          editor.isActive('italic') ? "bg-blue-900 text-foreground" : "text-muted-foreground hover:bg-foreground/5"
        )}
        title={t('italic')}
      >
        <Italic size={16} />
      </button>
      
      <div className="w-px h-4 bg-white/10 mx-0.5" />
      
      <button
        onClick={() => editor.chain().focus().toggleBulletList().run()}
        className={cn(
          "p-1.5 rounded transition-colors",
          editor.isActive('bulletList') ? "bg-blue-900 text-foreground" : "text-muted-foreground hover:bg-foreground/5"
        )}
        title={t('bulletList')}
      >
        <List size={16} />
      </button>
      <button
        onClick={() => editor.chain().focus().toggleOrderedList().run()}
        className={cn(
          "p-1.5 rounded transition-colors",
          editor.isActive('orderedList') ? "bg-blue-900 text-foreground" : "text-muted-foreground hover:bg-foreground/5"
        )}
        title={t('orderedList')}
      >
        <ListOrdered size={16} />
      </button>
      
      <div className="w-px h-4 bg-white/10 mx-0.5" />
      
      <button
        onClick={() => editor.chain().focus().toggleSubscript().run()}
        className={cn(
          "p-1.5 rounded transition-colors",
          editor.isActive('subscript') ? "bg-blue-900 text-foreground" : "text-muted-foreground hover:bg-foreground/5"
        )}
        title={t('subscript')}
      >
        <SubscriptIcon size={16} />
      </button>

      <button
        onClick={() => editor.chain().focus().toggleSuperscript().run()}
        className={cn(
          "p-1.5 rounded transition-colors",
          editor.isActive('superscript') ? "bg-blue-900 text-foreground" : "text-muted-foreground hover:bg-foreground/5"
        )}
        title={t('superscript')}
      >
        <SuperscriptIcon size={16} />
      </button>
      
      <div className="w-px h-4 bg-white/10 mx-0.5" />
      
      <div className="relative">
        <button
          onClick={() => setShowTableConfig(!showTableConfig)}
          className={cn(
            "p-1.5 rounded transition-colors",
            showTableConfig ? "bg-blue-900 text-foreground" : "text-muted-foreground hover:bg-foreground/5"
          )}
          title={t('insertTable')}
        >
          <TableIcon size={16} />
        </button>

        {showTableConfig && (
          <div className="absolute top-full right-0 mt-2 p-3 bg-surface-2 border border-white/10 rounded-lg shadow-xl z-50 w-48">
            <div className="space-y-3">
              <div>
                <label className="text-[10px] font-bold text-muted-foreground block mb-1">{t('columns')} (2-4)</label>
                <input 
                   type="range" min="2" max="4" value={tableCols} 
                  onChange={(e) => setTableCols(parseInt(e.target.value))}
                  className="w-full accent-blue-600"
                />
                <div className="text-center text-xs text-foreground">{tableCols}</div>
              </div>
              <div>
                <label className="text-[10px] font-bold text-muted-foreground block mb-1">{t('rows')} (2-20)</label>
                <input 
                  type="range" min="2" max="20" value={tableRows} 
                  onChange={(e) => setTableRows(parseInt(e.target.value))}
                  className="w-full accent-blue-600"
                />
                <div className="text-center text-xs text-foreground">{tableRows}</div>
              </div>
              <button 
                onClick={insertTable}
                className="w-full py-1.5 bg-blue-600 hover:bg-blue-700 text-black text-xs font-bold rounded transition-colors flex items-center justify-center gap-1"
              >
                <Plus size={14} /> {t('insert')}
              </button>
            </div>
          </div>
        )}
      </div>

      <button
        onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}
        className="p-1.5 rounded hover:bg-foreground/5 text-muted-foreground transition-colors"
        title={t('clearFormatting')}
      >
        <X size={16} />
      </button>
    </div>
  );
}

export function RichTextEditor({ content, onChange, placeholder, onEditorReady }: RichTextEditorProps) {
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
        class: 'prose prose-sm dark:prose-invert max-w-none focus:outline-none min-h-[150px] px-4 py-3',
      },
    },
  });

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
    <div className="relative border border-white/10 rounded-lg overflow-hidden bg-[#121212]">
      <RichTextToolbar editor={editor} />
      
      <BubbleMenu editor={editor} shouldShow={({ editor }) => editor.isActive('table')}>
        <button
          onClick={() => editor.chain().focus().deleteTable().run()}
          className="bg-accent text-accent-foreground p-1.5 rounded-full shadow-lg hover:bg-red-700 transition-colors"
          title={t('deleteTable')}
        >
          <Trash2 size={16} />
        </button>
      </BubbleMenu>
      
      <EditorContent editor={editor} className="bg-[#121212] rounded-b-lg border border-white/10" />
      
      <style>{`
        .ProseMirror p.is-editor-empty:first-child::before {
          content: attr(data-placeholder);
          float: left;
          color: #666;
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
          border: 1px solid rgba(255, 255, 255, 0.4);
        }
        .ProseMirror table td,
        .ProseMirror table th {
          min-width: 1em;
          border: 1px solid rgba(255, 255, 255, 0.4);
          padding: 8px;
          vertical-align: top;
          box-sizing: border-box;
          position: relative;
        }
        .ProseMirror table th {
          font-weight: bold;
          text-align: left;
          background-color: rgba(255, 255, 255, 0.1);
        }
        .ProseMirror .selectedCell:after {
          z-index: 2;
          position: absolute;
          content: "";
          left: 0; right: 0; top: 0; bottom: 0;
          background: rgba(200, 200, 255, 0.2);
          pointer-events: none;
        }
        .ProseMirror .column-resize-handle {
          position: absolute;
          right: -2px;
          top: 0;
          bottom: -2px;
          width: 4px;
          background-color: #adf;
          pointer-events: none;
        }
      `}</style>
    </div>
  );
}
