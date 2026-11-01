import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Loader2, Check, AlertTriangle, Clock, Zap, MessageSquare, X, Wallet, TrendingUp, Activity, BarChart3, Plus, FileText, ChevronRight } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import { openMessages } from '../lib/desktopMessages';
import { Skeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import '../components/ui/listRows.css';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../lib/AuthContext';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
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
import { localeTag } from '../lib/i18n/language';
import { forgetPendingCheckout, readPaymentReturn, readPendingCheckout } from '../lib/paymentReturn';
import { settleCheckout } from '../lib/paymentSettle';
import { PaymentRequestError, cancelCardSubscription, confirmCardCheckout } from '../lib/paymentsClient';
import { PaymentMethodSheet, type PaymentMethodSheetProps } from '../components/payments/PaymentMethodSheet';
import { PaymentReturnCard, type PaymentReturnCardState } from '../components/payments/PaymentReturnCard';
import { cardQuoteFor, useCardMethods } from '../components/payments/useCardMethods';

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

/** What the database raises when a manual request is refused because a card plan is active. The page words it; the server text is never shown. */
const ALREADY_SUBSCRIBED_BY_CARD = 'already_subscribed_by_card';

/** Everything the method sheet needs for the one pack or plan it was opened for. */
type SheetTarget = Pick<PaymentMethodSheetProps, 'purpose' | 'itemId' | 'itemLabel' | 'priceLabel' | 'pendingRequestNote' | 'replaceNote' | 'onChooseManual'>;

/** Where a card payment the member just came back from stands, for the card at the top of the page. */
interface PaymentReturnView {
  state: PaymentReturnCardState;
  purpose: 'credit_pack' | 'ai_plan';
  supersededRequest: boolean;
}

type CardCancelStep = 'idle' | 'confirming' | 'working' | 'failed';

const UsageChartTooltip = ({ active, payload, label, unit }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-sm border border-border bg-surface px-3 py-2 shadow-xl">
      <p className="mb-1 text-xs font-bold text-muted-foreground">{label}</p>
      <p className="m-0 text-sm font-bold text-foreground">{payload[0].value} {unit}</p>
    </div>
  );
};

/** A single session/week/advanced allowance bar — used three times in the usage overview. */
const UsageMeter: React.FC<{
  icon: React.ReactNode;
  label: string;
  used: number;
  limit: number;
  resetsAt: string | null;
  resetLabel: string;
  language: string;
  unlimitedNoteWhenNoLimit?: string;
}> = ({ icon, label, used, limit, resetsAt, resetLabel, language, unlimitedNoteWhenNoLimit }) => {
  const percent = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const hot = limit > 0 && percent >= 80;
  return (
    <div className="group rounded-sm border border-border bg-surface p-4 transition-colors hover:border-accent/35">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-accent/20 bg-accent/10 text-accent">{icon}</span>
          <div className="min-w-0">
            <p className="m-0 truncate text-sm font-bold text-foreground">{label}</p>
            {limit > 0 && resetsAt && (
              <p className="m-0 mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                <Clock size={10} /> {resetLabel} {formatResetClock(resetsAt, language)}
              </p>
            )}
          </div>
        </div>
        {limit > 0 ? <div className="shrink-0 text-right">
          <p className={cn('m-0 text-sm font-black', hot ? 'text-accent' : 'text-foreground')}>{used}<span className="text-muted-foreground">/{limit}</span></p>
          <p className="m-0 text-[10px] font-bold text-muted-foreground">{percent}%</p>
        </div> : <span className="max-w-24 text-right text-[10px] font-bold leading-tight text-muted-foreground">{unlimitedNoteWhenNoLimit}</span>}
      </div>
      {limit > 0 && (
        <div className="h-1 overflow-hidden rounded-sm bg-surface-2">
          <div className="h-full rounded-sm bg-accent transition-all" style={{ width: `${percent}%` }} />
        </div>
      )}
    </div>
  );
};

