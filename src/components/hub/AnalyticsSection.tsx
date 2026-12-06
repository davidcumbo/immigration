import { Info } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../lib/LanguageContext';
import { DashCard, DashGrid, DashPage } from '../../dashboard/DashKit';

/**
 * Analytics deep link.
 *
 * Views / Engagement / Companions, Pending, Marcações por mês, Avaliação,
 * Marcações confirmadas and Percurso até ao cliente all live on the Creator
 * Dashboard home — this page only explains that, so nothing is drawn twice.
 */
export function AnalyticsSection() {
  const { t } = useLanguage();

  return (
    <DashPage testId="hub-analytics" className="hubd-offer-page">
      <p className="dash-subtitle">{t('hubAnalyticsDesc')}</p>
      <DashGrid>
        <DashCard span={12} index={0} title={t('hubNavAnalytics')}>
          <p className="hubd-hint" style={{ marginBottom: 12 }}>
            {t('hubAnalyticsOnHome') || 'As métricas de análise estão no painel principal.'}
          </p>
          <Link to="/dashboard" className="dash-btn dash-btn--ink">
            {t('hubNavOverview') || 'Painel'}
          </Link>
        </DashCard>
        <p className="hubd-offer-note dash-span-12">
          <Info size={13} aria-hidden="true" />
          <span>{t('hubCreatorViewsNote')}</span>
        </p>
      </DashGrid>
    </DashPage>
  );
}

export default AnalyticsSection;
