import React, { useEffect, useState } from 'react';
import { Check, Send, Image as ImageIcon, X, Video, Search, BarChart3, ChevronDown } from 'lucide-react';
import { motion } from 'motion/react';
import { Session } from '@supabase/supabase-js';
import type { Editor } from '@tiptap/react';
import { Avatar } from './Avatar';
import { RichTextEditor, RichTextToolbar } from './RichTextEditor';
import { PostSlidesEditor, COVER_KEY } from './PostSlidesEditor';
import { SlideDraft, TextAlign, VerticalAlign, DEFAULT_TEXT_ALIGN, DEFAULT_VERTICAL_ALIGN, toSlidePayload, mapSlideRows, slidesToDrafts, POST_SLIDES_SELECT } from '../lib/postSlides';
import { PollComposer } from './PollComposer';
import { PollDraft, createEmptyPollDraft, isPollDraftValid, toCreatePollParams, mapPollRow, POLL_SELECT } from '../lib/pollDraft';
import { CanvasPicker } from './canvas/CanvasPicker';
import { PostCoverEditor } from './PostCoverEditor';
import { useCanvasEntry } from '../hooks/useCanvasCatalog';
import { resolveCanvasUrl } from '../lib/canvas/catalog';
import { cn, extractYouTubeUrl } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';

interface CreatePostModalProps {
  session: Session | null;
  avatarUrl?: string | null;
  onClose: () => void;
  /** Deep-link into editing an existing post — the id comes from wherever the
   *  caller reads it (ProfilePage's `?edit=<id>` search param). The modal
   *  fetches, authorizes and pre-fills the composer itself. */
  editPostId?: string | null;
}

