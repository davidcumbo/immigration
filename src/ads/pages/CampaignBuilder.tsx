import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Monitor } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb, useDeliveryLive } from '../AdsManagerShell';
import { AdsApiError, rpc } from '../api';
import {
  centsToInput, contextLabel, COUNTRY_CODES, countryName, formatDate, formatMoney, formatTime, fromLocalInput, LANGUAGE_CODES, languageName, OBJECTIVES,
  parseMoneyToCents, placementLabel, toLocalInput,
} from '../format';
import { MultiSelect } from '../MultiSelect';
import { PlacementPreview, PREVIEW_PLACEMENTS } from '../PlacementPreview';
import { AdPreview, Card, Dialog, ErrorNote, Field, Notice, PageHeader, Spinner } from '../ui';
import { CreativeForm } from './Creatives';
import { AddFundsDialog } from './Billing';
import { Interpolate, useAdsT } from '../i18n';
import type { CampaignDetailData, CreativeRow } from '../types';

type Step = 'objective' | 'audience' | 'placements' | 'creative' | 'budget' | 'schedule' | 'review' | 'payment';
// Each step's label, title and intro are read through t() at render: builder.step.<key>.label|title|intro.
const STEPS: Array<{ key: Step }> = (
  ['objective', 'audience', 'placements', 'creative', 'budget', 'schedule', 'review', 'payment'] as const
).map((key) => ({ key }));

interface Form {
  name: string;
  objective: string;
  budgetType: 'LIFETIME' | 'DAILY';
  budget: string;
  start: string;
  end: string;
  placementMode: 'auto' | 'manual';
  placements: string[];
  billingEvent: 'CPM' | 'CPC';
  bid: string;
  frequency: number;
  destinations: string[];
  viewerCountries: string[];
  languages: string[];
  contexts: string[];
  engagedPageIds: string[];
  creativeIds: string[];
}

const EMPTY: Form = {
  name: '', objective: '', budgetType: 'DAILY', budget: '', start: '', end: '', placementMode: 'auto', placements: ['FEED'], billingEvent: 'CPM',
  bid: '', frequency: 3, destinations: [], viewerCountries: [], languages: [], contexts: [], engagedPageIds: [], creativeIds: [],
};

function toDraft(form: Form, bookable: string[]): Record<string, unknown> {
  const targeting: Record<string, string[]> = {};
  if (form.destinations.length) targeting.destination_countries = form.destinations;
  if (form.viewerCountries.length) targeting.current_countries = form.viewerCountries;
  if (form.languages.length) targeting.languages = form.languages;
  if (form.contexts.length) targeting.contexts = form.contexts;
  if (form.engagedPageIds.length) targeting.engaged_page_ids = form.engagedPageIds;
  return {
    name: form.name.trim(),
    objective: form.objective || null,
    budget_type: form.budgetType,
    budget_cents: parseMoneyToCents(form.budget),
    start_at: fromLocalInput(form.start),
    end_at: fromLocalInput(form.end),
    ad_set: {
      // AUTO keeps no list: the server follows every placement as it opens (Advantage+-style), so a
      // campaign built today also reaches Stories or Search the day they launch.
      placement_mode: form.placementMode === 'auto' ? 'AUTO' : 'MANUAL',
      placements: form.placementMode === 'auto' ? [] : form.placements.filter((p) => bookable.includes(p)),
      billing_event: form.billingEvent,
      bid_cents: parseMoneyToCents(form.bid),
      frequency_cap_per_day: form.frequency,
      targeting,
    },
    creative_ids: form.creativeIds,
  };
}

function fromDetail(d: CampaignDetailData, bookable: string[]): Form {
  const t = d.ad_set?.targeting ?? {};
  const placements = d.ad_set?.placements?.length ? d.ad_set.placements : bookable;
  // The stored mode decides; a set saved before modes existed is AUTO when it listed everything bookable.
  const auto = d.ad_set?.placement_mode
    ? d.ad_set.placement_mode === 'AUTO'
    : bookable.length > 0 && placements.length === bookable.length && bookable.every((p) => placements.includes(p));
  return {
    name: d.campaign.name === 'Untitled campaign' ? '' : d.campaign.name,
    objective: d.campaign.objective ?? '',
    budgetType: d.campaign.budget_type ?? 'DAILY',
    budget: centsToInput(d.campaign.budget_cents),
    start: toLocalInput(d.campaign.start_at),
    end: toLocalInput(d.campaign.end_at),
    placementMode: auto ? 'auto' : 'manual',
    placements,
    billingEvent: d.ad_set?.billing_event ?? 'CPM',
    bid: centsToInput(d.ad_set?.bid_cents),
    frequency: d.ad_set?.frequency_cap_per_day ?? 3,
    destinations: t.destination_countries ?? [],
    viewerCountries: t.current_countries ?? [],
    languages: t.languages ?? [],
    contexts: t.contexts ?? [],
    engagedPageIds: t.engaged_page_ids ?? [],
    creativeIds: d.creative_ids ?? [],
  };
}

