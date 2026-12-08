import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Send, Image as ImageIcon, X, Video, Search, BarChart3, ChevronDown, BookOpen, Link2, Loader2, Mic } from 'lucide-react';
import { motion } from 'motion/react';
import { Session } from '@supabase/supabase-js';
import type { Editor } from '@tiptap/react';
import { Avatar } from './Avatar';
import { RichTextEditor, RichTextToolbar } from './RichTextEditor';
import { PostSlidesEditor, COVER_KEY } from './PostSlidesEditor';
import { SlideDraft, TextAlign, VerticalAlign, DEFAULT_TEXT_ALIGN, DEFAULT_VERTICAL_ALIGN, toSlidePayload, mapSlideRows, slidesToDrafts, POST_SLIDES_SELECT } from '../lib/postSlides';
import { PollComposer } from './PollComposer';
import { PollDraft, createEmptyPollDraft, isPollDraftValid, toCreatePollParams, mapPollRow, POLL_SELECT } from '../lib/pollDraft';
import { ReferencedArticle, POST_REFERENCE_SELECT, mapReferencedArticle, useArticleReferenceSearch } from '../lib/postReference';
import { CanvasPicker } from './canvas/CanvasPicker';
import { PostCoverEditor } from './PostCoverEditor';
import { useCanvasEntry } from '../hooks/useCanvasCatalog';
import { resolveCanvasUrl } from '../lib/canvas/catalog';
import { cn, extractExternalVideoUrl } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { communityGroupDisplayName } from '../lib/communityGroupLabel';
import { useToast } from '../lib/ToastContext';
import { useScrollLock } from '../lib/scrollLock';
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
import { audioPostApi } from '../lib/socialApi';
import { uploadVoiceNote } from '../lib/voiceNote';
import { useVoiceNoteRecorder } from '../hooks/useVoiceNoteRecorder';
import { VoiceNoteComposer } from './voice/VoiceNoteComposer';

interface CreatePostModalProps {
  session: Session | null;
  avatarUrl?: string | null;
  onClose: () => void;
  /** Deep-link into editing an existing post — the id comes from wherever the
   *  caller reads it (ProfilePage's `?edit=<id>` search param). The modal
   *  fetches, authorizes and pre-fills the composer itself. */
  editPostId?: string | null;
  /** Deep-link from an article's "Criar post com este artigo" button
   *  (ProfilePage's `?refArticle=<id>` search param) — pre-attaches that
   *  article as the new post's reference and opens the picker already
   *  expanded, so the attachment is visible rather than a silent side effect.
   *  Ignored while editing an existing post (editPostId takes priority). */
  initialReferencedArticleId?: string | null;
}

