import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle, ArrowDownLeft, ArrowUpRight, Coins, ShoppingBag, TrendingUp, type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { fetchWalletOverview, type WalletMovement } from '../lib/panfiloCoins';
import { Avatar } from '../components/Avatar';
import { CoinAmount } from '../components/CoinAmount';
import { PageHeader } from '../components/ui/PageHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { UiEmptyState, UiPage, UiShell } from '../components/ui/Surface';
import '../components/ui/listRows.css';

/**
 * The digital wallet, on its own page.
 *
 * It used to be a card inside the Market, beside the listings people spend it
 * on. Holding and spending are different jobs, so the balance now has a route
 * of its own and the Market links to it.
 *
 * It is laid out like Settings: whose wallet it is, the balance in rows, then
 * the movements as rows. Nothing about that layout touches what makes the
 * surface safe, which is mostly not in this file:
 *   - the balance is whatever wallet_overview() returns, computed server-side;
 *     nothing here adds, subtracts, or reconciles a figure.
 *   - that RPC derives the holder from auth.uid(), so no wallet id is sent from
 *     the browser and there is none to tamper with.
 *   - market_wallets grants no INSERT/UPDATE/DELETE to any client role, so even
 *     a future RLS mistake does not hand over a direct balance write.
 *   - the only ways a balance moves are process_market_purchase() and, before
 *     it was revoked, the free-coin claim. Neither is reachable from here.
 *
 * The one client-side rule: read it through sensitiveQueryOptions so a balance
 * is never persisted into localStorage, where it would outlive the session on
 * a shared machine.
 */
export function WalletPage() {
  const { t } = useLanguage();
  const { user, profile } = useAuth();

  const { data, isLoading, isError, refetch } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: ['wallet', 'overview', user?.id],
    queryFn: fetchWalletOverview,
    enabled: !!user?.id,
  });

  const movements = data?.movements ?? [];

  return (
    <UiPage>
      <UiShell className="settings-shell pb-16">
        <PageHeader
          showOnMobile
          backTo="/"
          title={t('yourDigitalWallet')}
          right={(
            <Link to="/market" className="ui-control" aria-label={t('marketCentral')}>
              <ShoppingBag size={20} aria-hidden="true" />
            </Link>
          )}
        />

        {isError ? (
          <div className="ui-list-page">
            <section className="ui-card ui-card--padded flex flex-col items-start gap-3">
              <div className="flex items-center gap-3">
                <AlertCircle size={20} className="shrink-0 text-error" aria-hidden="true" />
                <p role="alert" className="text-error text-sm font-semibold">{t('hubLoadError')}</p>
              </div>
              <button type="button" className="ui-pill" onClick={() => void refetch()}>{t('retry')}</button>
            </section>
          </div>
        ) : isLoading ? (
          <WalletSkeleton />
        ) : (
          <div className="ui-list-page">
            <section className="ui-card">
              <div className="ui-list-row">
                <span className="settings-avatar"><Avatar src={profile?.avatar_url ?? ''} userId={profile?.id} className="w-full h-full" /></span>
                <span className="ui-list-main">
                  <span className="ui-list-title settings-name">{profile?.full_name || t('user')}</span>
                  <span className="ui-list-desc">{t('walletPageSubtitle')}</span>
                </span>
              </div>
            </section>

            <section>
              <h2 className="ui-list-heading">{t('hubCoinBalance')}</h2>
              <div className="ui-card">
                <WalletValueRow icon={Coins} label={t('hubCoinBalance')} value={data?.balance} />
                <WalletValueRow icon={TrendingUp} label={t('coinsEarned')} value={data?.total_earned} />
                <WalletValueRow icon={ArrowUpRight} label={t('coinsSpent')} value={data?.total_spent} />
              </div>
              <p className="ui-row-desc px-1 pt-2">{t('walletServerNote')}</p>
            </section>

            <section>
              <h2 className="ui-list-heading">{t('hubRecentActivity')}</h2>
              {movements.length === 0 ? (
                <UiEmptyState icon={<Coins size={26} />} title={t('hubNoTransactions')} />
              ) : (
                <>
                  <ul className="ui-card">
                    {movements.map((movement) => <WalletMovementRow key={movement.id} movement={movement} />)}
                  </ul>
                  <p className="ui-row-desc px-1 pt-2">{t('walletMovementsDesc')}</p>
                </>
              )}
            </section>
          </div>
        )}
      </UiShell>
    </UiPage>
  );
}

/** One figure of the balance: an icon, its name, and the amount as the row's quiet value. */
function WalletValueRow({ icon: Icon, label, value }: {
  icon: LucideIcon;
  label: string;
  value: number | undefined;
}) {
  return (
    <div className="ui-list-row">
      <Icon className="ui-list-icon" aria-hidden />
      <span className="ui-list-main ui-list-title">{label}</span>
      <span className="ui-list-value ui-list-value--quiet"><CoinAmount value={value} /></span>
    </div>
  );
}

/** One purchase or sale: the direction as an arrow and as a word, the counterparty and day, the signed amount. */
function WalletMovementRow({ movement }: { movement: WalletMovement }) {
  const { t } = useLanguage();
  const incoming = movement.direction === 'in';
  const Arrow = incoming ? ArrowDownLeft : ArrowUpRight;
  return (
    <li className="ui-list-row">
      <Arrow className="ui-list-icon" aria-hidden />
      <span className="ui-list-main">
        <span className="ui-list-title">{movement.item_name}</span>
        {/* The label carries the direction, so it never depends on the arrow or on colour alone. */}
        <span className="ui-list-desc break-words">
          {incoming ? t('walletSold') : t('walletBought')}
          {movement.counterparty ? ` · ${movement.counterparty}` : ''}
          {movement.created_at ? ` · ${new Date(movement.created_at).toLocaleDateString()}` : ''}
        </span>
      </span>
      {/* The sign stays with its amount: a narrow row may wrap the value at its spaces, never between the two. */}
      <span className={incoming ? 'ui-list-value text-accent' : 'ui-list-value'}>
        <span className="whitespace-nowrap">{incoming ? '+' : '−'} <CoinAmount value={movement.price_paid} /></span>
      </span>
    </li>
  );
}

/** The page before its balance arrives: the same cards and rows, empty. */
function WalletSkeleton() {
  return (
    <div className="ui-list-page" aria-busy="true">
      <section className="ui-card">
        <div className="ui-list-row">
          {/* A plain element, not <Skeleton>: its rounded-* class would put the platform's 14px radius over the circle. */}
          <span className="settings-avatar animate-pulse platform-skeleton bg-surface-2" aria-hidden="true" />
          <span className="ui-list-main">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-3 w-4/5" />
          </span>
        </div>
      </section>
      {[3, 5].map((rows) => (
        <section key={rows}>
          <Skeleton className="mx-1 mb-[10px] h-5 w-32" />
          <div className="ui-card">
            {Array.from({ length: rows }, (_, index) => (
              <div key={index} className="ui-list-row">
                <Skeleton className="size-6 shrink-0" />
                <Skeleton className="h-4 flex-1" />
                <Skeleton className="h-4 w-16" />
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export default WalletPage;