// ── Local backup: survives a reload or a failed save, per account and campaign ───────────
interface Backup { form: Form; version: number | null; campaignId: string | null; at: number }
const backupKey = (accountId: string, campaignId: string | null) => `himmih-ads-draft-v2:${accountId}:${campaignId ?? 'new'}`;
function readBackup(key: string): Backup | null {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) as Backup : null;
    return parsed && Array.isArray(parsed.form?.destinations) ? parsed : null;
  } catch {
    return null;
  }
}
function writeBackup(key: string, backup: Backup): void {
  try { window.localStorage.setItem(key, JSON.stringify(backup)); } catch { /* storage full or blocked: server autosave still runs */ }
}
function clearBackup(key: string): void {
  try { window.localStorage.removeItem(key); } catch { /* ignore */ }
}

function Advanced({ children }: { children: ReactNode }) {
  const { t } = useAdsT();
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-5 border-t border-ads-border pt-4">
      <button type="button" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ads-text-2 hover:text-ads-text" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />{t('builder.advanced')}
      </button>
      {open && <div className="mt-4">{children}</div>}
    </div>
  );
}

function SummaryRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2">
      <dt className="text-ads-muted">{label}</dt>
      <dd className="text-right font-semibold text-ads-text">{value}</dd>
    </div>
  );
}

