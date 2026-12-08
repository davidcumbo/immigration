import { useState, type FormEvent } from 'react';
import { Plus, RefreshCw, Search, Sparkles, Users } from 'lucide-react';
import { useRpc } from '../BusinessContext';
import { rpc } from '../api';
import { Card, Dialog, DialogCancelButton, DialogPrimaryButton, EmptyState, ErrorNote, Field, Notice, Spinner } from '../ui';
import { countryName, formatCount, formatDateTime } from '../format';
import { useBusinessT } from '../i18n';
import { formatUsd } from '../plans/money';
import { BusinessTransferEvidenceLegend, BusinessTransferEvidenceRow, useBusinessTransferEvidence } from '../TransferEvidence';
import type { FoundOrganization } from '../plans/types';

interface AdminPack { code: string; name: string; credits: number; price_cents: number; currency: string; is_active: boolean; sort_order: number }
interface AdminCaps { code: string; name: string; session_window_hours: number; session_limit: number; weekly_limit: number; weekly_advanced_limit: number }
interface AdminPanfiloData {
  can_change: boolean;
  enabled: boolean;
  packs: AdminPack[];
  caps: AdminCaps[];
  plans: Array<{ code: string; name: string; ai_plan_code: string }>;
  requests: Array<{ id: string; organization_name: string; pack_name: string; credits: number; amount_cents: number; reference: string; created_at: string; requested_by: string | null }>;
  purchases: Array<{ id: string; organization_name: string | null; pack_name: string; credits: number; amount_cents: number; source: string; status: string; created_at: string }>;
}

const BLANK_PACK: AdminPack = { code: '', name: '', credits: 5000, price_cents: 900, currency: 'USD', is_active: true, sort_order: 100 };

