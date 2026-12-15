import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { AlertTriangle, Check, ChevronRight, Copy, Loader2, Zap, Wallet, TrendingUp, Activity, FileText, Clock } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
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
import { useAiPurchase } from '../hooks/useAiPurchase';
import { localeTag } from '../lib/i18n/language';
import { forgetPendingCheckout, readPaymentReturn, readPendingCheckout } from '../lib/paymentReturn';
import { PAYMENT_RESUME_OFFSETS_MS, settleCheckout } from '../lib/paymentSettle';
import { PaymentRequestError, cancelCardSubscription, confirmCardCheckout } from '../lib/paymentsClient';
import { PaymentReturnCard, type PaymentReturnCardState } from '../components/payments/PaymentReturnCard';
import { useCardChoice } from '../components/payments/useCardChoice';
import { cardQuoteFor } from '../components/payments/useCardMethods';
import { getMyPaymentReferences, type PaymentReference } from '../lib/financeClient';
import { nativeBridge } from '../lib/nativeBridge';
import {
  getMyUsageStatus,
  getPlans,
  cancelMyRequest,
  formatResetClock,
  describePlanPrice,
  planIntervalLabel,
  currentPlanIdOf,
  LOW_CREDIT_BALANCE,
  LOW_PLAN_REMAINING_PERCENT,
  type AiUsageStatus,
  type AiPlan,
} from '../lib/aiUsageClient';
import { useScreenBack } from '../hooks/useGoBack';

const PLAN_ENDING_NOTICE_DAYS = 7;

const FEATURE_LABEL_KEYS: Record<string, string> = {
  glm_chat: 'featureGlmChat',
  gemini_generate: 'featureGenerate',
  gemini_vision: 'featureVision',
};

const STATUS_LABEL_KEYS: Record<string, string> = {
  completed: 'statusCompleted',
  pending: 'statusPending',
  expired: 'statusExpired',
  failed: 'statusFailed',
  refunded: 'statusRefunded',
};

const CHART_DAYS = 7;

/**
 * The page is a list and a screen per row, as Settings is (the owner, 2026-11-01): your numbers, your use of
 * the AI, then the tools — each row opens its own screen, addressed by ?section= so Back returns to the list
 * and any page can link straight to one. A plan opens a screen of its own (?section=plan&plan=<id>).
 */
