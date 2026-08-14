import React, { useState, useEffect, useCallback } from 'react';
import { Loader2, Check, AlertTriangle, ShoppingCart, Clock, Zap, MessageSquare, X } from 'lucide-react';
import { useSearchParams, useNavigate } from 'react-router-dom';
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
import {
  getMyUsageStatus,
  getPlans,
  requestSubscription,
  cancelMyRequest,
  formatPlanPrice,
  formatResetClock,
  type AiUsageStatus,
  type AiPlan,
} from '../lib/aiUsageClient';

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

const BILLING_INTERVAL_LABEL_KEYS: Record<string, string> = {
  monthly: 'aiBillingIntervalMonthly',
  quarterly: 'aiBillingIntervalQuarterly',
  semiannual: 'aiBillingIntervalSemiannual',
  annual: 'aiBillingIntervalAnnual',
};

/** A single session/week/advanced allowance bar — used three times in the usage overview. */
const UsageMeter: React.FC<{
  label: string;
  used: number;
  limit: number;
  resetsAt: string | null;
  resetLabel: string;
  language: string;
  unlimitedNoteWhenNoLimit?: string;
}> = ({ label, used, limit, resetsAt, resetLabel, language, unlimitedNoteWhenNoLimit }) => {
  const percent = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const hot = limit > 0 && percent >= 80;
  return (
    <div className="bg-surface border border-border rounded-sm p-6">
      <div className="flex items-center justify-between mb-3">
        <span className="text-sm font-semibold text-foreground">{label}</span>
        {limit > 0 ? (
          <span className={cn('text-xs font-bold', hot ? 'text-accent' : 'text-muted-foreground')}>
            {used}/{limit}
          </span>
        ) : (
          <span className="text-xs font-bold text-muted-foreground">{unlimitedNoteWhenNoLimit}</span>
        )}
      </div>
      {limit > 0 && (
        <>
          <div className="h-1.5 bg-surface-2 rounded-sm overflow-hidden mb-2">
            <div
              className={cn('h-full rounded-sm transition-all', hot ? 'bg-accent' : 'bg-accent/60')}
              style={{ width: `${percent}%` }}
            />
          </div>
          {resetsAt && (
            <p className="text-xs text-muted-foreground font-semibold">
              {resetLabel} {formatResetClock(resetsAt, language)}
            </p>
          )}
        </>
      )}
    </div>
  );
};

