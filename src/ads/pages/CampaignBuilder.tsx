import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Monitor } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb, useDeliveryLive } from '../AdsManagerShell';
import { AdsApiError, rpc } from '../api';
import {
  centsToInput, COUNTRY_CODES, countryName, formatDate, formatMoney, fromLocalInput, LANGUAGE_CODES, languageName, OBJECTIVES, parseMoneyToCents, toLocalInput,
} from '../format';
import { MultiSelect } from '../MultiSelect';
import { AdPreview, Card, Dialog, ErrorNote, Field, Notice, PageHeader, Spinner } from '../ui';
import { CreativeForm } from './Creatives';
import { AddFundsDialog } from './Billing';
import type { CampaignDetailData, CreativeRow } from '../types';

type Step = 'objective' | 'audience' | 'placements' | 'creative' | 'budget' | 'schedule' | 'review' | 'payment';
const STEPS: Array<{ key: Step; label: string; title: string; intro: string }> = [
  { key: 'objective', label: 'Objective', title: 'Campaign objective', intro: 'What should this campaign achieve?' },
  { key: 'audience', label: 'Audience', title: 'Audience', intro: 'Reach people by destination, language and context — never by sensitive personal data.' },
  { key: 'placements', label: 'Placements', title: 'Placements', intro: 'Where in HIMMIH your ads can appear.' },
  { key: 'creative', label: 'Creative', title: 'Ads', intro: 'Choose up to five creatives for this campaign.' },
  { key: 'budget', label: 'Budget', title: 'Budget and bidding', intro: 'The total is reserved from your prepaid balance when you submit.' },
  { key: 'schedule', label: 'Schedule', title: 'Schedule', intro: 'When the campaign may run. Campaigns can last up to 365 days.' },
  { key: 'review', label: 'Review', title: 'Review', intro: 'Check everything before submitting for HIMMIH review.' },
  { key: 'payment', label: 'Payment', title: 'Payment', intro: 'Fund the campaign so it can be reviewed.' },
];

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
  creativeIds: string[];
}

const EMPTY: Form = {
  name: '', objective: '', budgetType: 'DAILY', budget: '', start: '', end: '', placementMode: 'auto', placements: ['FEED'], billingEvent: 'CPM',
  bid: '', frequency: 3, destinations: [], viewerCountries: [], languages: [], contexts: [], creativeIds: [],
};

