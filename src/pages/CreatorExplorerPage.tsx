import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Search, Users } from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { fetchCreatorExplorer } from '../lib/creatorExplorer';
import { formatCount } from '../lib/formatCount';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { fetchPlaybackTokens, type ShortPlaybackToken } from '../lib/shortsClient';
import { Avatar } from '../components/Avatar';
import { CreatorExplorerFeaturedCard } from '../components/CreatorExplorerFeaturedCard';
import { PageHeader } from '../components/ui/PageHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { VerifiedBadge } from '../components/VerifiedBadge';

type Scope = 'for_you' | 'all';

export function CreatorExplorerPage() {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const viewerId = user?.id ?? '';
  const [scope, setScope] = useState<Scope>('all');
  const [shortTokens, setShortTokens] = useState<Record<string, ShortPlaybackToken>>({});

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

  const shortIds = useMemo(
    () => content.filter((item) => item.kind === 'short').map((item) => item.id),
    [content],
  );

  useEffect(() => {
    let cancelled = false;
    if (shortIds.length === 0) {
      setShortTokens({});
      return;
    }
    void fetchPlaybackTokens(shortIds).then((tokens) => {
      if (!cancelled) setShortTokens(tokens);
    }).catch(() => {
      if (!cancelled) setShortTokens({});
    });
    return () => { cancelled = true; };
  }, [shortIds.join('|')]);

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
                  <Avatar
                    src={creator.avatarUrl ?? ''}
                    className="mx-auto h-24 w-24 overflow-hidden rounded-full"
                  />
                  <p className="mt-2 truncate text-sm font-bold text-accent">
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
              const href = item.kind === 'short'
                ? `/shorts/${item.id}`
                : item.kind === 'article' && item.slug
                  ? `/blog/${encodeURIComponent(item.slug)}`
                  : item.kind === 'article'
                    ? '/blog'
                    : `/post/${item.id}`;
              return (
                <li key={`${item.kind}-${item.id}`} className="w-40 shrink-0">
                  <Link
                    to={href}
                    className="relative block overflow-hidden rounded-2xl border border-border bg-surface-2"
                  >
                    <CreatorExplorerFeaturedCard
                      item={item}
                      shortToken={shortTokens[item.id]}
                      language={language}
                    />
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
