import { Clapperboard } from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { ShortsBrowseGrid } from '../components/shorts/ShortsBrowseGrid';

/**
 * The Shorts browse grid.
 *
 * This page used to list the community's YouTube videos. The two video surfaces traded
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
    <main className="ui-page min-h-screen bg-background px-1 pb-24 pt-3 text-foreground sm:px-4 sm:pt-4 lg:px-8">
      <div className="mx-auto w-full max-w-3xl">
        <header className="mb-4 hidden items-center gap-2.5 border-b border-border pb-3 md:flex">
          <span className="flex h-9 w-9 items-center justify-center rounded-sm border border-border bg-surface-2 text-accent">
            <Clapperboard size={18} />
          </span>
          <div>
            <h1 className="text-base font-bold leading-tight">{t('shorts') || 'Shorts'}</h1>
            <p className="text-xs leading-tight text-muted-foreground">
              {t('shortsGridPageDesc') || 'Os Shorts da comunidade num só lugar'}
            </p>
          </div>
        </header>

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