export function CreditsPage() {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [wallet, setWallet] = useState<CreditWallet | null>(null);
  const [transactions, setTransactions] = useState<CreditTransaction[]>([]);
  const [purchases, setPurchases] = useState<CreditPurchase[]>([]);
  const [packages, setPackages] = useState<CreditPackage[]>([]);
  const [costs, setCosts] = useState<CreditCost[]>([]);
  const [usage, setUsage] = useState<AiUsageStatus | null>(null);
  const [plans, setPlans] = useState<AiPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [subscribingId, setSubscribingId] = useState<string | null>(null);
  const [cancellingRequest, setCancellingRequest] = useState(false);
  // Set while we poll for the webhook to land after returning from Stripe.
  const [confirmingPayment, setConfirmingPayment] = useState(false);

  const loadAll = useCallback(async () => {
    const [w, tx, p, pkgs, c, u, pl] = await Promise.all([
      getWallet(),
      getTransactions(),
      getPurchases(),
      getPackages(),
      getCosts(),
      getMyUsageStatus(),
      getPlans(),
    ]);
    setWallet(w);
    setTransactions(tx);
    setPurchases(p);
    setPackages(pkgs);
    setCosts(c);
    setUsage(u);
    setPlans(pl);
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

  // Choosing a plan never charges anything by itself — it records the request and hands the
  // user to the support conversation, where staff confirm the bank transfer and only then
  // activate it (same manual flow as every other paid product on this platform).
  const handleSubscribe = async (plan: AiPlan) => {
    try {
      setSubscribingId(plan.id);
      await requestSubscription(plan.id, 1);
      addToast(t('aiSubscribeRequestedToast'), 'success');
      navigate('/messages?type=admin');
    } catch (err: any) {
      addToast(err.message || 'Não foi possível registar o pedido.', 'error');
    } finally {
      setSubscribingId(null);
    }
  };

  const handleCancelRequest = async () => {
    try {
      setCancellingRequest(true);
      await cancelMyRequest();
      addToast(t('aiCancelRequestToast'), 'info');
      await loadAll();
    } catch (err: any) {
      addToast(err.message || 'Não foi possível cancelar o pedido.', 'error');
    } finally {
      setCancellingRequest(false);
    }
  };

  const balance = wallet?.balance ?? 0;
  const isLow = !loading && balance < LOW_BALANCE_THRESHOLD;
  const currentPlanId = usage?.subscription?.status === 'active' ? usage.plan?.id : usage?.plan?.is_default ? usage.plan.id : null;
  const pendingRequest = usage?.pending_request ?? null;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-7xl mx-auto px-1 sm:px-4 relative z-10">
        {/* Header */}
        <div className="hidden md:flex md:flex-row md:items-center justify-between gap-6 mb-12 py-8 border-b border-border">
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

        {/* Usage overview: session / week / advanced allowances, Claude-Code style — only
            meaningful for users on an actual plan. Without one (the default, since there's no
            free plan tier), usage is pay-as-you-go against the credit balance shown below, so
            these meters would just be three empty bars and are skipped entirely. */}
        {(loading || usage?.plan) && (
          <div className="mb-20">
            <div className="flex items-center justify-between mb-6 px-1">
              <h2 className="text-sm font-semibold text-foreground">{t('aiUsageSectionTitle')}</h2>
              {usage?.plan && (
                <span className="flex items-center gap-1.5 px-2 py-0.5 bg-accent/10 border border-accent/20 rounded-sm">
                  <span className="text-xs font-bold text-muted-foreground">{t('aiCurrentPlanLabel')}</span>
                  <span className="text-sm font-semibold text-foreground">{usage.plan.name}</span>
                </span>
              )}
            </div>
            {loading ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="bg-surface border border-border rounded-sm p-6 space-y-3">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-1.5 w-full" />
                    <Skeleton className="h-3 w-20" />
                  </div>
                ))}
              </div>
            ) : usage ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <UsageMeter
                  label={t('aiSessionUsageLabel')}
                  used={usage.session.used}
                  limit={usage.session.limit}
                  resetsAt={usage.session.resets_at}
                  resetLabel={t('aiUsageResetsAtPrefix')}
                  language={language}
                />
                <UsageMeter
                  label={t('aiWeekUsageLabel')}
                  used={usage.week.used}
                  limit={usage.week.limit}
                  resetsAt={usage.week.resets_at}
                  resetLabel={t('aiUsageResetsAtPrefix')}
                  language={language}
                />
                <UsageMeter
                  label={t('aiAdvancedUsageLabel')}
                  used={usage.advanced.used}
                  limit={usage.advanced.limit}
                  resetsAt={usage.advanced.resets_at}
                  resetLabel={t('aiUsageResetsAtPrefix')}
                  language={language}
                  unlimitedNoteWhenNoLimit={t('aiAdvancedNotIncluded')}
                />
              </div>
            ) : null}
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
              <div className="bg-surface border border-border rounded-sm p-8 hover:border-accent/30 transition-all group">
                <div className="text-3xl font-semibold mb-1 text-accent group-hover:scale-105 transition-transform">{balance}</div>
                <div className="text-muted-foreground text-sm font-semibold">{t('currentBalanceLabel')}</div>
              </div>
              <div className="bg-surface border border-border rounded-sm p-8 hover:border-accent/30 transition-all group">
                <div className="text-3xl font-semibold mb-1 group-hover:scale-105 transition-transform">{wallet?.lifetime_purchased ?? 0}</div>
                <div className="text-muted-foreground text-sm font-semibold">{t('totalPurchased')}</div>
              </div>
              <div className="bg-surface border border-border rounded-sm p-8 hover:border-accent/30 transition-all group">
                <div className="text-3xl font-semibold mb-1 group-hover:scale-105 transition-transform">{wallet?.lifetime_used ?? 0}</div>
                <div className="text-muted-foreground text-sm font-semibold">{t('totalUsed')}</div>
              </div>
            </>
          )}
        </div>

        {/* Plans — monthly allowance, paid manually via the support chat */}
        <div className="mb-20">
          <div className="flex items-center justify-between mb-6 px-1">
            <h2 className="text-sm font-semibold text-foreground">{t('aiPlansSectionTitle')}</h2>
            <span className="text-muted-foreground text-sm font-semibold opacity-90">{t('aiPlansSectionSubtitle')}</span>
          </div>

          {pendingRequest && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between p-4 bg-surface-2 border border-border rounded-sm mb-6">
              <div className="flex items-center gap-3">
                <MessageSquare className="text-accent shrink-0" size={18} />
                <p className="text-sm font-semibold text-foreground">
                  {t('aiPendingRequestPrefix')} <span className="text-accent">{pendingRequest.plan_name}</span> — {t('aiPendingRequestSuffix')}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => navigate('/messages?type=admin')}
                  className="px-3 py-2 bg-accent text-accent-foreground border border-accent rounded-sm text-xs font-semibold hover:opacity-90 transition-all flex items-center gap-1.5"
                >
                  <MessageSquare size={13} />
                  {t('aiGoToChat')}
                </button>
                <button
                  onClick={handleCancelRequest}
                  disabled={cancellingRequest}
                  className="px-3 py-2 bg-background border border-border rounded-sm text-xs font-semibold text-muted-foreground hover:text-foreground transition-all disabled:opacity-50 flex items-center gap-1.5"
                >
                  {cancellingRequest ? <Loader2 size={13} className="animate-spin" /> : <X size={13} />}
                  {t('aiPlanCancelRequest')}
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="bg-surface border border-border rounded-sm p-8 space-y-4">
                  <Skeleton className="h-5 w-24" />
                  <Skeleton className="h-8 w-20" />
                  <Skeleton className="h-10 w-full rounded-sm" />
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {plans.map((plan) => {
                const isCurrent = currentPlanId === plan.id;
                const isFree = plan.is_default || plan.price_amount <= 0;
                const perks = (language === 'en' ? plan.perks_en : plan.perks_pt)?.split('\n').filter(Boolean) ?? [];
                return (
                  <div
                    key={plan.id}
                    className={cn(
                      'group bg-surface border rounded-sm overflow-hidden transition-all p-8 flex flex-col',
                      isCurrent ? 'border-accent/40' : 'border-border hover:border-accent/30'
                    )}
                  >
                    <div className="flex items-center gap-1.5 px-2 py-0.5 bg-accent/10 border border-accent/20 rounded-sm w-fit mb-4">
                      <Zap size={10} className="fill-accent text-accent" />
                      <span className="text-sm font-semibold text-foreground">{plan.session_limit}</span>
                      <span className="text-xs font-bold text-muted-foreground ml-1">{t('aiPlanPerSessionSuffix')}</span>
                    </div>

                    <h3 className="text-base font-semibold text-foreground mb-1">{plan.name}</h3>
                    <p className="text-muted-foreground text-sm font-semibold mb-4">
                      {isFree ? t('aiPlanFreePrice') : `${formatPlanPrice(plan)} ${t(BILLING_INTERVAL_LABEL_KEYS[plan.billing_interval] || 'aiBillingIntervalMonthly')}`}
                    </p>

                    {(plan.description_pt || plan.description_en) && (
                      <p className="text-xs text-muted-foreground font-semibold mb-4 leading-relaxed">
                        {(language === 'en' ? plan.description_en : plan.description_pt) || plan.description_pt}
                      </p>
                    )}

                    <div className="space-y-1.5 mb-4 text-xs font-semibold text-muted-foreground">
                      <p>{t('aiPlanWeeklyLimitPrefix')} {plan.weekly_limit}</p>
                      <p>
                        {t('aiPlanAdvancedLimitPrefix')}{' '}
                        {plan.weekly_advanced_limit > 0 ? plan.weekly_advanced_limit : t('aiAdvancedNotIncluded')}
                      </p>
                    </div>

                    {perks.length > 0 && (
                      <div className="mb-6 space-y-1.5">
                        <p className="text-xs font-bold text-foreground">{t('aiPlanPerksTitle')}</p>
                        {perks.map((perk, i) => (
                          <p key={i} className="text-xs text-muted-foreground font-semibold flex items-start gap-1.5">
                            <Check size={12} className="text-accent shrink-0 mt-0.5" />
                            {perk}
                          </p>
                        ))}
                      </div>
                    )}

                    <button
                      onClick={() => handleSubscribe(plan)}
                      disabled={isFree || isCurrent || subscribingId !== null}
                      className="mt-auto w-full flex items-center justify-center gap-2 px-4 py-3 bg-accent text-accent-foreground border border-accent font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90 disabled:opacity-50"
                    >
                      {subscribingId === plan.id ? (
                        <Loader2 className="animate-spin" size={14} />
                      ) : isCurrent ? (
                        <Check size={14} />
                      ) : (
                        <MessageSquare size={14} />
                      )}
                      {isCurrent ? t('aiPlanCurrentBadge') : isFree ? t('aiPlanFreeBadge') : t('aiPlanSubscribeButton')}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Buy Credits */}
        <div className="mb-20">
          <div className="flex items-center justify-between mb-6 px-1">
            <h2 className="text-sm font-semibold text-foreground">{t('buyCredits')}</h2>
            <span className="text-muted-foreground text-sm font-semibold opacity-90">{t('buyCreditsDesc')}</span>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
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
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {packages.map((pkg) => (
                <div
                  key={pkg.id}
                  className="group bg-surface border border-border rounded-sm overflow-hidden hover:border-accent/30 transition-all p-8 flex flex-col"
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
                    className="mt-auto w-full flex items-center justify-center gap-2 px-4 py-3 bg-accent text-accent-foreground border border-accent font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90 disabled:opacity-50"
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
