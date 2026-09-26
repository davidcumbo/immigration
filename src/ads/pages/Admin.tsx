import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Activity, BadgeCheck, ClipboardCheck, LayoutDashboard, Receipt, ScrollText, SlidersHorizontal, Users, type LucideIcon,
} from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb } from '../AdsManagerShell';
import { rpc } from '../api';
import { ADVERTISER_TYPES, formatDate, formatMoney, OBJECTIVES, parseMoneyToCents, VERIFICATION_LABELS } from '../format';
import { randomUrlToken } from '../../lib/adsHandoff';
import { AdPreview, Card, EmptyState, ErrorNote, Field, MetricCard, Notice, PageHeader, Spinner } from '../ui';

type Section = 'overview' | 'reviews' | 'verification' | 'advertisers' | 'billing' | 'policy' | 'system' | 'risk';

const SECTIONS: Array<{ id: Section; label: string; icon: LucideIcon; disabled?: string }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'reviews', label: 'Campaign reviews', icon: ClipboardCheck },
  { id: 'verification', label: 'Verification', icon: BadgeCheck },
  { id: 'advertisers', label: 'Advertisers', icon: Users },
  { id: 'billing', label: 'Billing cases & refunds', icon: Receipt },
  { id: 'policy', label: 'Policy', icon: ScrollText },
  { id: 'system', label: 'System configuration', icon: SlidersHorizontal },
  { id: 'risk', label: 'Fraud & risk', icon: Activity, disabled: 'Arrives with ad delivery' },
];

/** Delivery placements are switched on by the delivery engine's rollout, which is not built yet. */
const DELIVERY_FLAGS = new Set(['ads.feed', 'ads.shorts', 'ads.stories', 'ads.explore', 'ads.search', 'ads.panfilo']);

interface Setting { key: string; value: unknown; description: string | null; updated_at: string }

interface Queue {
  campaigns: Array<{
    case_id: string; requires_senior: boolean; flags: { blocked: string[]; review: string[] }; opened_at: string;
    campaign: { id: string; name: string; objective: string; budget_type: string; budget_cents: number; start_at: string; end_at: string };
    account: { id: string; name: string; advertiser_type: string; verification_level: string; tier: string; high_risk: boolean };
    ad_set: { placements: string[]; targeting: Record<string, string[]>; billing_event: string; bid_cents: number } | null;
    creatives: Array<{ id: string; headline: string; primary_text: string | null; cta: string; destination_url: string; destination_host: string; media_key: string | null; flags: { review: string[] } }>;
  }>;
  verifications: Array<{ id: string; requested_level: string; legal_name: string; registration_number: string | null; website_url: string | null; country_code: string; created_at: string;
    account: { id: string; name: string; advertiser_type: string; verification_level: string; tier: string } }>;
  billing_cases: Array<{ id: string; note: string; created_at: string; account: { id: string; name: string } }>;
}

function useAction(onDone?: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  async function run(fn: () => Promise<unknown>, success: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await fn();
      setMessage(success);
      onDone?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, message, run };
}

