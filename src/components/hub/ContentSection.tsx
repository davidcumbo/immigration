import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, BookOpen, Lock } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { localeTag } from '../../lib/i18n/language';
import { fillCopy } from '../../lib/bookingTime';
import { QUERY_TIMING } from '../../lib/queryPolicy';
import { fetchHubAnalytics, hubQueryKeys } from '../../lib/professionalHub';
import { DashCard, DashCluster, DashFigure, DashGrid, DashPage } from '../../dashboard/DashKit';
import '../../dashboard/hub-agenda.css';
import { HubLoadError } from './HubLoadError';

/**
 * Content.
 *
 * This is where the public page's old "Social Presence" card now lives. It does
 * not reimplement posting: composing a post or a Short still happens on the
 * person's profile — the specialist's page since 2026-10-22 — which owns those
 * editors; this section reports the numbers and hands off to its tabs.
 *
 * The Panfilos creator economy is not built. The fields it will need are named
 * here as an explicitly locked block, with no values, so the shape is agreed
 * before anything is wired and nobody reads an invented number meanwhile.
 */
export function ContentSection() {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const navigate = useNavigate();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: hubQueryKeys.analytics(user?.id ?? ''),
    queryFn: fetchHubAnalytics,
    enabled: !!user?.id,
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
  });

  const publicPage = '/profile';
  const locale = localeTag(language);
  const number = (n: number) => new Intl.NumberFormat(locale).format(Math.round(n));
  const skeleton = <div className="dash-skeleton" style={{ height: 28 }} />;
  const open = (name: string) => fillCopy(t('dashOpen'), { name });
  let order = 0;
  const next = () => order++;

  return (
    <DashPage className="hubd-agenda">
      <DashGrid>
        <DashCard
          span={12}
          index={next()}
          title={t('hubNavContent') || 'Conteúdo'}
          description={t('hubContentDesc') || 'A presença social da sua página profissional.'}
          action={(
            // Blog articles, like posts and Shorts, are composed on the surface that owns
            // them: /blog's Articles tab shows the create button to any specialist whose
            // business is approved. This is only the way in -- no editor is duplicated here,
            // and no article count is shown, because nothing measures one yet.
            <button type="button" className="dash-btn dash-btn--ink" onClick={() => navigate('/blog')}>
              <BookOpen size={14} aria-hidden="true" />
              {t('createArticle') || 'Criar Artigo'}
            </button>
          )}
        >
          {isError && <HubLoadError onRetry={() => void refetch()} />}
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
    </DashPage>
  );
}

export default ContentSection;