export function CreditsPage() {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const { session } = useAuth();
  const queryClient = useQueryClient();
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
  // The page opens on its overview; each tool opens as its own screen (the owner, 2026-10-24).
  const [activeSection, setActiveSection] = useState<'plans' | 'credits' | 'costs' | 'usage' | 'purchases' | null>(null);
  const userId = session?.user.id;
  // Which packs and plans can be paid by card is asked beside the page's own loading and only on the
  // screen that sells them: a failure is "card closed" and the screen stays today's manual-only one, so
  // nothing here waits, shows a skeleton or reports an error.
  const packMethods = useCardMethods('credit_pack', activeSection === 'credits' ? userId : undefined);
  const planMethods = useCardMethods('ai_plan', activeSection === 'plans' ? userId : undefined);
  const reloadPackMethods = packMethods.reload;
  const reloadPlanMethods = planMethods.reload;
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  const [paymentReturn, setPaymentReturn] = useState<PaymentReturnView | null>(null);
  const [cardCancel, setCardCancel] = useState<CardCancelStep>('idle');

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

  // The return effect below starts once per sign-in and must survive re-renders: the router hands out a
  // new `navigate` whenever the address changes, and that effect itself changes the address. It reads the
  // page's current helpers through this ref instead of listing them as dependencies.
  const latest = useRef({ addToast, loadAll, navigate, t, reloadPackMethods, reloadPlanMethods });
  latest.current = { addToast, loadAll, navigate, t, reloadPackMethods, reloadPlanMethods };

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
  // admin/worker fulfills it (same manual flow as subscribing to a plan below).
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
      // The database refuses a manual request while a card plan is active with a token, not a sentence:
      // the page words it (the choice may also have changed since the methods were read).
      const message: string = err?.message || '';
      if (message.includes(ALREADY_SUBSCRIBED_BY_CARD)) {
        addToast(t('payAlreadySubscribedByCard'), 'error');
        reloadPlanMethods();
      } else {
        addToast(message || 'Não foi possível registar o pedido.', 'error');
      }
    } finally {
      setSubscribingId(null);
    }
  };

  const formatDate = (iso: string | null) => (iso === null ? '' : new Date(iso).toLocaleDateString(localeTag(language)));

  const buyPack = (pkg: CreditPackage) => {
    const quote = cardQuoteFor(packMethods.methods, pkg.id);
    if (quote === undefined) {
      void handleRequestPurchase(pkg);
      return;
    }
    setSheet({
      purpose: 'credit_pack',
      itemId: pkg.id,
      itemLabel: pkg.name,
      priceLabel: formatPrice(quote.amount_minor, quote.currency),
      pendingRequestNote: pendingPurchaseRequest?.package_id === pkg.id,
      onChooseManual: () => handleRequestPurchase(pkg),
    });
  };

  const subscribeTo = (plan: AiPlan) => {
    const quote = cardQuoteFor(planMethods.methods, plan.id);
    if (quote === undefined) {
      void handleSubscribe(plan);
      return;
    }
    setSheet({
      purpose: 'ai_plan',
      itemId: plan.id,
      itemLabel: plan.name,
      priceLabel: formatPrice(quote.amount_minor, quote.currency),
      pendingRequestNote: usage?.pending_request?.plan_id === plan.id,
      // Card opens for a plan only while the current one has a few days left, and then replaces it.
      replaceNote: activeSubscription !== null,
      onChooseManual: () => handleSubscribe(plan),
    });
  };

  const handleCancelCardSubscription = async () => {
    setCardCancel('working');
    try {
      const done = await cancelCardSubscription(userId);
      addToast(t('payCancelDone').replace('{date}', formatDate(done.current_period_end ?? planMethods.methods?.subscription?.current_period_end ?? null)), 'info');
      reloadPlanMethods();
      setCardCancel('idle');
    } catch {
      setCardCancel('failed');
    }
  };

  // Back from the hosted checkout, or resuming one a sign-in interrupted: ask the server what happened.
  // The address only names OUR checkout id and nothing in it is believed as a result; success is
  // whatever the server's confirm says. The loop lives in paymentSettle.ts, outside React Query:
  // six confirms at most and no polling interval.
  useEffect(() => {
    if (!userId) return undefined;
    const stored = readPendingCheckout();
    const found = readPaymentReturn(window.location.search, stored);
    if (found === null) return undefined;
    latest.current.navigate('/credits', { replace: true });
    if (found.kind === 'cancelled') {
      forgetPendingCheckout();
      latest.current.addToast(latest.current.t('aiSubscriptionCheckoutCancelled'), 'info');
      return undefined;
    }
    let cancelled = false;
    let unknownToServer = false;
    setPaymentReturn({
      state: 'processing',
      purpose: stored?.checkoutId === found.checkoutId && stored.purpose === 'ai_plan' ? 'ai_plan' : 'credit_pack',
      supersededRequest: false,
    });
    void (async () => {
      const answer = await settleCheckout({
        confirm: async () => {
          try {
            return await confirmCardCheckout(found.checkoutId, userId);
          } catch (error) {
            if (error instanceof PaymentRequestError && error.code === 'not_found') unknownToServer = true;
            throw error;
          }
        },
        sleep: (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }),
        isCancelled: () => cancelled,
      });
      if (cancelled) return;
      if (answer === null) {
        if (unknownToServer) {
          // The server has never heard of this id: nothing will ever settle, so nothing is kept or shown.
          forgetPendingCheckout();
          setPaymentReturn(null);
        } else {
          setPaymentReturn((current) => (current === null ? null : { ...current, state: 'stillConfirming' }));
        }
        return;
      }
      forgetPendingCheckout();
      const { checkout } = answer;
      const purpose = checkout.purpose === 'ai_plan' ? 'ai_plan' : 'credit_pack';
      if (checkout.state !== 'completed') {
        setPaymentReturn({ state: checkout.state, purpose, supersededRequest: false });
        return;
      }
      latest.current.addToast(latest.current.t(purpose === 'ai_plan' ? 'aiSubscriptionCheckoutSuccess' : 'paySuccessPack'), 'success');
      // The toast says it; the card stays only to tell a member that a bank-transfer request was cancelled.
      setPaymentReturn(checkout.superseded_request ? { state: 'completed', purpose, supersededRequest: true } : null);
      latest.current.reloadPackMethods();
      latest.current.reloadPlanMethods();
      await latest.current.loadAll(true).catch(() => undefined);
    })();
    return () => { cancelled = true; };
  }, [userId]);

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
    const locale = language === 'pt' ? 'pt-PT' : language === 'fr' ? 'fr-FR' : language === 'es' ? 'es-ES' : 'en-US';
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
  }, [transactions, language]);
  const sevenDayUsage = usageChartData.reduce((total, day) => total + day.used, 0);

  const creditTools: ReadonlyArray<{ id: NonNullable<typeof activeSection>; label: string; icon: typeof Zap }> = [
    { id: 'plans', label: t('aiPlansSectionTitle'), icon: Zap },
    { id: 'credits', label: t('buyCredits'), icon: Wallet },
    { id: 'costs', label: t('creditsCosts'), icon: FileText },
    { id: 'usage', label: t('usageHistory'), icon: Activity },
    { id: 'purchases', label: t('purchaseHistory'), icon: Clock },
  ];

  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="max-w-3xl mx-auto px-1 sm:px-4 relative z-10">
        {/* Header */}
        {activeSection !== null ? (
          <PageHeader onBack={() => setActiveSection(null)} title={creditTools.find((tool) => tool.id === activeSection)?.label ?? t('aiCredits')} />
        ) : (
          <PageHeader backTo="/" title={t('aiCredits')} />
        )}
        {paymentReturn !== null && (
          <div className="mb-6">
            <PaymentReturnCard
              state={paymentReturn.state}
              purpose={paymentReturn.purpose}
              supersededRequest={paymentReturn.supersededRequest}
              onOpenSupport={() => openMessages(navigate, '/messages?type=admin')}
              onDismiss={() => setPaymentReturn(null)}
            />
          </div>
        )}
        {activeSection === null && (<>
        <p className="text-sm font-semibold text-muted-foreground mb-6">{t('creditsPageSubtitle')}</p>

        {(isLow || isPlanEndingSoon) && (
          <div className="flex items-center gap-3 p-4 bg-surface-2 border border-border rounded-sm mb-8">
            <AlertTriangle className="text-accent shrink-0" size={18} />
            <p className="m-0 text-sm font-semibold text-foreground">
              {isLow
                ? t('lowBalanceWarning')
                : `${t('aiPlanEndingSoonWarning')} ${planEndDate?.toLocaleDateString(language === 'pt' ? 'pt-PT' : language === 'fr' ? 'fr-FR' : language === 'es' ? 'es-ES' : 'en-US')}.`}
            </p>
          </div>
        )}

        <section className="mb-12 space-y-3">
          <div className="min-w-0 rounded-sm border border-border bg-surface p-5 sm:p-6">
            <div className="mb-6 flex items-start justify-between gap-4">
              <div>
                <div className="mb-1 flex items-center gap-2">
                  <BarChart3 size={17} className="text-accent" />
                  <h2 className="m-0 text-base font-bold text-foreground">{t('aiUsageChartTitle')}</h2>
                </div>
                <p className="m-0 text-xs font-semibold text-muted-foreground">{t('aiUsageChartSubtitle')}</p>
              </div>
              <div className="shrink-0 text-right">
                <p className="m-0 text-2xl font-black text-foreground">{sevenDayUsage}</p>
                <p className="m-0 text-xs font-bold text-muted-foreground">{t('aiUsage7Days')}</p>
              </div>
            </div>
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
          <div className="ui-card">
            <div className="ui-list-row">
              <Wallet className="ui-list-icon ui-list-icon--accent" aria-hidden="true" />
              <span className="ui-list-main ui-list-title">{t('currentBalanceLabel')}</span>
              <span className="ui-list-value">{loading ? '…' : balance}</span>
            </div>
            <div className="ui-list-row">
              <TrendingUp className="ui-list-icon" aria-hidden="true" />
              <span className="ui-list-main ui-list-title">{t('totalPurchased')}</span>
              <span className="ui-list-value">{loading ? '…' : purchasedCredits}</span>
            </div>
            <div className="ui-list-row">
              <Activity className="ui-list-icon" aria-hidden="true" />
              <span className="ui-list-main ui-list-title">{t('totalUsed')}</span>
              <span className="ui-list-value">{loading ? '…' : usedCredits}</span>
            </div>
          </div>
        </section>

        {/* Usage overview: session / week / advanced allowances, Claude-Code style — only
            meaningful for users on an actual plan. Without one (the default, since there's no
            free plan tier), usage is pay-as-you-go against the credit balance shown below, so
            these meters would just be three empty bars and are skipped entirely. */}
        {(loading || usage?.plan) && (
          <div className="mb-12">
            <div className="mb-4 flex items-center justify-between px-1">
              <h2 className="m-0 text-base font-bold text-foreground">{t('aiUsageSectionTitle')}</h2>
              {usage?.plan && (
                <span className="flex items-center gap-1.5 px-2 py-0.5 bg-accent/10 border border-accent/20 rounded-sm">
                  <span className="text-xs font-bold text-muted-foreground">{t('aiCurrentPlanLabel')}</span>
                  <span className="text-sm font-semibold text-foreground">{usage.plan.name}</span>
                </span>
              )}
            </div>
            {loading ? (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="space-y-3 rounded-sm border border-border bg-surface p-4">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-1.5 w-full" />
                    <Skeleton className="h-3 w-20" />
                  </div>
                ))}
              </div>
            ) : usage ? (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <UsageMeter
                  icon={<Zap size={15} />}
                  label={t('aiSessionUsageLabel')}
                  used={usage.session.used}
                  limit={usage.session.limit}
                  resetsAt={usage.session.resets_at}
                  resetLabel={t('aiUsageResetsAtPrefix')}
                  language={language}
                />
                <UsageMeter
                  icon={<Activity size={15} />}
                  label={t('aiWeekUsageLabel')}
                  used={usage.week.used}
                  limit={usage.week.limit}
                  resetsAt={usage.week.resets_at}
                  resetLabel={t('aiUsageResetsAtPrefix')}
                  language={language}
                />
                <UsageMeter
                  icon={<FileText size={15} />}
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

        <section className="mb-12">
          <h2 className="ui-list-heading">{t('hubYourTools')}</h2>
          <nav className="ui-card" aria-label={t('aiCredits')}>
            {creditTools.map((tool) => (
              <button key={tool.id} type="button" className="ui-list-row" onClick={() => setActiveSection(tool.id)}>
                <tool.icon className="ui-list-icon" aria-hidden="true" />
                <span className="ui-list-main ui-list-title">{tool.label}</span>
                <ChevronRight className="ui-list-chevron" aria-hidden="true" />
              </button>
            ))}
          </nav>
        </section>
        </>)}

        {/* Plans — monthly allowance, paid manually via the support chat */}
        {activeSection === 'plans' && <div className="pb-32">
          <div className="mb-6 px-1">
            <h2 className="m-0 text-xl font-bold text-foreground">{t('aiPlansSectionTitle')}</h2>
            <p className="m-0 mt-1 text-sm font-semibold text-muted-foreground">{t('aiPlansSectionSubtitle')}</p>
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
                  onClick={() => openMessages(navigate, '/messages?type=admin')}
                  className="px-3 py-2 bg-cta text-cta-foreground border border-cta rounded-sm text-xs font-semibold hover:opacity-90 transition-all flex items-center gap-1.5"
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
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="bg-surface border border-border rounded-sm p-8 space-y-4">
                  <Skeleton className="h-5 w-24" />
                  <Skeleton className="h-8 w-20" />
                  <Skeleton className="h-10 w-full rounded-sm" />
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {plans.map((plan) => {
                const isCurrent = currentPlanId === plan.id;
                const isFree = plan.is_default || plan.price_amount <= 0;
                const perks = (language === 'en' ? plan.perks_en : plan.perks_pt)?.split('\n').filter(Boolean) ?? [];
                // While a plan is paid by card there is nothing to subscribe to by hand, on any plan: the
                // database would refuse it, and a second subscription is never what the member wants.
                const cardSubscription = planMethods.methods?.subscription;
                const cardActive = cardSubscription?.card_active === true;
                const managesCardPlan = cardActive && cardSubscription.plan_id === plan.id;
                const hideSubscribe = cardActive && !isFree && !isCurrent;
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

                    {managesCardPlan && (
                      <div className="mt-auto mb-2 space-y-2">
                        <p className="m-0 text-xs font-semibold text-muted-foreground">
                          {cardSubscription.cancel_at_period_end
                            ? t('payCancelledNotice').replace('{date}', formatDate(cardSubscription.current_period_end))
                            : t('payCardActiveNotice')}
                        </p>
                        {!cardSubscription.cancel_at_period_end && (
                          <>
                            <p className="m-0 text-xs font-semibold text-muted-foreground">{t('aiRenewsOrEndsAt')}: {formatDate(cardSubscription.current_period_end)}</p>
                            {cardCancel === 'idle' || cardCancel === 'failed' ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setCardCancel('confirming')}
                                  className="flex min-h-11 w-full items-center justify-center gap-2 rounded-sm border border-border bg-background px-4 py-3 text-xs font-semibold text-muted-foreground transition-all hover:text-foreground active:scale-95"
                                >
                                  {t('payCancelSubscription')}
                                </button>
                                {cardCancel === 'failed' && <p role="alert" className="m-0 text-xs font-semibold text-error">{t('payCancelFailed')}</p>}
                              </>
                            ) : (
                              <>
                                <p role="status" className="m-0 text-xs font-semibold text-foreground">{t('payCancelConfirm').replace('{date}', formatDate(cardSubscription.current_period_end))}</p>
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    onClick={() => void handleCancelCardSubscription()}
                                    disabled={cardCancel === 'working'}
                                    aria-busy={cardCancel === 'working'}
                                    className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-sm border border-cta bg-cta px-4 py-3 text-xs font-semibold text-cta-foreground transition-all hover:opacity-90 active:scale-95 disabled:opacity-50"
                                  >
                                    {cardCancel === 'working' && <Loader2 role="img" aria-label={t('payCancelSubscription')} className="animate-spin" size={14} />}
                                    {t('payCancelSubscription')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setCardCancel('idle')}
                                    disabled={cardCancel === 'working'}
                                    className="flex min-h-11 items-center justify-center rounded-sm border border-border bg-background px-4 py-3 text-xs font-semibold text-muted-foreground transition-all hover:text-foreground active:scale-95 disabled:opacity-50"
                                  >
                                    {t('cancel')}
                                  </button>
                                </div>
                              </>
                            )}
                          </>
                        )}
                      </div>
                    )}
                    {!hideSubscribe && (
                      <button
                        onClick={() => subscribeTo(plan)}
                        disabled={isFree || isCurrent || subscribingId !== null}
                        className={cn('w-full flex items-center justify-center gap-2 px-4 py-3 bg-cta text-cta-foreground border border-cta font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90 disabled:opacity-50', !managesCardPlan && 'mt-auto')}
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
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>}

        {/* Buy Credits — manual, paid via the support chat (same flow as the plans above) */}
        {activeSection === 'credits' && <div className="pb-32">
          <div className="mb-5 px-1 sm:flex sm:items-end sm:justify-between sm:gap-6">
            <div>
              <h2 className="m-0 text-xl font-bold text-foreground">{t('buyCredits')}</h2>
              <p className="m-0 mt-1 text-sm font-semibold text-muted-foreground">{t(packages.some((pkg) => cardQuoteFor(packMethods.methods, pkg.id) !== undefined) ? 'buyCreditsDesc' : 'buyCreditsDescManual')}</p>
            </div>
            <span className="mt-3 inline-flex shrink-0 items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 py-1 text-xs font-bold text-muted-foreground sm:mt-0">
              <Zap size={12} className="text-accent" />
              {packages.length} {t('aiCreditOptionsLabel')}
            </span>
          </div>

          {pendingPurchaseRequest && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between p-4 bg-surface-2 border border-border rounded-sm mb-6">
              <div className="flex items-center gap-3">
                <MessageSquare className="text-accent shrink-0" size={18} />
                <p className="text-sm font-semibold text-foreground">
                  {t('aiPendingRequestPrefix')} <span className="text-accent">{pendingPurchaseRequest.credits_amount} {t('creditsUnit')}</span> — {t('aiPendingRequestSuffix')}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => openMessages(navigate, '/messages?type=admin')}
                  className="px-3 py-2 bg-cta text-cta-foreground border border-cta rounded-sm text-xs font-semibold hover:opacity-90 transition-all flex items-center gap-1.5"
                >
                  <MessageSquare size={13} />
                  {t('aiGoToChat')}
                </button>
                <button
                  onClick={handleCancelPurchaseRequest}
                  disabled={cancellingPurchaseRequest}
                  className="px-3 py-2 bg-background border border-border rounded-sm text-xs font-semibold text-muted-foreground hover:text-foreground transition-all disabled:opacity-50 flex items-center gap-1.5"
                >
                  {cancellingPurchaseRequest ? <Loader2 size={13} className="animate-spin" /> : <X size={13} />}
                  {t('aiPlanCancelRequest')}
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="space-y-3 rounded-sm border border-border bg-surface p-4">
                  <Skeleton className="h-4 w-16" />
                  <Skeleton className="h-7 w-20" />
                  <Skeleton className="h-9 w-full rounded-sm" />
                </div>
              ))}
            </div>
          ) : packages.length === 0 ? (
            <div className="text-center p-12 bg-surface border border-border rounded-sm">
              <p className="text-muted-foreground text-sm font-semibold">{t('noPackagesAvailable')}</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {packages.map((pkg) => (
                <div
                  key={pkg.id}
                  className="group flex min-w-0 flex-col rounded-sm border border-border bg-surface p-4 transition-all hover:border-accent/40"
                >
                  <div className="mb-3 flex items-center gap-1.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border border-accent/20 bg-accent/10">
                      <Zap size={13} className="text-accent" />
                    </span>
                    <span className="truncate text-xs font-bold text-muted-foreground">{pkg.name}</span>
                  </div>

                  <div className="mb-4">
                    <p className="m-0 text-2xl font-black leading-none text-foreground">{pkg.credits_amount}</p>
                    <p className="m-0 mt-1 text-[11px] font-bold text-muted-foreground">{t('creditsUnit')}</p>
                  </div>

                  <div className="mb-3 mt-auto border-t border-border pt-3">
                    <p className="m-0 text-sm font-black text-foreground">{formatPrice(pkg.price_cents, pkg.currency)}</p>
                  </div>

                  <button
                    onClick={() => buyPack(pkg)}
                    disabled={requestingPackageId !== null}
                    className="flex w-full items-center justify-center gap-1.5 rounded-sm border border-cta bg-cta px-2 py-2 text-xs font-black text-cta-foreground transition-all hover:bg-cta-hover active:scale-[0.98] disabled:opacity-50"
                  >
                    {requestingPackageId === pkg.id ? (
                      <Loader2 className="animate-spin" size={13} />
                    ) : (
                      <Plus size={13} strokeWidth={3} />
                    )}
                    {t('buyNow')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>}

        {/* Cost per action */}
        {activeSection === 'costs' && (loading || costs.length > 0) && (
          <div className="pb-32">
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
        {activeSection === 'usage' && <div className="pb-32">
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
        </div>}

        {/* Purchase history */}
        {activeSection === 'purchases' && <div className="pb-32">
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
        </div>}
        {sheet !== null && <PaymentMethodSheet {...sheet} userId={userId} onClose={() => setSheet(null)} />}
      </div>
    </div>
  );
}

export default CreditsPage;
