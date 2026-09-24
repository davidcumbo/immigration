import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Check, Monitor } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { AdsApiError, rpc, startDeposit } from '../api';
import {
  centsToInput, formatDate, formatMoney, fromLocalInput, OBJECTIVES, parseCodeList, parseMoneyToCents, toLocalInput,
} from '../format';
import { AdPreview, Card, ErrorNote, Field, Notice, PageHeader, Spinner } from '../ui';
import { CreativeForm, type CreativeRow } from './Creatives';
import type { CampaignDetailData } from './CampaignDetail';
import { navigateToTrustedCheckout } from './Billing';

type Step = 'objective' | 'audience' | 'placements' | 'creative' | 'budget' | 'schedule' | 'review' | 'payment';
const STEPS: Array<{ key: Step; label: string }> = [
  { key: 'objective', label: 'Objective' },
  { key: 'audience', label: 'Audience' },
  { key: 'placements', label: 'Placements' },
  { key: 'creative', label: 'Creative' },
  { key: 'budget', label: 'Budget' },
  { key: 'schedule', label: 'Schedule' },
  { key: 'review', label: 'Review' },
  { key: 'payment', label: 'Payment' },
];

interface Form {
  name: string;
  objective: string;
  budgetType: 'LIFETIME' | 'DAILY';
  budget: string;
  start: string;
  end: string;
  placements: string[];
  billingEvent: 'CPM' | 'CPC';
  bid: string;
  frequency: number;
  destinations: string;
  viewerCountries: string;
  languages: string;
  contexts: string[];
  creativeIds: string[];
}

const EMPTY: Form = {
  name: '', objective: '', budgetType: 'LIFETIME', budget: '', start: '', end: '', placements: ['FEED'], billingEvent: 'CPM',
  bid: '', frequency: 3, destinations: '', viewerCountries: '', languages: '', contexts: [], creativeIds: [],
};

const COUNTRY = /^[A-Z]{2}$/;
const LANGUAGE = /^[a-z]{2}$/;

function toDraft(form: Form): Record<string, unknown> {
  const targeting: Record<string, string[]> = {};
  const destinations = parseCodeList(form.destinations, COUNTRY, (s) => s.toUpperCase()).values;
  const viewers = parseCodeList(form.viewerCountries, COUNTRY, (s) => s.toUpperCase()).values;
  const languages = parseCodeList(form.languages, LANGUAGE, (s) => s.toLowerCase()).values;
  if (destinations.length) targeting.destination_countries = destinations;
  if (viewers.length) targeting.current_countries = viewers;
  if (languages.length) targeting.languages = languages;
  if (form.contexts.length) targeting.contexts = form.contexts;
  return {
    name: form.name.trim(),
    objective: form.objective || null,
    budget_type: form.budgetType,
    budget_cents: parseMoneyToCents(form.budget),
    start_at: fromLocalInput(form.start),
    end_at: fromLocalInput(form.end),
    ad_set: {
      placements: form.placements,
      billing_event: form.billingEvent,
      bid_cents: parseMoneyToCents(form.bid),
      frequency_cap_per_day: form.frequency,
      targeting,
    },
    creative_ids: form.creativeIds,
  };
}

function fromDetail(d: CampaignDetailData): Form {
  const t = d.ad_set?.targeting ?? {};
  return {
    name: d.campaign.name === 'Untitled campaign' ? '' : d.campaign.name,
    objective: d.campaign.objective ?? '',
    budgetType: d.campaign.budget_type ?? 'LIFETIME',
    budget: centsToInput(d.campaign.budget_cents),
    start: toLocalInput(d.campaign.start_at),
    end: toLocalInput(d.campaign.end_at),
    placements: d.ad_set?.placements?.length ? d.ad_set.placements : ['FEED'],
    billingEvent: d.ad_set?.billing_event ?? 'CPM',
    bid: centsToInput(d.ad_set?.bid_cents),
    frequency: d.ad_set?.frequency_cap_per_day ?? 3,
    destinations: (t.destination_countries ?? []).join(', '),
    viewerCountries: (t.current_countries ?? []).join(', '),
    languages: (t.languages ?? []).join(', '),
    contexts: t.contexts ?? [],
    creativeIds: d.creative_ids ?? [],
  };
}