function toDraft(form: Form, bookable: string[]): Record<string, unknown> {
  const targeting: Record<string, string[]> = {};
  if (form.destinations.length) targeting.destination_countries = form.destinations;
  if (form.viewerCountries.length) targeting.current_countries = form.viewerCountries;
  if (form.languages.length) targeting.languages = form.languages;
  if (form.contexts.length) targeting.contexts = form.contexts;
  return {
    name: form.name.trim(),
    objective: form.objective || null,
    budget_type: form.budgetType,
    budget_cents: parseMoneyToCents(form.budget),
    start_at: fromLocalInput(form.start),
    end_at: fromLocalInput(form.end),
    ad_set: {
      placements: form.placementMode === 'auto' ? bookable : form.placements.filter((p) => bookable.includes(p)),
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
  const auto = bookable.length > 0 && placements.length === bookable.length && bookable.every((p) => placements.includes(p));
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
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-5 border-t border-ads-border pt-4">
      <button type="button" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ads-text-2 hover:text-ads-text" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />Advanced options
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
  const { account, bootstrap, refreshSummary } = useAds();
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
  const countryOptions = useMemo(() => COUNTRY_CODES.map((c) => ({ value: c, label: countryName(c) })).sort((a, b) => a.label.localeCompare(b.label)), []);
  const languageOptions = useMemo(() => LANGUAGE_CODES.map((c) => ({ value: c, label: languageName(c) })).sort((a, b) => a.label.localeCompare(b.label)), []);
  useCrumb(form.name.trim() || (id ? 'Edit campaign' : 'New campaign'));

  // Initial load: server draft, or a newer local backup of unsaved edits on top of it.
  useEffect(() => {
    if (initialized.current || !account || !bootstrap) return;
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
  }, [account, bootstrap, id, detail.data, bookable]);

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
          // The URL now names the saved draft (and the current step), so a reload resumes here.
          navigate(`/campaigns/${result.id}/edit?step=${stepRef.current === 'payment' ? 'review' : stepRef.current}`, { replace: true });
        }
        return true;
      } catch (err) {
        if (err instanceof AdsApiError && err.status === 409) setSaveState('conflict');
        else {
          setSaveState('error');
          setSaveError(err instanceof Error ? err.message : 'Could not save.');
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
  }, [account, navigate, bookable]);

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
  const bidCents = parseMoneyToCents(form.bid);
  const checklist: Array<[boolean, string, Step]> = [
    [Boolean(form.objective), 'Objective chosen', 'objective'],
    [effectivePlacements.length > 0, 'At least one placement', 'placements'],
    [form.creativeIds.length > 0, 'At least one ad', 'creative'],
    [total !== null && total > 0, 'Budget set', 'budget'],
    [bidCents !== null && bidCents >= bidFloor, `Maximum bid of at least ${formatMoney(bidFloor)}`, 'budget'],
    [Boolean(form.start && form.end), 'Start and end dates', 'schedule'],
  ];

  async function submit() {
    if (!account) return;
    setSubmitting(true);
    setSubmitError(null);
    window.clearTimeout(saveTimer.current);
    try {
      if (!(await save()) || !campaignId.current) {
        setSubmitError('Save the campaign before submitting.');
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
      setSubmitError(err instanceof Error ? err.message : 'Could not submit.');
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
        <p className="text-sm text-ads-text-2">This campaign has been submitted, so its content is locked. You can pause it, end it or change its budget from the campaign page.</p>
        <Link to={`/campaigns/${id}`} className="ads-btn-primary mt-4">Open campaign</Link>
      </Card>
    );
  }

  const stepIndex = STEPS.findIndex((s) => s.key === step);
  const current = STEPS[stepIndex];
  const goTo = (target: Step) => setStep(target);
  const next = () => goTo(STEPS[Math.min(stepIndex + 1, STEPS.length - 2)].key);
  const back = () => goTo(STEPS[Math.max(stepIndex - 1, 0)].key);
  const objectiveLabel = OBJECTIVES.find((o) => o.code === form.objective)?.label;

  const saveStatus = saveState === 'saving' ? 'Saving…'
    : saveState === 'saved' && savedAt ? `Draft saved ${savedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
      : saveState === 'error' ? (saveError || 'Not saved yet — your changes are kept in this browser.')
        : saveState === 'conflict' ? 'Changed in another window — reload to continue.' : 'Changes save automatically';

  return (
    <>
      <PageHeader title={id ? 'Edit campaign' : 'Create campaign'} description={<span aria-live="polite">{saveStatus}</span>}
        actions={<Link to={campaignId.current ? `/campaigns/${campaignId.current}` : '/campaigns'} className="ads-btn">Close</Link>} />

      <nav aria-label="Campaign steps" className="ads-card mb-4 overflow-x-auto">
        <ol className="flex min-w-max">
          {STEPS.map((s, i) => {
            const done = i < stepIndex;
            const disabled = (s.key === 'payment' && !submitResult) || Boolean(submitResult && s.key !== 'payment');
            return (
              <li key={s.key} className="flex items-center">
                <button type="button" disabled={disabled} aria-current={step === s.key ? 'step' : undefined} onClick={() => goTo(s.key)}
                  className={`flex h-11 items-center gap-2 px-3 text-[13px] font-semibold disabled:opacity-40 ${step === s.key ? 'text-ads-text' : 'text-ads-muted hover:text-ads-text'}`}>
                  <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] ${step === s.key ? 'bg-ads-accent font-extrabold text-black' : done ? 'bg-ads-hover text-ads-text' : 'border border-ads-border'}`}>
                    {done ? <Check className="h-3 w-3" aria-hidden="true" /> : i + 1}
                  </span>
                  {s.label}
                </button>
                {i < STEPS.length - 1 && <ChevronRight className="h-3.5 w-3.5 text-ads-border-strong" aria-hidden="true" />}
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="mb-4 space-y-2 lg:hidden">
        <Notice icon={<Monitor className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}>The campaign builder works best on a tablet or computer.</Notice>
      </div>
      {restored && <div className="mb-4"><Notice tone="info">Unsaved changes from your last visit were restored.</Notice></div>}
      {saveState === 'conflict' && <div className="mb-4"><ErrorNote message="Another window saved a newer version of this campaign." onRetry={() => window.location.reload()} /></div>}

      <div className="grid items-start gap-4 xl:grid-cols-[1fr_18rem]">
        <section aria-labelledby="step-title" className="ads-card">
          <header className="border-b border-ads-border px-5 py-4">
            <h2 id="step-title" className="text-base font-bold text-ads-text">{current.title}</h2>
            <p className="mt-0.5 text-sm text-ads-muted">{current.intro}</p>
          </header>
          <div className="p-5">
            {step === 'objective' && (
              <>
                <div className="max-w-md">
                  <Field label="Campaign name" htmlFor="c-name">
                    <input id="c-name" className="ads-input" value={form.name} maxLength={120} onChange={(e) => update({ name: e.target.value })} placeholder="e.g. Spring intake 2027 — Portugal" />
                  </Field>
                </div>
                <fieldset className="mt-5">
                  <legend className="ads-label">Objective</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {OBJECTIVES.map((o) => {
                      const locked = o.businessOnly && tier === 'basic';
                      return (
                        <button key={o.code} type="button" className="ads-choice" aria-pressed={form.objective === o.code} disabled={locked} onClick={() => update({ objective: o.code })}>
                          <span className="block text-sm font-bold text-ads-text">{o.label}</span>
                          <span className="mt-0.5 block text-xs text-ads-muted">{locked ? 'Needs a verified business advertiser account.' : o.description}</span>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              </>
            )}

            {step === 'audience' && (
              <div className="grid max-w-2xl gap-4">
                <MultiSelect label="Destination" options={countryOptions} value={form.destinations} onChange={(v) => update({ destinations: v })} placeholder="Any destination" />
                <MultiSelect label="Language" options={languageOptions} value={form.languages} onChange={(v) => update({ languages: v })} placeholder="Any language" max={20} />
                <fieldset>
                  <legend className="ads-label">Context</legend>
                  <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                    {contexts.map((ctx) => (
                      <label key={ctx.code} className="flex items-center gap-2 text-sm text-ads-text-2">
                        <input type="checkbox" className="ads-checkbox" checked={form.contexts.includes(ctx.code)}
                          onChange={(e) => update({ contexts: e.target.checked ? [...form.contexts, ctx.code] : form.contexts.filter((c) => c !== ctx.code) })} />
                        {ctx.label}{ctx.high_risk && <span className="text-xs text-ads-muted">· verified advertisers</span>}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <p className="text-xs text-ads-muted">HIMMIH never targets by health, religion, ethnicity, sexual orientation, political opinion, union membership, biometrics or immigration difficulties. People known to be under 18 only see contextual ads.</p>
                <Advanced>
                  <MultiSelect label="Where viewers are now (when known)" options={countryOptions} value={form.viewerCountries} onChange={(v) => update({ viewerCountries: v })} placeholder="Anywhere" />
                </Advanced>
              </div>
            )}

            {step === 'placements' && (
              <div className="max-w-2xl">
                <fieldset className="space-y-2">
                  <legend className="sr-only">Placement mode</legend>
                  <label className="ads-choice flex cursor-pointer items-start gap-3" aria-checked={form.placementMode === 'auto'}>
                    <input type="radio" name="placement-mode" className="ads-checkbox mt-0.5" checked={form.placementMode === 'auto'} onChange={() => update({ placementMode: 'auto', placements: bookable })} />
                    <span><span className="block text-sm font-bold text-ads-text">Automatic placements <span className="font-normal text-ads-muted">· recommended</span></span>
                      <span className="block text-xs text-ads-muted">Use every placement that is available now: {bookable.join(', ') || 'none'}.</span></span>
                  </label>
                  <label className="ads-choice flex cursor-pointer items-start gap-3" aria-checked={form.placementMode === 'manual'}>
                    <input type="radio" name="placement-mode" className="ads-checkbox mt-0.5" checked={form.placementMode === 'manual'} onChange={() => update({ placementMode: 'manual' })} />
                    <span><span className="block text-sm font-bold text-ads-text">Choose placements</span><span className="block text-xs text-ads-muted">Pick specific surfaces.</span></span>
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
                          {p.label}
                        </label>
                        <span className="text-right text-xs text-ads-muted">
                          {!p.bookable ? 'Coming in a future delivery phase' : deliveryLive ? `Formats: ${p.formats.join(', ').toLowerCase()}` : 'Bookable · delivery not launched yet'}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <Advanced>
                  <div className="max-w-xs">
                    <Field label="Frequency cap" htmlFor="p-freq" hint="Maximum times one person sees these ads per day.">
                      <select id="p-freq" className="ads-select" value={form.frequency} onChange={(e) => update({ frequency: Number(e.target.value) })}>
                        {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => <option key={n} value={n}>{n} per day</option>)}
                      </select>
                    </Field>
                  </div>
                </Advanced>
              </div>
            )}

            {step === 'creative' && (
              <>
                <div className="mb-3 flex items-center justify-between gap-3">
                  <p className="text-sm text-ads-muted">{form.creativeIds.length} of 5 selected</p>
                  <button type="button" className="ads-btn" onClick={() => setCreativeDialog(true)}>New creative</button>
                </div>
                {creatives.loading && !creatives.data ? <Spinner /> : !creatives.data?.length ? (
                  <p className="text-sm text-ads-muted">Create your first creative to use it here.</p>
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
                  <legend className="ads-label">Budget type</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {(['DAILY', 'LIFETIME'] as const).map((type) => (
                      <button key={type} type="button" className="ads-choice" aria-pressed={form.budgetType === type} onClick={() => update({ budgetType: type })}>
                        <span className="block text-sm font-bold text-ads-text">{type === 'DAILY' ? 'Daily budget' : 'Lifetime budget'}</span>
                        <span className="block text-xs text-ads-muted">{type === 'DAILY' ? 'An average amount per day' : 'One total for the whole campaign'}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>
                <div className="max-w-xs">
                  <Field label={form.budgetType === 'DAILY' ? 'Daily budget (EUR)' : 'Total budget (EUR)'} htmlFor="b-amount" hint={`At least ${formatMoney(minDaily)} per day on average.`}>
                    <input id="b-amount" className="ads-input" inputMode="decimal" value={form.budget} onChange={(e) => update({ budget: e.target.value })} placeholder="20" />
                  </Field>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Pay for" htmlFor="b-billing">
                    <select id="b-billing" className="ads-select" value={form.billingEvent} onChange={(e) => update({ billingEvent: e.target.value as Form['billingEvent'] })}>
                      <option value="CPM">1,000 impressions (CPM)</option>
                      <option value="CPC">Clicks (CPC)</option>
                    </select>
                  </Field>
                  <Field label="Maximum bid (EUR)" htmlFor="b-bid" hint={`Minimum ${formatMoney(bidFloor)}. You are never charged above it.`}>
                    <input id="b-bid" className="ads-input" inputMode="decimal" value={form.bid} onChange={(e) => update({ bid: e.target.value })} placeholder={centsToInput(bidFloor)} />
                  </Field>
                </div>
              </div>
            )}

            {step === 'schedule' && (
              <div className="grid max-w-xl gap-4 sm:grid-cols-2">
                <Field label="Start" htmlFor="s-start">
                  <input id="s-start" type="datetime-local" className="ads-input" value={form.start} min={toLocalInput(new Date().toISOString())} onChange={(e) => update({ start: e.target.value })} />
                </Field>
                <Field label="End" htmlFor="s-end">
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
                        {label}{!ok && <span className="sr-only"> (missing)</span>}
                      </span>
                      {!ok && <button type="button" className="text-xs font-semibold text-ads-accent-text hover:underline" onClick={() => goTo(target)}>Fix</button>}
                    </li>
                  ))}
                </ul>
                <p className="text-sm text-ads-muted">
                  Submitting reserves the full budget from your balance and sends the campaign to HIMMIH review.
                  {deliveryLive ? ' Approved campaigns start on their start date.' : ' Ad delivery has not launched yet: an approved campaign will not be shown to anyone or spend anything until it does.'}
                </p>
                <ErrorNote message={submitError} />
                <button type="button" className="ads-btn-primary mt-4" onClick={submit} disabled={submitting || checklist.some(([ok]) => !ok)}>
                  {submitting ? 'Submitting…' : 'Submit for review'}
                </button>
              </div>
            )}

            {step === 'payment' && submitResult && (
              submitResult.status === 'PENDING_REVIEW' ? (
                <div className="max-w-xl space-y-3">
                  <Notice tone="info">Submitted. {formatMoney(submitResult.total_cents)} is reserved from your balance and the campaign is in HIMMIH review.</Notice>
                  {campaignId.current && <Link to={`/campaigns/${campaignId.current}`} className="ads-btn-primary">Open campaign</Link>}
                </div>
              ) : (
                <div className="max-w-xl space-y-3">
                  <p className="text-sm text-ads-text-2">
                    This campaign needs {formatMoney(submitResult.total_cents)}. Your available balance is short by <span className="font-semibold text-ads-text">{formatMoney(submitResult.shortfall_cents)}</span>.
                    After paying, open the campaign and choose <span className="font-semibold text-ads-text">Submit again</span>.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="ads-btn-primary" onClick={() => setFundsOpen(true)}>Add funds</button>
                    {campaignId.current && <Link to={`/campaigns/${campaignId.current}`} className="ads-btn">Later</Link>}
                  </div>
                </div>
              )
            )}
          </div>
          {step !== 'review' && step !== 'payment' && (
            <footer className="flex items-center justify-between border-t border-ads-border px-5 py-3">
              <button type="button" className="ads-btn" onClick={back} disabled={stepIndex === 0}><ChevronLeft className="h-4 w-4" aria-hidden="true" />Back</button>
              <button type="button" className="ads-btn-primary" onClick={next}>Continue<ChevronRight className="h-4 w-4" aria-hidden="true" /></button>
            </footer>
          )}
        </section>

        <aside aria-label="Campaign summary" className="ads-card sticky top-20 px-4 py-3">
          <h2 className="text-sm font-bold text-ads-text">Campaign summary</h2>
          <dl className="mt-1 divide-y divide-ads-border text-sm">
            <SummaryRow label="Objective" value={objectiveLabel ?? '—'} />
            <SummaryRow label="Budget" value={parseMoneyToCents(form.budget) !== null ? `${formatMoney(parseMoneyToCents(form.budget))}${form.budgetType === 'DAILY' ? '/day' : ''}` : '—'} />
            <SummaryRow label="Duration" value={days ? `${days} day${days === 1 ? '' : 's'}` : '—'} />
            <SummaryRow label="Maximum" value={total !== null ? formatMoney(total) : '—'} />
            <SummaryRow label="Placements" value={effectivePlacements.map((code) => placements.find((p) => p.code === code)?.label ?? code).join(', ') || '—'} />
            <SummaryRow label="Audience" value={form.destinations.length ? form.destinations.map(countryName).join(', ') : 'Any destination'} />
            <SummaryRow label="Ads" value={selectedCreatives.length} />
            <SummaryRow label="Schedule" value={form.start ? `${formatDate(fromLocalInput(form.start))} – ${formatDate(fromLocalInput(form.end))}` : '—'} />
          </dl>
        </aside>
      </div>

      <Dialog open={creativeDialog} wide title="New creative" onClose={() => setCreativeDialog(false)}>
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
