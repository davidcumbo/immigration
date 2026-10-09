import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useParams, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { PostCard } from '../components/PostCard';
import { PollDetailView } from '../components/PollDetailView';
import { mapSlideRows, POST_SLIDES_SELECT } from '../lib/postSlides';
import { mapPollRow, POLL_SELECT } from '../lib/pollDraft';
import { mapReferencedArticle, POST_REFERENCE_SELECT } from '../lib/postReference';
import { Loader2 } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { PostSkeleton } from '../components/ui/Skeleton';
import { useAuth } from '../lib/AuthContext';
import { queryKeys } from '../lib/queryKeys';
import { socialQueryOptions } from '../lib/queryOptions';
import { shouldShowInitialSkeleton } from '../lib/initialLoading';
import { PathVideoExtras } from '../components/paths/PathVideoExtras';
import { PageHeader } from '../components/ui/PageHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { YouTubePlayer } from '../components/video/YouTubePlayer';
import { extractYouTubeUrl } from '../lib/utils';
import { youtubeIdOf, type VideoWatchState } from '../lib/youtube';

/** The author line, the actions and the description, while they load under a playing video. */
function WatchDetailsSkeleton() {
  return (
    <div className="space-y-3" aria-hidden="true">
      <div className="flex items-center gap-2">
        <Skeleton className="h-6 w-6 rounded-full" />
        <Skeleton className="h-4 w-40" />
      </div>
      <div className="flex gap-3">
        <Skeleton className="h-6 w-12" />
        <Skeleton className="h-6 w-12" />
        <Skeleton className="h-6 w-12" />
      </div>
      <Skeleton className="h-20 w-full rounded-2xl" />
    </div>
  );
}

export function PostPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useLanguage();
  const { session } = useAuth();
  const opened = (location.state as VideoWatchState | null)?.video;
  const { data: post, isLoading: loading } = useQuery({
    ...socialQueryOptions(),
    queryKey: queryKeys.catalog.post(id || '', session?.user.id),
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('posts')
        .select(`
          *,
          author:profiles(name:full_name, avatar:avatar_url, role, username),
          business:business_profiles(id, name:business_name, avatar:logo_url, is_verified),
          stamps:stamps(author_id),
          comments:comments(id),
          reposts:reposts(author_id),
          ${POST_SLIDES_SELECT}, ${POLL_SELECT}, ${POST_REFERENCE_SELECT}
        `)
        .eq('id', id)
        .single();

      if (error) throw error;

      if (data) {
        const isBusinessPost = !!data.business_id && !!data.business;
        const authorName = isBusinessPost ? data.business.name : (data.author?.name || 'Anonymous');
        const handle = isBusinessPost ? `@${data.business.name.toLowerCase().replace(/\s+/g, '')}` : `@${data.author?.username || 'user'}`;
        const isStamped = session ? data.stamps?.some((s: any) => s.author_id === session.user.id) : false;
        const isReposted = session ? data.reposts?.some((r: any) => r.author_id === session.user.id) : false;

        return {
          id: data.id,
          author: {
            id: isBusinessPost ? data.business.id : data.author_id,
            name: authorName,
            handle: handle,
            avatar: isBusinessPost ? data.business.avatar : data.author?.avatar,
            isVerified: isBusinessPost ? data.business.is_verified : data.author?.role === 'admin',
            isBusiness: isBusinessPost
          },
          content: data.content,
          title: data.title,
          image: data.image_url,
          backgroundId: data.background_id,
          youtube_url: data.youtube_url,
          // PostCard opens on the slide this reader last saw in the feed —
          // the position is remembered per post for the life of the tab.
          slides: mapSlideRows(data.slides),
          poll: mapPollRow(data.poll),
          referencedArticle: mapReferencedArticle(data.referenced_article),
          likes: data.stamps?.length || 0,
          comments: data.comments?.length || 0,
          reposts: data.reposts?.length || 0,
          timestamp: data.created_at,
          isTurismo: data.is_turismo,
          isStamped,
          isReposted
        };
      }
      return null;
    },
  });

  // A video's page, from the moment there is a video to show: the player and the title
  // first (from the list that opened it, when one did), the rest of the post as it lands.
  const videoId = youtubeIdOf(post ? (post.youtube_url || extractYouTubeUrl(post.content)) : opened?.youtubeUrl);
  const showWatch = Boolean(videoId) && !post?.poll && (Boolean(post) || (Boolean(opened) && loading));
  if (showWatch && videoId) {
    const videoTitle = (post ? post.title : opened?.title)?.trim() || t('video') || 'Vídeo';
    return (
      <div className="ui-page min-h-screen bg-background pb-24 text-foreground">
        <div className="mx-auto max-w-3xl px-3 sm:px-4">
          <PageHeader onBack={() => navigate(-1)} title={t('video') || 'Vídeo'} />
          <YouTubePlayer key={videoId} videoId={videoId} title={videoTitle} autoplay={Boolean(opened?.autoplay)} />
          <h1 className="mt-4 px-0.5 text-[19px] font-black leading-snug text-foreground sm:text-[22px]">{videoTitle}</h1>
          <div className="mt-3">
            {post
              ? <PostCard post={post} session={session} variant="watch" className="lg:mx-0 lg:max-w-none" />
              : <WatchDetailsSkeleton />}
          </div>
          {/*
            Paths enrichment, under the post: a related-video rail and — only at high
            confidence — a compact Path indicator. Additive by construction: if any of it fails,
            is disabled, or has nothing to say, it renders nothing (§24, §27).
          */}
          {post && <PathVideoExtras postId={post.id} />}
        </div>
      </div>
    );
  }

  if (shouldShowInitialSkeleton(post, loading)) {
    return (
      <div className="ui-page min-h-screen bg-background pb-32">
        <div className="max-w-2xl mx-auto px-4">
          <PageHeader onBack={() => navigate(-1)} title="Publicação" />
          <PostSkeleton />
        </div>
      </div>
    );
  }

  if (!post) {
    return (
      <div className="ui-page min-h-screen bg-background text-foreground flex flex-col">
        <div className="max-w-2xl mx-auto w-full px-4">
          <PageHeader onBack={() => navigate(-1)} title="Publicação" />
        </div>
        <div className="flex flex-1 flex-col items-center justify-center p-4">
          <h2 className="text-2xl font-bold">{t('postNotFound') || 'Post não encontrado'}</h2>
        </div>
      </div>
    );
  }

  // A poll's permalink is styled like an event's own detail page — question,
  // voting UI and a stats/actions sidebar — rather than PostCard's photo/
  // slide/video media card, which a poll was never designed to sit inside.
  if (post.poll) {
    return <PollDetailView post={post} session={session} />;
  }

  return (
    <div className="ui-page min-h-screen bg-background pb-20">
      <div className="max-w-2xl mx-auto px-4">
        <PageHeader onBack={() => navigate(-1)} title="Publicação" />

        <PostCard post={post} session={session} />
      </div>
    </div>
  );
}