// The create/edit post composer. Extracted out of ProfilePage so Feed.tsx can
// open the same composer in place instead of navigating to /profile first.
export function CreatePostModal({ session, avatarUrl, onClose, editPostId }: CreatePostModalProps) {
  const sessionUser = session?.user;
  const { t } = useLanguage();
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
  const [postType, setPostType] = useState<'image' | 'video' | 'poll'>('image');
  const [pollDraft, setPollDraft] = useState<PollDraft>(createEmptyPollDraft());
  const [newPostSlides, setNewPostSlides] = useState<SlideDraft[]>([]);
  const [activeSlideKey, setActiveSlideKey] = useState<string>(COVER_KEY);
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

  // A video post can be tagged with the poster's own specialist page, same as
  // the original ProfilePage composer — resolved here instead of taken as a
  // prop so the modal stays self-contained for any caller.
  const { data: businessProfile } = useQuery({
    queryKey: queryKeys.profiles.businessSummary(sessionUser?.id || ''),
    queryFn: async () => {
      if (!sessionUser) return null;
      const { data, error } = await supabase
        .from('business_profiles')
        .select('id, public_id, status, owner_id')
        .eq('owner_id', sessionUser.id)
        .single();
      if (error && error.code !== 'PGRST116') throw error;
      return data;
    },
    enabled: !!sessionUser,
    staleTime: 1000 * 60 * 10,
  });

  useEffect(() => {
    const fetchGroups = async () => {
      const { data } = await supabase.from('community_groups').select('id, name').order('name');
      if (data) setAllCommunityGroups(data);
    };
    fetchGroups();
  }, []);

  useEffect(() => {
    const youtubeUrl = extractYouTubeUrl(newPostContent);
    if (youtubeUrl && postType !== 'video') {
      setPostType('video');
      setNewPostVideoUrl(youtubeUrl);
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
        .select(`id, title, content, image_url, background_id, youtube_url, author_id, text_align, vertical_align, ${POST_SLIDES_SELECT}, ${POLL_SELECT}`)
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
    })();

    return () => { cancelled = true; };
    // Only re-run when the target post itself changes, not on every session poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editPostId, sessionUser?.id]);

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
    setNewPostSlides([]);
    setActiveSlideKey(COVER_KEY);
    setPostType('image');
    setPollDraft(createEmptyPollDraft());
    setSelectedGroupIds([]);
    setGroupSearchQuery('');
    setShowGroupsPanel(false);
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
          .update({ title, content, image_url: image, background_id: backgroundId, text_align: newPostTextAlign, vertical_align: newPostVerticalAlign })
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
            vertical_align: newPostVerticalAlign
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
          business_id: businessProfile?.id || null,
          content: newPostContent.trim() || null,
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

  const handleCreatePost = async () => {
    if (!sessionUser) return;
    // A deck with slides is publishable even if the cover description is empty.
    if (postType === 'image' && !newPostContent.trim() && !hasSlideContent) return;
    if (postType === 'video' && (!newPostTitle.trim() || !newPostVideoUrl.trim())) return;
    if (postType === 'poll' && !isPollDraftValid(pollDraft)) {
      addToast(t('pollInvalid') || 'Corrija a sondagem antes de publicar.', 'error');
      return;
    }

    if (postType === 'poll') {
      createPollPostMutation.mutate();
      return;
    }

    if (postType === 'video') {
      // Video posts are create/delete only — no edit path (see the composer's
      // toggle above, which is hidden while editingPostId is set). Title is
      // required here — unlike a photo/slide post, a video post has no cover
      // text to fall back on, so an untitled one would show up in the feed
      // with nothing to read.
      if (!newPostTitle.trim()) {
        addToast(t('postTitleRequired') || 'Escreva um título para a publicação.', 'error');
        return;
      }
      if (!newPostVideoUrl.trim()) {
        addToast(t('enterVideoUrl'), 'error');
        return;
      }

      try {
        const { data: postData, error: postError } = await supabase
          .from('posts')
          .insert({
            author_id: sessionUser.id,
            business_id: businessProfile?.id || null,
            title: newPostTitle,
            content: newPostContent,
            youtube_url: newPostVideoUrl
          })
          .select()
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
        addToast(t('errorPosting'), 'error');
      }
    } else {
      createPostMutation.mutate({ title: newPostTitle, content: newPostContent, image: newPostImage, backgroundId: newPostBackgroundId, slides: newPostSlides });
    }
  };

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[100] flex items-stretch sm:items-center justify-center p-0 sm:p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.98, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="bg-surface border-0 sm:border border-border sm:rounded-md w-full max-w-5xl flex flex-col h-full sm:h-auto sm:max-h-[94vh] overflow-hidden shadow-2xl shadow-black/40"
      >
        {/* Word-style composer header: identity and document state stay
            separate from the ribbon, so every tool remains easy to scan.
            pt grows by the safe-area inset on mobile only, where this modal is
            `items-stretch`/`p-0` (a true full-screen sheet, so this header sits
            flush against the screen's physical top edge/notch); `sm:` and up
            centers the dialog away from the edge, so it drops back to plain
            padding there. */}
        <div className="shrink-0 px-3 sm:px-5 pt-[calc(0.75rem+env(safe-area-inset-top))] sm:pt-4 pb-2 sm:pb-3 border-b border-border bg-surface">
          <div className="flex items-center justify-between gap-3 mb-2 sm:mb-3">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full overflow-hidden border border-border bg-surface-2 shrink-0">
                <Avatar src={avatarUrl} className="w-full h-full" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-foreground truncate">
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
              className="w-8 h-8 sm:w-9 sm:h-9 shrink-0 flex items-center justify-center border border-transparent hover:border-border hover:bg-surface-2 rounded-sm transition-colors"
            >
              <X size={20} className="text-muted-foreground" />
            </button>
          </div>
          <RichTextToolbar editor={editor} />
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide p-3 sm:p-5">
            <div className="min-w-0 space-y-3 sm:space-y-4">
              {/* Photo posts get their title on the cover itself (see
                  PostCoverEditor); only video posts still need plain fields —
                  both the title and the link live here, in the content area,
                  not in the sticky bottom bar (which stays a fixed-shape
                  type-switcher + Post button, never a contextual input).
                  Title is required for a video post — there's no cover text to
                  fall back on the way a photo/slide post has, so an untitled
                  video post would show up in the feed with nothing to read. */}
              {postType === 'video' && (
                <div className="space-y-3">
                  <div>
                    <label className="mb-1.5 flex items-center gap-1 text-sm font-semibold text-muted-foreground">
                      {t('postTitlePlaceholder')}
                      <span className="text-danger">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder={t('postTitlePlaceholder')}
                      className="w-full bg-surface-2 border border-border rounded-sm px-3 sm:px-4 py-1.5 sm:py-2.5 text-sm sm:text-base font-bold text-foreground focus:border-accent outline-none transition-all placeholder:font-normal placeholder:text-muted-foreground/50"
                      value={newPostTitle}
                      onChange={(e) => setNewPostTitle(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 flex items-center gap-1 text-sm font-semibold text-muted-foreground">
                      {t('youtubeLinkPlaceholder')}
                      <span className="text-danger">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder={t('youtubeLinkPlaceholder')}
                      value={newPostVideoUrl}
                      onChange={(e) => setNewPostVideoUrl(e.target.value)}
                      className="w-full bg-surface-2 border border-border rounded-sm px-3 sm:px-4 py-1.5 sm:py-2.5 text-sm text-foreground focus:border-accent outline-none transition-all"
                    />
                  </div>
                </div>
              )}

              {postType === 'poll' ? (
                /* A poll has no cover/slides — its own standalone sub-form,
                   deliberately not folded into PostSlidesEditor (see PollComposer). */
                <PollComposer
                  draft={pollDraft}
                  onDraftChange={setPollDraft}
                  disabled={createPollPostMutation.isPending}
                />
              ) : postType === 'video' ? (
                <div className="space-y-4">
                  {/* Collapsed by default — this list can run to dozens of groups,
                      and picking one is optional, so it stays out of the way
                      until the author actually wants it instead of always
                      claiming a few hundred pixels of the composer. */}
                  <div className="bg-surface-2 rounded-sm border border-border overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowGroupsPanel((open) => !open)}
                      aria-expanded={showGroupsPanel}
                      className="w-full flex items-center justify-between gap-3 p-2.5 sm:p-4 text-left"
                    >
                      <span className="flex items-center gap-2 min-w-0 text-sm font-semibold text-muted-foreground">
                        {t('selectGroups')}
                        {selectedGroupIds.length > 0 && (
                          <span className="shrink-0 px-1.5 py-0.5 rounded-sm bg-accent/10 text-accent text-xs font-bold">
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
                        <div className="flex items-center gap-2 bg-surface rounded-sm px-3 py-1 border border-border mb-3 sm:mb-4">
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
                              const groupName = group.name.toLowerCase();
                              return searchTerms.every(term => groupName.includes(term));
                            })
                            .map(group => (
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
                              {group.name}
                            </button>
                          ))}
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

                  <div className="bg-surface-2 rounded-sm border border-border p-2.5 sm:p-4">
                    <p className="text-sm font-semibold text-muted-foreground mb-2">{t('descriptionOptional')}</p>
                    <RichTextEditor
                      content={newPostContent}
                      onChange={setNewPostContent}
                      placeholder={t('whatsOnYourMind')}
                      onEditorReady={setEditor}
                    />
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

              {/* Sticky status bar — a fixed shape, always one row, on any screen:
                  the content-type switcher on the left, Post on the right. Every
                  contextual control (cover picker, video link, poll hint) moved
                  into its own tab's content above, where PostCoverEditor's own
                  "Escolher capa" button already lived — this bar no longer
                  duplicates it. Labels drop to icon-only below sm so three tabs
                  plus the Post button never wrap, down to the narrowest phone. */}
              <div className="sticky bottom-0 z-20 -mx-4 sm:-mx-5 px-3 sm:px-5 py-2 sm:py-3 border-t border-border bg-surface/95 backdrop-blur-md flex items-center justify-between gap-2">
                {/* Editing is image/slide-post only (see the video branch of
                    handleCreatePost), so switching to Video mid-edit isn't offered. */}
                {editingPostId ? (
                  <div className="px-2 sm:px-3 py-1 sm:py-1.5 rounded-sm bg-accent text-accent-foreground flex items-center gap-1.5 sm:gap-2 text-sm font-bold shrink-0">
                    <ImageIcon size={16} />
                    <span className="hidden sm:inline">{t('photo')}</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-0.5 sm:gap-1 p-0.5 bg-surface-2 border border-border rounded-sm shrink-0">
                    <button
                      onClick={() => setPostType('image')}
                      title={t('photo')}
                      className={cn(
                        "px-2 sm:px-3 py-1 sm:py-1.5 rounded-sm flex items-center gap-1.5 sm:gap-2 text-sm font-semibold transition-all",
                        postType === 'image' ? "bg-cta text-cta-foreground" : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <ImageIcon size={16} />
                      <span className="hidden sm:inline">{t('photo')}</span>
                    </button>
                    <button
                      onClick={() => setPostType('video')}
                      title={t('video')}
                      className={cn(
                        "px-2 sm:px-3 py-1 sm:py-1.5 rounded-sm flex items-center gap-1.5 sm:gap-2 text-sm font-semibold transition-all",
                        postType === 'video' ? "bg-cta text-cta-foreground" : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <Video size={16} />
                      <span className="hidden sm:inline">{t('video')}</span>
                    </button>
                    <button
                      onClick={() => setPostType('poll')}
                      title={t('poll') || 'Sondagem'}
                      className={cn(
                        "px-2 sm:px-3 py-1 sm:py-1.5 rounded-sm flex items-center gap-1.5 sm:gap-2 text-sm font-semibold transition-all",
                        postType === 'poll' ? "bg-cta text-cta-foreground" : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <BarChart3 size={16} />
                      <span className="hidden sm:inline">{t('poll') || 'Sondagem'}</span>
                    </button>
                  </div>
                )}

                <button
                  onClick={handleCreatePost}
                  disabled={
                    createPostMutation.isPending ||
                    createPollPostMutation.isPending ||
                    (postType === 'image' && !newPostContent.trim() && !hasSlideContent) ||
                    (postType === 'video' && (!newPostTitle.trim() || !newPostVideoUrl.trim())) ||
                    (postType === 'poll' && !isPollDraftValid(pollDraft))
                  }
                  className="shrink-0 px-4 sm:px-6 py-1.5 sm:py-2 bg-cta text-cta-foreground border border-cta font-bold rounded-sm hover:bg-[#1a8cd8] transition-all flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98] text-sm"
                >
                  {createPostMutation.isPending || createPollPostMutation.isPending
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
    </div>
  );
}
