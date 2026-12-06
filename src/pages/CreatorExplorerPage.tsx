import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Eye, Play, Search, Users } from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { fetchCreatorExplorer } from '../lib/creatorExplorer';
import { externalVideoIdOf, externalVideoStill } from '../lib/externalVideo';
import { formatCount } from '../lib/formatCount';
import { mediaSrc } from '../lib/platform';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { Avatar } from '../components/Avatar';
import { PageHeader } from '../components/ui/PageHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { VerifiedBadge } from '../components/VerifiedBadge';

type Scope = 'for_you' | 'all';

function contentThumb(imageUrl: string | null, videoUrl: string | null): string | null {
  if (imageUrl) return mediaSrc(imageUrl);
  const id = externalVideoIdOf(videoUrl);
  return id ? externalVideoStill(id, 'mq') : null;
}

export function CreatorExplorerPage() {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const viewerId = user?.id ?? '';
  const [scope, setScope] = useState<Scope>('all');

  const query = useQuery({
    queryKey: ['creator-explorer', viewerId],
    queryFn: () => fetchCreatorExplorer(viewerId),
    enabled: Boolean(viewerId),
    ...sensitiveQueryOptions(),
  });

  const creators = query.data?.creators ?? [];
  const content = query.data?.content ?? [];

  const shownCreators = useMemo(() => {
    if (scope === 'all') return creators;
    // “For you”: prefer creators the member already has a signal for (companions / bookings),
    // then fill with the rest so the rail never goes empty.
    const preferred = creators.filter((c) => c.companionCount > 0 || c.bookingCount > 0);
    const rest = creators.filter((c) => !preferred.some((p) => p.id === c.id));
    return [...preferred, ...rest];
  }, [creators, scope]);

  const loading = query.isPending;

  return (
    <div className="mx-auto min-h-screen w-full max-w-2xl bg-background px-4 pb-24 text-foreground">
      <PageHeader title={t('hubCreatorExplorer')} backTo="/dashboard?section=overview" />

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          className={`inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-sm font-semibold ${
            scope === 'for_you'
              ? 'border-border bg-surface-2 text-foreground'
              : 'border-border bg-transparent text-muted-foreground'
          }`}
          aria-pressed={scope === 'for_you'}
          onClick={() => setScope('for_you')}
        >
          {t('creatorExplorerForYou')}
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={`inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-sm font-semibold ${
            scope === 'all'
              ? 'border-border bg-surface-2 text-foreground'
              : 'border-border bg-transparent text-muted-foreground'
          }`}
          aria-pressed={scope === 'all'}
          onClick={() => setScope('all')}
        >
          {t('creatorExplorerAll')}
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
        {t('creatorExplorerIntro')}
      </p>

      <section className="mt-8" aria-labelledby="creator-explorer-top-creators">
        <h2 id="creator-explorer-top-creators" className="text-xl font-black tracking-tight">
          {t('creatorExplorerTopCreators')}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{t('creatorExplorerTopCreatorsDesc')}</p>

        {loading ? (
          <div className="mt-4 flex gap-4 overflow-hidden" aria-busy="true" aria-label={t('loading')}>
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="w-28 shrink-0 space-y-2">
                <Skeleton className="mx-auto h-24 w-24 rounded-full" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-3 w-2/3 mx-auto" />
              </div>
            ))}
          </div>
        ) : shownCreators.length === 0 ? (
          <div className="py-10 text-center text-muted-foreground" role="status">
            <Users size={32} className="mx-auto mb-3" aria-hidden="true" />
            <p>{t('creatorExplorerEmptyCreators')}</p>
          </div>
        ) : (
          <ul className="mt-4 -mx-4 flex gap-4 overflow-x-auto px-4 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {shownCreators.map((creator) => (
              <li key={creator.id} className="w-28 shrink-0 text-center">
                <Link to={`/profile/${creator.id}`} className="block">
                  <Avatar src={creator.avatarUrl ?? ''} className="mx-auto h-24 w-24" />
                  <p className="mt-2 truncate text-sm font-bold">
                    {creator.fullName}
                    {creator.isVerified && (
                      <span className="ml-1 inline-flex align-middle">
                        <VerifiedBadge size={12} />
                      </span>
                    )}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {formatCount(creator.companionCount, language)}{' '}
                    {t('hubFunnelFollowers').toLowerCase()}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {formatCount(creator.bookingCount, language)}{' '}
                    {t('hubFunnelBookings').toLowerCase()}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-10" aria-labelledby="creator-explorer-top-content">
        <h2 id="creator-explorer-top-content" className="text-xl font-black tracking-tight">
          {t('creatorExplorerTopContent')}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{t('creatorExplorerTopContentDesc')}</p>

        {loading ? (
          <div className="mt-4 flex gap-3 overflow-hidden" aria-busy="true">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-48 w-36 shrink-0 rounded-2xl" />
            ))}
          </div>
        ) : content.length === 0 ? (
          <div className="py-10 text-center text-muted-foreground" role="status">
            <Search size={32} className="mx-auto mb-3" aria-hidden="true" />
            <p>{t('creatorExplorerEmptyContent')}</p>
          </div>
        ) : (
          <ul className="mt-4 -mx-4 flex gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {content.map((item) => {
              const thumb = contentThumb(item.imageUrl, item.videoUrl);
              const href = item.kind === 'short' ? `/shorts/${item.id}` : `/post/${item.id}`;
              return (
                <li key={`${item.kind}-${item.id}`} className="w-40 shrink-0">
                  <Link
                    to={href}
                    className="relative block overflow-hidden rounded-2xl border border-border bg-surface-2"
                  >
                    <div className="relative aspect-[3/4] w-full bg-input">
                      {thumb ? (
                        <img
                          src={mediaSrc(thumb)}
                          alt=""
                          className="h-full w-full object-cover"
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center px-3 text-center text-xs text-muted-foreground">
                          {item.title}
                        </div>
                      )}
                      <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-1 p-2">
                        <span className="inline-flex max-w-[75%] items-center gap-1 rounded-full bg-black/55 px-1.5 py-0.5 text-[length:calc(10px*var(--a11y-text,1))] font-semibold !text-white">
                          <Avatar src={item.authorAvatar ?? ''} className="h-5 w-5" />
                          <span className="truncate">{item.authorName}</span>
                        </span>
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white" aria-hidden="true">
                          {item.kind === 'short' ? <Play className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </span>
                      </div>
                      <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[length:calc(10px*var(--a11y-text,1))] font-semibold !text-white">
                        <Eye className="h-3 w-3" aria-hidden="true" />
                        {formatCount(item.viewsCount, language)}
                      </span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="mt-10">
        <Link
          to="/specialists"
          className="flex items-center justify-between rounded-xl border border-border bg-surface-2 px-4 py-3 font-semibold hover:bg-surface"
        >
          <span>{t('creatorExplorerSeeDirectory')}</span>
          <Users className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
