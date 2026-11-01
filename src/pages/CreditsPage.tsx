import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { AlertTriangle, Check, ChevronRight, Zap, Wallet, TrendingUp, Activity, FileText, Clock } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { openMessages } from '../lib/desktopMessages';
import { Skeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { UiEmptyState } from '../components/ui/Surface';
import '../components/ui/listRows.css';
import './screenLists.css';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../lib/AuthContext';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { useSectionScreen } from '../hooks/useSectionScreen';
import {
  getWallet,
  getTransactions,
  getPurchases,
  getPackages,
  getCosts,
  requestCreditPurchase,
  getMyPendingPurchaseRequest,
  cancelMyPurchaseRequest,
  formatPrice,
  describeTransaction,
  type CreditWallet,
  type CreditTransaction,
  type CreditPurchase,
  type CreditPackage,
  type CreditCost,
  type CreditPurchaseRequest,
} from '../lib/creditsClient';
import { CardCheckoutUnavailableError, startSubscriptionCheckout } from '../lib/billingClient';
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
const LOW_PLAN_REMAINING_PERCENT = 10;
const PLAN_ENDING_NOTICE_DAYS = 7;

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

const CHART_DAYS = 7;

/**
 * The page is a list and a screen per row, as Settings is (the owner, 2026-11-01): your numbers, your use of
 * the AI, then the tools — each row opens its own screen, addressed by ?section= so Back returns to the list
 * and any page can link straight to one. A plan opens a screen of its own (?section=plan&plan=<id>).
 */
const SCREENS = ['plans', 'plan', 'credits', 'costs', 'usage', 'purchases'] as const;
type Screen = typeof SCREENS[number];

const UsageChartTooltip = ({ active, payload, label, unit }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-[var(--ui-radius)] border border-border bg-surface px-3 py-2">
      <p className="mb-1 text-xs font-bold text-muted-foreground">{label}</p>
      <p className="m-0 text-sm font-bold text-foreground">{payload[0].value} {unit}</p>
    </div>
  );
};

/** A row of a list that opens a screen: icon, label, a quiet value, the chevron. */
function ToolRow({ icon: Icon, label, value, onClick }: {
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  label: string;
  value?: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" className="ui-list-row" onClick={onClick}>
      <Icon className="ui-list-icon" aria-hidden />
      <span className="ui-list-main ui-list-title">{label}</span>
      {value !== undefined && value !== '' && <span className="ui-list-value ui-list-value--quiet">{value}</span>}
      <ChevronRight className="ui-list-chevron" aria-hidden="true" />
    </button>
  );
}

/** A single session/week/advanced allowance — used three times in the usage overview. */
const UsageMeter: React.FC<{
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  label: string;
  used: number;
  limit: number;
  resetsAt: string | null;
  resetLabel: string;
  language: string;
  unlimitedNoteWhenNoLimit?: string;
}> = ({ icon: Icon, label, used, limit, resetsAt, resetLabel, language, unlimitedNoteWhenNoLimit }) => {
  const percent = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const hot = limit > 0 && percent >= 80;
  return (
    <div className="ui-list-row">
      <Icon className="ui-list-icon" aria-hidden />
      <span className="ui-list-main">
        <span className="ui-list-title">{label}</span>
        {limit > 0 && resetsAt && <span className="ui-list-desc">{resetLabel} {formatResetClock(resetsAt, language)}</span>}
        {limit > 0 && (
          <span className="mt-1 block h-1 overflow-hidden rounded-full bg-surface-2">
            <span className="block h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
          </span>
        )}
      </span>
      {limit > 0
        ? <span className={hot ? 'ui-list-value text-accent' : 'ui-list-value'}>{used}<span className="text-muted-foreground">/{limit}</span></span>
        : <span className="ui-list-value ui-list-value--quiet">{unlimitedNoteWhenNoLimit}</span>}
    </div>
  );
};

/** A list before its rows arrive: rows of the same shape. */
function RowsSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="ui-card" aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="ui-list-row">
          <span className="ui-list-main">
            <Skeleton className="h-4 w-48 max-w-full" />
            <Skeleton className="h-3 w-32" />
          </span>
          <Skeleton className="h-4 w-12" />
        </div>
      ))}
    </div>
  );
}

