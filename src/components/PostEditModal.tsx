import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Image as ImageIcon, Loader2, Send, X } from 'lucide-react';
import { motion } from 'motion/react';
import type { Editor } from '@tiptap/react';
import type { Session } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { useScrollLock } from '../lib/scrollLock';
import { FEED_QUERY_KEY } from '../lib/feedQuery';
import { queryKeys } from '../lib/queryKeys';
import {
  DEFAULT_TEXT_ALIGN,
  DEFAULT_VERTICAL_ALIGN,
  isBlankHtml,
  slidesToDrafts,
  toSlidePayload,
  type SlideDraft,
  type TextAlign,
  type VerticalAlign,
} from '../lib/postSlides';
import { supabase } from '../lib/supabase';
import type { PostProps } from './PostCard';
import { CanvasPicker } from './canvas/CanvasPicker';
import { PostCoverEditor } from './PostCoverEditor';
import { useCanvasEntry } from '../hooks/useCanvasCatalog';
import { resolveCanvasUrl } from '../lib/canvas/catalog';
import { COVER_KEY, PostSlidesEditor } from './PostSlidesEditor';
import { RichTextToolbar } from './RichTextEditor';

interface PostEditModalProps {
  post: PostProps;
  session: Session;
  onClose: () => void;
}

export function PostEditModal({ post, session, onClose }: PostEditModalProps) {
  useScrollLock(true, 'PostEditModal');
  const { t } = useLanguage();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(post.title || '');
  const [content, setContent] = useState(post.content || '');
  const [image, setImage] = useState<string | null>(post.image || null);
  const [backgroundId, setBackgroundId] = useState<string | null>(post.backgroundId || null);
  const { data: canvasEntry } = useCanvasEntry(backgroundId);
  const [textAlign, setTextAlign] = useState<TextAlign>(post.text_align || DEFAULT_TEXT_ALIGN);
  const [verticalAlign, setVerticalAlign] = useState<VerticalAlign>(post.vertical_align || DEFAULT_VERTICAL_ALIGN);
  const [slides, setSlides] = useState<SlideDraft[]>(() => slidesToDrafts(post.slides || []));
  const [activeSlideKey, setActiveSlideKey] = useState(COVER_KEY);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [showCoverPicker, setShowCoverPicker] = useState(false);
  const [saving, setSaving] = useState(false);

  const slidePayload = useMemo(() => toSlidePayload(slides), [slides]);
  const canSave = !isBlankHtml(content) || slidePayload.length > 0;

  const handleSave = async () => {
    if (!canSave || saving) return;
    if (session.user.id !== post.author.id) {
      addToast(t('notYourPost') || 'Só pode editar as suas próprias publicações.', 'error');
      onClose();
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase
        .from('posts')
        .update({
          title,
          content,
          image_url: image,
          background_id: backgroundId,
          text_align: textAlign,
          vertical_align: verticalAlign,
        })
        .eq('id', post.id)
        .eq('author_id', session.user.id);
      if (error) throw error;

      const { error: slidesError } = await supabase.rpc('save_post_slides', {
        p_post_id: post.id,
        p_slides: slidePayload,
      });
      if (slidesError) throw slidesError;

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: FEED_QUERY_KEY }),
        // No 'posts' root has ever existed as a query key — this used to
        // invalidate a key nothing had ever used, silently doing nothing.
        queryClient.invalidateQueries({ queryKey: queryKeys.profiles.posts(session.user.id) }),
      ]);
      addToast(t('postUpdated') || 'Publicação atualizada.', 'success');
      onClose();
    } catch (error) {
      console.error('Error updating post:', error);
      addToast(t('errorPosting') || 'Não foi possível atualizar a publicação.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[10000] flex items-stretch justify-center bg-black/80 backdrop-blur-sm sm:items-center sm:p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 16 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        role="dialog"
        aria-modal="true"
        aria-label={t('editingPostBanner')}
        className="ui-card ui-card--flush ui-liquid-dialog ui-liquid-dialog--sheet flex h-full w-full flex-col overflow-hidden sm:h-auto sm:max-h-[92vh] sm:max-w-3xl"
      >
        {/* pt grows by the safe-area inset on mobile only — see
            CreatePostModal.tsx's identical header for the full reasoning
            (same `items-stretch` full-screen-on-mobile pattern). */}
        <header className="shrink-0 border-b border-border px-4 pb-3 pt-[calc(1rem+env(safe-area-inset-top))] sm:px-6 sm:pt-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="ui-section-label truncate">
                {t('editingPostBanner') || 'Editar publicação'}
              </h2>
              <p className="mt-0.5 text-xs font-semibold text-muted-foreground">
                {t('editPostAction')}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              aria-label={t('close')}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground disabled:opacity-50"
            >
              <X size={20} />
            </button>
          </div>
          <RichTextToolbar editor={editor} />
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-x-none p-4 scrollbar-hide sm:p-6">
          <PostSlidesEditor
            slides={slides}
            onSlidesChange={setSlides}
            activeKey={activeSlideKey}
            onActiveKeyChange={setActiveSlideKey}
            onEditorReady={setEditor}
          >
            <PostCoverEditor
              image={canvasEntry ? resolveCanvasUrl(canvasEntry, 'preview') : image}
              title={title}
              onTitleChange={setTitle}
              content={content}
              onContentChange={setContent}
              textAlign={textAlign}
              onTextAlignChange={setTextAlign}
              verticalAlign={verticalAlign}
              onVerticalAlignChange={setVerticalAlign}
              onEditorReady={setEditor}
              onPickCover={() => setShowCoverPicker(true)}
            />
          </PostSlidesEditor>

          <footer className="mt-4 flex flex-wrap items-center gap-3 border-t border-border pt-4">
            {activeSlideKey === COVER_KEY ? (
              <button
                type="button"
                onClick={() => setShowCoverPicker(true)}
                className="ui-pill ui-pill--keep-label text-foreground transition-colors hover:bg-border"
              >
                <ImageIcon size={16} className="text-accent" />
                {t('chooseCover')}
              </button>
            ) : (
              <span className="text-xs font-bold text-muted-foreground">{t('slidesNoImagesHint')}</span>
            )}

            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="ui-pill ui-pill--keep-label ml-auto transition-colors hover:bg-border disabled:opacity-50"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving || !canSave}
              className="ui-pill ui-pill--primary ui-pill--keep-label text-cta-foreground transition-colors hover:bg-cta-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
              {saving ? t('posting') : t('saveChanges')}
            </button>
          </footer>
        </main>
      </motion.div>

      <CanvasPicker
        open={showCoverPicker}
        value={backgroundId}
        onSelect={(id) => { setBackgroundId(id); setImage(null); }}
        onClose={() => setShowCoverPicker(false)}
        frame="post"
      />
    </div>,
    document.body,
  );
}
