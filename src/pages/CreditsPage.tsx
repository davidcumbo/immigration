import React, { useState, useEffect, useCallback } from 'react';
import { Sparkles, Wallet, TrendingUp, TrendingDown, Loader2, Check, AlertTriangle, ShoppingCart, Clock } from 'lucide-react';
import { motion } from 'motion/react';
import { useSearchParams } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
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

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="animate-spin text-blue-500" size={32} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground p-6 md:p-10">
      <div className="max-w-5xl mx-auto space-y-8">
        {/* Header */}
        <div>
          <div className="flex items-center gap-3 mb-2">
            <div className="p-2 bg-blue-600/10 rounded-xl">
              <Sparkles className="text-blue-500" size={24} />
            </div>
            <h1 className="text-2xl font-bold">{t('aiCredits')}</h1>
          </div>
          <p className="text-sm text-slate-500">{t('creditsPageSubtitle')}</p>
        </div>

        {confirmingPayment && (
          <div className="flex items-center gap-3 p-4 bg-blue-600/10 border border-blue-500/20 rounded-xl">
            <Loader2 className="animate-spin text-blue-500 shrink-0" size={18} />
            <p className="text-sm font-medium">{t('checkoutProcessing')}</p>
          </div>
        )}

        {isLow && (
          <div className="flex items-center gap-3 p-4 bg-amber-500/10 border border-amber-500/20 rounded-xl">
            <AlertTriangle className="text-amber-500 shrink-0" size={18} />
            <p className="text-sm font-medium">{t('lowBalanceWarning')}</p>
          </div>
        )}

        {/* Balance summary */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-6 bg-surface-2 border border-white/10 rounded-2xl">
            <div className="flex items-center gap-2 text-slate-500 mb-2">
              <Wallet size={16} />
              <span className="text-sm font-semibold">{t('currentBalanceLabel')}</span>
            </div>
            <p className="text-2xl font-bold">
              {balance} <span className="text-sm font-medium text-slate-500">{t('creditsUnit')}</span>
            </p>
          </div>
          <div className="p-6 bg-surface-2 border border-white/10 rounded-2xl">
            <div className="flex items-center gap-2 text-slate-500 mb-2">
              <TrendingUp size={16} />
              <span className="text-sm font-semibold">{t('totalPurchased')}</span>
            </div>
            <p className="text-2xl font-bold">{wallet?.lifetime_purchased ?? 0}</p>
          </div>
          <div className="p-6 bg-surface-2 border border-white/10 rounded-2xl">
            <div className="flex items-center gap-2 text-slate-500 mb-2">
              <TrendingDown size={16} />
              <span className="text-sm font-semibold">{t('totalUsed')}</span>
            </div>
            <p className="text-2xl font-bold">{wallet?.lifetime_used ?? 0}</p>
          </div>
        </div>

        {/* Buy credits */}
        <section className="space-y-4">
          <div>
            <h2 className="text-xl font-bold mb-1">{t('buyCredits')}</h2>
            <p className="text-sm text-slate-500">{t('buyCreditsDesc')}</p>
          </div>

          {packages.length === 0 ? (
            <div className="p-6 bg-surface-2 border border-white/10 rounded-2xl text-sm text-slate-500">
              {t('noPackagesAvailable')}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {packages.map((pkg) => (
                <motion.div
                  key={pkg.id}
                  whileHover={{ y: -2 }}
                  className="p-6 bg-surface-2 border border-white/10 rounded-2xl flex flex-col"
                >
                  <h3 className="font-bold mb-1">{pkg.name}</h3>
                  <p className="text-2xl font-bold mb-1">
                    {pkg.credits_amount}{' '}
                    <span className="text-sm font-medium text-slate-500">{t('creditsUnit')}</span>
                  </p>
                  <p className="text-sm text-slate-500 mb-4">{formatPrice(pkg.price_cents, pkg.currency)}</p>
                  <button
                    onClick={() => handleBuy(pkg.id)}
                    disabled={buyingId !== null}
                    className="mt-auto w-full py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold rounded-xl transition-all flex items-center justify-center gap-2 active:scale-95"
                  >
                    {buyingId === pkg.id ? (
                      <Loader2 className="animate-spin" size={18} />
                    ) : (
                      <ShoppingCart size={18} />
                    )}
                    {t('buyNow')}
                  </button>
                </motion.div>
              ))}
            </div>
          )}
        </section>

        {/* Cost per action */}
        {costs.length > 0 && (
          <section className="space-y-4">
            <h2 className="text-xl font-bold">{t('creditsCosts')}</h2>
            <div className="bg-surface-2 border border-white/10 rounded-2xl divide-y divide-white/5">
              {costs.map((c) => (
                <div key={c.feature_key} className="flex items-center justify-between gap-4 p-4">
                  <span className="text-sm text-slate-400">
                    {FEATURE_LABEL_KEYS[c.feature_key] ? t(FEATURE_LABEL_KEYS[c.feature_key]) : c.feature_key}
                  </span>
                  <span className="text-sm font-bold whitespace-nowrap">
                    {c.credit_cost} {t('creditsUnit')}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Usage history */}
        <section className="space-y-4">
          <h2 className="text-xl font-bold">{t('usageHistory')}</h2>
          {transactions.length === 0 ? (
            <div className="p-6 bg-surface-2 border border-white/10 rounded-2xl text-sm text-slate-500">
              {t('noTransactionsYet')}
            </div>
          ) : (
            <div className="bg-surface-2 border border-white/10 rounded-2xl divide-y divide-white/5">
              {transactions.map((tx) => (
                <div key={tx.id} className="flex items-center justify-between gap-4 p-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{describeTransaction(tx, t)}</p>
                    <p className="text-xs text-slate-500">
                      {new Date(tx.created_at).toLocaleString()}
                      {tx.reason ? ` · ${tx.reason}` : ''}
                    </p>
                  </div>
                  <span
                    className={cn(
                      'text-sm font-bold whitespace-nowrap',
                      tx.amount >= 0 ? 'text-emerald-500' : 'text-slate-400'
                    )}
                  >
                    {tx.amount >= 0 ? '+' : ''}
                    {tx.amount}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Purchase history */}
        <section className="space-y-4">
          <h2 className="text-xl font-bold">{t('purchaseHistory')}</h2>
          {purchases.length === 0 ? (
            <div className="p-6 bg-surface-2 border border-white/10 rounded-2xl text-sm text-slate-500">
              {t('noPurchasesYet')}
            </div>
          ) : (
            <div className="bg-surface-2 border border-white/10 rounded-2xl divide-y divide-white/5">
              {purchases.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-4 p-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">
                      {p.credits_amount} {t('creditsUnit')} · {formatPrice(p.amount_cents, p.currency)}
                    </p>
                    <p className="text-xs text-slate-500">{new Date(p.created_at).toLocaleString()}</p>
                  </div>
                  <span
                    className={cn(
                      'text-xs font-bold px-2 py-1 rounded-full whitespace-nowrap flex items-center gap-1',
                      p.status === 'completed'
                        ? 'bg-emerald-500/10 text-emerald-500'
                        : p.status === 'pending'
                        ? 'bg-amber-500/10 text-amber-500'
                        : 'bg-white/5 text-slate-400'
                    )}
                  >
                    {p.status === 'completed' ? <Check size={12} /> : <Clock size={12} />}
                    {STATUS_LABEL_KEYS[p.status] ? t(STATUS_LABEL_KEYS[p.status]) : p.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default CreditsPage;
