import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { ShortsBrowseGrid } from '../components/shorts/ShortsBrowseGrid';
import { PageHeader } from '../components/ui/PageHeader';

/**
 * The Shorts browse grid.
 *
 * This page used to list the community's external videos. The two video surfaces traded
 * places: those videos are now the Home feed's second tab, and the Shorts discovery grid
 * that lived there is here, unchanged — same query, same tokenized posters, same
 * full-screen player on tap (ShortsBrowseGrid owns all of it).
 *
 * `/videos` is NOT on the public-route allowlist, so a visitor without a session is
 * redirected to /auth before this renders; the `enabled` gate below is belt-and-braces for
 * the one frame where the session is still resolving, since every Shorts RPC is
 * authenticated-only.
 *
 * Narrower than the wide catalogue pages on purpose: the grid is three 3:4 posters per
 * row, which at a full-width container would blow each tile up to ~420px. This keeps the
 * same tile density the grid had inside the feed's centre column.
 */
export function VideosPage() {
  const { t } = useLanguage();
  const { session } = useAuth();

  return (
    <main className="ui-page min-h-screen bg-background px-1 pb-24 text-foreground sm:px-4 lg:px-8">
      <div className="mx-auto w-full max-w-3xl">
        <PageHeader
          backTo="/"
          title={t('shorts') || 'Shorts'}
        />
        <p className="ui-page-lead mb-2 text-sm font-semibold text-muted-foreground">{t('shortsGridPageDesc') || 'Os Shorts da comunidade num só lugar'}</p>

        <ShortsBrowseGrid
          enabled={Boolean(session)}
          emptyMessage={t('noShortsYet') || 'Ainda não há Shorts para mostrar.'}
          endMessage={t('noMoreShorts') || 'Viste todos os Shorts por agora.'}
        />
      </div>
    </main>
  );
}

export default VideosPage;
