import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams, useNavigate } from 'react-router-dom';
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

export function PostPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { session } = useAuth();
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

        {/*
          Paths enrichment, rendered BELOW the untouched PostCard: a related-video rail and
          — only at high confidence — a compact Path indicator. It is additive by
          construction. The player, the card and every existing interaction above are not
          modified, and if any of this fails, is disabled, or has nothing to say, it
          renders nothing and the page is exactly what it was before (§24, §27).
        */}
        {post.youtube_url && <PathVideoExtras postId={post.id} />}
      </div>
    </div>
  );
}