export function CampaignBuilder() {
  const { id } = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const { account, bootstrap, refreshSummary, summary } = useAds();
  const linkedPage = summary?.account.business_page ?? null;
  const { t, tn, language, locale } = useAdsT();
  const deliveryLive = useDeliveryLive();
  const detail = useRpc<CampaignDetailData>('ads_get_campaign', account && id ? { p_account_id: account.id, p_campaign_id: id } : null);
  const creatives = useRpc<CreativeRow[]>('ads_list_creatives', account ? { p_account_id: account.id } : null);

  const initialStep = STEPS.find((s) => s.key === search.get('step') && s.key !== 'payment')?.key ?? 'objective';
  const [form, setForm] = useState<Form>(EMPTY);
  const [step, setStep] = useState<Step>(initialStep);
  const [ready, setReady] = useState(!id);
  const [restored, setRestored] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error' | 'conflict'>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [creativeDialog, setCreativeDialog] = useState(false);
  const [fundsOpen, setFundsOpen] = useState(false);
  const [submitResult, setSubmitResult] = useState<{ status: string; total_cents: number; shortfall_cents: number } | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [previewCreativeId, setPreviewCreativeId] = useState<string | null>(null);

  const campaignId = useRef<string | null>(id ?? null);
  const version = useRef<number | null>(null);
  const initialized = useRef(false);
  const saveTimer = useRef<number | undefined>(undefined);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const formRef = useRef(form);
  formRef.current = form;
  const stepRef = useRef(step);
  stepRef.current = step;

  const tier = account?.tier ?? 'basic';
  const placements = bootstrap?.config.placements ?? [];
  const bookable = useMemo(() => placements.filter((p) => p.bookable).map((p) => p.code), [placements]);
  const contexts = bootstrap?.config.contexts ?? [];
  const settings = bootstrap?.config.settings ?? {};
  const bidFloor = Number(form.billingEvent === 'CPC' ? settings['billing.cpc_floor_cents'] ?? 10 : settings['billing.cpm_floor_cents'] ?? 150);
  const minDaily = Number(settings['billing.min_daily_budget_cents'] ?? 500);
  // Names come from Intl in the reader's language, so the lists are rebuilt (and re-sorted by
  // that language's collation) when the language changes.
  const countryOptions = useMemo(() => COUNTRY_CODES.map((c) => ({ value: c, label: countryName(c) })).sort((a, b) => a.label.localeCompare(b.label, locale)), [language, locale]);
  const languageOptions = useMemo(() => LANGUAGE_CODES.map((c) => ({ value: c, label: languageName(c) })).sort((a, b) => a.label.localeCompare(b.label, locale)), [language, locale]);
  useCrumb(form.name.trim() || (id ? t('builder.editTitle') : t('builder.newCrumb')));

  // Opened from HIMMIH Business (`?account=…`): wait until that account is the selected one.
  const wantedAccount = search.get('account');
  const waitingForAccount = Boolean(wantedAccount && bootstrap?.accounts.some((a) => a.id === wantedAccount) && account?.id !== wantedAccount);

  // Initial load: server draft, or a newer local backup of unsaved edits on top of it.
  useEffect(() => {
    if (initialized.current || !account || !bootstrap || waitingForAccount) return;
    if (id) {
      if (!detail.data) return;
      version.current = detail.data.campaign.version;
      const backup = readBackup(backupKey(account.id, id));
      if (backup && backup.version === detail.data.campaign.version) {
        setForm(backup.form);
        setRestored(true);
      } else {
        setForm(fromDetail(detail.data, bookable));
        if (backup) clearBackup(backupKey(account.id, id));
      }
    } else {
      const backup = readBackup(backupKey(account.id, null));
      if (backup) {
        setForm(backup.form);
        setRestored(true);
      } else {
        setForm({ ...EMPTY, placements: bookable });
      }
    }
    initialized.current = true;
    setReady(true);
  }, [account, bootstrap, id, detail.data, bookable, waitingForAccount]);

  // "Promote with HIMMIH Ads" from a HIMMIH Talent job (`?job=…`): the database checks that this
  // account belongs to the job's organization and that the person may write campaigns here, and
  // returns public job facts only. A new, empty campaign is prefilled once (then saved like any edit).
  const [jobRef, setJobRef] = useState<{ id: string; title: string; organization: string; country_code: string; path: string } | null>(null);
  const jobParam = search.get('job');
  useEffect(() => {
    if (id || !ready || !account || !jobParam || !/^[0-9a-f-]{36}$/i.test(jobParam) || jobRef) return;
    let alive = true;
    rpc<{ id: string; title: string; organization: string; country_code: string; path: string }>('ads_talent_job_reference', { p_account_id: account.id, p_job_id: jobParam })
      .then((ref) => {
        if (!alive || !ref) return;
        setJobRef(ref);
        setForm((current) => (current.name || current.objective ? current : {
          ...current,
          name: t('builder.jobName', { title: ref.title }).slice(0, 120),
          objective: 'TRAFFIC',
          destinations: ref.country_code ? [ref.country_code] : current.destinations,
        }));
      })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [id, ready, account, jobParam, jobRef, t]);
  const jobUrl = jobRef ? `${window.location.origin.replace('://ads.', '://')}${jobRef.path}` : '';

  // "Promote post" from HIMMIH social (`?post=…`): database checks author/page ownership; prefills POST_ENGAGEMENT.
  const [postRef, setPostRef] = useState<{ id: string; title: string; path: string; has_image: boolean } | null>(null);
  const postParam = search.get('post');
  const promoteMarked = useRef(false);
  useEffect(() => {
    if (id || !ready || !account || !postParam || !/^[0-9a-f-]{36}$/i.test(postParam) || postRef) return;
    let alive = true;
    rpc<{ id: string; title: string; path: string; has_image: boolean }>('ads_post_promote_reference', { p_account_id: account.id, p_post_id: postParam })
      .then((ref) => {
        if (!alive || !ref) return;
        setPostRef(ref);
        setForm((current) => (current.name || current.objective ? current : {
          ...current,
          name: t('builder.postName', { title: ref.title || t('builder.postFallback') }).slice(0, 120),
          objective: 'POST_ENGAGEMENT',
        }));
      })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [id, ready, account, postParam, postRef, t]);
  const postUrl = postRef ? `${window.location.origin.replace('://ads.', '://')}${postRef.path}` : '';

  const save = useCallback(async (): Promise<boolean> => {
    if (!account) return false;
    if (inFlight.current) await inFlight.current;
    const run = (async () => {
      setSaveState('saving');
      setSaveError(null);
      const snapshot = formRef.current;
      try {
        const result = await rpc<{ id: string; version: number }>('ads_save_campaign', {
          p_account_id: account.id, p_campaign_id: campaignId.current, p_expected_version: version.current, p_draft: toDraft(snapshot, bookable),
        });
        const wasNew = !campaignId.current;
        campaignId.current = result.id;
        version.current = result.version;
        setSaveState('saved');
        setSavedAt(new Date());
        const key = backupKey(account.id, result.id);
        if (formRef.current === snapshot) clearBackup(key);
        else writeBackup(key, { form: formRef.current, version: result.version, campaignId: result.id, at: Date.now() });
        if (wasNew) {
          clearBackup(backupKey(account.id, null));
          // Keep ?post= on the first save URL so a reload still shows the promote banner; step resumes here.
          const stepQ = stepRef.current === 'payment' ? 'review' : stepRef.current;
          const postQ = postParam && /^[0-9a-f-]{36}$/i.test(postParam) ? `&post=${encodeURIComponent(postParam)}` : '';
          navigate(`/campaigns/${result.id}/edit?step=${stepQ}${postQ}`, { replace: true });
          if (postParam && !promoteMarked.current) {
            promoteMarked.current = true;
            void rpc('ads_mark_campaign_promote_post', { p_account_id: account.id, p_campaign_id: result.id }).catch(() => undefined);
          }
        }
        return true;
      } catch (err) {
        if (err instanceof AdsApiError && err.status === 409) setSaveState('conflict');
        else {
          setSaveState('error');
          setSaveError(err instanceof Error ? err.message : t('builder.saveFailed'));
        }
        return false;
      }
    })();
    inFlight.current = run;
    try {
      return await run;
    } finally {
      if (inFlight.current === run) inFlight.current = null;
    }
  }, [account, navigate, bookable, t, postParam]);

  // Autosave: every edit is backed up locally at once and saved to the server shortly after.
  function update(patch: Partial<Form>) {
    setForm((current) => {
      const next = { ...current, ...patch };
      if (account) writeBackup(backupKey(account.id, campaignId.current), { form: next, version: version.current, campaignId: campaignId.current, at: Date.now() });
      return next;
    });
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => { void save(); }, 1500);
  }

  useEffect(() => () => window.clearTimeout(saveTimer.current), []);

  const days = useMemo(() => {
    const start = fromLocalInput(form.start);
    const end = fromLocalInput(form.end);
    if (!start || !end) return null;
    const d = Math.ceil((Date.parse(end) - Date.parse(start)) / 86_400_000);
    return d > 0 ? d : null;
  }, [form.start, form.end]);

  const total = useMemo(() => {
    const budget = parseMoneyToCents(form.budget);
    if (budget === null) return null;
    if (form.budgetType === 'LIFETIME') return budget;
    return days ? budget * days : null;
  }, [form.budget, form.budgetType, days]);

  const effectivePlacements = form.placementMode === 'auto' ? bookable : form.placements.filter((p) => bookable.includes(p));
  const selectedCreatives = (creatives.data ?? []).filter((c) => form.creativeIds.includes(c.id));
  // The review shows each chosen ad where this ad set will actually run, drawn as the app draws it.
  const previewPlacements = PREVIEW_PLACEMENTS.filter((code) => effectivePlacements.includes(code));
  const previewCreative = selectedCreatives.find((c) => c.id === previewCreativeId) ?? selectedCreatives[0];
  const bidCents = parseMoneyToCents(form.bid);
  const checklist: Array<[boolean, string, Step]> = [
    [Boolean(form.objective), t('builder.check.objective'), 'objective'],
    [effectivePlacements.length > 0, t('builder.check.placement'), 'placements'],
    [form.creativeIds.length > 0, t('builder.check.ad'), 'creative'],
    [total !== null && total > 0, t('builder.check.budget'), 'budget'],
    [bidCents !== null && bidCents >= bidFloor, t('builder.check.bid', { amount: formatMoney(bidFloor) }), 'budget'],
    [Boolean(form.start && form.end), t('builder.check.dates'), 'schedule'],
  ];

  async function submit() {
    if (!account) return;
    setSubmitting(true);
    setSubmitError(null);
    window.clearTimeout(saveTimer.current);
    try {
      if (!(await save()) || !campaignId.current) {
        setSubmitError(t('builder.saveBeforeSubmit'));
        return;
      }
      const result = await rpc<{ status: string; total_cents: number; shortfall_cents: number }>('ads_submit_campaign', {
        p_account_id: account.id, p_campaign_id: campaignId.current, p_expected_version: version.current,
      });
      clearBackup(backupKey(account.id, campaignId.current));
      setSubmitResult(result);
      setStep('payment');
      refreshSummary();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : t('builder.submitFailed'));
    } finally {
      setSubmitting(false);
    }
  }

  if (!account) return null;
  if (id && detail.loading && !detail.data) return <Spinner />;
  if (id && detail.error) return <ErrorNote message={detail.error} onRetry={detail.reload} />;
  if (!ready) return <Spinner />;
  if (id && detail.data && !['DRAFT', 'PENDING_PAYMENT', 'REJECTED'].includes(detail.data.campaign.status) && !submitResult) {
    return (
      <Card>
        <p className="text-sm text-ads-text-2">{t('builder.locked')}</p>
        <Link to={`/campaigns/${id}`} className="ads-btn-primary mt-4">{t('builder.openCampaign')}</Link>
      </Card>
    );
  }

  const stepIndex = STEPS.findIndex((s) => s.key === step);
  const current = STEPS[stepIndex];
  const goTo = (target: Step) => setStep(target);
  const next = () => goTo(STEPS[Math.min(stepIndex + 1, STEPS.length - 2)].key);
  const back = () => goTo(STEPS[Math.max(stepIndex - 1, 0)].key);
  const objectiveLabel = OBJECTIVES.find((o) => o.code === form.objective)?.label;

  const saveStatus = saveState === 'saving' ? t('builder.saving')
    : saveState === 'saved' && savedAt ? t('builder.savedAt', { time: formatTime(savedAt) })
      : saveState === 'error' ? (saveError || t('builder.notSavedYet'))
        : saveState === 'conflict' ? t('builder.changedElsewhere') : t('builder.autosave');

  return (
    <>
      <PageHeader title={id ? t('builder.editTitle') : t('campaigns.create')} description={<span aria-live="polite">{saveStatus}</span>}
        actions={<Link to={campaignId.current ? `/campaigns/${campaignId.current}` : '/campaigns'} className="ads-btn">{t('common.close')}</Link>} />

      <nav aria-label={t('builder.stepsAria')} className="ads-card mb-4 overflow-x-auto">
        <ol className="flex min-w-max">
          {STEPS.map((s, i) => {
            const done = i < stepIndex;
            const disabled = (s.key === 'payment' && !submitResult) || Boolean(submitResult && s.key !== 'payment');
            return (
              <li key={s.key} className="flex items-center">
                <button type="button" disabled={disabled} aria-current={step === s.key ? 'step' : undefined} onClick={() => goTo(s.key)}
                  className={`flex h-11 items-center gap-2 px-3 fs-13 font-semibold disabled:opacity-40 ${step === s.key ? 'text-ads-text' : 'text-ads-muted hover:text-ads-text'}`}>
                  <span className={`flex h-5 w-5 items-center justify-center rounded-full fs-11 ${step === s.key ? 'bg-ads-accent font-extrabold text-black' : done ? 'bg-ads-hover text-ads-text' : 'border border-ads-border'}`}>
                    {done ? <Check className="h-3 w-3" aria-hidden="true" /> : i + 1}
                  </span>
                  {t(`builder.step.${s.key}.label`)}
                </button>
                {i < STEPS.length - 1 && <ChevronRight className="h-3.5 w-3.5 text-ads-border-strong" aria-hidden="true" />}
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="mb-4 space-y-2 lg:hidden">
        <Notice icon={<Monitor className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}>{t('builder.bestOnLarge')}</Notice>
      </div>
      {restored && <div className="mb-4"><Notice tone="info">{t('builder.restored')}</Notice></div>}
      {jobRef && (
        <div className="mb-4">
          <Notice tone="info">
            <span className="block">{t('builder.jobBanner', { title: jobRef.title, organization: jobRef.organization })}</span>
            <span className="mt-2 flex flex-wrap items-center gap-2">
              <input readOnly value={jobUrl} aria-label={t('builder.jobLink')} className="ads-input min-w-0 flex-1" onFocus={(e) => e.currentTarget.select()} />
              <button type="button" className="ads-btn" onClick={() => { void navigator.clipboard?.writeText(jobUrl); }}>{t('builder.jobCopy')}</button>
            </span>
          </Notice>
        </div>
      )}
      {postRef && (
        <div className="mb-4">
          <Notice tone="info">
            <span className="block">{t('builder.postBanner', { title: postRef.title || t('builder.postFallback') })}</span>
            <span className="mt-2 flex flex-wrap items-center gap-2">
              <input readOnly value={postUrl} aria-label={t('builder.postLink')} className="ads-input min-w-0 flex-1" onFocus={(e) => e.currentTarget.select()} />
              <button type="button" className="ads-btn" onClick={() => { void navigator.clipboard?.writeText(postUrl); }}>{t('builder.jobCopy')}</button>
            </span>
          </Notice>
        </div>
      )}
      {saveState === 'conflict' && <div className="mb-4"><ErrorNote message={t('builder.conflict')} onRetry={() => window.location.reload()} /></div>}

      <div className="grid items-start gap-4 xl:grid-cols-[1fr_18rem]">
        <section aria-labelledby="step-title" className="ads-card">
          <header className="border-b border-ads-border px-5 py-4">
            <h2 id="step-title" className="text-base font-bold text-ads-text">{t(`builder.step.${current.key}.title`)}</h2>
            <p className="mt-0.5 text-sm text-ads-muted">{t(`builder.step.${current.key}.intro`)}</p>
          </header>
          <div className="p-5">
            {step === 'objective' && (
              <>
                <div className="max-w-md">
                  <Field label={t('builder.campaignName')} htmlFor="c-name">
                    <input id="c-name" className="ads-input" data-guide="ads-builder-name" value={form.name} maxLength={120} onChange={(e) => update({ name: e.target.value })} placeholder={t('builder.namePlaceholder')} />
                  </Field>
                </div>
                <fieldset className="mt-5">
                  <legend className="ads-label">{t('col.objective')}</legend>
                  <div className="grid gap-2 sm:grid-cols-2" data-guide="ads-builder-objectives">
                    {OBJECTIVES.map((o) => {
                      const locked = o.businessOnly && tier === 'basic';
                      return (
                        <button key={o.code} type="button" className="ads-choice" aria-pressed={form.objective === o.code} disabled={locked} onClick={() => update({ objective: o.code })}>
                          <span className="block text-sm font-bold text-ads-text">{o.label}</span>
                          <span className="mt-0.5 block text-xs text-ads-muted">{locked ? t('builder.objectiveLocked') : o.description}</span>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              </>
            )}

            {step === 'audience' && (
              <div className="grid max-w-2xl gap-4">
                <MultiSelect label={t('builder.destination')} options={countryOptions} value={form.destinations} onChange={(v) => update({ destinations: v })} placeholder={t('builder.anyDestination')} />
                <MultiSelect label={t('builder.language')} options={languageOptions} value={form.languages} onChange={(v) => update({ languages: v })} placeholder={t('builder.anyLanguage')} max={20} />
                <fieldset>
                  <legend className="ads-label">{t('builder.context')}</legend>
                  <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                    {contexts.map((ctx) => (
                      <label key={ctx.code} className="flex items-center gap-2 text-sm text-ads-text-2">
                        <input type="checkbox" className="ads-checkbox" checked={form.contexts.includes(ctx.code)}
                          onChange={(e) => update({ contexts: e.target.checked ? [...form.contexts, ctx.code] : form.contexts.filter((c) => c !== ctx.code) })} />
                        {contextLabel(ctx.code, ctx.label)}{ctx.high_risk && <span className="text-xs text-ads-muted">· {t('builder.verifiedOnly')}</span>}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <p className="text-xs text-ads-muted">{t('builder.sensitiveNote')}</p>
                {linkedPage ? (
                  <label className="flex items-start gap-2 text-sm text-ads-text-2">
                    <input
                      type="checkbox"
                      className="ads-checkbox mt-0.5"
                      checked={form.engagedPageIds.includes(linkedPage.id)}
                      onChange={(e) => update({
                        engagedPageIds: e.target.checked ? [linkedPage.id] : form.engagedPageIds.filter((id) => id !== linkedPage.id),
                      })}
                    />
                    <span>
                      <span className="block font-semibold text-ads-text">{t('builder.retargetPage')}</span>
                      <span className="block text-xs text-ads-muted">{t('builder.retargetPageBody', { page: linkedPage.name })}</span>
                    </span>
                  </label>
                ) : null}
                <Advanced>
                  <MultiSelect label={t('builder.viewerNow')} options={countryOptions} value={form.viewerCountries} onChange={(v) => update({ viewerCountries: v })} placeholder={t('builder.anywhere')} />
                </Advanced>
              </div>
            )}

            {step === 'placements' && (
              <div className="max-w-2xl">
                <fieldset className="space-y-2">
                  <legend className="sr-only">{t('builder.placementMode')}</legend>
                  <label className="ads-choice flex cursor-pointer items-start gap-3" aria-checked={form.placementMode === 'auto'}>
                    <input type="radio" name="placement-mode" className="ads-checkbox mt-0.5" checked={form.placementMode === 'auto'} onChange={() => update({ placementMode: 'auto', placements: bookable })} />
                    <span><span className="block text-sm font-bold text-ads-text">{t('builder.autoPlacements')} <span className="font-normal text-ads-muted">· {t('builder.recommended')}</span></span>
                      <span className="block text-xs text-ads-muted">{t('builder.autoPlacementsBody', { placements: bookable.map((code) => placementLabel(code)).join(', ') || t('builder.none') })}</span></span>
                  </label>
                  <label className="ads-choice flex cursor-pointer items-start gap-3" aria-checked={form.placementMode === 'manual'}>
                    <input type="radio" name="placement-mode" className="ads-checkbox mt-0.5" checked={form.placementMode === 'manual'} onChange={() => update({ placementMode: 'manual' })} />
                    <span><span className="block text-sm font-bold text-ads-text">{t('builder.choosePlacements')}</span><span className="block text-xs text-ads-muted">{t('builder.choosePlacementsBody')}</span></span>
                  </label>
                </fieldset>
                <ul className="mt-4 divide-y divide-ads-border rounded-lg border border-ads-border">
                  {placements.map((p) => {
                    const checked = p.bookable && (form.placementMode === 'auto' || form.placements.includes(p.code));
                    return (
                      <li key={p.code} className="flex items-center justify-between gap-3 px-3 py-2.5">
                        <label className={`flex items-center gap-2 text-sm ${p.bookable ? 'text-ads-text' : 'text-ads-muted'}`}>
                          <input type="checkbox" className="ads-checkbox" disabled={!p.bookable || form.placementMode === 'auto'} checked={checked}
                            onChange={(e) => update({ placements: e.target.checked ? [...form.placements, p.code] : form.placements.filter((x) => x !== p.code) })} />
                          {placementLabel(p.code, p.label)}
                        </label>
                        <span className="text-right text-xs text-ads-muted">
                          {!p.bookable ? t('builder.placementLater')
                            : deliveryLive ? t('builder.formats', { formats: p.formats.map((f) => t(`format.${f}`)).join(', ') })
                              : t('builder.bookableNotLaunched')}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                {/* Panfilo places a partner by what is being talked about (src/lib/ads/panfiloPlan.ts):
                    an advertiser should know the conditions before choosing it. */}
                {effectivePlacements.includes('PANFILO_SPONSORED') && (
                  <p className="mt-3 text-xs text-ads-muted">{t('builder.panfiloConditions')}</p>
                )}
                <Advanced>
                  <div className="max-w-xs">
                    <Field label={t('detail.frequencyCap')} htmlFor="p-freq" hint={t('builder.frequencyHint')}>
                      <select id="p-freq" className="ads-select" value={form.frequency} onChange={(e) => update({ frequency: Number(e.target.value) })}>
                        {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => <option key={n} value={n}>{tn('builder.timesPerDay', n)}</option>)}
                      </select>
                    </Field>
                  </div>
                </Advanced>
              </div>
            )}

            {step === 'creative' && (
              <>
                <div className="mb-3 flex items-center justify-between gap-3">
                  <p className="text-sm text-ads-muted">{t('builder.creativesSelected', { count: form.creativeIds.length, max: 5 })}</p>
                  <button type="button" className="ads-btn" onClick={() => setCreativeDialog(true)}>{t('builder.newCreative')}</button>
                </div>
                {creatives.loading && !creatives.data ? <Spinner /> : !creatives.data?.length ? (
                  <p className="text-sm text-ads-muted">{t('builder.firstCreative')}</p>
                ) : (
                  <ul className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
                    {creatives.data.filter((c) => c.review_status !== 'REJECTED').map((c) => {
                      const on = form.creativeIds.includes(c.id);
                      return (
                        <li key={c.id}>
                          <button type="button" role="checkbox" aria-checked={on} className="ads-choice w-full" disabled={!on && form.creativeIds.length >= 5}
                            onClick={() => update({ creativeIds: on ? form.creativeIds.filter((x) => x !== c.id) : [...form.creativeIds, c.id] })}>
                            <span className="mb-2 flex items-center justify-between text-sm font-semibold text-ads-text">{c.name}{on && <Check className="h-4 w-4 text-ads-accent-text" aria-hidden="true" />}</span>
                            <AdPreview creative={c} advertiser={account.name} compact />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}

            {step === 'budget' && (
              <div className="max-w-xl space-y-5">
                <fieldset>
                  <legend className="ads-label">{t('builder.budgetType')}</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {(['DAILY', 'LIFETIME'] as const).map((type) => (
                      <button key={type} type="button" className="ads-choice" aria-pressed={form.budgetType === type} onClick={() => update({ budgetType: type })}>
                        <span className="block text-sm font-bold text-ads-text">{type === 'DAILY' ? t('builder.dailyBudget') : t('builder.lifetimeBudget')}</span>
                        <span className="block text-xs text-ads-muted">{type === 'DAILY' ? t('builder.dailyBudgetBody') : t('builder.lifetimeBudgetBody')}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>
                <div className="max-w-xs">
                  <Field label={form.budgetType === 'DAILY' ? t('budget.dailyAmount') : t('builder.totalAmount')} htmlFor="b-amount" hint={t('builder.minDailyHint', { amount: formatMoney(minDaily) })}>
                    <input id="b-amount" className="ads-input" inputMode="decimal" value={form.budget} onChange={(e) => update({ budget: e.target.value })} placeholder="20" />
                  </Field>
                </div>
                <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label={t('builder.payFor')} htmlFor="b-billing">
                    <select id="b-billing" className="ads-select" value={form.billingEvent} onChange={(e) => update({ billingEvent: e.target.value as Form['billingEvent'] })}>
                      <option value="CPM">{t('builder.payForCpm')}</option>
                      <option value="CPC">{t('builder.payForCpc')}</option>
                    </select>
                  </Field>
                  <Field label={t('builder.maxBid')} htmlFor="b-bid" hint={t('builder.bidHint', { amount: formatMoney(bidFloor) })}>
                    <input id="b-bid" className="ads-input" inputMode="decimal" value={form.bid} onChange={(e) => update({ bid: e.target.value })} placeholder={centsToInput(bidFloor)} />
                  </Field>
                </div>
              </div>
            )}

            {step === 'schedule' && (
              <div className="grid max-w-xl gap-4 sm:grid-cols-2">
                <Field label={t('col.start')} htmlFor="s-start">
                  <input id="s-start" type="datetime-local" className="ads-input" value={form.start} min={toLocalInput(new Date().toISOString())} onChange={(e) => update({ start: e.target.value })} />
                </Field>
                <Field label={t('col.end')} htmlFor="s-end">
                  <input id="s-end" type="datetime-local" className="ads-input" value={form.end} min={form.start || undefined} onChange={(e) => update({ end: e.target.value })} />
                </Field>
              </div>
            )}

            {step === 'review' && (
              <div className="max-w-2xl">
                <ul className="mb-5 divide-y divide-ads-border rounded-lg border border-ads-border">
                  {checklist.map(([ok, label, target]) => (
                    <li key={label} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                      <span className={`flex items-center gap-2 ${ok ? 'text-ads-text' : 'text-ads-muted'}`}>
                        <span className={`flex h-5 w-5 items-center justify-center rounded-full ${ok ? 'bg-ads-accent text-black' : 'border border-ads-border-strong'}`}>{ok && <Check className="h-3 w-3" aria-hidden="true" />}</span>
                        {label}{!ok && <span className="sr-only"> ({t('builder.missing')})</span>}
                      </span>
                      {!ok && <button type="button" className="text-xs font-semibold text-ads-accent-text hover:underline" onClick={() => goTo(target)}>{t('builder.fix')}</button>}
                    </li>
                  ))}
                </ul>
                {previewCreative && previewPlacements.length > 0 && (
                  <div className="mb-5">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <p className="ads-label !mb-0">{t('preview.byPlacement')}</p>
                      {selectedCreatives.length > 1 && (
                        <select className="ads-select w-auto max-w-full" aria-label={t('builder.step.creative.label')}
                          value={previewCreative.id} onChange={(e) => setPreviewCreativeId(e.target.value)}>
                          {selectedCreatives.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      )}
                    </div>
                    <PlacementPreview creative={previewCreative} advertiser={account.name} placements={previewPlacements} />
                  </div>
                )}
                <p className="text-sm text-ads-muted">
                  {t('builder.submitReserves')} {deliveryLive ? t('builder.startsOnDate') : t('builder.notLaunchedNote')}
                </p>
                <ErrorNote message={submitError} />
                <button type="button" className="ads-btn-primary mt-4" onClick={submit} disabled={submitting || checklist.some(([ok]) => !ok)}>
                  {submitting ? t('builder.submitting') : t('builder.submitForReview')}
                </button>
              </div>
            )}

            {step === 'payment' && submitResult && (
              submitResult.status === 'PENDING_REVIEW' ? (
                <div className="max-w-xl space-y-3">
                  <Notice tone="info">{t('builder.submitted', { amount: formatMoney(submitResult.total_cents) })}</Notice>
                  {campaignId.current && <Link to={`/campaigns/${campaignId.current}`} className="ads-btn-primary">{t('builder.openCampaign')}</Link>}
                </div>
              ) : (
                <div className="max-w-xl space-y-3">
                  <p className="text-sm text-ads-text-2">
                    <Interpolate template={t('builder.shortfall')} values={{
                      total: formatMoney(submitResult.total_cents),
                      shortfall: <span className="font-semibold text-ads-text">{formatMoney(submitResult.shortfall_cents)}</span>,
                      action: <span className="font-semibold text-ads-text">{t('detail.submitAgain')}</span>,
                    }} />
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="ads-btn-primary" onClick={() => setFundsOpen(true)}>{t('overview.cta.addFunds')}</button>
                    {campaignId.current && <Link to={`/campaigns/${campaignId.current}`} className="ads-btn">{t('builder.later')}</Link>}
                  </div>
                </div>
              )
            )}
          </div>
          {step !== 'review' && step !== 'payment' && (
            <footer className="flex items-center justify-between border-t border-ads-border px-5 py-3">
              <button type="button" className="ads-btn" onClick={back} disabled={stepIndex === 0}><ChevronLeft className="h-4 w-4" aria-hidden="true" />{t('common.back')}</button>
              <button type="button" className="ads-btn-primary" data-guide="ads-builder-continue" onClick={next}>{t('overview.cta.continue')}<ChevronRight className="h-4 w-4" aria-hidden="true" /></button>
            </footer>
          )}
        </section>

        <aside aria-label={t('builder.summary')} className="ads-card sticky top-20 px-4 py-3">
          <h2 className="text-sm font-bold text-ads-text">{t('builder.summary')}</h2>
          <dl className="mt-1 divide-y divide-ads-border text-sm">
            <SummaryRow label={t('col.objective')} value={objectiveLabel ?? '—'} />
            <SummaryRow label={t('col.budget')} value={(() => {
              const cents = parseMoneyToCents(form.budget);
              if (cents === null) return '—';
              return form.budgetType === 'DAILY' ? t('common.perDayShort', { amount: formatMoney(cents) }) : formatMoney(cents);
            })()} />
            <SummaryRow label={t('builder.duration')} value={days ? tn('common.days', days) : '—'} />
            <SummaryRow label={t('builder.maximum')} value={total !== null ? formatMoney(total) : '—'} />
            <SummaryRow label={t('detail.placements')} value={effectivePlacements.map((code) => placementLabel(code, placements.find((p) => p.code === code)?.label)).join(', ') || '—'} />
            <SummaryRow label={t('builder.audience')} value={form.destinations.length ? form.destinations.map(countryName).join(', ') : t('builder.anyDestination')} />
            <SummaryRow label={t('nav.ads')} value={selectedCreatives.length} />
            <SummaryRow label={t('col.schedule')} value={form.start ? `${formatDate(fromLocalInput(form.start))} – ${formatDate(fromLocalInput(form.end))}` : '—'} />
          </dl>
        </aside>
      </div>

      <Dialog open={creativeDialog} wide title={t('builder.newCreative')} onClose={() => setCreativeDialog(false)}>
        <CreativeForm accountId={account.id} advertiser={account.name} onCancel={() => setCreativeDialog(false)}
          onSaved={(newId) => { setCreativeDialog(false); creatives.reload(); if (form.creativeIds.length < 5) update({ creativeIds: [...form.creativeIds, newId] }); }} />
      </Dialog>
      {fundsOpen && submitResult && (
        <AddFundsDialog open={fundsOpen} onClose={() => setFundsOpen(false)} accountId={account.id} currency={account.currency}
          min={Number(settings['billing.min_deposit_cents'] ?? 2000)} max={Number(settings['billing.max_deposit_cents'] ?? 1000000)}
          suggested={Math.max(submitResult.shortfall_cents, Number(settings['billing.min_deposit_cents'] ?? 2000))} />
      )}
    </>
  );
}