// ── Local backup: survives a reload or a failed save, per account and campaign ───────────
interface Backup { form: Form; version: number | null; campaignId: string | null; at: number }
const backupKey = (accountId: string, campaignId: string | null) => `himmih-ads-draft:${accountId}:${campaignId ?? 'new'}`;
function readBackup(key: string): Backup | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) as Backup : null;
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

export function CampaignBuilder() {
  const { id } = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const { account, bootstrap } = useAds();
  const accountId = account?.id ?? '';
  const detail = useRpc<CampaignDetailData>('ads_get_campaign', account && id ? { p_account_id: account.id, p_campaign_id: id } : null);
  const creatives = useRpc<CreativeRow[]>('ads_list_creatives', account ? { p_account_id: account.id } : null);

  const [form, setForm] = useState<Form>(EMPTY);
  const [step, setStep] = useState<Step>(search.get('step') === 'review' ? 'review' : 'objective');
  const [ready, setReady] = useState(!id);
  const [restored, setRestored] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error' | 'conflict'>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [showCreativeForm, setShowCreativeForm] = useState(false);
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

  const tier = account?.tier ?? 'basic';
  const placements = bootstrap?.config.placements ?? [];
  const contexts = bootstrap?.config.contexts ?? [];
  const settings = bootstrap?.config.settings ?? {};
  const bidFloor = Number(form.billingEvent === 'CPC' ? settings['billing.cpc_floor_cents'] ?? 10 : settings['billing.cpm_floor_cents'] ?? 150);
  const minDaily = Number(settings['billing.min_daily_budget_cents'] ?? 500);

  // Initial load: server draft, or a newer local backup of unsaved edits on top of it.
  useEffect(() => {
    if (initialized.current || !account) return;
    if (id) {
      if (!detail.data) return;
      version.current = detail.data.campaign.version;
      const backup = readBackup(backupKey(account.id, id));
      if (backup && backup.version === detail.data.campaign.version) {
        setForm(backup.form);
        setRestored(true);
      } else {
        setForm(fromDetail(detail.data));
        if (backup) clearBackup(backupKey(account.id, id));
      }
    } else {
      const backup = readBackup(backupKey(account.id, null));
      if (backup) {
        setForm(backup.form);
        setRestored(true);
      }
    }
    initialized.current = true;
    setReady(true);
  }, [account, id, detail.data]);

  const save = useCallback(async (): Promise<boolean> => {
    if (!account) return false;
    if (inFlight.current) await inFlight.current;
    const run = (async () => {
      setSaveState('saving');
      setSaveError(null);
      const snapshot = formRef.current;
      try {
        const result = await rpc<{ id: string; version: number }>('ads_save_campaign', {
          p_account_id: account.id, p_campaign_id: campaignId.current, p_expected_version: version.current, p_draft: toDraft(snapshot),
        });
        const wasNew = !campaignId.current;
        campaignId.current = result.id;
        version.current = result.version;
        setSaveState('saved');
        setSavedAt(new Date());
        const key = backupKey(account.id, result.id);
        if (formRef.current === snapshot) {
          clearBackup(key);
        } else {
          writeBackup(key, { form: formRef.current, version: result.version, campaignId: result.id, at: Date.now() });
        }
        if (wasNew) {
          clearBackup(backupKey(account.id, null));
          if (formRef.current !== snapshot) writeBackup(key, { form: formRef.current, version: result.version, campaignId: result.id, at: Date.now() });
          navigate(`/campaigns/${result.id}/edit${step === 'review' ? '?step=review' : ''}`, { replace: true });
        }
        return true;
      } catch (err) {
        if (err instanceof AdsApiError && err.status === 409) {
          setSaveState('conflict');
        } else {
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
  }, [account, navigate, step]);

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

  const total = useMemo(() => {
    const budget = parseMoneyToCents(form.budget);
    if (budget === null) return null;
    if (form.budgetType === 'LIFETIME') return budget;
    const start = fromLocalInput(form.start);
    const end = fromLocalInput(form.end);
    if (!start || !end) return null;
    const days = Math.ceil((Date.parse(end) - Date.parse(start)) / 86_400_000);
    return days > 0 ? budget * days : null;
  }, [form.budget, form.budgetType, form.start, form.end]);

  const selectedCreatives = (creatives.data ?? []).filter((c) => form.creativeIds.includes(c.id));
  const checklist: Array<[boolean, string]> = [
    [Boolean(form.objective), 'Objective chosen'],
    [form.placements.length > 0, 'At least one placement'],
    [parseMoneyToCents(form.bid) !== null && (parseMoneyToCents(form.bid) ?? 0) >= bidFloor, `Maximum bid of at least ${formatMoney(bidFloor)}`],
    [form.creativeIds.length > 0, 'At least one ad'],
    [total !== null && total > 0, 'Budget set'],
    [Boolean(form.start && form.end), 'Start and end dates'],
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
        <p className="text-[#d7dadc]">This campaign has been submitted, so its content is locked. You can pause it, end it, or change its budget from the campaign page.</p>
        <Link to={`/campaigns/${id}`} className="ads-btn-primary mt-4">Open campaign</Link>
      </Card>
    );
  }

  const stepIndex = STEPS.findIndex((s) => s.key === step);
  const next = () => setStep(STEPS[Math.min(stepIndex + 1, STEPS.length - 2)].key);

  return (
    <>
      <PageHeader
        title={form.name.trim() || 'New campaign'}
        description={
          <span aria-live="polite">
            {saveState === 'saving' && 'Saving…'}
            {saveState === 'saved' && savedAt && `Draft saved at ${savedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
            {saveState === 'error' && (saveError || 'Not saved yet — your changes are kept in this browser.')}
            {saveState === 'conflict' && 'This campaign was changed in another window. Reload to continue.'}
            {saveState === 'idle' && 'Changes save automatically.'}
          </span>
        }
        actions={<Link to={campaignId.current ? `/campaigns/${campaignId.current}` : '/campaigns'} className="ads-btn">Close</Link>}
      />

      <div className="mb-4 lg:hidden">
        <Notice><span className="inline-flex items-center gap-2"><Monitor className="h-4 w-4" aria-hidden="true" />The campaign builder works best on a tablet or computer.</span></Notice>
      </div>
      {restored && <div className="mb-4"><Notice tone="info">Unsaved changes from your last visit were restored.</Notice></div>}
      {saveState === 'conflict' && <div className="mb-4"><ErrorNote message="Another window saved a newer version." onRetry={() => window.location.reload()} /></div>}

      <div className="grid gap-6 lg:grid-cols-[13rem_1fr]">
        <ol className="flex gap-2 overflow-x-auto lg:flex-col" aria-label="Steps">
          {STEPS.map((s, i) => {
            const disabled = s.key === 'payment' && !submitResult;
            return (
              <li key={s.key}>
                <button type="button" disabled={disabled || Boolean(submitResult && s.key !== 'payment')} aria-current={step === s.key ? 'step' : undefined}
                  onClick={() => setStep(s.key)}
                  className={`flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-bold ${step === s.key ? 'bg-[#272729] text-white' : 'text-[#818384] hover:text-white'} disabled:opacity-40`}>
                  <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs ${step === s.key ? 'bg-[#1d9bf0] text-black' : 'border border-[#343536]'}`}>{i + 1}</span>
                  {s.label}
                </button>
              </li>
            );
          })}
        </ol>

        <div className="min-w-0">
          {step === 'objective' && (
            <Card title="What do you want to achieve?">
              <Field label="Campaign name" htmlFor="c-name">
                <input id="c-name" className="ads-input mb-5" value={form.name} maxLength={120} onChange={(e) => update({ name: e.target.value })} placeholder="e.g. Spring intake 2027 — Portugal" />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                {OBJECTIVES.map((o) => {
                  const locked = o.businessOnly && tier === 'basic';
                  return (
                    <button key={o.code} type="button" className="ads-choice" aria-pressed={form.objective === o.code} disabled={locked}
                      onClick={() => update({ objective: o.code })}>
                      <span className="block font-bold text-white">{o.label}</span>
                      <span className="mt-1 block text-sm text-[#818384]">{locked ? 'Needs a verified business advertiser account.' : o.description}</span>
                    </button>
                  );
                })}
              </div>
            </Card>
          )}

          {step === 'audience' && (
            <Card title="Who should see this?">
              <div className="space-y-5">
                <Notice>
                  HIMMIH targets by context — destination, language and what people are exploring — never by sensitive data such as health,
                  religion, ethnicity, politics or immigration difficulties. People known to be under 18 only see contextual ads.
                </Notice>
                <Field label="Destination countries" htmlFor="t-dest" hint="Two-letter codes, e.g. PT, ES, CA. Leave empty for any destination.">
                  <input id="t-dest" className="ads-input uppercase" value={form.destinations} onChange={(e) => update({ destinations: e.target.value })} placeholder="PT, ES" />
                </Field>
                <Field label="Where viewers are now (when known)" htmlFor="t-cur" hint="Two-letter codes. Leave empty for anywhere.">
                  <input id="t-cur" className="ads-input uppercase" value={form.viewerCountries} onChange={(e) => update({ viewerCountries: e.target.value })} placeholder="BR, AO" />
                </Field>
                <Field label="Languages" htmlFor="t-lang" hint="Two-letter codes, e.g. pt, en, fr.">
                  <input id="t-lang" className="ads-input" value={form.languages} onChange={(e) => update({ languages: e.target.value })} placeholder="pt" />
                </Field>
                <div>
                  <p className="ads-label">Contexts</p>
                  <div className="flex flex-wrap gap-2">
                    {contexts.map((ctx) => {
                      const on = form.contexts.includes(ctx.code);
                      return (
                        <button key={ctx.code} type="button" className="ads-chip" aria-pressed={on}
                          onClick={() => update({ contexts: on ? form.contexts.filter((c) => c !== ctx.code) : [...form.contexts, ctx.code] })}>
                          {on && <Check className="h-3 w-3" aria-hidden="true" />}{ctx.label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="ads-hint">Some contexts (education, immigration services, insurance, money, housing) need a business-verified advertiser.</p>
                </div>
              </div>
            </Card>
          )}

          {step === 'placements' && (
            <Card title="Where should ads appear?">
              <div className="grid gap-3 sm:grid-cols-2">
                {placements.map((p) => {
                  const on = form.placements.includes(p.code);
                  return (
                    <button key={p.code} type="button" role="checkbox" aria-checked={on} className="ads-choice" disabled={!p.bookable}
                      onClick={() => update({ placements: on ? form.placements.filter((x) => x !== p.code) : [...form.placements, p.code] })}>
                      <span className="flex items-center justify-between font-bold text-white">{p.label}{on && <Check className="h-4 w-4 text-[#1d9bf0]" aria-hidden="true" />}</span>
                      <span className="mt-1 block text-sm text-[#818384]">{p.bookable ? `Formats: ${p.formats.join(', ').toLowerCase()}` : 'Coming soon'}</span>
                    </button>
                  );
                })}
              </div>
              <div className="mt-6 grid gap-4 sm:grid-cols-3">
                <Field label="Pay for" htmlFor="p-billing">
                  <select id="p-billing" className="ads-select" value={form.billingEvent} onChange={(e) => update({ billingEvent: e.target.value as Form['billingEvent'] })}>
                    <option value="CPM">1,000 impressions (CPM)</option>
                    <option value="CPC">Clicks (CPC)</option>
                  </select>
                </Field>
                <Field label="Maximum bid (EUR)" htmlFor="p-bid" hint={`Minimum ${formatMoney(bidFloor)}.`}>
                  <input id="p-bid" className="ads-input" inputMode="decimal" value={form.bid} onChange={(e) => update({ bid: e.target.value })} placeholder={centsToInput(bidFloor)} />
                </Field>
                <Field label="Frequency cap" htmlFor="p-freq" hint="Per person per day.">
                  <select id="p-freq" className="ads-select" value={form.frequency} onChange={(e) => update({ frequency: Number(e.target.value) })}>
                    {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </Field>
              </div>
              <p className="ads-hint mt-4">Charges are calculated by HIMMIH from qualified, de-duplicated impressions and clicks, never above your maximum bid.</p>
            </Card>
          )}

          {step === 'creative' && (
            <Card title="Ads in this campaign" actions={!showCreativeForm ? <button type="button" className="ads-btn" onClick={() => setShowCreativeForm(true)}>New ad</button> : undefined}>
              {showCreativeForm && (
                <div className="mb-6 border-b border-[#343536] pb-6">
                  <CreativeForm accountId={accountId} advertiser={account.name} onCancel={() => setShowCreativeForm(false)}
                    onSaved={(newId) => { setShowCreativeForm(false); creatives.reload(); if (form.creativeIds.length < 5) update({ creativeIds: [...form.creativeIds, newId] }); }} />
                </div>
              )}
              {creatives.loading && !creatives.data ? <Spinner /> : !creatives.data?.length ? (
                <p className="text-sm text-[#818384]">Create your first ad to use it here.</p>
              ) : (
                <ul className="grid gap-4 md:grid-cols-2">
                  {creatives.data.filter((c) => c.review_status !== 'REJECTED').map((c) => {
                    const on = form.creativeIds.includes(c.id);
                    return (
                      <li key={c.id}>
                        <button type="button" role="checkbox" aria-checked={on} className="ads-choice w-full" disabled={!on && form.creativeIds.length >= 5}
                          onClick={() => update({ creativeIds: on ? form.creativeIds.filter((x) => x !== c.id) : [...form.creativeIds, c.id] })}>
                          <span className="mb-3 flex items-center justify-between text-sm font-bold text-white">{c.name}{on && <Check className="h-4 w-4 text-[#1d9bf0]" aria-hidden="true" />}</span>
                          <AdPreview creative={c} advertiser={account.name} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          )}

          {step === 'budget' && (
            <Card title="Budget">
              <div className="space-y-5">
                <div className="flex gap-2">
                  {(['LIFETIME', 'DAILY'] as const).map((type) => (
                    <button key={type} type="button" className="ads-chip" aria-pressed={form.budgetType === type} onClick={() => update({ budgetType: type })}>
                      {type === 'LIFETIME' ? 'Lifetime budget' : 'Daily budget'}
                    </button>
                  ))}
                </div>
                <Field label={form.budgetType === 'DAILY' ? 'Daily budget (EUR)' : 'Total budget (EUR)'} htmlFor="b-amount" hint={`At least ${formatMoney(minDaily)} per day on average.`}>
                  <input id="b-amount" className="ads-input max-w-xs" inputMode="decimal" value={form.budget} onChange={(e) => update({ budget: e.target.value })} placeholder="100" />
                </Field>
                <p className="text-sm text-[#d7dadc]">
                  {total !== null ? <>Campaign total: <span className="font-bold text-white">{formatMoney(total)}</span>. It is reserved from your prepaid balance when you submit; anything unspent returns when the campaign ends.</> : 'Set an amount (and dates, for a daily budget) to see the total.'}
                </p>
              </div>
            </Card>
          )}

          {step === 'schedule' && (
            <Card title="Schedule">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Start" htmlFor="s-start">
                  <input id="s-start" type="datetime-local" className="ads-input" value={form.start} min={toLocalInput(new Date().toISOString())} onChange={(e) => update({ start: e.target.value })} />
                </Field>
                <Field label="End" htmlFor="s-end" hint="Up to 365 days.">
                  <input id="s-end" type="datetime-local" className="ads-input" value={form.end} min={form.start || undefined} onChange={(e) => update({ end: e.target.value })} />
                </Field>
              </div>
            </Card>
          )}

          {step === 'review' && (
            <Card title="Review">
              <ul className="mb-6 space-y-2">
                {checklist.map(([ok, label]) => (
                  <li key={label} className={`flex items-center gap-2 text-sm ${ok ? 'text-white' : 'text-[#818384]'}`}>
                    <span className={`flex h-5 w-5 items-center justify-center rounded-full ${ok ? 'bg-[#1d9bf0] text-black' : 'border border-[#343536]'}`}>{ok && <Check className="h-3 w-3" aria-hidden="true" />}</span>
                    {label}
                  </li>
                ))}
              </ul>
              <dl className="grid gap-4 text-sm sm:grid-cols-2">
                <div><dt className="text-[#818384]">Objective</dt><dd className="font-bold text-white">{OBJECTIVES.find((o) => o.code === form.objective)?.label ?? '—'}</dd></div>
                <div><dt className="text-[#818384]">Placements</dt><dd className="font-bold text-white">{form.placements.join(', ') || '—'}</dd></div>
                <div><dt className="text-[#818384]">Total budget</dt><dd className="font-bold text-white">{total !== null ? formatMoney(total) : '—'}</dd></div>
                <div><dt className="text-[#818384]">Schedule</dt><dd className="font-bold text-white">{formatDate(fromLocalInput(form.start), true)} – {formatDate(fromLocalInput(form.end), true)}</dd></div>
                <div><dt className="text-[#818384]">Ads</dt><dd className="font-bold text-white">{selectedCreatives.length}</dd></div>
              </dl>
              <p className="mt-6 text-sm text-[#818384]">
                Submitting reserves the full budget from your balance and sends the campaign to HIMMIH review. Nothing is shown to anyone until it is approved.
              </p>
              <ErrorNote message={submitError} />
              <button type="button" className="ads-btn-primary mt-4" onClick={submit} disabled={submitting || checklist.some(([ok]) => !ok)}>
                {submitting ? 'Submitting…' : 'Submit for review'}
              </button>
            </Card>
          )}

          {step === 'payment' && submitResult && (
            <PaymentStep accountId={account.id} result={submitResult} campaignId={campaignId.current} minDeposit={Number(settings['billing.min_deposit_cents'] ?? 2000)} />
          )}

          {step !== 'review' && step !== 'payment' && (
            <div className="mt-4 flex justify-end">
              <button type="button" className="ads-btn-primary" onClick={next}>Continue</button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function PaymentStep({ accountId, result, campaignId, minDeposit }: {
  accountId: string; result: { status: string; total_cents: number; shortfall_cents: number }; campaignId: string | null; minDeposit: number;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (result.status === 'PENDING_REVIEW') {
    return (
      <Card title="Submitted for review">
        <p className="text-[#d7dadc]">{formatMoney(result.total_cents)} is reserved from your balance. HIMMIH will review the campaign; you will see the outcome on the campaign page.</p>
        {campaignId && <Link to={`/campaigns/${campaignId}`} className="ads-btn-primary mt-5">Open campaign</Link>}
      </Card>
    );
  }
  const amount = Math.max(result.shortfall_cents, minDeposit);
  async function pay() {
    setBusy(true);
    setError(null);
    try {
      const { url } = await startDeposit(accountId, amount);
      if (!navigateToTrustedCheckout(url)) setError('The payment page could not be opened.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment could not start.');
      setBusy(false);
    }
  }
  return (
    <Card title="Add funds to submit">
      <p className="text-[#d7dadc]">
        This campaign needs {formatMoney(result.total_cents)}. Your available balance is short by <span className="font-bold text-white">{formatMoney(result.shortfall_cents)}</span>.
        After paying, open the campaign and choose <span className="font-bold text-white">Submit again</span>.
      </p>
      <ErrorNote message={error} />
      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" className="ads-btn-primary" onClick={pay} disabled={busy}>Pay {formatMoney(amount)} by card</button>
        {campaignId && <Link to={`/campaigns/${campaignId}`} className="ads-btn">Later</Link>}
      </div>
      <p className="ads-hint mt-3">Payments are processed by Stripe. HIMMIH never sees or stores card numbers.</p>
    </Card>
  );
}
