import { Suspense, lazy, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpRight, BookOpen, Clapperboard, FileText, Image as ImageIcon, Lock, Package,
} from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { localeTag } from '../../lib/i18n/language';
import { fillCopy } from '../../lib/bookingTime';
import { QUERY_TIMING } from '../../lib/queryPolicy';
import { fetchHubAnalytics, hubQueryKeys } from '../../lib/professionalHub';
import { DEFAULT_SHORTS_CONFIG } from '../../lib/shortsConfig';
import { fetchShortsConfig } from '../../lib/shortsClient';
import { CreatePostModal } from '../CreatePostModal';
import { StoryComposer } from '../StoryComposer';
import { DashCard, DashCluster, DashFigure, DashGrid, DashPage } from '../../dashboard/DashKit';
import '../../dashboard/hub-agenda.css';
import { HubLoadError } from './HubLoadError';

const ShortComposer = lazy(() => import('../shorts/ShortComposer'));

type CreateKind = 'post' | 'story' | 'short';

/**
 * Content.
 *
 * Reports the public page's social numbers and offers every create action the
 * specialist needs from one organised strip — article, Short, post, story and
 * service — without duplicating editors: posts/stories/Shorts open their own
 * composers here; articles and services hand off to the surfaces that own them.
 *
 * The Panfilos creator economy is not built. The fields it will need are named
 * here as an explicitly locked block, with no values, so the shape is agreed
 * before anything is wired and nobody reads an invented number meanwhile.
 */
export function ContentSection() {
  const { t, language } = useLanguage();
  const { user, session } = useAuth();
  const navigate = useNavigate();
  const [composer, setComposer] = useState<CreateKind | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: hubQueryKeys.analytics(user?.id ?? ''),
    queryFn: fetchHubAnalytics,
    enabled: !!user?.id,
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
  });

  const shortsConfigQuery = useQuery({
    queryKey: ['shorts-config', user?.id ?? 'anon'],
    queryFn: fetchShortsConfig,
    enabled: composer === 'short',
    staleTime: QUERY_TIMING.standardStaleTime,
  });
  const shortsConfig = shortsConfigQuery.data ?? DEFAULT_SHORTS_CONFIG;

  // Close a Short composer that never becomes publishable for this account.
  useEffect(() => {
    if (composer !== 'short' || shortsConfigQuery.isPending) return;
    if (!shortsConfig.publishing_enabled) setComposer(null);
  }, [composer, shortsConfig.publishing_enabled, shortsConfigQuery.isPending]);

  const publicPage = '/profile';
  const locale = localeTag(language);
  const number = (n: number) => new Intl.NumberFormat(locale).format(Math.round(n));
  const skeleton = <div className="dash-skeleton" style={{ height: 28 }} />;
  const open = (name: string) => fillCopy(t('dashOpen'), { name });
  let order = 0;
  const next = () => order++;

  const createActions: Array<{
    id: string;
    label: string;
    icon: typeof BookOpen;
    onClick: () => void;
  }> = [
    {
      id: 'article',
      label: t('createArticle') || 'Criar Artigo',
      icon: BookOpen,
      onClick: () => navigate('/blog'),
    },
    {
      id: 'short',
      label: t('hubCreateShort') || 'Criar Short',
      icon: Clapperboard,
      onClick: () => setComposer('short'),
    },
    {
      id: 'post',
      label: t('createPost') || 'Criar Publicação',
      icon: FileText,
      onClick: () => setComposer('post'),
    },
    {
      id: 'story',
      label: t('postStoryBtn') || 'Postar Story',
      icon: ImageIcon,
      onClick: () => setComposer('story'),
    },
    {
      id: 'service',
      label: t('serviceCreate') || 'Criar serviço',
      icon: Package,
      onClick: () => navigate('/dashboard?section=services&create=1'),
    },
  ];

  return (
    <DashPage className="hubd-agenda">
      <DashGrid>
        <DashCard
          span={12}
          index={next()}
          title={t('hubNavContent') || 'Conteúdo'}
          description={t('hubContentDesc') || 'A presença social da sua página profissional.'}
        >
          {isError && <HubLoadError onRetry={() => void refetch()} />}
          <div
            className="hubd-content-create"
            role="group"
            aria-label={t('hubContentCreate') || 'Criar conteúdo'}
          >
            {createActions.map((action) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.id}
                  type="button"
                  className="dash-btn hubd-content-create-btn"
                  data-create={action.id}
                  onClick={action.onClick}
                >
                  <Icon size={14} aria-hidden="true" />
                  {action.label}
                </button>
              );
            })}
          </div>
        </DashCard>

        {!isError && (
          <DashCluster span={12}>
            <DashCard
              index={next()}
              lift
              title={t('posts')}
              action={(
                <button type="button" className="dash-icon-btn" aria-label={open(t('posts'))} onClick={() => navigate(`${publicPage}?tab=posts`)}>
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            >
              {isLoading ? skeleton : <DashFigure value={data?.posts ?? 0} format={number} small />}
            </DashCard>

            <DashCard index={next()} lift title={t('hubFunnelFollowers') || t('companions')}>
              {isLoading ? skeleton : <DashFigure value={data?.followers ?? 0} format={number} small />}
            </DashCard>

            <DashCard
              index={next()}
              lift
              title={t('shorts')}
              description={t('hubContentShortsDesc')}
              action={(
                <button type="button" className="dash-icon-btn" aria-label={open(t('shorts'))} onClick={() => navigate(`${publicPage}?tab=shorts`)}>
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            >
              {isLoading ? skeleton : <DashFigure value={data?.shorts ?? 0} format={number} small />}
            </DashCard>
          </DashCluster>
        )}

        {!isError && (
          <DashCard
            span={12}
            index={next()}
            title={t('hubCreatorEconomy') || 'Economia de criador'}
            description={t('hubQualifiedMetrics') || 'Métricas qualificadas e recompensas'}
          >
            <div className="hubd-locked">
              <span className="dash-chip">
                <Lock size={12} aria-hidden="true" />
                {t('hubNotAvailableYet') || 'Ainda não disponível'}
              </span>
              <p className="hubd-hint">{t('hubCreatorMetricsHint')}</p>
            </div>
          </DashCard>
        )}
      </DashGrid>

      {composer === 'post' && (
        <CreatePostModal
          session={session}
          onClose={() => setComposer(null)}
        />
      )}
      {composer === 'story' && (
        <StoryComposer open onClose={() => setComposer(null)} />
      )}
      {composer === 'short' && shortsConfig.publishing_enabled && (
        <Suspense fallback={null}>
          <ShortComposer
            config={shortsConfig}
            onClose={() => setComposer(null)}
          />
        </Suspense>
      )}
    </DashPage>
  );
}

export default ContentSection;