function ReviewItem({ item, isAdmin, onDone }: { item: Queue['campaigns'][number]; isAdmin: boolean; onDone(): void }) {
  const [note, setNote] = useState('');
  const action = useAction(onDone);
  const decide = (decision: 'APPROVED' | 'LIMITED' | 'REJECTED') => action.run(
    () => rpc('ads_admin_review_campaign', { p_campaign_id: item.campaign.id, p_decision: decision, p_note: note.trim() || null }),
    `Decision recorded: ${decision.toLowerCase()}.`,
  );
  const needsVerification = item.account.high_risk && !['BUSINESS_VERIFIED', 'ENTERPRISE_VERIFIED'].includes(item.account.verification_level);
  return (
    <Card title={item.campaign.name} actions={<span className="text-xs text-ads-muted">Opened {formatDate(item.opened_at, true)}</span>}>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3 text-sm">
          <p><span className="text-ads-muted">Advertiser:</span> <span className="font-bold text-ads-text">{item.account.name}</span> · {ADVERTISER_TYPES[item.account.advertiser_type]} · {VERIFICATION_LABELS[item.account.verification_level]}</p>
          <p><span className="text-ads-muted">Objective:</span> {OBJECTIVES.find((o) => o.code === item.campaign.objective)?.label} · {item.campaign.budget_type === 'DAILY' ? `${formatMoney(item.campaign.budget_cents)}/day` : formatMoney(item.campaign.budget_cents)} · {formatDate(item.campaign.start_at)} – {formatDate(item.campaign.end_at)}</p>
          <p><span className="text-ads-muted">Placements:</span> {item.ad_set?.placements.join(', ')} · {item.ad_set?.billing_event} max {formatMoney(item.ad_set?.bid_cents ?? 0)}</p>
          <p><span className="text-ads-muted">Targeting:</span> {Object.entries(item.ad_set?.targeting ?? {}).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v.join(', ')}`).join(' · ') || 'Everyone (contextual)'}</p>
          {item.requires_senior && <Notice tone="info">Senior review required{item.flags.review.length ? `: ${item.flags.review.join(', ')}` : ' (high-risk category)'}. Only an ads admin can approve.</Notice>}
          {needsVerification && <Notice>This advertiser must be business-verified before approval.</Notice>}
          <ul className="space-y-1">
            {item.creatives.map((c) => (
              <li key={c.id} className="break-all text-xs text-ads-text-2">Destination: {c.destination_url}</li>
            ))}
          </ul>
          <Field label="Note to advertiser" htmlFor={`note-${item.case_id}`} hint="Required when not approving.">
            <textarea id={`note-${item.case_id}`} className="ads-textarea" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="ads-btn-primary" disabled={action.busy || (item.requires_senior && !isAdmin) || needsVerification} onClick={() => decide('APPROVED')}>Approve</button>
            <button type="button" className="ads-btn" disabled={action.busy || (item.requires_senior && !isAdmin) || needsVerification} onClick={() => decide('LIMITED')}>Approve limited</button>
            <button type="button" className="ads-btn" disabled={action.busy} onClick={() => decide('REJECTED')}>Reject</button>
          </div>
          {action.message && <p className="text-sm text-ads-text">{action.message}</p>}
          <ErrorNote message={action.error} />
        </div>
        <div className="space-y-4">
          {item.creatives.map((c) => <AdPreview key={c.id} creative={c} advertiser={item.account.name} />)}
        </div>
      </div>
    </Card>
  );
}

function VerificationItem({ item, onDone }: { item: Queue['verifications'][number]; onDone(): void }) {
  const [note, setNote] = useState('');
  const action = useAction(onDone);
  return (
    <Card title={`${item.account.name} → ${VERIFICATION_LABELS[item.requested_level]}`}>
      <dl className="mb-4 grid gap-3 text-sm sm:grid-cols-2">
        <div><dt className="text-ads-muted">Legal name</dt><dd className="text-ads-text">{item.legal_name}</dd></div>
        <div><dt className="text-ads-muted">Registration</dt><dd className="text-ads-text">{item.registration_number ?? '—'}</dd></div>
        <div><dt className="text-ads-muted">Website</dt><dd className="break-all text-ads-text">{item.website_url ?? '—'}</dd></div>
        <div><dt className="text-ads-muted">Country</dt><dd className="text-ads-text">{item.country_code}</dd></div>
        <div><dt className="text-ads-muted">Type</dt><dd className="text-ads-text">{ADVERTISER_TYPES[item.account.advertiser_type]}</dd></div>
        <div><dt className="text-ads-muted">Requested</dt><dd className="text-ads-text">{formatDate(item.created_at, true)}</dd></div>
      </dl>
      <Field label="Note" htmlFor={`vnote-${item.id}`}><input id={`vnote-${item.id}`} className="ads-input" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} /></Field>
      <div className="mt-3 flex gap-2">
        <button type="button" className="ads-btn-primary" disabled={action.busy} onClick={() => action.run(() => rpc('ads_admin_review_verification', { p_verification_id: item.id, p_approve: true, p_note: note || null }), 'Approved.')}>Approve</button>
        <button type="button" className="ads-btn" disabled={action.busy} onClick={() => action.run(() => rpc('ads_admin_review_verification', { p_verification_id: item.id, p_approve: false, p_note: note }), 'Rejected.')}>Reject</button>
      </div>
      <ErrorNote message={action.error} />
    </Card>
  );
}

function AccountsTool({ isAdmin }: { isAdmin: boolean }) {
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState('');
  const results = useRpc<Array<{ id: string; name: string; advertiser_type: string; tier: string; verification_level: string; available_cents: number; reserved_cents: number }>>(
    'ads_admin_search_accounts', { p_query: submitted, p_limit: 25 });
  const [selected, setSelected] = useState<string | null>(null);
  const [level, setLevel] = useState('SUSPENDED');
  const [tier, setTier] = useState('business');
  const [money, setMoney] = useState({ type: 'CREDIT', direction: 1, amount: '', reason: '' });
  const [moneyKey, setMoneyKey] = useState(() => randomUrlToken(18));
  const [reason, setReason] = useState('');
  const action = useAction(() => results.reload());
  const account = results.data?.find((a) => a.id === selected);

  return (
    <div className="space-y-6">
      <Card title="Find an advertiser">
        <form className="flex gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); setSubmitted(query.trim()); }}>
          <input className="ads-input" value={query} maxLength={120} onChange={(e) => setQuery(e.target.value)} placeholder="Name or account id" aria-label="Search advertisers" />
          <button type="submit" className="ads-btn">Search</button>
        </form>
        <div className="mt-4 overflow-x-auto">
          {results.loading && !results.data ? <Spinner /> : (
            <table className="ads-table">
              <thead><tr><th>Advertiser</th><th>Type</th><th>Plan</th><th>Verification</th><th className="num">Available</th><th className="num">Reserved</th></tr></thead>
              <tbody>
                {(results.data ?? []).map((a) => (
                  <tr key={a.id} className={selected === a.id ? 'bg-ads-surface-2' : ''}>
                    <td><button type="button" className="font-bold text-ads-text hover:underline" onClick={() => setSelected(a.id)}>{a.name}</button></td>
                    <td>{ADVERTISER_TYPES[a.advertiser_type]}</td><td className="capitalize">{a.tier}</td><td>{VERIFICATION_LABELS[a.verification_level]}</td>
                    <td className="num">{formatMoney(a.available_cents)}</td><td className="num">{formatMoney(a.reserved_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      {account && (
        <Card title={`Manage ${account.name}`}>
          {!isAdmin ? <p className="text-sm text-ads-muted">Account changes and money movements need the ads admin role.</p> : (
            <div className="space-y-6">
              <Field label="Reason (required, recorded in the audit log)" htmlFor="adm-reason">
                <input id="adm-reason" className="ads-input" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
              </Field>
              <div className="flex flex-wrap items-end gap-2">
                <Field label="Verification / enforcement level" htmlFor="adm-level">
                  <select id="adm-level" className="ads-select" value={level} onChange={(e) => setLevel(e.target.value)}>
                    {Object.entries(VERIFICATION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </Field>
                <button type="button" className="ads-btn" disabled={action.busy} onClick={() => window.confirm(`Set ${account.name} to ${VERIFICATION_LABELS[level]}?`) && action.run(
                  () => rpc('ads_admin_set_account_level', { p_account_id: account.id, p_level: level, p_note: reason }), 'Level updated.')}>Apply level</button>
                <Field label="Plan" htmlFor="adm-tier">
                  <select id="adm-tier" className="ads-select" value={tier} onChange={(e) => setTier(e.target.value)}>
                    <option value="basic">Professional (basic)</option><option value="business">Business</option><option value="enterprise">Enterprise</option>
                  </select>
                </Field>
                <button type="button" className="ads-btn" disabled={action.busy} onClick={() => action.run(() => rpc('ads_admin_set_tier', { p_account_id: account.id, p_tier: tier }), 'Plan updated.')}>Apply plan</button>
              </div>
              <div className="flex flex-wrap items-end gap-2 border-t border-ads-border pt-5">
                <Field label="Money movement" htmlFor="adm-money-type">
                  <select id="adm-money-type" className="ads-select" value={`${money.type}:${money.direction}`}
                    onChange={(e) => { const [type, direction] = e.target.value.split(':'); setMoney({ ...money, type, direction: Number(direction) }); }}>
                    <option value="CREDIT:1">Credit (goodwill / promotion)</option>
                    <option value="ADJUSTMENT:1">Adjustment +</option>
                    <option value="ADJUSTMENT:-1">Adjustment −</option>
                    <option value="REFUND:1">Refund of unused balance</option>
                  </select>
                </Field>
                <Field label="Amount (EUR)" htmlFor="adm-amount"><input id="adm-amount" className="ads-input w-32" inputMode="decimal" value={money.amount} onChange={(e) => setMoney({ ...money, amount: e.target.value })} /></Field>
                <button type="button" className="ads-btn-primary" disabled={action.busy} onClick={() => {
                  const cents = parseMoneyToCents(money.amount);
                  if (!cents) return;
                  if (!window.confirm(`${money.type} ${formatMoney(cents)} on ${account.name}?`)) return;
                  action.run(async () => {
                    await rpc('ads_admin_money', { p_account_id: account.id, p_type: money.type, p_direction: money.direction, p_amount_cents: cents, p_reason: reason, p_idempotency_key: moneyKey });
                    setMoneyKey(randomUrlToken(18));
                  }, 'Recorded in the ledger.');
                }}>Record</button>
              </div>
              <p className="ads-hint">Refunds recorded here reduce the advertiser balance; the actual transfer back to the card is issued in Stripe by finance.</p>
            </div>
          )}
          {action.message && <p className="mt-3 text-sm text-ads-text">{action.message}</p>}
          <ErrorNote message={action.error} />
        </Card>
      )}
    </div>
  );
}

function BillingCase({ item, onDone }: { item: Queue['billing_cases'][number]; onDone(): void }) {
  const [note, setNote] = useState('');
  const action = useAction(onDone);
  return (
    <li className="flex flex-col gap-2 py-3">
      <p className="text-sm text-ads-text"><span className="font-bold">{item.account.name}</span> · {formatDate(item.created_at, true)}</p>
      <p className="text-sm text-ads-text-2">{item.note}</p>
      <div className="flex gap-2">
        <input className="ads-input" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Resolution note" aria-label="Resolution note" />
        <button type="button" className="ads-btn" disabled={action.busy} onClick={() => action.run(() => rpc('ads_admin_resolve_case', { p_case_id: item.id, p_note: note }), 'Resolved.')}>Resolve</button>
      </div>
      <ErrorNote message={action.error} />
    </li>
  );
}

function PolicySection({ isAdmin }: { isAdmin: boolean }) {
  const [domain, setDomain] = useState('');
  const [reason, setReason] = useState('');
  const action = useAction();
  return (
    <div className="space-y-4">
      <Card title="Advertising policy" description="Enforced by the database on every submission, before any human review.">
        <ul className="grid gap-3 text-sm text-ads-text-2 md:grid-cols-2">
          <li><span className="font-bold text-ads-text">Prohibited:</span> guaranteed visas, residency or citizenship; fake documents; unlicensed immigration advice; misleading pricing; sensitive-data targeting.</li>
          <li><span className="font-bold text-ads-text">Senior review:</span> immigration, education, insurance, financial and accommodation advertisers, and any flagged claim.</li>
          <li><span className="font-bold text-ads-text">Verification:</span> high-risk categories must be business-verified before approval.</li>
          <li><span className="font-bold text-ads-text">Destinations:</span> HTTPS only, blocked domains refused, final URLs re-checked on every change.</li>
        </ul>
      </Card>
      <Card title="Block a destination domain" description="Applies to every advertiser immediately and is recorded in the audit log.">
        {!isAdmin ? <Notice>Blocking domains needs the ads admin role.</Notice> : (
          <form className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={(e: FormEvent) => {
            e.preventDefault();
            action.run(async () => { await rpc('ads_admin_block_domain', { p_domain: domain, p_reason: reason }); setDomain(''); setReason(''); }, 'Domain blocked for all advertisers.');
          }}>
            <Field label="Domain" htmlFor="blk-domain"><input id="blk-domain" className="ads-input" value={domain} maxLength={253} onChange={(e) => setDomain(e.target.value)} placeholder="scam-visas.example" required /></Field>
            <Field label="Reason" htmlFor="blk-reason"><input id="blk-reason" className="ads-input" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} required minLength={3} /></Field>
            <button type="submit" className="ads-btn-primary" disabled={action.busy}>Block domain</button>
          </form>
        )}
        {action.message && <p className="mt-3 text-sm text-ads-text">{action.message}</p>}
        <ErrorNote message={action.error} />
      </Card>
    </div>
  );
}

function SystemSection({ isAdmin }: { isAdmin: boolean }) {
  const settings = useRpc<Setting[]>('ads_admin_settings', {});
  const action = useAction(() => settings.reload());
  const list = settings.data ?? [];
  const flags = list.filter((s) => typeof s.value === 'boolean');
  const limits = list.filter((s) => typeof s.value !== 'boolean');

  function toggle(s: Setting) {
    const next = !s.value;
    if (next && s.key === 'ads.enabled'
      && !window.confirm('Open Ads Manager to every eligible advertiser? Only do this with explicit launch authorization.')) return;
    action.run(() => rpc('ads_admin_update_setting', { p_key: s.key, p_value: next }), `${s.key} ${next ? 'turned on' : 'turned off'}.`);
  }

  return (
    <div className="space-y-4">
      {!isAdmin && <Notice>Changes need the ads admin role.</Notice>}
      <ErrorNote message={settings.error ?? action.error} onRetry={settings.error ? settings.reload : undefined} />
      {action.message && <Notice tone="info">{action.message}</Notice>}
      {settings.loading && !settings.data ? <Spinner /> : (
        <>
          <Card title="Rollout flags" flush description="Delivery placements stay locked until the delivery engine ships in a later phase.">
            <div className="overflow-x-auto">
              <table className="ads-table">
                <thead><tr><th>Flag</th><th>Description</th><th>Updated</th><th className="w-28">State</th></tr></thead>
                <tbody>
                  {flags.map((s) => {
                    const locked = DELIVERY_FLAGS.has(s.key) && s.value !== true;
                    return (
                      <tr key={s.key}>
                        <td className="whitespace-nowrap font-mono text-xs text-ads-text">{s.key}</td>
                        <td className="text-xs">{s.description}{locked && <span className="block text-ads-muted">Coming in a future delivery phase.</span>}</td>
                        <td className="whitespace-nowrap text-xs">{formatDate(s.updated_at)}</td>
                        <td>
                          <button type="button" className="ads-chip" aria-pressed={s.value === true} aria-label={`${s.key}: ${s.value ? 'on' : 'off'}`}
                            disabled={!isAdmin || action.busy || locked} onClick={() => toggle(s)}>
                            {s.value ? 'On' : 'Off'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
          <Card title="Limits" flush description="Money values are in cents of the account currency.">
            <div className="overflow-x-auto">
              <table className="ads-table">
                <thead><tr><th>Setting</th><th>Description</th><th className="w-36">Value</th></tr></thead>
                <tbody>
                  {limits.map((s) => (
                    <tr key={s.key}>
                      <td className="whitespace-nowrap font-mono text-xs text-ads-text">{s.key}</td>
                      <td className="text-xs">{s.description}</td>
                      <td>
                        <input className="ads-input w-28" inputMode="numeric" defaultValue={String(s.value)} disabled={!isAdmin || action.busy} aria-label={s.key}
                          onBlur={(e) => {
                            const next = Number(e.target.value);
                            if (Number.isSafeInteger(next) && next !== s.value) action.run(() => rpc('ads_admin_update_setting', { p_key: s.key, p_value: next }), `${s.key} updated.`);
                          }} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

export function Admin() {
  useCrumb(null);
  const { bootstrap } = useAds();
  const [params, setParams] = useSearchParams();
  const requested = params.get('section') as Section | null;
  const section: Section = SECTIONS.some((s) => s.id === requested && !s.disabled) ? requested as Section : 'overview';
  const isStaff = Boolean(bootstrap?.access.is_staff);
  const queue = useRpc<Queue>('ads_admin_queue', isStaff ? {} : null);
  if (!isStaff) return <EmptyState title="Not available" body="Ads administration is for HIMMIH staff." />;
  const isAdmin = Boolean(bootstrap?.access.is_ads_admin);
  const q = queue.data;
  const go = (id: Section) => setParams(id === 'overview' ? {} : { section: id });
  const counts: Partial<Record<Section, number>> = { reviews: q?.campaigns.length, verification: q?.verifications.length, billing: q?.billing_cases.length };
  const needsQueue = section === 'overview' || section === 'reviews' || section === 'verification' || section === 'billing';

  return (
    <>
      <PageHeader eyebrow="HIMMIH staff" title="Ads administration" description="Every decision is audited. Payment never approves an ad." />
      <div className="grid gap-4 lg:grid-cols-[15.5rem_minmax(0,1fr)]">
        <nav aria-label="Administration sections" className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
          {SECTIONS.map(({ id, label, icon: Icon, disabled }) => (
            <button key={id} type="button" className={`ads-nav-link shrink-0 ${section === id ? 'active' : ''}`} aria-current={section === id ? 'page' : undefined}
              disabled={Boolean(disabled)} title={disabled} onClick={() => go(id)}>
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="flex-1 truncate text-left">{label}</span>
              {counts[id] ? <span className="rounded bg-ads-surface-2 px-1.5 text-[11px] font-bold text-ads-text">{counts[id]}</span> : null}
              {disabled && <span className="hidden text-[10px] font-semibold uppercase text-ads-muted xl:inline">Later</span>}
            </button>
          ))}
        </nav>

        <div className="min-w-0 space-y-4">
          {needsQueue && <ErrorNote message={queue.error} onRetry={queue.reload} />}
          {needsQueue && queue.loading && !q ? <Spinner /> : null}

          {section === 'overview' && q && (
            <>
              <section aria-label="Queues" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                <MetricCard label="Campaigns to review" value={q.campaigns.length} />
                <MetricCard label="Senior reviews" value={q.campaigns.filter((c) => c.requires_senior).length} />
                <MetricCard label="Verification requests" value={q.verifications.length} />
                <MetricCard label="Open billing cases" value={q.billing_cases.length} />
              </section>
              <Card title="Delivery">
                <p className="text-sm text-ads-text-2">
                  No ads are shown to HIMMIH members yet. Approved campaigns wait until the delivery engine and its placements ship in a later
                  phase; the placement flags under System configuration stay locked until then.
                </p>
              </Card>
              <Card title="Your access">
                <p className="text-sm text-ads-text-2">{isAdmin ? 'Ads admin — you can approve senior reviews, change accounts, record money movements and change settings.' : 'Ads reviewer — you can review standard campaigns and verifications. Senior reviews, account changes and settings need an ads admin.'}</p>
              </Card>
            </>
          )}
          {section === 'reviews' && q && (q.campaigns.length
            ? q.campaigns.map((item) => <ReviewItem key={item.case_id} item={item} isAdmin={isAdmin} onDone={queue.reload} />)
            : <Card><EmptyState title="Review queue is clear" body="Submitted campaigns appear here after automated policy screening." /></Card>)}
          {section === 'verification' && q && (q.verifications.length
            ? q.verifications.map((item) => <VerificationItem key={item.id} item={item} onDone={queue.reload} />)
            : <Card><EmptyState title="No verification requests" /></Card>)}
          {section === 'advertisers' && <AccountsTool isAdmin={isAdmin} />}
          {section === 'billing' && q && (
            <>
              <Notice>Refunds of unused balance are recorded from Advertisers → Manage (money movement); the transfer back to the card is issued in Stripe by finance.</Notice>
              {q.billing_cases.length ? (
                <Card title="Open billing cases">
                  <ul className="divide-y divide-ads-border">
                    {q.billing_cases.map((c) => <BillingCase key={c.id} item={c} onDone={queue.reload} />)}
                  </ul>
                </Card>
              ) : <Card><EmptyState title="No billing cases" body="Disputes, failed refunds and payment anomalies open a case here." /></Card>}
            </>
          )}
          {section === 'policy' && <PolicySection isAdmin={isAdmin} />}
          {section === 'system' && <SystemSection isAdmin={isAdmin} />}
        </div>
      </div>
    </>
  );
}