function PackEditor({ pack, isNew, onClose, onSaved }: { pack: AdminPack; isNew: boolean; onClose(): void; onSaved(): void }) {
  const { t } = useBusinessT();
  const [draft, setDraft] = useState({ ...pack, price: pack.price_cents % 100 === 0 ? String(pack.price_cents / 100) : (pack.price_cents / 100).toFixed(2) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...patch }));

  async function save(event: FormEvent) {
    event.preventDefault();
    const priceCents = Math.round(Number(draft.price.replace(',', '.')) * 100);
    if (!Number.isFinite(priceCents)) { setError(t('admin.plans.badPrice')); return; }
    setBusy(true);
    setError(null);
    try {
      await rpc('business_admin_save_credit_pack', {
        p_code: draft.code.trim(), p_name: draft.name.trim(), p_credits: Number(draft.credits), p_price_cents: priceCents,
        p_is_active: draft.is_active, p_sort_order: Number(draft.sort_order),
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open title={isNew ? t('admin.panfilo.newPack') : t('admin.panfilo.editPack', { name: pack.name })} onClose={onClose}
      footer={<>
        <DialogCancelButton onClick={onClose} label={t('common.cancel')} />
        <DialogPrimaryButton
          type="submit"
          form="biz-pack-editor"
          label={busy ? t('common.saving') : t('common.save')}
          disabled={busy}
          busy={busy}
          icon="check"
        />
      </>}>
      <form id="biz-pack-editor" onSubmit={save} className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={t('admin.panfilo.packCode')} htmlFor="biz-pack-code" hint={t('admin.plans.codeHint')}>
          <input id="biz-pack-code" className="biz-input" value={draft.code} maxLength={31} disabled={!isNew} required onChange={(e) => set({ code: e.target.value.toLowerCase() })} />
        </Field>
        <Field label={t('admin.panfilo.packName')} htmlFor="biz-pack-name">
          <input id="biz-pack-name" className="biz-input" value={draft.name} maxLength={40} required onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label={t('admin.panfilo.packCredits')} htmlFor="biz-pack-credits">
          <input id="biz-pack-credits" className="biz-input" type="number" min={100} max={10000000} step={100} value={draft.credits} onChange={(e) => set({ credits: Number(e.target.value) })} />
        </Field>
        <Field label={t('admin.plans.price')} htmlFor="biz-pack-price">
          <input id="biz-pack-price" className="biz-input" inputMode="decimal" value={draft.price} onChange={(e) => set({ price: e.target.value })} />
        </Field>
        <Field label={t('admin.plans.order')} htmlFor="biz-pack-sort">
          <input id="biz-pack-sort" className="biz-input" type="number" min={0} max={1000} value={draft.sort_order} onChange={(e) => set({ sort_order: Number(e.target.value) })} />
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm text-biz-text">
          <input type="checkbox" checked={draft.is_active} onChange={(e) => set({ is_active: e.target.checked })} />{t('admin.plans.onSale')}
        </label>
        <div className="sm:col-span-2"><ErrorNote message={error} /></div>
      </form>
    </Dialog>
  );
}

function ReviewRequest({ request, approve, onClose, onDone }: {
  request: AdminPanfiloData['requests'][number]; approve: boolean; onClose(): void; onDone(): void;
}) {
  const { t } = useBusinessT();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function decide() {
    setBusy(true);
    setError(null);
    try {
      await rpc('business_admin_review_credit_request', { p_request_id: request.id, p_approve: approve, p_note: note.trim() || null });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open title={approve ? t('admin.panfilo.approveTitle') : t('admin.panfilo.rejectTitle')} onClose={onClose}
      footer={<>
        <DialogCancelButton onClick={onClose} label={t('common.cancel')} />
        <DialogPrimaryButton
          label={approve ? t('admin.panfilo.approve') : t('admin.panfilo.reject')}
          disabled={busy || (!approve && note.trim().length === 0)}
          busy={busy}
          onClick={() => void decide()}
          icon="check"
        />
      </>}>
      <div className="flex flex-col gap-3 text-sm text-biz-text-2">
        <p>{t('admin.panfilo.requestLine', { org: request.organization_name, pack: request.pack_name, credits: formatCount(request.credits), amount: formatUsd(request.amount_cents), reference: request.reference })}</p>
        {approve && <p>{t('admin.panfilo.approveBody')}</p>}
        <Field label={approve ? t('admin.panfilo.noteOptional') : t('admin.panfilo.noteRequired')} htmlFor="biz-credit-note" required={!approve}>
          <input id="biz-credit-note" className="biz-input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <ErrorNote message={error} />
      </div>
    </Dialog>
  );
}

function GrantCredits({ onDone }: { onDone(): void }) {
  const { t } = useBusinessT();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<FoundOrganization[] | null>(null);
  const [picked, setPicked] = useState<FoundOrganization | null>(null);
  const [credits, setCredits] = useState(1000);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function search(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      setFound(await rpc<FoundOrganization[]>('business_admin_find_organizations', { p_query: query.trim() }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    }
  }

  async function grant(event: FormEvent) {
    event.preventDefault();
    if (!picked) return;
    setBusy(true);
    setError(null);
    try {
      await rpc('business_admin_grant_credits', { p_org_id: picked.id, p_credits: credits, p_reason: reason.trim() });
      setDone(true);
      setPicked(null);
      setReason('');
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={t('admin.panfilo.grantTitle')} description={t('admin.panfilo.grantBody')}>
      <form onSubmit={search} className="flex flex-wrap items-end gap-2">
        <div className="min-w-[200px] flex-1">
          <Field label={t('admin.plans.findOrganization')} htmlFor="biz-credits-find">
            <input id="biz-credits-find" className="biz-input" value={query} maxLength={80} onChange={(e) => { setQuery(e.target.value); setDone(false); }} />
          </Field>
        </div>
        <button type="submit" className="biz-btn" disabled={query.trim().length < 2}><Search className="h-4 w-4" aria-hidden="true" />{t('admin.plans.search')}</button>
      </form>
      {found && !picked && (
        found.length === 0 ? <p className="mt-3 text-sm text-biz-muted">{t('admin.plans.noneFound')}</p> : (
          <ul className="mt-3 divide-y divide-biz-border rounded-lg border border-biz-border">
            {found.map((org) => (
              <li key={org.id}>
                <button type="button" className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-biz-surface-2" onClick={() => setPicked(org)}>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold text-biz-text">{org.name}</span>
                    <span className="block text-xs text-biz-muted">{countryName(org.country_code)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )
      )}
      {picked && (
        <form onSubmit={grant} className="mt-4 grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
          <p className="text-sm font-bold text-biz-text sm:col-span-2">{picked.name}</p>
          <Field label={t('admin.panfilo.packCredits')} htmlFor="biz-grant-credits">
            <input id="biz-grant-credits" className="biz-input" type="number" min={1} max={10000000} step={100} value={credits} onChange={(e) => setCredits(Number(e.target.value))} />
          </Field>
          <Field label={t('admin.plans.reason')} htmlFor="biz-grant-credits-reason" required>
            <input id="biz-grant-credits-reason" className="biz-input" maxLength={500} value={reason} required onChange={(e) => setReason(e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="button" className="biz-btn" onClick={() => setPicked(null)}>{t('common.cancel')}</button>
            <button type="submit" className="biz-btn-primary" disabled={busy || reason.trim().length < 3 || credits < 1}>{t('admin.panfilo.grant')}</button>
          </div>
        </form>
      )}
      {done && <div className="mt-3"><Notice tone="info">{t('admin.panfilo.granted')}</Notice></div>}
      <div className="mt-3"><ErrorNote message={error} /></div>
    </Card>
  );
}

interface AudienceState { min_group: number; computed_at: string | null; groups: number; can_change: boolean }

/**
 * The audience snapshot Panfilo.ai for business reads (groups of 20 or more, made once a day while it
 * is on): when it was made, and — for a Business administrator — making it now, at most once an hour.
 */
function AudienceCard() {
  const { t } = useBusinessT();
  const state = useRpc<AudienceState>('business_admin_audience', {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  async function refresh() {
    setBusy(true);
    setError(null);
    setDone(false);
    try {
      await rpc('business_admin_audience_refresh', {});
      setDone(true);
      state.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }
  const data = state.data;
  return (
    <Card title={t('admin.panfilo.audienceTitle')} description={t('admin.panfilo.audienceBody', { count: data?.min_group ?? 20 })}
      actions={data?.can_change ? (
        <button type="button" className="biz-btn" disabled={busy} onClick={() => void refresh()}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" />{busy ? t('common.saving') : t('admin.panfilo.audienceRefresh')}
        </button>
      ) : undefined}>
      <ErrorNote message={state.error} onRetry={state.reload} />
      {data && (
        <p className="flex items-center gap-2 text-sm text-biz-text-2" data-testid="admin-audience-state">
          <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
          {data.computed_at ? t('admin.panfilo.audienceLine', { groups: formatCount(data.groups), date: formatDateTime(data.computed_at) }) : t('admin.panfilo.audienceNever')}
        </p>
      )}
      {done && <div className="mt-3"><Notice tone="info">{t('admin.panfilo.audienceRefreshed')}</Notice></div>}
      <div className="mt-3"><ErrorNote message={error} /></div>
    </Card>
  );
}

/** Business › Administração › Panfilo.ai: HIMMIH staff read it; only Business administrators change it. */
export function AdminPanfilo() {
  const { t } = useBusinessT();
  const data = useRpc<AdminPanfiloData>('business_admin_panfilo', {});
  const [editing, setEditing] = useState<{ pack: AdminPack; isNew: boolean } | null>(null);
  const [deciding, setDeciding] = useState<{ request: AdminPanfiloData['requests'][number]; approve: boolean } | null>(null);
  const [capsError, setCapsError] = useState<string | null>(null);
  // The bank-transfer evidence of the waiting requests (date, time, place, selfie); every read is recorded.
  const evidence = useBusinessTransferEvidence(data.data?.requests.map((request) => request.reference) ?? []);

  if (data.error) return <ErrorNote message={data.error} onRetry={data.reload} />;
  if (!data.data) return <Spinner />;
  const { can_change: canChange, enabled, packs, caps, plans, requests, purchases } = data.data;
  const changed = () => { setEditing(null); setDeciding(null); data.reload(); };

  async function setCaps(planCode: string, aiPlanCode: string) {
    setCapsError(null);
    try {
      await rpc('business_admin_set_plan_ai', { p_plan_code: planCode, p_ai_plan_code: aiPlanCode });
      data.reload();
    } catch (err) {
      setCapsError(err instanceof Error ? err.message : t('error.generic'));
    }
  }

  return (
    <div className="flex flex-col gap-5" data-testid="business-admin-panfilo">
      <Notice tone={enabled ? 'info' : 'neutral'} icon={<Sparkles className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}>
        {enabled ? t('admin.panfilo.on') : t('admin.panfilo.off')}
      </Notice>

      <Card title={t('admin.panfilo.capsTitle')} description={t('admin.panfilo.capsBody')}>
        <ul className="flex flex-col gap-3">
          {plans.map((plan) => {
            const current = caps.find((cap) => cap.code === plan.ai_plan_code);
            return (
              <li key={plan.code} className="biz-action-row px-0">
                <span className="biz-action-row-main min-w-0">
                  <span className="block text-sm font-bold text-biz-text">{plan.name}</span>
                  {current && (
                    <span className="block text-xs text-biz-muted">
                      {t('admin.panfilo.capsLine', { session: formatCount(current.session_limit), hours: current.session_window_hours, week: formatCount(current.weekly_limit) })}
                    </span>
                  )}
                </span>
                <div className="biz-action-row-actions">
                  <select className="biz-select w-full sm:w-auto" value={plan.ai_plan_code} disabled={!canChange} aria-label={t('admin.panfilo.capsFor', { name: plan.name })}
                    onChange={(e) => void setCaps(plan.code, e.target.value)}>
                    {caps.map((cap) => <option key={cap.code} value={cap.code}>{cap.name}</option>)}
                  </select>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="mt-3"><ErrorNote message={capsError} /></div>
      </Card>

      <Card title={t('admin.panfilo.packsTitle')} description={t('admin.panfilo.packsBody')}
        actions={canChange ? <button type="button" className="biz-btn" onClick={() => setEditing({ pack: BLANK_PACK, isNew: true })}><Plus className="h-4 w-4" aria-hidden="true" />{t('admin.panfilo.newPack')}</button> : undefined}>
        {packs.length === 0 ? <EmptyState title={t('panfilo.credits.noPacks')} /> : (
          <ul className="divide-y divide-biz-border">
            {packs.map((pack) => (
              <li key={pack.code} className="biz-action-row px-0 py-2.5">
                <span className="biz-action-row-main min-w-0">
                  <span className="block text-sm font-bold text-biz-text">{pack.name} {!pack.is_active && <span className="font-normal text-biz-muted">· {t('admin.plans.hidden')}</span>}</span>
                  <span className="block text-xs text-biz-muted">{t('panfilo.credits.packLine', { credits: formatCount(pack.credits) })} · {formatUsd(pack.price_cents)}</span>
                </span>
                {canChange && (
                  <div className="biz-action-row-actions">
                    <button type="button" className="biz-btn" onClick={() => setEditing({ pack, isNew: false })}>{t('common.edit')}</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title={t('admin.panfilo.requestsTitle', { count: requests.length })} flush>
        {requests.length === 0 ? <EmptyState title={t('admin.panfilo.noRequests')} /> : (
          <>
          <div className="px-5 pt-3"><BusinessTransferEvidenceLegend /></div>
          <div className="px-5 pb-4">
          <ul className="dash-rows">
            {requests.map((request) => (
              <BusinessTransferEvidenceRow key={request.id} reference={request.reference} state={evidence.stateOf(request.reference)} onChanged={evidence.reload}
                head={<>
                  <span className="dash-row-title">{request.organization_name}{request.requested_by ? ` · ${request.requested_by}` : ''}</span>
                  <span className="dash-row-desc">{request.pack_name} · {formatCount(request.credits)} · {formatUsd(request.amount_cents)} · {formatDateTime(request.created_at)}</span>
                </>}
                actions={canChange && (
                  <>
                    <button type="button" className="biz-btn-primary" onClick={() => setDeciding({ request, approve: true })}>{t('admin.panfilo.approve')}</button>
                    <button type="button" className="biz-btn" onClick={() => setDeciding({ request, approve: false })}>{t('admin.panfilo.reject')}</button>
                  </>
                )} />
            ))}
          </ul>
          </div>
          </>
        )}
      </Card>

      {canChange && <GrantCredits onDone={data.reload} />}

      <AudienceCard />

      <Card title={t('admin.panfilo.purchasesTitle')} flush>
        {purchases.length === 0 ? <EmptyState title={t('admin.panfilo.noPurchases')} /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="text-xs text-biz-muted">
                <tr>
                  <th className="px-5 py-2 font-semibold">{t('plan.paymentDate')}</th>
                  <th className="px-5 py-2 font-semibold">{t('admin.panfilo.organization')}</th>
                  <th className="px-5 py-2 font-semibold">{t('admin.panfilo.pack')}</th>
                  <th className="px-5 py-2 font-semibold">{t('plan.paymentMethod')}</th>
                  <th className="px-5 py-2 text-right font-semibold">{t('plan.paymentAmount')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-biz-border">
                {purchases.map((purchase) => (
                  <tr key={purchase.id} className="text-biz-text-2">
                    <td className="px-5 py-2.5">{formatDateTime(purchase.created_at)}</td>
                    <td className="px-5 py-2.5 font-semibold text-biz-text">{purchase.organization_name ?? '—'}</td>
                    <td className="px-5 py-2.5">{purchase.pack_name} · {formatCount(purchase.credits)}</td>
                    <td className="px-5 py-2.5">{t(`plan.source.${purchase.source}`)}{purchase.status === 'reversed' && <> · <span className="font-semibold text-biz-text">{t('plan.reversed')}</span></>}</td>
                    <td className="px-5 py-2.5 text-right font-bold text-biz-text">{formatUsd(purchase.amount_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {editing && <PackEditor pack={editing.pack} isNew={editing.isNew} onClose={() => setEditing(null)} onSaved={changed} />}
      {deciding && <ReviewRequest request={deciding.request} approve={deciding.approve} onClose={() => setDeciding(null)} onDone={changed} />}
    </div>
  );
}
