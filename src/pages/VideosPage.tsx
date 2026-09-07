import { useInfiniteQuery } from '@tanstack/react-query';
import { Loader2, Youtube } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Avatar } from '../components/Avatar';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { getYouTubeEmbedUrl } from '../lib/utils';
import { INFINITE_QUERY_MAX_PAGES } from '../lib/queryPolicy';

const PAGE_SIZE = 12;

type VideoPost = {
  id: string;
  title: string | null;
  youtube_url: string;
  created_at: string | null;
  author_id: string | null;
  business_id: string | null;
  author: { full_name: string | null; avatar_url: string | null } | null;
  business: { id: string; business_name: string | null; logo_url: string | null; public_id: string | null } | null;
};

export function VideosPage() {
  const { t } = useLanguage();
  const videosQuery = useInfiniteQuery({
    queryKey: ['youtube-video-posts'],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const from = pageParam * PAGE_SIZE;
      const { data, error } = await supabase
        .from('posts')
        .select('id, title, youtube_url, created_at, author_id, business_id, author:profiles(full_name, avatar_url), business:business_profiles(id, business_name, logo_url, public_id)')
        .eq('status', 'approved')
        .not('youtube_url', 'is', null)
        .order('created_at', { ascending: false })
        .range(from, from + PAGE_SIZE - 1);

      if (error) throw error;

      const videos = (data || [])
        .map((row: any) => ({ ...row, youtube_url: row.youtube_url || '' }))
        .filter((row: VideoPost) => !!getYouTubeEmbedUrl(row.youtube_url));

      return {
        videos: videos as VideoPost[],
        nextPage: data?.length === PAGE_SIZE ? pageParam + 1 : undefined,
      };
    },
    getNextPageParam: (lastPage) => lastPage.nextPage,
    maxPages: INFINITE_QUERY_MAX_PAGES.feed,
  });

  const videos = videosQuery.data?.pages.flatMap((page) => page.videos) || [];

  return (
    <main className="min-h-screen bg-background px-1 pb-24 pt-3 text-foreground sm:px-4 sm:pt-4 lg:px-8">
      <div className="mx-auto w-full max-w-7xl">
        <header className="mb-4 hidden items-center gap-2.5 border-b border-border pb-3 md:flex">
          <span className="flex h-9 w-9 items-center justify-center rounded-sm border border-border bg-surface-2 text-accent">
            <Youtube size={18} />
          </span>
          <div>
            <h1 className="text-base font-bold leading-tight">{t('videos') || 'Vídeos'}</h1>
            <p className="text-xs leading-tight text-muted-foreground">{t('youtubeVideosPageDesc') || 'Vídeos da comunidade num só lugar'}</p>
          </div>
        </header>

        {videosQuery.isLoading ? (
          <div className="flex min-h-64 items-center justify-center">
            <Loader2 className="animate-spin text-accent" size={28} />
          </div>
        ) : videosQuery.isError ? (
          <div className="rounded-sm border border-border bg-surface p-8 text-center text-sm text-muted-foreground">
            {t('errorLoadingVideos') || 'Não foi possível carregar os vídeos.'}
          </div>
        ) : videos.length === 0 ? (
          <div className="rounded-sm border border-border bg-surface p-10 text-center">
            <Youtube className="mx-auto mb-3 text-muted-foreground" size={34} />
            <p className="text-sm font-semibold text-foreground">{t('noVideoPosts') || 'Ainda não há vídeos publicados.'}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3">
            {videos.map((video) => {
              const embedUrl = getYouTubeEmbedUrl(video.youtube_url);
              if (!embedUrl) return null;
              const business = video.business;
              const authorName = business?.business_name || video.author?.full_name || t('anonymous');
              const avatar = business?.logo_url || video.author?.avatar_url || '';
              const authorPath = business
                ? '/specialists/' + (business.public_id || business.id)
                : '/profile/' + video.author_id;

              return (
                <article
                  key={video.id}
                  className="flex min-w-0 flex-col overflow-hidden rounded-sm border border-border bg-surface"
                >
                  <div className="relative aspect-video w-full bg-black">
                    <iframe
                      src={embedUrl + '?rel=0'}
                      title={video.title || authorName}
                      className="absolute inset-0 h-full w-full border-0"
                      loading="lazy"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                      referrerPolicy="strict-origin-when-cross-origin"
                      allowFullScreen
                    />
                  </div>
                  <div className="min-h-[68px] border-t border-border p-3">
                    <Link
                      to={'/post/' + video.id}
                      className="line-clamp-2 text-[13px] font-bold leading-[1.2] text-foreground hover:text-accent sm:text-sm"
                    >
                      {video.title || t('video') || 'Vídeo'}
                    </Link>
                    <div className="mt-2 flex min-w-0 items-center gap-2">
                      <Link to={authorPath} className="h-6 w-6 shrink-0 overflow-hidden rounded-full border border-border">
                        <Avatar src={avatar} className="h-full w-full object-cover" />
                      </Link>
                      <Link to={authorPath} className="min-w-0 truncate text-[11px] leading-none text-muted-foreground hover:text-accent">
                        {authorName}
                      </Link>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {videosQuery.hasNextPage && (
          <div className="mt-5 flex justify-center">
            <button
              type="button"
              onClick={() => videosQuery.fetchNextPage()}
              disabled={videosQuery.isFetchingNextPage}
              className="min-w-40 rounded-sm bg-cta px-5 py-2.5 text-sm font-black text-cta-foreground transition-colors hover:bg-cta-hover disabled:opacity-60"
            >
              {videosQuery.isFetchingNextPage ? <Loader2 className="mx-auto animate-spin" size={18} /> : (t('loadMoreVideos') || 'Carregar mais')}
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
