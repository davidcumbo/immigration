import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Wallet, AlertCircle, ArrowDownLeft, ArrowUpRight, Coins, TrendingUp, ShoppingBag,
} from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { PageHeader } from '../components/ui/PageHeader';
import {
  SectionHeading, HubCard, EmptyState, MetricCard, MetricSkeletons, RowSkeletons,
  StatusBadge, HubButton,
} from '../components/hub/HubPrimitives';
import { COIN_NAME, fetchWalletOverview } from '../lib/panfiloCoins';
import { CoinAmount } from '../components/CoinAmount';

/**
 * The digital wallet, on its own page.
 *
 * It used to be a card inside the Market, beside the listings people spend it
 * on. Holding and spending are different jobs, so the balance now has a route
 * of its own and the Market links to it.
 *
 * What makes this surface safe is mostly not in this file:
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
  const { user } = useAuth();
  const navigate = useNavigate();

  const { data, isLoading, isError } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: ['wallet', 'overview', user?.id],
    queryFn: fetchWalletOverview,
    enabled: !!user?.id,
  });

  const movements = data?.movements ?? [];

  return (
    <div className="ui-page min-h-screen bg-background text-foreground overflow-x-hidden">
      <div className="max-w-5xl mx-auto px-3 sm:px-4 pb-16">
        <PageHeader
          icon={<Wallet className="text-accent shrink-0" size={28} />}
          title={t('yourDigitalWallet') || 'Carteira digital'}
          backTo="/"
          showOnMobile
          right={
            <HubButton onClick={() => navigate('/market')}>
              <ShoppingBag size={12} />
              {t('marketTitle') || 'Mercado'}
            </HubButton>
          }
        />
        <p className="text-sm font-semibold text-muted-foreground mb-6">{t('walletPageSubtitle')}</p>

        {isError ? (
          <EmptyState
            icon={<AlertCircle size={16} />}
            title={t('hubLoadError') || 'Não foi possível carregar os dados. Tente novamente.'}
          />
        ) : (
          <div className="space-y-8">
            <section>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                {isLoading ? (
                  <MetricSkeletons count={3} />
                ) : (
                  <>
                    <MetricCard
                      icon={<Coins size={14} />}
                      label={t('hubCoinBalance') || 'Saldo'}
                      value={<CoinAmount value={data?.balance} />}
                      hint={COIN_NAME}
                    />
                    <MetricCard
                      icon={<TrendingUp size={14} />}
                      label={t('coinsEarned') || 'Ganhas'}
                      value={<CoinAmount value={data?.total_earned} />}
                    />
                    <MetricCard
                      icon={<ArrowUpRight size={14} />}
                      label={t('coinsSpent') || 'Gastas'}
                      value={<CoinAmount value={data?.total_spent} />}
                    />
                  </>
                )}
              </div>
            </section>

            <section>
              <SectionHeading
                title={t('hubRecentActivity') || 'Atividade recente'}
                description={t('walletMovementsDesc') || undefined}
              />

              <HubCard>
                {isLoading ? (
                  <RowSkeletons count={5} />
                ) : movements.length === 0 ? (
                  <div className="p-3">
                    <EmptyState
                      icon={<Coins size={16} />}
                      title={t('hubNoTransactions') || 'Sem movimentos.'}
                    />
                  </div>
                ) : (
                  <ul className="divide-y divide-border">
                    {movements.map((m) => {
                      const incoming = m.direction === 'in';
                      return (
                        <li key={m.id} className="flex items-center gap-3 p-3">
                          <span
                            className="shrink-0 text-muted-foreground"
                            aria-hidden="true"
                          >
                            {incoming ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-foreground truncate">
                              {m.item_name}
                            </p>
                            <p className="text-xs font-bold text-muted-foreground truncate mt-0.5">
                              {/* The label carries the direction, so it never
                                  depends on the arrow or on colour alone. */}
                              {incoming
                                ? (t('walletSold') || 'Venda')
                                : (t('walletBought') || 'Compra')}
                              {m.counterparty ? ` · ${m.counterparty}` : ''}
                              {m.created_at ? ` · ${new Date(m.created_at).toLocaleDateString()}` : ''}
                            </p>
                          </div>
                          <span
                            className={
                              incoming
                                ? 'text-sm font-semibold text-accent shrink-0 tabular-nums'
                                : 'text-sm font-semibold text-foreground shrink-0 tabular-nums'
                            }
                          >
                            {incoming ? '+' : '−'} <CoinAmount value={m.price_paid} />
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </HubCard>
            </section>

            <p className="text-xs font-bold text-muted-foreground">
              {t('walletServerNote')
                || 'O saldo é calculado no servidor. Esta carteira é separada da receita dos seus serviços.'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export default WalletPage;