// The create/edit post composer. Extracted out of ProfilePage so Feed.tsx can
// open the same composer in place instead of navigating to /profile first.
export function CreatePostModal({ session, avatarUrl, onClose, editPostId, initialReferencedArticleId }: CreatePostModalProps) {
  // Portalled + scroll-locked like Modal.tsx — never an in-tree fixed layer that iOS
  // can still pan under, and never a horizontal bleed that lets the cover card slide.
  useScrollLock(true, 'CreatePostModal');
  const sessionUser = session?.user;
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const queryClient = useQueryClient();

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
  const [pollDraft, setPollDraft] = useState<PollDraft>(createEmptyPollDraft());
  const [newPostSlides, setNewPostSlides] = useState<SlideDraft[]>([]);
  const [activeSlideKey, setActiveSlideKey] = useState<string>(COVER_KEY);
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
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [allCommunityGroups, setAllCommunityGroups] = useState<any[]>([]);
  const [groupSearchQuery, setGroupSearchQuery] = useState('');
  // Collapsed by default — picking a group is optional and the list can run
  // long, so it stays out of the way until the author opens it.
  const [showGroupsPanel, setShowGroupsPanel] = useState(false);

  // Switching tabs unmounts whichever RichTextEditor was active, but the Tiptap
  // instance it handed up via onEditorReady stays in this state until something
  // overwrites it — the poll tab never calls onEditorReady at all, so without
  // this the header toolbar (bold/italic/table/...) kept showing on the Poll
  // tab, still wired to a now-destroyed editor from whichever tab came before it.
  useEffect(() => {
    setEditor(null);
  }, [postType]);

  useEffect(() => {
    const fetchGroups = async () => {
      const { data } = await supabase
        .from('community_groups')
        .select('id, name, system_key, country_code, host_country_code, category')
        .order('name');
      if (data) {
        setAllCommunityGroups(
          data.filter((group: { system_key?: string | null }) => !group.system_key),
        );
      }
    };
    fetchGroups();
  }, []);

  useEffect(() => {
    const videoUrl = extractExternalVideoUrl(newPostContent);
    if (videoUrl && postType !== 'video') {
      setPostType('video');
      setNewPostVideoUrl(videoUrl);
    }
  }, [newPostContent, postType]);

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
      setNewPostSlides(slidesToDrafts(mapSlideRows(data.slides as any)));
      setActiveSlideKey(COVER_KEY);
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
    setNewPostSlides([]);
    setActiveSlideKey(COVER_KEY);
    setPostType('image');
    setPollDraft(createEmptyPollDraft());
    setSelectedGroupIds([]);
    setGroupSearchQuery('');
    setShowGroupsPanel(false);
    setReferencedArticle(null);
    setArticleQuery('');
    setShowArticlePicker(false);
    setEditingPostId(null);
    onClose();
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
      addToast(t('errorPosting'), 'error');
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
      addToast(t('errorPosting'), 'error');
    },
  });

  const hasSlideContent = newPostSlides.length > 0 && toSlidePayload(newPostSlides).length > 0;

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
        await audioPostApi.create({ audioUrl: url, content: newPostContent.trim() || undefined });
        voice.deleteRecording();
        addToast(t('postSentForApproval') || 'Pedido enviado para aprovação da equipa.', 'success');
        resetComposer();
        queryClient.invalidateQueries({ queryKey: ['feed'] });
        queryClient.invalidateQueries({ queryKey: queryKeys.profiles.posts(sessionUser.id) });
      } catch (err: any) {
        console.error('Error submitting audio post:', err);
        const tooLarge = err?.message === 'VOICE_NOTE_TOO_LARGE';
        addToast(
          tooLarge
            ? `${t('errSendAudioPrefix')} ${t('voiceNoteTooLarge')}`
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

        if (postError) throw postError;

        if (selectedGroupIds.length > 0) {
          const groupLinks = selectedGroupIds.map(groupId => ({
            post_id: postData.id,
            group_id: groupId
          }));
          await supabase.from('post_community_groups').insert(groupLinks);
        }

        addToast(t('postSentForApproval') || 'Pedido enviado para aprovação da equipa.', 'success');
        setSelectedGroupIds([]);
        resetComposer();
        queryClient.invalidateQueries({ queryKey: ['feed'] });
        queryClient.invalidateQueries({ queryKey: queryKeys.profiles.posts(sessionUser.id) });
      } catch (err) {
        console.error('Error submitting video post:', err);
        const tagsError = contentTagsErrorFrom(err);
        if (tagsError) {
          const [key, fallback] = CONTENT_TAGS_MESSAGES[tagsError];
          addToast(t(key) || fallback, 'error');
        } else {
          addToast(t('errorPosting'), 'error');
        }
      } finally {
        videoSubmittingRef.current = false;
        setVideoSubmitting(false);
      }
    } else {
      createPostMutation.mutate({ title: newPostTitle, content: newPostContent, image: newPostImage, backgroundId: newPostBackgroundId, slides: newPostSlides });
    }
  };

  return createPortal(
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[100] flex items-stretch sm:items-center justify-center p-0 sm:p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.98, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        role="dialog"
        aria-modal="true"
        aria-label={editingPostId ? (t('editingPostBanner') || 'A editar publicação') : t('createPost')}
        // The platform's liquid card (surface.css `ui-liquid-dialog`): full height on a phone
        // with its top corners round (`--sheet`), a centred card from 640px.
        className="ui-card ui-card--flush ui-liquid-dialog ui-liquid-dialog--sheet w-full max-w-5xl flex flex-col h-full sm:h-auto sm:max-h-[94vh] overflow-hidden"
      >
        {/* Word-style composer header: identity and document state stay
            separate from the ribbon, so every tool remains easy to scan.
            pt grows by the safe-area inset on mobile only, where this modal is
            `items-stretch`/`p-0` (a true full-screen sheet, so this header sits
            flush against the screen's physical top edge/notch); `sm:` and up
            centers the dialog away from the edge, so it drops back to plain
            padding there. */}
        <div className="shrink-0 px-3 sm:px-5 pt-[calc(0.75rem+env(safe-area-inset-top))] sm:pt-4 pb-2 sm:pb-3 border-b border-border">
          <div className="flex items-center justify-between gap-3 mb-2 sm:mb-3">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full overflow-hidden border border-border bg-surface-2 shrink-0">
                <Avatar src={avatarUrl} userId={sessionUser?.id} className="w-full h-full" />
              </div>
              <div className="min-w-0">
                <h3 className="ui-section-label truncate">
                  {editingPostId ? (t('editingPostBanner') || 'A editar publicação') : t('createPost')}
                </h3>
                <p className="hidden sm:block text-xs text-muted-foreground truncate">
                  {t('postEditorHelper')}
                </p>
              </div>
            </div>
            <button
              onClick={resetComposer}
              aria-label={t('close') || 'Fechar'}
              className="ui-control ui-control--liquid"
            >
              <X size={18} />
            </button>
          </div>
          <RichTextToolbar editor={editor} />
        </div>

        <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden scrollbar-hide p-3 sm:p-5 overscroll-x-none">
            <div className="min-w-0 space-y-3 sm:space-y-4">
              {/* Photo posts get their title on the cover itself (see
                  PostCoverEditor); a video post is a link and plain fields, in
                  the order an author fills them: the video first (recognised and
                  previewed as it is pasted), then its title — required, since
                  there is no cover text to read in its place — then the
                  description, discovery tags and groups below. All of it lives in
                  the content area, not in the sticky bottom bar (which stays a
                  fixed-shape type-switcher + Post button). */}
              {postType === 'video' && (
                <div className="space-y-4">
                  <ExternalVideoLinkField
                    value={newPostVideoUrl}
                    onChange={setNewPostVideoUrl}
                    showError={videoAttempted}
                    disabled={videoSubmitting}
                    previewTitle={newPostTitle}
                    inputClassName="w-full bg-surface-2 rounded-[14px] px-3 sm:px-4 py-2.5 fs-14 text-foreground focus:border-accent outline-none transition-all placeholder:text-muted-foreground/50"
                  />
                  <VideoTitleField
                    value={newPostTitle}
                    onChange={setNewPostTitle}
                    showError={videoAttempted}
                    disabled={videoSubmitting}
                    inputClassName="w-full bg-surface-2 rounded-[14px] px-3 sm:px-4 py-2.5 fs-14 font-medium text-foreground focus:border-accent outline-none transition-all placeholder:font-normal placeholder:text-muted-foreground/50"
                  />
                </div>
              )}

              {postType === 'audio' ? (
                <div className="space-y-3">
                  <p className="ui-row-desc text-sm">
                    {t('voiceNotePostHint') || 'Grava uma nota de voz (até 2 minutos), o mesmo limite do chat do grupo.'}
                  </p>
                  <VoiceNoteComposer
                    recorder={voice}
                    isUploading={audioSubmitting}
                    onIdleMic={() => { void voice.startRecording(); }}
                    onSend={voice.audioBlob ? () => { void handleCreatePost(); } : undefined}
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
                  <textarea
                    value={newPostContent}
                    onChange={(e) => setNewPostContent(e.target.value)}
                    placeholder={t('optionalCaption') || 'Legenda opcional…'}
                    rows={3}
                    className="ui-input w-full resize-none"
                  />
                </div>
              ) : postType === 'poll' ? (
                /* A poll has no cover/slides — its own standalone sub-form,
                   deliberately not folded into PostSlidesEditor (see PollComposer). */
                <PollComposer
                  draft={pollDraft}
                  onDraftChange={setPollDraft}
                  disabled={createPollPostMutation.isPending}
                />
              ) : postType === 'video' ? (
                <div className="space-y-4">
                  <div className="ui-card ui-card--flush ui-card--padded bg-surface-2">
                    <p className="text-sm font-semibold text-muted-foreground mb-2">{t('descriptionOptional')}</p>
                    <RichTextEditor
                      content={newPostContent}
                      onChange={setNewPostContent}
                      placeholder={t('whatsOnYourMind')}
                      onEditorReady={setEditor}
                    />
                  </div>

                  <ContentTagFields
                    hashtags={videoHashtags}
                    onHashtagsChange={setVideoHashtags}
                    route={videoRoute}
                    onRouteChange={setVideoRoute}
                    showErrors={videoAttempted}
                    disabled={videoSubmitting}
                    inputClassName="w-full bg-surface-2 rounded-[14px] px-3 sm:px-4 py-2.5 fs-14 font-medium text-foreground focus:border-accent outline-none transition-all placeholder:font-normal placeholder:text-muted-foreground/50"
                  />

                  {/* Collapsed by default — this list can run to dozens of groups,
                      and picking one is optional, so it stays out of the way
                      until the author actually wants it instead of always
                      claiming a few hundred pixels of the composer. */}
                  <div className="ui-card ui-card--flush bg-surface-2">
                    <button
                      type="button"
                      onClick={() => setShowGroupsPanel((open) => !open)}
                      aria-expanded={showGroupsPanel}
                      className="w-full flex items-center justify-between gap-3 p-2.5 sm:p-4 text-left"
                    >
                      <span className="flex items-center gap-2 min-w-0 text-sm font-semibold text-muted-foreground">
                        {t('selectGroups')}
                        {selectedGroupIds.length > 0 && (
                          <span className="ui-chip ui-chip--sm ui-chip--accent shrink-0">
                            {selectedGroupIds.length}
                          </span>
                        )}
                      </span>
                      <ChevronDown
                        size={16}
                        className={cn("shrink-0 text-muted-foreground transition-transform", showGroupsPanel && "rotate-180")}
                      />
                    </button>

                    {showGroupsPanel && (
                      <div className="px-2.5 sm:px-4 pb-2.5 sm:pb-4">
                        {/* A search row inside the panel is a field box, not a second
                            card — the panel around it is already the card. */}
                        <div className="flex items-center gap-2 rounded-[14px] bg-surface px-3 py-1 mb-3 sm:mb-4">
                          <Search size={14} className="text-muted-foreground shrink-0" />
                          <input
                            type="text"
                            placeholder={t('filterGroupsPlaceholder')}
                            value={groupSearchQuery}
                            onChange={(e) => setGroupSearchQuery(e.target.value)}
                            className="w-full bg-transparent border-none text-sm text-foreground focus:outline-none"
                          />
                        </div>

                        <div className="flex flex-wrap gap-1.5 sm:gap-2 max-h-[160px] overflow-y-auto p-1 scrollbar-hide">
                          {allCommunityGroups
                            .filter(group => {
                              const searchTerms = groupSearchQuery.toLowerCase().split(' ').filter(term => term.trim() !== '');
                              if (searchTerms.length === 0) return true;
                              const title = communityGroupDisplayName(group, language, t).toLowerCase();
                              const groupName = group.name.toLowerCase();
                              return searchTerms.every(term => title.includes(term) || groupName.includes(term));
                            })
                            .map(group => {
                            const groupTitle = communityGroupDisplayName(group, language, t);
                            return (
                            <button
                              key={group.id}
                              onClick={() => {
                                if (selectedGroupIds.includes(group.id)) {
                                  setSelectedGroupIds(prev => prev.filter(id => id !== group.id));
                                } else {
                                  setSelectedGroupIds(prev => [...prev, group.id]);
                                }
                              }}
                              className={cn(
                                "px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-sm text-xs sm:text-sm font-bold transition-all border flex items-center gap-1.5 sm:gap-2",
                                selectedGroupIds.includes(group.id)
                                  ? "bg-cta text-cta-foreground border-cta"
                                  : "bg-surface text-muted-foreground border-border hover:bg-surface-2"
                              )}
                            >
                              {selectedGroupIds.includes(group.id) && <Check size={12} />}
                              {groupTitle}
                            </button>
                          );})}
                        </div>

                        <div className="mt-3 sm:mt-4 flex items-center justify-between text-xs font-bold text-muted-foreground bg-surface p-1.5 sm:p-2 rounded-sm">
                          <span>Selecionados: {selectedGroupIds.length}</span>
                          {selectedGroupIds.length > 0 && (
                            <button onClick={() => setSelectedGroupIds([])} className="hover:text-foreground transition-colors cursor-pointer">{t('clearBtn')}</button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                /* Cover + slides. The right-hand pane is the same editor as
                   before; only the slide sidebar is new. */
                <PostSlidesEditor
                  slides={newPostSlides}
                  onSlidesChange={setNewPostSlides}
                  activeKey={activeSlideKey}
                  onActiveKeyChange={setActiveSlideKey}
                  onEditorReady={setEditor}
                >
                  {/* The cover is written on directly — title and description
                      are typed over the artwork, not in fields above it. */}
                  <PostCoverEditor
                    image={newPostCanvasEntry ? resolveCanvasUrl(newPostCanvasEntry, 'preview') : newPostImage}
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
              )}

              {/* "Read more" reference to one of the author's own published articles.
                  One field on `posts`, so it's offered for every content type — not
                  folded into any single tab's content above. Collapsed by default,
                  same pattern as the video tab's group picker. The real gate is the
                  enforce_post_referenced_article trigger (only a published, non-news
                  article can be attached); this only searches among rows that already
                  passed that bar. */}
              <div className="ui-card ui-card--flush bg-surface-2">
                <button
                  type="button"
                  onClick={() => setShowArticlePicker((open) => !open)}
                  aria-expanded={showArticlePicker}
                  className="w-full flex items-center justify-between gap-3 p-2.5 sm:p-4 text-left"
                >
                  <span className="flex items-center gap-2 min-w-0 text-sm font-semibold text-muted-foreground">
                    <Link2 size={14} className="shrink-0" />
                    <span className="truncate">{t('postReferenceLabel') || 'Referenciar um artigo'}</span>
                    {referencedArticle && (
                      <span className="ui-chip ui-chip--sm ui-chip--accent shrink-0 truncate max-w-[140px]">
                        {referencedArticle.title}
                      </span>
                    )}
                  </span>
                  <ChevronDown
                    size={16}
                    className={cn("shrink-0 text-muted-foreground transition-transform", showArticlePicker && "rotate-180")}
                  />
                </button>

                {showArticlePicker && (
                  <div className="px-2.5 sm:px-4 pb-2.5 sm:pb-4">
                    {referencedArticle ? (
                      <div className="flex items-center justify-between gap-2 rounded-[14px] bg-surface px-3 py-2">
                        <span className="flex items-center gap-2 min-w-0 text-sm font-semibold text-foreground">
                          <BookOpen size={14} className="shrink-0 text-accent" />
                          <span className="truncate">{referencedArticle.title}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setReferencedArticle(null)}
                          title={t('remove') || 'Remover'}
                          aria-label={t('remove') || 'Remover'}
                          className="shrink-0 text-muted-foreground hover:text-foreground transition-colors"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2 rounded-[14px] bg-surface px-3 py-1">
                          <Search size={14} className="text-muted-foreground shrink-0" />
                          <input
                            type="text"
                            placeholder={t('searchArticlesPlaceholder') || 'Pesquisar artigo pelo título...'}
                            value={articleQuery}
                            onChange={(e) => setArticleQuery(e.target.value)}
                            className="w-full bg-transparent border-none text-sm text-foreground focus:outline-none"
                          />
                          {articleSearchLoading && (
                            <Loader2 size={14} className="animate-spin text-muted-foreground shrink-0" />
                          )}
                        </div>

                        {articleResults.length > 0 && (
                          <div className="mt-2 max-h-[160px] overflow-y-auto space-y-0.5">
                            {articleResults.map((article) => (
                              <button
                                key={article.id}
                                type="button"
                                onClick={() => { setReferencedArticle(article); setArticleQuery(''); }}
                                className="w-full flex items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-sm font-semibold text-foreground hover:bg-surface transition-colors"
                              >
                                <BookOpen size={13} className="shrink-0 text-accent" />
                                <span className="truncate">{article.title}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Sticky status bar — a fixed shape, always one row, on any screen:
                  the content-type switcher on the left, Post on the right. Every
                  contextual control (cover picker, video link, poll hint) moved
                  into its own tab's content above, where PostCoverEditor's own
                  "Escolher capa" button already lived — this bar no longer
                  duplicates it. The type switcher is icons only at every width
                  (`ui-segmented--icons` sizes each option as a 34px square; a
                  visible word overflowed it on desktop) — the names stay for
                  screen readers and in each option's title. */}
              <div className="sticky bottom-0 z-20 -mx-3 sm:-mx-5 px-3 sm:px-5 py-2 sm:py-3 border-t border-border bg-surface/95 backdrop-blur-md flex items-center justify-between gap-2">
                {/* Editing is image/slide-post only (see the video branch of
                    handleCreatePost), so switching to Video mid-edit isn't offered. */}
                {editingPostId ? (
                  <div className="px-2 sm:px-3 py-1 sm:py-1.5 rounded-sm bg-accent text-accent-foreground flex items-center gap-1.5 sm:gap-2 text-sm font-bold shrink-0">
                    <ImageIcon size={16} />
                    <span className="hidden sm:inline">{t('photo')}</span>
                  </div>
                ) : (
                  <div className="ui-segmented ui-segmented--icons shrink-0">
                    <button
                      type="button"
                      onClick={() => setPostType('image')}
                      title={t('photo')}
                      aria-pressed={postType === 'image'}
                      className="flex items-center justify-center"
                    >
                      <ImageIcon size={16} />
                      <span className="sr-only">{t('photo')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPostType('video')}
                      title={t('video')}
                      aria-pressed={postType === 'video'}
                      className="flex items-center justify-center"
                    >
                      <Video size={16} />
                      <span className="sr-only">{t('video')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPostType('poll')}
                      title={t('poll') || 'Sondagem'}
                      aria-pressed={postType === 'poll'}
                      className="flex items-center justify-center"
                    >
                      <BarChart3 size={16} />
                      <span className="sr-only">{t('poll') || 'Sondagem'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPostType('audio')}
                      title={t('catAudio') || 'Áudio'}
                      aria-pressed={postType === 'audio'}
                      className="flex items-center justify-center"
                    >
                      <Mic size={16} />
                      <span className="sr-only">{t('catAudio') || 'Áudio'}</span>
                    </button>
                  </div>
                )}

                <button
                  onClick={handleCreatePost}
                  disabled={
                    createPostMutation.isPending ||
                    createPollPostMutation.isPending ||
                    audioSubmitting ||
                    (postType === 'image' && !newPostContent.trim() && !hasSlideContent) ||
                    (postType === 'video' && (videoSubmitting || !newPostVideoUrl.trim())) ||
                    (postType === 'poll' && !isPollDraftValid(pollDraft)) ||
                    (postType === 'audio' && !voice.audioBlob)
                  }
                  className="ui-pill ui-pill--primary ui-pill--keep-label shrink-0 hover:bg-accent-hover transition-all flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98] text-sm"
                >
                  {createPostMutation.isPending || createPollPostMutation.isPending || videoSubmitting || audioSubmitting
                    ? t('posting')
                    : (editingPostId ? (t('saveChanges') || 'Guardar Alterações') : t('postNow'))}
                  <Send size={16} />
                </button>
              </div>
          </div>
        </div>
      </motion.div>

      <CanvasPicker
        open={showCoverPicker}
        value={newPostBackgroundId}
        onSelect={(id) => { setNewPostBackgroundId(id); setNewPostImage(null); }}
        onClose={() => setShowCoverPicker(false)}
        frame="post"
      />
    </div>,
    document.body,
  );
}