const SCREENS = ['plans', 'plan', 'credits', 'costs', 'usage', 'purchases'] as const;
type Screen = typeof SCREENS[number];
// The plans and the credit packs are bought on the website only (the owner, 2026-10-31: "O pagamento deve continuar no site"):
// the native app shows the plan, the balance and the usage, and sells nothing — the stores' rule for digital goods. Its list
// has no such rows and a link to one of those screens lands on the list. No text points at the site.
const SCREENS_THAT_SELL: readonly Screen[] = ['plans', 'plan', 'credits'];
const SCREENS_WITHOUT_SALES = SCREENS.filter((screen) => !SCREENS_THAT_SELL.includes(screen));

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
  const native = nativeBridge() !== null;
  const [section, openSection] = useSectionScreen(native ? SCREENS_WITHOUT_SALES : SCREENS);
  const screenBack = useScreenBack();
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
  const [references, setReferences] = useState<PaymentReference[]>(() => cached?.references || []);
  const [loading, setLoading] = useState(() => !cached);
  const [cancellingPurchaseRequest, setCancellingPurchaseRequest] = useState(false);
  const [cancellingRequest, setCancellingRequest] = useState(false);
  const userId = session?.user.id;
  // Which packs and plans can be paid by card is asked beside the page's own loading and only on the
  // screen that sells them: a failure is "card closed" and the screen stays today's manual-only one, so
  // nothing here waits, shows a skeleton or reports an error.
  const packChoice = useCardChoice('credit_pack', section === 'credits' ? userId : undefined);
  const planChoice = useCardChoice('ai_plan', section === 'plan' ? userId : undefined);
  const reloadPackMethods = packChoice.reload;
  const reloadPlanMethods = planChoice.reload;
  const [paymentReturn, setPaymentReturn] = useState<PaymentReturnView | null>(null);
  const [cardCancel, setCardCancel] = useState<CardCancelStep>('idle');
  // The cancel steps swap controls in place; focus follows the member to the next one instead of dropping to the page.
  const cancelOpenButton = useRef<HTMLButtonElement>(null);
  const cancelQuestion = useRef<HTMLParagraphElement>(null);
  const cancelStepBefore = useRef<CardCancelStep>('idle');

  const loadAll = useCallback(async (force = false) => {
    if (force) await queryClient.invalidateQueries({ queryKey: dashboardKey });
    const snapshot = await queryClient.fetchQuery({
      ...sensitiveQueryOptions(),
      queryKey: dashboardKey,
      queryFn: async () => {
        const [w, tx, p, pkgs, c, u, pl, pr, refs] = await Promise.all([
          getWallet(), getTransactions(), getPurchases(), getPackages(),
          getCosts(), getMyUsageStatus(), getPlans(), getMyPendingPurchaseRequest(), getMyPaymentReferences(),
        ]);
        return { wallet: w, transactions: tx, purchases: p, packages: pkgs, costs: c, usage: u, plans: pl, pendingPurchaseRequest: pr, references: refs };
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
    setReferences(snapshot.references ?? []);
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

  // What choosing a pack or a plan by bank transfer does (records the request and opens support) is the shared hook's —
  // the chat's buy modal calls the very same one. Paying by card is the method sheet below.
  const { busyId, requestPurchase, subscribe } = useAiPurchase(() => loadAll(true), reloadPlanMethods);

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

  const formatDate = (iso: string | null) => (iso === null ? '' : new Date(iso).toLocaleDateString(localeTag(language)));

  // The return effect below starts once per sign-in and must survive re-renders: the router hands out a
  // new `navigate` whenever the address changes, and that effect itself changes the address. It reads the
  // page's current helpers through this ref instead of listing them as dependencies.
  const latest = useRef({ addToast, loadAll, navigate, t, reloadPackMethods, reloadPlanMethods });
  latest.current = { addToast, loadAll, navigate, t, reloadPackMethods, reloadPlanMethods };

  // Back from the hosted checkout, or resuming one a sign-in interrupted: ask the server what happened.
  // The address only names OUR checkout id and nothing in it is believed as a result; success is
  // whatever the server's confirm says. The loop lives in paymentSettle.ts, outside React Query:
  // six confirms at most and no polling interval. The native app sells nothing, so no card payment starts there and
  // none is settled there: a return address that reaches the app is left alone, and nothing is asked of the server.
  useEffect(() => {
    if (!userId || native) return undefined;
    const stored = readPendingCheckout();
    const found = readPaymentReturn(window.location.search, stored);
    if (found === null) return undefined;
    latest.current.navigate('/credits', { replace: true });
    // Only the hosted page's own return link says the member was there and may have paid. A stored entry
    // found without it (a sign-in dropped the query, or he pressed Back without paying) and a cancel link
    // prove nothing: the server is asked once and, unless it already knows an outcome, nothing is promised.
    const cameFromHostedPage = found.kind === 'return' && !found.fromStorage;
    let cancelled = false;
    let unknownToServer = false;
    if (cameFromHostedPage) {
      setPaymentReturn({
        state: 'processing',
        purpose: stored?.checkoutId === found.checkoutId && stored.purpose === 'ai_plan' ? 'ai_plan' : 'credit_pack',
        supersededRequest: false,
      });
    }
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
        offsetsMs: cameFromHostedPage ? undefined : PAYMENT_RESUME_OFFSETS_MS,
      });
      if (cancelled) return;
      // The member chose "cancel" on the hosted page and the server has no payment to show for it: he is told so
      // without a claim about money (the address alone never decides whether anything was charged).
      const cancelledWithoutPayment = found.kind === 'cancelled'
        && (answer === null || answer.checkout.state === 'expired' || answer.checkout.state === 'failed');
      if (cancelledWithoutPayment) {
        forgetPendingCheckout();
        latest.current.addToast(latest.current.t('aiSubscriptionCheckoutCancelled'), 'info');
        return;
      }
      if (answer === null) {
        // Not asked again by a reload: the sweeper finishes a paid checkout without anyone watching.
        forgetPendingCheckout();
        // An unknown id will never settle, and a resumed one gave no sign that anything was paid: nothing is shown.
        setPaymentReturn((current) => (current === null || unknownToServer ? null : { ...current, state: 'stillConfirming' }));
        return;
      }
      forgetPendingCheckout();
      const { checkout } = answer;
      // Hosted returns always land on /credits; service_booking is settled only when HandyPay confirm completed.
      const purpose = checkout.purpose === 'ai_plan'
        ? 'ai_plan'
        : checkout.purpose === 'service_booking'
          ? 'service_booking'
          : 'credit_pack';
      if (checkout.state !== 'completed') {
        setPaymentReturn({
          state: checkout.state,
          purpose: purpose === 'service_booking' ? 'credit_pack' : purpose,
          supersededRequest: false,
        });
        return;
      }
      latest.current.addToast(
        latest.current.t(
          purpose === 'ai_plan'
            ? 'aiSubscriptionCheckoutSuccess'
            : purpose === 'service_booking'
              ? 'bookingConfirmedTitle'
              : 'paySuccessPack',
        ),
        'success',
      );
      // The toast says it; the card stays only to tell a member that a bank-transfer request was cancelled.
      setPaymentReturn(
        checkout.superseded_request
          ? { state: 'completed', purpose: purpose === 'service_booking' ? 'credit_pack' : purpose, supersededRequest: true }
          : null,
      );
      latest.current.reloadPackMethods();
      latest.current.reloadPlanMethods();
      await latest.current.loadAll(true).catch(() => undefined);
    })();
    return () => { cancelled = true; };
  }, [userId, native]);

  const buyPack = (pkg: CreditPackage) => void packChoice.choose({
    itemId: pkg.id,
    itemLabel: pkg.name,
    pendingRequestNote: pendingPurchaseRequest?.package_id === pkg.id,
    onChooseManual: () => requestPurchase(pkg),
  });

  const subscribeTo = (plan: AiPlan) => void planChoice.choose({
    itemId: plan.id,
    itemLabel: plan.name,
    // What the card charges every period until the member cancels is said before he commits to it.
    periodLabel: planIntervalLabel(plan, t),
    pendingRequestNote: usage?.pending_request?.plan_id === plan.id,
    // Card opens for a plan only while the current one has a few days left, and then replaces it.
    replaceNote: activeSubscription !== null,
    onChooseManual: () => subscribe(plan),
  });

  useEffect(() => {
    const before = cancelStepBefore.current;
    cancelStepBefore.current = cardCancel;
    if (cardCancel === 'confirming') cancelQuestion.current?.focus();
    else if ((cardCancel === 'idle' || cardCancel === 'failed') && (before === 'confirming' || before === 'working')) cancelOpenButton.current?.focus();
  }, [cardCancel]);

  const handleCancelCardSubscription = async () => {
    setCardCancel('working');
    try {
      const done = await cancelCardSubscription(userId);
      addToast(t('payCancelDone').replace('{date}', formatDate(done.current_period_end ?? planChoice.methods?.subscription?.current_period_end ?? null)), 'info');
      reloadPlanMethods();
      setCardCancel('idle');
    } catch {
      setCardCancel('failed');
    }
  };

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

  const locale = language === 'pt' ? 'pt-PT' : language === 'fr' ? 'fr-FR' : language === 'es' ? 'es-ES' : language === 'sw' ? 'sw' : 'en-US';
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
    && balance < LOW_CREDIT_BALANCE
    && (!activeSubscription || planAllowanceIsLow);
  const planEndDate = activeSubscription ? new Date(activeSubscription.current_period_end) : null;
  const planDaysRemaining = planEndDate
    ? Math.ceil((planEndDate.getTime() - Date.now()) / (24 * 60 * 60 * 1000))
    : null;
  const isPlanEndingSoon = !loading
    && planDaysRemaining !== null
    && planDaysRemaining >= 0
    && planDaysRemaining <= PLAN_ENDING_NOTICE_DAYS;
  const currentPlanId = currentPlanIdOf(usage);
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

  /** "Semana:" → "Semana": the prefixes were written to sit before a number. */
  const unprefixed = (text: string) => text.replace(/:\s*$/, '');

  /** The reference of the waiting plan (HP-) or pack (HK-), when the database hands them out (20261106170000). */
  const planReference = references.find((r) => r.kind === 'plan')?.reference ?? null;
  const packReference = pendingPurchaseRequest?.reference ?? references.find((r) => r.kind === 'credits')?.reference ?? null;
  const copyReference = (reference: string) => {
    navigator.clipboard?.writeText(reference).then(() => addToast(t('finCopied'), 'success')).catch(() => {});
  };

  /** Somebody asked for a plan or a pack and is waiting for support: the reference to transfer with, where to go, and how to withdraw. */
  const pendingNotice = (what: React.ReactNode, withdraw: () => void, withdrawing: boolean, reference: string | null) => (
    <div className="ui-card">
      <div className="ui-list-row ui-list-notice">
        <span className="ui-list-main ui-list-desc">{t('aiPendingRequestPrefix')} <strong className="text-foreground">{what}</strong> — {t('aiPendingRequestSuffix')}</span>
      </div>
      {reference && (
        <div className="ui-list-row" data-testid="credits-transfer-reference">
          <span className="ui-list-main">
            <span className="ui-list-desc">{t('aiTransferReference')}</span>
            <span className="ui-list-title font-mono tracking-wider">{reference}</span>
            <span className="ui-list-desc">{t('finReferenceHint')}</span>
          </span>
          <button type="button" onClick={() => copyReference(reference)} className="ui-control" title={t('copyText')} aria-label={t('copyText')}>
            <Copy size={16} />
          </button>
        </div>
      )}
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
          : <PageHeader showOnMobile onBack={() => screenBack(backFromScreen)} title={screenTitles[view]} />}

        {paymentReturn !== null && (
          <PaymentReturnCard
            state={paymentReturn.state}
            purpose={paymentReturn.purpose}
            supersededRequest={paymentReturn.supersededRequest}
            onOpenSupport={() => openMessages(navigate, '/messages?type=admin')}
            onDismiss={() => setPaymentReturn(null)}
          />
        )}

        {view === null && (
          <div className="ui-list-page">
            <p className="ui-page-lead text-sm font-semibold text-muted-foreground">{t('creditsPageSubtitle')}</p>
            <Link to="/panfilo" className="text-sm font-black text-accent">PANFILO.ai</Link>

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
                <button type="button" className="ui-list-row" onClick={() => openSection(native ? 'usage' : 'credits')}>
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

            {/* Usage overview: session / week / advanced allowances (the allowance layer) — only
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
                {!native && <ToolRow icon={Zap} label={t('aiPlansSectionTitle')} value={usage?.plan?.name} onClick={() => openSection('plans')} />}
                {!native && <ToolRow icon={Wallet} label={t('buyCredits')} onClick={() => openSection('credits')} />}
                <ToolRow icon={FileText} label={t('creditsCosts')} onClick={() => openSection('costs')} />
                <ToolRow icon={Activity} label={t('usageHistory')} onClick={() => openSection('usage')} />
                <ToolRow icon={Clock} label={t('purchaseHistory')} onClick={() => openSection('purchases')} />
              </nav>
            </section>
          </div>
        )}

        {/* Plans — monthly allowance, paid by card or manually via the support chat */}
        {view === 'plans' && (
          <>
            <p className="mb-4 text-sm font-semibold text-muted-foreground">{t('aiPlansSectionSubtitle')}</p>
            {pendingRequest && pendingNotice(pendingRequest.plan_name, handleCancelRequest, cancellingRequest, planReference)}
            {loading ? <RowsSkeleton /> : (
              <nav className="ui-card" aria-label={t('aiPlansSectionTitle')}>
                {plans.map((plan) => (
                  <button key={plan.id} type="button" className="ui-list-row" onClick={() => openSection('plan', { plan: plan.id })}>
                    <Zap className="ui-list-icon" aria-hidden />
                    <span className="ui-list-main">
                      <span className="ui-list-title">{plan.name}</span>
                      <span className="ui-list-desc">{describePlanPrice(plan, t)}</span>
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
          // While a plan is paid by card there is nothing to subscribe to by hand, on any plan: the database
          // would refuse it, and a second subscription is never what the member wants.
          const cardSubscription = planChoice.methods?.subscription;
          const cardActive = cardSubscription?.card_active === true;
          const managesCardPlan = cardActive && cardSubscription.plan_id === plan.id;
          const hideSubscribe = cardActive && !isFree && !isCurrent;
          // Another plan's page says why Subscribe is gone and how to switch, instead of ending in blank space.
          const otherCardPlan = hideSubscribe && !managesCardPlan;
          return (
            <>
              <div className="ui-card">
                <div className="ui-list-row">
                  <span className="ui-list-main">
                    <span className="ui-list-title">{describePlanPrice(plan, t)}</span>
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

              {managesCardPlan && (
                <div className="ui-card">
                  <div className="ui-row">
                    <p className="ui-row-desc">
                      {cardSubscription.cancel_at_period_end
                        ? t('payCancelledNotice').replace('{date}', formatDate(cardSubscription.current_period_end))
                        : t('payCardActiveNotice')}
                    </p>
                  </div>
                  {!cardSubscription.cancel_at_period_end && (
                    <>
                      <div className="ui-row">
                        <p className="ui-row-desc">{t('payRenewsOn').replace('{date}', formatDate(cardSubscription.current_period_end))}</p>
                      </div>
                      {cardCancel === 'idle' || cardCancel === 'failed' ? (
                        <div className="ui-row ui-row--actions">
                          <button ref={cancelOpenButton} type="button" onClick={() => setCardCancel('confirming')} className="ui-pill">{t('payCancelSubscription')}</button>
                          {cardCancel === 'failed' && <p role="alert" className="ui-row-desc text-error">{t('payCancelFailed')}</p>}
                        </div>
                      ) : (
                        <>
                          <div className="ui-row">
                            {/* Focus lands here when the question appears, which is what a screen reader announces. */}
                            <p ref={cancelQuestion} tabIndex={-1} className="ui-row-desc focus:outline-none">{t('payCancelConfirm').replace('{date}', formatDate(cardSubscription.current_period_end))}</p>
                          </div>
                          <div className="ui-row ui-row--actions">
                            <button
                              type="button"
                              onClick={() => void handleCancelCardSubscription()}
                              disabled={cardCancel === 'working'}
                              aria-busy={cardCancel === 'working'}
                              className="ui-pill ui-pill--primary disabled:opacity-60"
                            >
                              {cardCancel === 'working' && <Loader2 role="img" aria-label={t('payCancelSubscription')} className="animate-spin" size={14} />}
                              {t('payCancelSubscription')}
                            </button>
                            <button type="button" onClick={() => setCardCancel('idle')} disabled={cardCancel === 'working'} className="ui-pill disabled:opacity-60">{t('cancel')}</button>
                          </div>
                        </>
                      )}
                    </>
                  )}
                </div>
              )}

              {otherCardPlan && (
                <div className="ui-card">
                  <div className="ui-row">
                    <p className="ui-row-desc">
                      {t(cardSubscription.cancel_at_period_end ? 'payCardOtherPlanEnding' : 'payCardOtherPlanActive').replace('{date}', formatDate(cardSubscription.current_period_end))}
                    </p>
                  </div>
                </div>
              )}

              {!hideSubscribe && (
                <div className="ui-card">
                  <div className="ui-row ui-row--actions">
                    <button
                      type="button"
                      onClick={() => subscribeTo(plan)}
                      disabled={isFree || isCurrent || busyId !== null || planChoice.choosing}
                      className="ui-pill ui-pill--primary disabled:opacity-60"
                    >
                      {isCurrent ? t('aiPlanCurrentBadge') : isFree ? t('aiPlanFreeBadge') : t('aiPlanSubscribeButton')}
                    </button>
                  </div>
                </div>
              )}
            </>
          );
        })()}

        {view === 'plan' && !openedPlan && <RowsSkeleton />}

        {/* Buy Credits — by card or manually via the support chat (same choice as the plans above) */}
        {view === 'credits' && (
          <>
            <p className="mb-4 text-sm font-semibold text-muted-foreground">{t(packages.some((pkg) => cardQuoteFor(packChoice.methods, pkg.id) !== undefined) ? 'buyCreditsDesc' : 'buyCreditsDescManual')}</p>
            {pendingPurchaseRequest && pendingNotice(`${pendingPurchaseRequest.credits_amount} ${t('creditsUnit')}`, handleCancelPurchaseRequest, cancellingPurchaseRequest, packReference)}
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
                      onClick={() => buyPack(pkg)}
                      disabled={busyId !== null || packChoice.choosing}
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
        {packChoice.sheet}
        {planChoice.sheet}
      </div>
    </div>
  );
}

export default CreditsPage;