export function CreditsPage() {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const [section, openSection] = useSectionScreen(SCREENS);
  // Memoised: the key is a dependency of `loadAll` below, which the mount
  // effect depends on. A fresh array per render would re-create `loadAll` per
  // render and re-run that effect on every render (a fetch per render).
  const dashboardKey = useMemo(
    () => queryKeys.credits.dashboard(session?.user.id),
    [session?.user.id],
  );
  const cached = queryClient.getQueryData<any>(dashboardKey);

  const [wallet, setWallet] = useState<CreditWallet | null>(() => cached?.wallet || null);
  const [transactions, setTransactions] = useState<CreditTransaction[]>(() => cached?.transactions || []);
  const [purchases, setPurchases] = useState<CreditPurchase[]>(() => cached?.purchases || []);
  const [packages, setPackages] = useState<CreditPackage[]>(() => cached?.packages || []);
  const [costs, setCosts] = useState<CreditCost[]>(() => cached?.costs || []);
  const [usage, setUsage] = useState<AiUsageStatus | null>(() => cached?.usage || null);
  const [plans, setPlans] = useState<AiPlan[]>(() => cached?.plans || []);
  const [pendingPurchaseRequest, setPendingPurchaseRequest] = useState<CreditPurchaseRequest | null>(() => cached?.pendingPurchaseRequest || null);
  const [loading, setLoading] = useState(() => !cached);
  const [requestingPackageId, setRequestingPackageId] = useState<string | null>(null);
  const [cancellingPurchaseRequest, setCancellingPurchaseRequest] = useState(false);
  const [subscribingId, setSubscribingId] = useState<string | null>(null);
  const [cancellingRequest, setCancellingRequest] = useState(false);

  const loadAll = useCallback(async (force = false) => {
    if (force) await queryClient.invalidateQueries({ queryKey: dashboardKey });
    const snapshot = await queryClient.fetchQuery({
      ...sensitiveQueryOptions(),
      queryKey: dashboardKey,
      queryFn: async () => {
        const [w, tx, p, pkgs, c, u, pl, pr] = await Promise.all([
          getWallet(), getTransactions(), getPurchases(), getPackages(),
          getCosts(), getMyUsageStatus(), getPlans(), getMyPendingPurchaseRequest(),
        ]);
        return { wallet: w, transactions: tx, purchases: p, packages: pkgs, costs: c, usage: u, plans: pl, pendingPurchaseRequest: pr };
      },
    });
    setWallet(snapshot.wallet);
    setTransactions(snapshot.transactions);
    setPurchases(snapshot.purchases);
    setPackages(snapshot.packages);
    setCosts(snapshot.costs);
    setUsage(snapshot.usage);
    setPlans(snapshot.plans);
    setPendingPurchaseRequest(snapshot.pendingPurchaseRequest);
    return snapshot.wallet;
  }, [dashboardKey, queryClient]);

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

  // Choosing a pack never charges anything by itself — it records the request and hands the
  // user to the support conversation, where staff confirm the bank transfer and only then an
  // admin/worker fulfills it (same manual flow as subscribing to a plan below, no Stripe).
  const handleRequestPurchase = async (pkg: CreditPackage) => {
    try {
      setRequestingPackageId(pkg.id);
      await requestCreditPurchase(pkg.id);
      addToast(t('aiCreditPurchaseRequestedToast'), 'success');
      openMessages(navigate, '/messages?type=admin');
      await loadAll(true);
    } catch (err: any) {
      addToast(err.message || 'Não foi possível registar o pedido.', 'error');
    } finally {
      setRequestingPackageId(null);
    }
  };

  const handleCancelPurchaseRequest = async () => {
    try {
      setCancellingPurchaseRequest(true);
      await cancelMyPurchaseRequest();
      addToast(t('aiCancelRequestToast'), 'info');
      await loadAll(true);
    } catch (err: any) {
      addToast(err.message || 'Não foi possível cancelar o pedido.', 'error');
    } finally {
      setCancellingPurchaseRequest(false);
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
      openMessages(navigate, '/messages?type=admin');
    } catch (err: any) {
      addToast(err.message || 'Não foi possível registar o pedido.', 'error');
    } finally {
      setSubscribingId(null);
    }
  };

  // Card payment through Stripe, only for a plan that carries a Stripe price: the Worker makes the
  // Checkout Session from that price and the browser leaves for Stripe. Activation comes back
  // through Stripe's signed webhook — this page never activates anything itself.
  const handleCardCheckout = async (plan: AiPlan) => {
    try {
      setSubscribingId(plan.id);
      const url = await startSubscriptionCheckout(plan.id, session?.user.id);
      window.location.assign(url);
    } catch (err: any) {
      addToast(err instanceof CardCheckoutUnavailableError ? t('aiSubscriptionCardUnavailable') : (err.message || t('aiSubscriptionCardUnavailable')), 'error');
      setSubscribingId(null);
    }
  };

  // Back from Stripe: say what happened and read the plan again (the webhook may land seconds later).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const outcome = params.get('subscription');
    if (!outcome) return;
    if (outcome === 'success') {
      addToast(t('aiSubscriptionCheckoutSuccess'), 'success');
      void loadAll(true).catch(() => undefined);
    } else if (outcome === 'cancelled') {
      addToast(t('aiSubscriptionCheckoutCancelled'), 'info');
    }
    navigate('/credits', { replace: true });
  }, [addToast, loadAll, navigate, t]);

  const handleCancelRequest = async () => {
    try {
      setCancellingRequest(true);
      await cancelMyRequest();
      addToast(t('aiCancelRequestToast'), 'info');
      await loadAll(true);
    } catch (err: any) {
      addToast(err.message || 'Não foi possível cancelar o pedido.', 'error');
    } finally {
      setCancellingRequest(false);
    }
  };

  const locale = language === 'pt' ? 'pt-PT' : language === 'fr' ? 'fr-FR' : language === 'es' ? 'es-ES' : 'en-US';
  const purchasedCredits = wallet?.lifetime_purchased ?? 0;
  const usedCredits = wallet?.lifetime_used ?? 0;
  const balance = Math.max(0, purchasedCredits - usedCredits);
  const activeSubscription = usage?.subscription?.status === 'active' ? usage.subscription : null;
  const sessionRemainingPercent = usage?.session.limit
    ? (usage.session.remaining / usage.session.limit) * 100
    : 0;
  const weekRemainingPercent = usage?.week.limit
    ? (usage.week.remaining / usage.week.limit) * 100
    : 0;
  const planAllowanceIsLow = !!activeSubscription && (
    sessionRemainingPercent <= LOW_PLAN_REMAINING_PERCENT
    || weekRemainingPercent <= LOW_PLAN_REMAINING_PERCENT
  );
  const isLow = !loading
    && balance < LOW_BALANCE_THRESHOLD
    && (!activeSubscription || planAllowanceIsLow);
  const planEndDate = activeSubscription ? new Date(activeSubscription.current_period_end) : null;
  const planDaysRemaining = planEndDate
    ? Math.ceil((planEndDate.getTime() - Date.now()) / (24 * 60 * 60 * 1000))
    : null;
  const isPlanEndingSoon = !loading
    && planDaysRemaining !== null
    && planDaysRemaining >= 0
    && planDaysRemaining <= PLAN_ENDING_NOTICE_DAYS;
  const currentPlanId = usage?.subscription?.status === 'active' ? usage.plan?.id : usage?.plan?.is_default ? usage.plan.id : null;
  const pendingRequest = usage?.pending_request ?? null;
  const usageChartData = useMemo(() => {
    return Array.from({ length: CHART_DAYS }, (_, index) => {
      const date = new Date();
      date.setHours(0, 0, 0, 0);
      date.setDate(date.getDate() - (CHART_DAYS - 1 - index));
      const nextDate = new Date(date);
      nextDate.setDate(date.getDate() + 1);
      const used = transactions.reduce((total, tx) => {
        const createdAt = new Date(tx.created_at);
        return createdAt >= date && createdAt < nextDate && tx.amount < 0 ? total + Math.abs(tx.amount) : total;
      }, 0);
      return { date: date.toLocaleDateString(locale, { day: '2-digit', month: 'short' }), used };
    });
  }, [transactions, locale]);
  const sevenDayUsage = usageChartData.reduce((total, day) => total + day.used, 0);

  // A plan's own screen needs the plan: one that is not (or not yet) in the list is the list of plans.
  const openedPlan = section === 'plan' ? plans.find((plan) => plan.id === searchParams.get('plan')) : undefined;
  const view: Screen | null = section === 'plan' && !openedPlan && !loading ? 'plans' : section;

  const screenTitles: Record<Screen, string> = {
    plans: t('aiPlansSectionTitle'),
    plan: openedPlan?.name ?? t('aiPlansSectionTitle'),
    credits: t('buyCredits'),
    costs: t('creditsCosts'),
    usage: t('usageHistory'),
    purchases: t('purchaseHistory'),
  };
  const backFromScreen = () => (view === 'plan' ? openSection('plans') : openSection(null));

  const planPrice = (plan: AiPlan) => (plan.is_default || plan.price_amount <= 0
    ? t('aiPlanFreePrice')
    : `${formatPlanPrice(plan)} ${t(BILLING_INTERVAL_LABEL_KEYS[plan.billing_interval] || 'aiBillingIntervalMonthly')}`);
  /** "Semana:" → "Semana": the prefixes were written to sit before a number. */
  const unprefixed = (text: string) => text.replace(/:\s*$/, '');

  /** Somebody asked for a plan or a pack and is waiting for support: where to go, and how to withdraw. */
  const pendingNotice = (what: React.ReactNode, withdraw: () => void, withdrawing: boolean) => (
    <div className="ui-card">
      <div className="ui-list-row ui-list-notice">
        <span className="ui-list-main ui-list-desc">{t('aiPendingRequestPrefix')} <strong className="text-foreground">{what}</strong> — {t('aiPendingRequestSuffix')}</span>
      </div>
      <div className="ui-row ui-row--actions">
        <button type="button" onClick={() => openMessages(navigate, '/messages?type=admin')} className="ui-pill ui-pill--primary">{t('aiGoToChat')}</button>
        <button type="button" onClick={withdraw} disabled={withdrawing} className="ui-pill disabled:opacity-60">{t('aiPlanCancelRequest')}</button>
      </div>
    </div>
  );

  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="ui-shell settings-shell screen-list pb-16">
        {view === null
          ? <PageHeader showOnMobile backTo="/" title={t('aiCredits')} />
          : <PageHeader showOnMobile onBack={backFromScreen} title={screenTitles[view]} />}

        {view === null && (
          <div className="ui-list-page">
            <p className="text-sm font-semibold text-muted-foreground">{t('creditsPageSubtitle')}</p>

            {(isLow || isPlanEndingSoon) && (
              <div className="ui-card" role="alert">
                <div className="ui-list-row ui-list-notice">
                  <AlertTriangle className="ui-list-icon ui-list-icon--error" aria-hidden />
                  <span className="ui-list-main ui-list-title text-error">
                    {isLow
                      ? t('lowBalanceWarning')
                      : `${t('aiPlanEndingSoonWarning')} ${planEndDate?.toLocaleDateString(locale)}.`}
                  </span>
                </div>
              </div>
            )}

            <section>
              <h2 className="ui-list-heading">{t('creditsSummaryTitle')}</h2>
              <div className="ui-card">
                <button type="button" className="ui-list-row" onClick={() => openSection('credits')}>
                  <Wallet className="ui-list-icon ui-list-icon--accent" aria-hidden />
                  <span className="ui-list-main ui-list-title">{t('currentBalanceLabel')}</span>
                  <span className="ui-list-value">{loading ? '…' : balance}</span>
                  <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                </button>
                <button type="button" className="ui-list-row" onClick={() => openSection('purchases')}>
                  <TrendingUp className="ui-list-icon" aria-hidden />
                  <span className="ui-list-main ui-list-title">{t('totalPurchased')}</span>
                  <span className="ui-list-value">{loading ? '…' : purchasedCredits}</span>
                  <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                </button>
                <button type="button" className="ui-list-row" onClick={() => openSection('usage')}>
                  <Activity className="ui-list-icon" aria-hidden />
                  <span className="ui-list-main ui-list-title">{t('totalUsed')}</span>
                  <span className="ui-list-value">{loading ? '…' : usedCredits}</span>
                  <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                </button>
              </div>
            </section>

            <section>
              <div className="ui-list-heading-row">
                <h2 className="ui-list-heading">{t('aiUsageChartTitle')}</h2>
                <span className="ui-list-value--quiet">{sevenDayUsage} · {t('aiUsage7Days')}</span>
              </div>
              <div className="ui-card ui-card--padded">
                <p className="mb-3 text-xs font-semibold text-muted-foreground">{t('aiUsageChartSubtitle')}</p>
                {loading ? <Skeleton className="h-56 w-full" /> : (
                  <div className="h-56 w-full" aria-label={t('aiUsageChartTitle')}>
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={usageChartData} margin={{ top: 8, right: 4, left: -28, bottom: 0 }}>
                        <defs><linearGradient id="aiUsageFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#1d9bf0" stopOpacity={0.28} /><stop offset="100%" stopColor="#1d9bf0" stopOpacity={0.02} /></linearGradient></defs>
                        <CartesianGrid stroke="var(--theme-border)" strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fill: 'var(--theme-muted-foreground)', fontSize: 12, fontWeight: 600 }} />
                        <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: 'var(--theme-muted-foreground)', fontSize: 12 }} />
                        <Tooltip content={<UsageChartTooltip unit={t('creditsUnit')} />} cursor={{ stroke: '#1d9bf0', strokeOpacity: 0.35 }} />
                        <Area type="monotone" dataKey="used" stroke="#1d9bf0" strokeWidth={2.5} fill="url(#aiUsageFill)" activeDot={{ r: 4, fill: '#1d9bf0', stroke: '#1a1a1b', strokeWidth: 2 }} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </section>

            {/* Usage overview: session / week / advanced allowances, Claude-Code style — only
                meaningful for users on an actual plan. Without one (the default, since there's no
                free plan tier), usage is pay-as-you-go against the credit balance shown above, so
                these meters would just be three empty bars and are skipped entirely. */}
            {(loading || usage?.plan) && (
              <section>
                <div className="ui-list-heading-row">
                  <h2 className="ui-list-heading">{t('aiUsageSectionTitle')}</h2>
                  {usage?.plan && <span className="ui-list-value--quiet">{t('aiCurrentPlanLabel')}: {usage.plan.name}</span>}
                </div>
                {loading ? <RowsSkeleton /> : usage ? (
                  <div className="ui-card">
                    <UsageMeter
                      icon={Zap}
                      label={t('aiSessionUsageLabel')}
                      used={usage.session.used}
                      limit={usage.session.limit}
                      resetsAt={usage.session.resets_at}
                      resetLabel={t('aiUsageResetsAtPrefix')}
                      language={language}
                    />
                    <UsageMeter
                      icon={Activity}
                      label={t('aiWeekUsageLabel')}
                      used={usage.week.used}
                      limit={usage.week.limit}
                      resetsAt={usage.week.resets_at}
                      resetLabel={t('aiUsageResetsAtPrefix')}
                      language={language}
                    />
                    <UsageMeter
                      icon={FileText}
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
              </section>
            )}

            <section>
              <h2 className="ui-list-heading">{t('hubYourTools')}</h2>
              <nav className="ui-card" aria-label={t('aiCredits')}>
                <ToolRow icon={Zap} label={t('aiPlansSectionTitle')} value={usage?.plan?.name} onClick={() => openSection('plans')} />
                <ToolRow icon={Wallet} label={t('buyCredits')} onClick={() => openSection('credits')} />
                <ToolRow icon={FileText} label={t('creditsCosts')} onClick={() => openSection('costs')} />
                <ToolRow icon={Activity} label={t('usageHistory')} onClick={() => openSection('usage')} />
                <ToolRow icon={Clock} label={t('purchaseHistory')} onClick={() => openSection('purchases')} />
              </nav>
            </section>
          </div>
        )}

        {/* Plans — monthly allowance, paid manually via the support chat */}
        {view === 'plans' && (
          <>
            <p className="mb-4 text-sm font-semibold text-muted-foreground">{t('aiPlansSectionSubtitle')}</p>
            {pendingRequest && pendingNotice(pendingRequest.plan_name, handleCancelRequest, cancellingRequest)}
            {loading ? <RowsSkeleton /> : (
              <nav className="ui-card" aria-label={t('aiPlansSectionTitle')}>
                {plans.map((plan) => (
                  <button key={plan.id} type="button" className="ui-list-row" onClick={() => openSection('plan', { plan: plan.id })}>
                    <Zap className="ui-list-icon" aria-hidden />
                    <span className="ui-list-main">
                      <span className="ui-list-title">{plan.name}</span>
                      <span className="ui-list-desc">{planPrice(plan)}</span>
                    </span>
                    {currentPlanId === plan.id && <span className="ui-list-badge">{t('aiPlanCurrentBadge')}</span>}
                    <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                  </button>
                ))}
              </nav>
            )}
          </>
        )}

        {view === 'plan' && openedPlan && (() => {
          const plan = openedPlan;
          const isCurrent = currentPlanId === plan.id;
          const isFree = plan.is_default || plan.price_amount <= 0;
          const perks = (language === 'en' ? plan.perks_en : plan.perks_pt)?.split('\n').filter(Boolean) ?? [];
          const description = (language === 'en' ? plan.description_en : plan.description_pt) || plan.description_pt;
          const card = !isFree && !isCurrent && plan.stripe_price_id;
          return (
            <>
              <div className="ui-card">
                <div className="ui-list-row">
                  <span className="ui-list-main">
                    <span className="ui-list-title">{planPrice(plan)}</span>
                    {description && <span className="ui-list-desc">{description}</span>}
                  </span>
                  {isCurrent && <span className="ui-list-badge">{t('aiPlanCurrentBadge')}</span>}
                </div>
                <div className="ui-list-row">
                  <span className="ui-list-main ui-list-title first-letter:uppercase">{t('aiPlanPerSessionSuffix')}</span>
                  <span className="ui-list-value">{plan.session_limit}</span>
                </div>
                <div className="ui-list-row">
                  <span className="ui-list-main ui-list-title">{unprefixed(t('aiPlanWeeklyLimitPrefix'))}</span>
                  <span className="ui-list-value">{plan.weekly_limit}</span>
                </div>
                <div className="ui-list-row">
                  <span className="ui-list-main ui-list-title">{unprefixed(t('aiPlanAdvancedLimitPrefix'))}</span>
                  <span className="ui-list-value">{plan.weekly_advanced_limit > 0 ? plan.weekly_advanced_limit : t('aiAdvancedNotIncluded')}</span>
                </div>
              </div>

              {perks.length > 0 && (
                <>
                  <h2 className="ui-list-heading">{t('aiPlanPerksTitle')}</h2>
                  <div className="ui-card">
                    {perks.map((perk, i) => (
                      <div key={i} className="ui-list-row">
                        <Check className="ui-list-icon ui-list-icon--accent" aria-hidden />
                        <span className="ui-list-main ui-list-title">{perk}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}

              <div className="ui-card">
                <div className="ui-row ui-row--actions">
                  {card && (
                    <button type="button" onClick={() => handleCardCheckout(plan)} disabled={subscribingId !== null} className="ui-pill ui-pill--primary disabled:opacity-60">
                      {t('aiPlanPayByCardButton')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleSubscribe(plan)}
                    disabled={isFree || isCurrent || subscribingId !== null}
                    className={card ? 'ui-pill disabled:opacity-60' : 'ui-pill ui-pill--primary disabled:opacity-60'}
                  >
                    {isCurrent ? t('aiPlanCurrentBadge') : isFree ? t('aiPlanFreeBadge') : t('aiPlanSubscribeButton')}
                  </button>
                </div>
                {card && <div className="ui-row"><p className="ui-row-desc">{t('aiPlanCardHint')}</p></div>}
              </div>
            </>
          );
        })()}

        {view === 'plan' && !openedPlan && <RowsSkeleton />}

        {/* Buy Credits — manual, paid via the support chat (same flow as the plans above) */}
        {view === 'credits' && (
          <>
            <p className="mb-4 text-sm font-semibold text-muted-foreground">{t('buyCreditsDesc')}</p>
            {pendingPurchaseRequest && pendingNotice(`${pendingPurchaseRequest.credits_amount} ${t('creditsUnit')}`, handleCancelPurchaseRequest, cancellingPurchaseRequest)}
            {loading ? <RowsSkeleton /> : packages.length === 0 ? (
              <UiEmptyState icon={<Wallet size={26} />} title={t('noPackagesAvailable')} />
            ) : (
              <>
                <div className="ui-list-heading-row">
                  <h2 className="ui-list-heading">{t('buyCredits')}</h2>
                  <span className="ui-list-value--quiet">{packages.length} {t('aiCreditOptionsLabel')}</span>
                </div>
                <nav className="ui-card" aria-label={t('buyCredits')}>
                  {packages.map((pkg) => (
                    <button
                      key={pkg.id}
                      type="button"
                      className="ui-list-row"
                      onClick={() => handleRequestPurchase(pkg)}
                      disabled={requestingPackageId !== null}
                      aria-label={`${t('buyNow')}: ${pkg.name}`}
                    >
                      <Zap className="ui-list-icon" aria-hidden />
                      <span className="ui-list-main">
                        <span className="ui-list-title">{pkg.name}</span>
                        <span className="ui-list-desc">{pkg.credits_amount} {t('creditsUnit')}</span>
                      </span>
                      <span className="ui-list-value">{formatPrice(pkg.price_cents, pkg.currency)}</span>
                      <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                    </button>
                  ))}
                </nav>
              </>
            )}
          </>
        )}

        {/* Cost per action */}
        {view === 'costs' && (loading ? <RowsSkeleton /> : costs.length > 0 && (
          <div className="ui-card">
            {costs.map((c) => (
              <div key={c.feature_key} className="ui-list-row">
                <span className="ui-list-main ui-list-title">
                  {FEATURE_LABEL_KEYS[c.feature_key] ? t(FEATURE_LABEL_KEYS[c.feature_key]) : c.feature_key}
                </span>
                <span className="ui-list-value ui-list-value--quiet">{c.credit_cost} {t('creditsUnit')}</span>
              </div>
            ))}
          </div>
        ))}

        {/* Usage history */}
        {view === 'usage' && (loading ? <RowsSkeleton /> : transactions.length === 0 ? (
          <UiEmptyState icon={<Activity size={26} />} title={t('noTransactionsYet')} />
        ) : (
          <div className="ui-card">
            {transactions.map((tx) => (
              <div key={tx.id} className="ui-list-row">
                <span className="ui-list-main">
                  <span className="ui-list-title">{describeTransaction(tx, t)}</span>
                  <span className="ui-list-desc">
                    {new Date(tx.created_at).toLocaleString()}
                    {tx.reason ? ` · ${tx.reason}` : ''}
                  </span>
                </span>
                <span className={tx.amount >= 0 ? 'ui-list-value text-accent' : 'ui-list-value ui-list-value--quiet'}>
                  {tx.amount >= 0 ? '+' : ''}
                  {tx.amount}
                </span>
              </div>
            ))}
          </div>
        ))}

        {/* Purchase history */}
        {view === 'purchases' && (loading ? <RowsSkeleton /> : purchases.length === 0 ? (
          <UiEmptyState icon={<Clock size={26} />} title={t('noPurchasesYet')} />
        ) : (
          <div className="ui-card">
            {purchases.map((p) => (
              <div key={p.id} className="ui-list-row">
                <span className="ui-list-main">
                  <span className="ui-list-title">{p.credits_amount} {t('creditsUnit')} · {formatPrice(p.amount_cents, p.currency)}</span>
                  <span className="ui-list-desc">{new Date(p.created_at).toLocaleString()}</span>
                </span>
                {p.status === 'completed'
                  ? <span className="ui-list-badge">{t(STATUS_LABEL_KEYS[p.status])}</span>
                  : <span className="ui-list-value ui-list-value--quiet">{STATUS_LABEL_KEYS[p.status] ? t(STATUS_LABEL_KEYS[p.status]) : p.status}</span>}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export default CreditsPage;
