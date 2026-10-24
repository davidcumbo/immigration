import { Link } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { PageHeader } from '../components/ui/PageHeader';
import { RelocationDashboardView } from '../components/relocation/RelocationDashboardView';

/**
 * /relocation — the Intelligent Immigration Dashboard on a page of its own.
 *
 * The dashboard is RelocationDashboardView, the same view /my-journey draws as its "Relocação"
 * tab; this page only adds the header around it. Every read and write is the view's: the Worker
 * (GET /api/relocation/dashboard, POST /api/ai/tools/run), never the database directly.
 */
export function RelocationDashboardPage() {
  const { t } = useLanguage();
  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="ui-shell ui-shell--wide">
        <PageHeader
          backTo="/"
          title={t('relocTitle')}
          subtitle={t('relocSubtitle')}
          right={<Link to="/my-journey" className="reloc-btn reloc-btn--sm">{t('myJourney')}</Link>}
        />
        <RelocationDashboardView />
      </div>
    </div>
  );
}
