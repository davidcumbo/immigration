import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, BookOpen, FileText, Video, Users, Lock } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { QUERY_TIMING } from '../../lib/queryPolicy';
import { fetchHubAnalytics, hubQueryKeys } from '../../lib/professionalHub';
import type { HubBusinessProfile } from '../../pages/ProfessionalHub';
import {
  SectionHeading, HubCard, EmptyState, MetricCard, MetricSkeletons, HubButton,
} from './HubPrimitives';

/**
 * Content.
 *
 * This is where the public page's old "Social Presence" card now lives. It does
 * not reimplement posting: composing a post or a Short still happens on the
 * public page, which owns those editors -- this section reports the numbers and
 * hands off to it.
 *
 * The Panfilos creator economy is not built. The fields it will need are named
 * here as an explicitly locked block, with no values, so the shape is agreed
 * before anything is wired and nobody reads an invented number meanwhile.
 */
export function ContentSection({ business }: { business: HubBusinessProfile }) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const navigate = useNavigate();

  const { data, isLoading, isError } = useQuery({
    queryKey: hubQueryKeys.analytics(user?.id ?? ''),
    queryFn: fetchHubAnalytics,
    enabled: !!user?.id,
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
  });

  if (isError) {
    return (
      <EmptyState
        icon={<AlertCircle size={16} />}
        title={t('hubLoadError') || 'Não foi possível carregar os dados. Tente novamente.'}
      />
    );
  }

  const publicPage = `/specialists/${business.id}`;

  return (
    <div className="space-y-8">
      <section>
        <SectionHeading
          title={t('hubNavContent') || 'Conteúdo'}
          description={t('hubContentDesc') || 'A presença social da sua página profissional.'}
        />

        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
          {isLoading ? (
            <MetricSkeletons count={3} />
          ) : (
            <>
              <MetricCard
                icon={<FileText size={14} />}
                label={t('hubContentPostsDesc') || 'Publicações'}
                value={data?.posts ?? 0}
                onClick={() => navigate(`${publicPage}?tab=posts`)}
              />
              <MetricCard
                icon={<Users size={14} />}
                label={t('hubFunnelFollowers') || 'Seguidores'}
                value={data?.followers ?? 0}
              />
              <MetricCard
                icon={<Video size={14} />}
                label={t('hubContentShortsDesc') || 'Shorts'}
                value={
                  <span className="text-sm font-semibold text-muted-foreground">
                    {t('hubOpenMyPage') || 'Abrir'}
                  </span>
                }
                onClick={() => navigate(`${publicPage}?tab=shorts`)}
              />
            </>
          )}
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <HubButton variant="primary" onClick={() => navigate(`${publicPage}?tab=posts`)}>
            <FileText size={12} />
            {t('hubContentPostsDesc') || 'Gerir publicações'}
          </HubButton>
          {/* Blog articles, like posts and Shorts, are composed on the surface that owns
              them: /blog's Articles tab shows the create button to any specialist whose
              business is approved. This is only the way in -- no editor is duplicated here,
              and no article count is shown, because nothing measures one yet. */}
          <HubButton onClick={() => navigate('/blog')}>
            <BookOpen size={12} />
            {t('createArticle') || 'Criar Artigo'}
          </HubButton>
        </div>
      </section>

      <section>
        <SectionHeading
          title={t('hubCreatorEconomy') || 'Economia de criador'}
          description={t('hubQualifiedMetrics') || 'Métricas qualificadas e recompensas'}
        />

        <HubCard className="p-3 sm:p-4">
          <div className="flex items-center gap-2 mb-3 text-muted-foreground">
            <Lock size={14} />
            <span className="text-sm font-semibold">
              {t('hubNotAvailableYet') || 'Ainda não disponível'}
            </span>
          </div>
          <p className="text-xs font-bold text-muted-foreground">
            {t('hubCreatorMetricsHint') || ''}
          </p>
        </HubCard>
      </section>
    </div>
  );
}

export default ContentSection;
