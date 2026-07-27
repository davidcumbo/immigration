import React, { useState, useEffect, useCallback } from 'react';
import { Loader2, Check, AlertTriangle, ShoppingCart, Clock, Zap } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import { Skeleton } from '../components/ui/Skeleton';
import {
  getWallet,
  getTransactions,
  getPurchases,
  getPackages,
  getCosts,
  startCheckout,
  formatPrice,
  describeTransaction,
  type CreditWallet,
  type CreditTransaction,
  type CreditPurchase,
  type CreditPackage,
  type CreditCost,
} from '../lib/creditsClient';

const LOW_BALANCE_THRESHOLD = 10;

const FEATURE_LABEL_KEYS: Record<string, string> = {
  glm_chat: 'featureGlmChat',
  gemini_generate: 'featureGeminiGenerate',
  gemini_vision: 'featureGeminiVision',
};

const STATUS_LABEL_KEYS: Record<string, string> = {
  completed: 'statusCompleted',
  pending: 'statusPending',
  expired: 'statusExpired',
  failed: 'statusFailed',
  refunded: 'statusRefunded',
};

export function CreditsPage() {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [wallet, setWallet] = useState<CreditWallet | null>(null);
  const [transactions, setTransactions] = useState<CreditTransaction[]>([]);
  const [purchases, setPurchases] = useState<CreditPurchase[]>([]);
  const [packages, setPackages] = useState<CreditPackage[]>([]);
  const [costs, setCosts] = useState<CreditCost[]>([]);
  const [loading, setLoading] = useState(true);
  const [buyingId, setBuyingId] = useState<string | null>(null);
  // Set while we poll for the webhook to land after returning from Stripe.
  const [confirmingPayment, setConfirmingPayment] = useState(false);

  const loadAll = useCallback(async () => {
    const [w, tx, p, pkgs, c] = await Promise.all([
      getWallet(),
      getTransactions(),
      getPurchases(),
      getPackages(),
      getCosts(),
    ]);
    setWallet(w);
    setTransactions(tx);
    setPurchases(p);
    setPackages(pkgs);
    setCosts(c);
    return w;
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await loadAll();
      } catch (err: any) {
        if (!cancelled) addToast(err.message || 'Erro ao carregar créditos.', 'error');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadAll, addToast]);

  // Returning from Stripe: the browser redirect can beat the webhook, so poll the balance a
  // few times before deciding whether to show "confirmed" or "will appear shortly".
  useEffect(() => {
    const checkout = searchParams.get('checkout');
    if (!checkout) return;

    // Consume the query params so a refresh doesn't re-trigger this.
    setSearchParams({}, { replace: true });

    if (checkout === 'cancelled') {
      addToast(t('checkoutCancelled'), 'info');
      return;
    }
    if (checkout !== 'success') return;

    let cancelled = false;
    (async () => {
      setConfirmingPayment(true);
      const before = wallet?.balance ?? null;
      for (let attempt = 0; attempt < 5 && !cancelled; attempt++) {
        await new Promise((r) => setTimeout(r, 2000));
        try {
          const fresh = await loadAll();
          if (cancelled) return;
          if (fresh && (before === null || fresh.balance > before)) {
            setConfirmingPayment(false);
            addToast(t('checkoutSuccess'), 'success');
            return;
          }
        } catch {
          // Keep polling — a transient read failure shouldn't end the wait.
        }
      }
      if (!cancelled) {
        setConfirmingPayment(false);
        addToast(t('checkoutStillProcessing'), 'info');
      }
    })();

    return () => {
      cancelled = true;
    };
    // Intentionally runs only on the checkout query param changing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const handleBuy = async (packageId: string) => {
    try {
      setBuyingId(packageId);
      await startCheckout(packageId); // redirects the browser to Stripe on success
    } catch (err: any) {
      addToast(err.message || 'Não foi possível iniciar o pagamento.', 'error');
      setBuyingId(null);
    }
  };

  const balance = wallet?.balance ?? 0;
  const isLow = !loading && balance < LOW_BALANCE_THRESHOLD;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-7xl mx-auto px-4 relative z-10">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12 py-8 border-b border-border">
          <div className="flex items-center gap-6">
            <div className="w-16 h-16 bg-accent/10 rounded-sm flex items-center justify-center border border-accent/20">
              <Zap size={32} className="text-accent" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-foreground mb-2">
                {t('aiCredits')}
              </h1>
              <p className="text-muted-foreground text-sm font-semibold leading-relaxed">
                {t('creditsPageSubtitle')}
              </p>
            </div>
          </div>
        </div>

        {confirmingPayment && (
          <div className="flex items-center gap-3 p-4 bg-accent/10 border border-accent/20 rounded-sm mb-8">
            <Loader2 className="animate-spin text-accent shrink-0" size={18} />
            <p className="text-sm font-semibold text-foreground">{t('checkoutProcessing')}</p>
          </div>
        )}

        {isLow && (
          <div className="flex items-center gap-3 p-4 bg-surface-2 border border-border rounded-sm mb-8">
            <AlertTriangle className="text-accent shrink-0" size={18} />
            <p className="text-sm font-semibold text-foreground">{t('lowBalanceWarning')}</p>
          </div>
        )}

        {/* Balance Stats Grid */}
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mb-20">
          {loading ? (
            <>
              {[1, 2, 3].map((i) => (
                <div key={i} className="bg-surface border border-border rounded-sm p-8">
                  <Skeleton className="h-9 w-16 mb-1" />
                  <Skeleton className="h-4 w-24" />
                </div>
              ))}
            </>
          ) : (
            <>
              <div className="bg-surface border border-border rounded-sm p-8 hover:border-accent/30 transition-all group shadow-sm">
                <div className="text-3xl font-semibold mb-1 text-accent group-hover:scale-105 transition-transform">{balance}</div>
                <div className="text-muted-foreground text-sm font-semibold">{t('currentBalanceLabel')}</div>
              </div>
              <div className="bg-surface border border-border rounded-sm p-8 hover:border-accent/30 transition-all group shadow-sm">
                <div className="text-3xl font-semibold mb-1 group-hover:scale-105 transition-transform">{wallet?.lifetime_purchased ?? 0}</div>
                <div className="text-muted-foreground text-sm font-semibold">{t('totalPurchased')}</div>
              </div>
              <div className="bg-surface border border-border rounded-sm p-8 hover:border-accent/30 transition-all group shadow-sm">
                <div className="text-3xl font-semibold mb-1 group-hover:scale-105 transition-transform">{wallet?.lifetime_used ?? 0}</div>
                <div className="text-muted-foreground text-sm font-semibold">{t('totalUsed')}</div>
              </div>
            </>
          )}
        </div>

        {/* Buy Credits */}
        <div className="mb-20">
          <div className="flex items-center justify-between mb-6 px-1">
            <h2 className="text-sm font-semibold text-foreground">{t('buyCredits')}</h2>
            <span className="text-muted-foreground text-sm font-semibold opacity-90">{t('buyCreditsDesc')}</span>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((i) => (
                <div key={i} className="bg-surface border border-border rounded-sm p-8 space-y-4">
                  <Skeleton className="h-5 w-24" />
                  <Skeleton className="h-8 w-20" />
                  <Skeleton className="h-10 w-full rounded-sm" />
                </div>
              ))}
            </div>
          ) : packages.length === 0 ? (
            <div className="text-center p-12 bg-surface border border-border rounded-sm">
              <p className="text-muted-foreground text-sm font-semibold">{t('noPackagesAvailable')}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {packages.map((pkg) => (
                <div
                  key={pkg.id}
                  className="group bg-surface border border-border rounded-sm overflow-hidden hover:border-accent/30 transition-all shadow-sm p-8 flex flex-col"
                >
                  <div className="flex items-center gap-1.5 px-2 py-0.5 bg-accent/10 border border-accent/20 rounded-sm w-fit mb-4">
                    <Zap size={10} className="fill-accent text-accent" />
                    <span className="text-sm font-semibold text-foreground">{pkg.credits_amount}</span>
                    <span className="text-xs font-bold text-muted-foreground ml-1">{t('creditsUnit')}</span>
                  </div>

                  <h3 className="text-base font-semibold text-foreground mb-1">{pkg.name}</h3>
                  <p className="text-muted-foreground text-sm font-semibold mb-8">{formatPrice(pkg.price_cents, pkg.currency)}</p>

                  <button
                    onClick={() => handleBuy(pkg.id)}
                    disabled={buyingId !== null}
                    className="mt-auto w-full flex items-center justify-center gap-2 px-4 py-3 bg-accent text-accent-foreground border border-accent font-semibold text-xs rounded-sm transition-all active:scale-95 shadow-sm hover:opacity-90 disabled:opacity-50"
                  >
                    {buyingId === pkg.id ? (
                      <Loader2 className="animate-spin" size={14} />
                    ) : (
                      <ShoppingCart size={14} />
                    )}
                    {t('buyNow')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Cost per action */}
        {(loading || costs.length > 0) && (
          <div className="mb-20">
            <div className="flex items-center gap-2 mb-6 px-1">
              <h2 className="text-sm font-semibold text-foreground">{t('creditsCosts')}</h2>
            </div>
            {loading ? (
              <div className="bg-surface border border-border rounded-sm divide-y divide-border">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="flex items-center justify-between p-4">
                    <Skeleton className="h-4 w-40" />
                    <Skeleton className="h-4 w-16" />
                  </div>
                ))}
              </div>
            ) : (
              <div className="bg-surface border border-border rounded-sm divide-y divide-border">
                {costs.map((c) => (
                  <div key={c.feature_key} className="flex items-center justify-between p-4">
                    <span className="text-sm font-semibold text-foreground">
                      {FEATURE_LABEL_KEYS[c.feature_key] ? t(FEATURE_LABEL_KEYS[c.feature_key]) : c.feature_key}
                    </span>
                    <span className="flex items-center gap-1.5 px-2 py-0.5 bg-accent/10 border border-accent/20 rounded-sm">
                      <span className="text-sm font-semibold text-foreground">{c.credit_cost}</span>
                      <span className="text-xs font-bold text-muted-foreground">{t('creditsUnit')}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Usage history */}
        <div className="mb-20">
          <div className="flex items-center gap-2 mb-6 px-1">
            <h2 className="text-sm font-semibold text-foreground">{t('usageHistory')}</h2>
          </div>
          {loading ? (
            <div className="bg-surface border border-border rounded-sm divide-y divide-border">
              {[1, 2, 3].map((i) => (
                <div key={i} className="flex items-center justify-between p-4">
                  <div className="space-y-2">
                    <Skeleton className="h-4 w-48" />
                    <Skeleton className="h-3 w-32" />
                  </div>
                  <Skeleton className="h-4 w-10" />
                </div>
              ))}
            </div>
          ) : transactions.length === 0 ? (
            <div className="text-center p-12 bg-surface border border-border rounded-sm">
              <p className="text-muted-foreground text-sm font-semibold">{t('noTransactionsYet')}</p>
            </div>
          ) : (
            <div className="bg-surface border border-border rounded-sm divide-y divide-border">
              {transactions.map((tx) => (
                <div key={tx.id} className="flex items-center justify-between p-4">
                  <div>
                    <p className="text-sm font-semibold text-foreground">{describeTransaction(tx, t)}</p>
                    <p className="text-xs text-muted-foreground font-bold opacity-90 mt-1">
                      {new Date(tx.created_at).toLocaleString()}
                      {tx.reason ? ` · ${tx.reason}` : ''}
                    </p>
                  </div>
                  <span className={cn('text-sm font-semibold', tx.amount >= 0 ? 'text-accent' : 'text-muted-foreground')}>
                    {tx.amount >= 0 ? '+' : ''}
                    {tx.amount}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Purchase history */}
        <div className="pb-32">
          <div className="flex items-center gap-2 mb-6 px-1">
            <h2 className="text-sm font-semibold text-foreground">{t('purchaseHistory')}</h2>
          </div>
          {loading ? (
            <div className="bg-surface border border-border rounded-sm divide-y divide-border">
              {[1, 2, 3].map((i) => (
                <div key={i} className="flex items-center justify-between p-4">
                  <div className="space-y-2">
                    <Skeleton className="h-4 w-48" />
                    <Skeleton className="h-3 w-32" />
                  </div>
                  <Skeleton className="h-5 w-20 rounded-sm" />
                </div>
              ))}
            </div>
          ) : purchases.length === 0 ? (
            <div className="text-center p-12 bg-surface border border-border rounded-sm">
              <p className="text-muted-foreground text-sm font-semibold">{t('noPurchasesYet')}</p>
            </div>
          ) : (
            <div className="bg-surface border border-border rounded-sm divide-y divide-border">
              {purchases.map((p) => (
                <div key={p.id} className="flex items-center justify-between p-4">
                  <div>
                    <p className="text-sm font-semibold text-foreground">
                      {p.credits_amount} {t('creditsUnit')} · {formatPrice(p.amount_cents, p.currency)}
                    </p>
                    <p className="text-xs text-muted-foreground font-bold opacity-90 mt-1">{new Date(p.created_at).toLocaleString()}</p>
                  </div>
                  <span
                    className={cn(
                      'text-xs font-bold px-2 py-1 rounded-sm flex items-center gap-1 whitespace-nowrap border',
                      p.status === 'completed'
                        ? 'bg-accent/10 text-accent border-accent/20'
                        : 'bg-surface-2 text-muted-foreground border-border'
                    )}
                  >
                    {p.status === 'completed' ? <Check size={12} /> : <Clock size={12} />}
                    {STATUS_LABEL_KEYS[p.status] ? t(STATUS_LABEL_KEYS[p.status]) : p.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default CreditsPage;
