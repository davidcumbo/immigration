import { useState, type FormEvent } from 'react';
import { Gem, Plus, Search } from 'lucide-react';
import { useRpc } from '../BusinessContext';
import { rpc } from '../api';
import { Card, Dialog, DialogCancelButton, DialogPrimaryButton, EmptyState, ErrorNote, Field, Notice, Spinner } from '../ui';
import { countryName, formatDate, formatDateTime } from '../format';
import { useBusinessT } from '../i18n';
import { formatUsd } from './money';
import { BusinessTransferEvidenceLegend, BusinessTransferEvidenceRow, useBusinessTransferEvidence } from '../TransferEvidence';
import type { AdminPlan, AdminPlans as AdminPlansData, FoundOrganization } from './types';

type Translate = ReturnType<typeof useBusinessT>['t'];

const BLANK_PLAN: AdminPlan = {
  code: '', name: '', duration_months: 1, price_cents: 2900, currency: 'USD', max_members: 10, max_open_jobs: 10,
  includes_talents: true, includes_panfilo: true, featured: false, is_active: true, sort_order: 100, updated_at: '',
};

function statusLabel(t: Translate, status: string): string {
  return status === 'trial' ? t('plan.status.trial') : status === 'active' ? t('admin.plans.statusActive') : t('plan.status.none');
}

/** Creates or edits one plan. A change applies to the time organizations already have; payments keep their price. */
function PlanEditor({ plan, isNew, onClose, onSaved }: { plan: AdminPlan; isNew: boolean; onClose(): void; onSaved(): void }) {
  const { t } = useBusinessT();
  const [draft, setDraft] = useState({ ...plan, price: plan.price_cents % 100 === 0 ? String(plan.price_cents / 100) : (plan.price_cents / 100).toFixed(2) });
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
      await rpc('business_admin_save_plan', {
        p_code: draft.code.trim(), p_name: draft.name.trim(), p_duration_months: Number(draft.duration_months), p_price_cents: priceCents,
        p_max_members: Number(draft.max_members), p_max_open_jobs: Number(draft.max_open_jobs), p_includes_talents: draft.includes_talents,
        p_includes_panfilo: draft.includes_panfilo, p_featured: draft.featured, p_is_active: draft.is_active, p_sort_order: Number(draft.sort_order),
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  const check = (key: 'includes_talents' | 'includes_panfilo' | 'featured' | 'is_active', label: string) => (
    <label className="flex items-center gap-2 text-sm text-biz-text">
      <input type="checkbox" checked={draft[key]} onChange={(e) => set({ [key]: e.target.checked } as Partial<typeof draft>)} />{label}
    </label>
  );

  return (
    <Dialog open title={isNew ? t('admin.plans.new') : t('admin.plans.edit', { name: plan.name })} onClose={onClose}
      footer={<>
        <DialogCancelButton onClick={onClose} label={t('common.cancel')} />
        <DialogPrimaryButton
          type="submit"
          form="biz-plan-editor"
          label={busy ? t('common.saving') : t('common.save')}
          disabled={busy}
          busy={busy}
          icon="check"
        />
      </>}>
      <form id="biz-plan-editor" onSubmit={save} className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
        {isNew && (
          <Field label={t('admin.plans.code')} htmlFor="biz-plan-code" hint={t('admin.plans.codeHint')} required>
            <input id="biz-plan-code" className="biz-input" value={draft.code} maxLength={31} required onChange={(e) => set({ code: e.target.value.toLowerCase() })} />
          </Field>
        )}
        <Field label={t('admin.plans.name')} htmlFor="biz-plan-name" required>
          <input id="biz-plan-name" className="biz-input" value={draft.name} maxLength={40} required onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label={t('admin.plans.months')} htmlFor="biz-plan-months" required>
          <input id="biz-plan-months" className="biz-input" type="number" min={1} max={36} step={1} value={draft.duration_months} required onChange={(e) => set({ duration_months: Number(e.target.value) })} />
        </Field>
        <Field label={t('admin.plans.price')} htmlFor="biz-plan-price" hint={t('admin.plans.priceHint')} required>
          <input id="biz-plan-price" className="biz-input" inputMode="decimal" value={draft.price} required onChange={(e) => set({ price: e.target.value })} />
        </Field>
        <Field label={t('admin.plans.members')} htmlFor="biz-plan-members" required>
          <input id="biz-plan-members" className="biz-input" type="number" min={1} max={1000} step={1} value={draft.max_members} required onChange={(e) => set({ max_members: Number(e.target.value) })} />
        </Field>
        <Field label={t('admin.plans.jobs')} htmlFor="biz-plan-jobs" required>
          <input id="biz-plan-jobs" className="biz-input" type="number" min={0} max={1000} step={1} value={draft.max_open_jobs} required onChange={(e) => set({ max_open_jobs: Number(e.target.value) })} />
        </Field>
        <Field label={t('admin.plans.order')} htmlFor="biz-plan-order">
          <input id="biz-plan-order" className="biz-input" type="number" min={0} max={1000} step={1} value={draft.sort_order} onChange={(e) => set({ sort_order: Number(e.target.value) })} />
        </Field>
        <div className="flex flex-col gap-2 sm:col-span-2">
          {check('includes_talents', t('plan.includes.talents'))}
          {check('includes_panfilo', t('plan.includes.panfilo'))}
          {check('featured', t('admin.plans.featured'))}
          {check('is_active', t('admin.plans.onSale'))}
        </div>
        <div className="sm:col-span-2"><ErrorNote message={error} /></div>
      </form>
    </Dialog>
  );
}

/** Approve (the transfer arrived) or refuse (with the reason the organization will read). */
function RequestDecision({ request, approve, onClose, onDone }: {
  request: AdminPlansData['requests'][number]; approve: boolean; onClose(): void; onDone(): void;
}) {
  const { t } = useBusinessT();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function decide() {
    setBusy(true);
    setError(null);
    try {
      await rpc('business_admin_review_plan_request', { p_request_id: request.id, p_approve: approve, p_note: note.trim() || null });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open title={approve ? t('admin.plans.approveTitle') : t('admin.plans.rejectTitle')} onClose={onClose}
      footer={<>
        <DialogCancelButton onClick={onClose} label={t('common.cancel')} />
        <DialogPrimaryButton
          label={approve ? t('admin.plans.approve') : t('admin.plans.reject')}
          disabled={busy || (!approve && !note.trim())}
          busy={busy}
          onClick={() => void decide()}
          icon="check"
        />
      </>}>
      <div className="flex flex-col gap-3 text-sm text-biz-text-2">
        <p>{t(approve ? 'admin.plans.approveBody' : 'admin.plans.rejectBody', {
          organization: request.organization_name, name: request.plan_name, amount: formatUsd(request.amount_cents), reference: request.reference,
        })}</p>
        <Field label={approve ? t('admin.plans.noteOptional') : t('admin.plans.reason')} htmlFor="biz-plan-note" required={!approve}>
          <textarea id="biz-plan-note" className="biz-input min-h-[88px]" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <ErrorNote message={error} />
      </div>
    </Dialog>
  );
}

/** A plan given by HIMMIH: find the organization by name, then the plan, the months and the reason. */
function GrantPlan({ plans, onDone }: { plans: AdminPlan[]; onDone(): void }) {
  const { t } = useBusinessT();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<FoundOrganization[] | null>(null);
  const [picked, setPicked] = useState<FoundOrganization | null>(null);
  const [planCode, setPlanCode] = useState(plans[0]?.code ?? '');
  const [months, setMonths] = useState(1);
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
      await rpc('business_admin_grant_plan', { p_org_id: picked.id, p_plan_code: planCode, p_months: months, p_reason: reason.trim() });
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
    <Card title={t('admin.plans.grantTitle')} description={t('admin.plans.grantBody')}>
      <form onSubmit={search} className="flex flex-wrap items-end gap-2">
        <div className="min-w-[200px] flex-1">
          <Field label={t('admin.plans.findOrganization')} htmlFor="biz-plan-find">
            <input id="biz-plan-find" className="biz-input" value={query} maxLength={80} onChange={(e) => { setQuery(e.target.value); setDone(false); }} />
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
                    <span className="block text-xs text-biz-muted">{countryName(org.country_code)} · {statusLabel(t, org.plan)}{org.active_until ? ` · ${formatDate(org.active_until)}` : ''}</span>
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
          <Field label={t('admin.plans.plan')} htmlFor="biz-grant-plan">
            <select id="biz-grant-plan" className="biz-select" value={planCode} onChange={(e) => setPlanCode(e.target.value)}>
              {plans.map((plan) => <option key={plan.code} value={plan.code}>{plan.name}</option>)}
            </select>
          </Field>
          <Field label={t('admin.plans.months')} htmlFor="biz-grant-months">
            <input id="biz-grant-months" className="biz-input" type="number" min={1} max={36} step={1} value={months} onChange={(e) => setMonths(Number(e.target.value))} />
          </Field>
          <div className="sm:col-span-2">
            <Field label={t('admin.plans.reason')} htmlFor="biz-grant-reason" required>
              <input id="biz-grant-reason" className="biz-input" maxLength={500} value={reason} required onChange={(e) => setReason(e.target.value)} />
            </Field>
          </div>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="button" className="biz-btn" onClick={() => setPicked(null)}>{t('common.cancel')}</button>
            <button type="submit" className="biz-btn-primary" disabled={busy || reason.trim().length < 3}>{t('admin.plans.grant')}</button>
          </div>
        </form>
      )}
      {done && <div className="mt-3"><Notice tone="info">{t('admin.plans.granted')}</Notice></div>}
      <div className="mt-3"><ErrorNote message={error} /></div>
    </Card>
  );
}

/** Ends the free month and the paid time now; the reason stays in the organization's activity. */
function EndPlan({ organization, onClose, onDone }: { organization: { id: string; name: string }; onClose(): void; onDone(): void }) {
  const { t } = useBusinessT();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function end() {
    setBusy(true);
    setError(null);
    try {
      await rpc('business_admin_end_plan', { p_org_id: organization.id, p_reason: reason.trim() });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open title={t('admin.plans.endTitle', { name: organization.name })} onClose={onClose}
      footer={<>
        <DialogCancelButton onClick={onClose} label={t('common.cancel')} />
        <DialogPrimaryButton
          label={t('admin.plans.end')}
          disabled={busy || reason.trim().length < 3}
          busy={busy}
          onClick={() => void end()}
          icon="check"
        />
      </>}>
      <div className="flex flex-col gap-3 text-sm text-biz-text-2">
        <p>{t('admin.plans.endBody')}</p>
        <Field label={t('admin.plans.reason')} htmlFor="biz-end-reason" required>
          <input id="biz-end-reason" className="biz-input" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <ErrorNote message={error} />
      </div>
    </Dialog>
  );
}

/** Business › Administração › Planos: HIMMIH staff read it; only Business administrators change it. */
export function AdminPlans() {
  const { t } = useBusinessT();
  const data = useRpc<AdminPlansData>('business_admin_plans', {});
  const [editing, setEditing] = useState<{ plan: AdminPlan; isNew: boolean } | null>(null);
  const [deciding, setDeciding] = useState<{ request: AdminPlansData['requests'][number]; approve: boolean } | null>(null);
  const [ending, setEnding] = useState<{ id: string; name: string } | null>(null);
  const [trialDays, setTrialDays] = useState<number | null>(null);
  const [trialPlan, setTrialPlan] = useState<string | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [settingsSaved, setSettingsSaved] = useState(false);
  // The bank-transfer evidence of the waiting requests (date, time, place, selfie); every read is recorded.
  const evidence = useBusinessTransferEvidence(data.data?.requests.map((request) => request.reference) ?? []);

  if (data.error) return <ErrorNote message={data.error} onRetry={data.reload} />;
  if (!data.data) return <Spinner />;
  const { can_change: canChange, settings, plans, requests, payments, organizations } = data.data;
  const days = trialDays ?? settings.trial_days;
  const freePlan = trialPlan ?? settings.trial_plan_code;
  const changed = () => { setEditing(null); setDeciding(null); setEnding(null); data.reload(); };

  async function saveSettings(event: FormEvent) {
    event.preventDefault();
    setSettingsError(null);
    setSettingsSaved(false);
    try {
      await rpc('business_admin_set_plan_settings', { p_trial_days: days, p_trial_plan_code: freePlan });
      setSettingsSaved(true);
      data.reload();
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : t('error.generic'));
    }
  }

  return (
    <div className="flex flex-col gap-5" data-testid="business-admin-plans">
      <Notice tone={settings.enabled ? 'info' : 'neutral'} icon={<Gem className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}>
        {settings.enabled ? t('admin.plans.on', { date: formatDate(settings.launched_at) }) : t('admin.plans.off')}{' '}
        {t('admin.plans.cardWhere')}
      </Notice>

      <Card title={t('admin.plans.requests', { count: requests.length })} description={t('admin.plans.requestsBody')} flush>
        {requests.length === 0 ? <EmptyState title={t('admin.plans.noRequests')} /> : (
          <>
          <div className="px-5 pt-3"><BusinessTransferEvidenceLegend /></div>
          <div className="px-5 pb-4">
          <ul className="dash-rows">
            {requests.map((request) => (
              <BusinessTransferEvidenceRow key={request.id} reference={request.reference} state={evidence.stateOf(request.reference)} onChanged={evidence.reload}
                head={<>
                  <span className="dash-row-title">{request.organization_name}{request.requested_by ? ` · ${request.requested_by}` : ''}</span>
                  <span className="dash-row-desc">{request.plan_name} · {formatUsd(request.amount_cents)} · {formatDateTime(request.created_at)}</span>
                </>}
                actions={canChange && (
                  <>
                    <button type="button" className="biz-btn" onClick={() => setDeciding({ request, approve: false })}>{t('admin.plans.reject')}</button>
                    <button type="button" className="biz-btn-primary" onClick={() => setDeciding({ request, approve: true })}>{t('admin.plans.approve')}</button>
                  </>
                )} />
            ))}
          </ul>
          </div>
          </>
        )}
      </Card>

      <Card title={t('admin.plans.plans')} description={t('admin.plans.plansBody')} flush
        actions={canChange ? <button type="button" className="biz-btn" onClick={() => setEditing({ plan: BLANK_PLAN, isNew: true })}><Plus className="h-4 w-4" aria-hidden="true" />{t('admin.plans.new')}</button> : undefined}>
        <ul className="divide-y divide-biz-border">
          {plans.map((plan) => (
            <li key={plan.code} className="biz-action-row px-5">
              <span className="biz-action-row-main min-w-0">
                <span className="block text-sm font-bold text-biz-text">
                  {plan.name}{!plan.is_active && <span className="ml-2 text-xs font-semibold text-biz-muted">{t('admin.plans.hidden')}</span>}
                  {plan.featured && <span className="ml-2 text-xs font-semibold text-biz-accent-text">{t('plan.featured')}</span>}
                </span>
                <span className="block text-xs text-biz-muted">
                  {formatUsd(plan.price_cents)} · {t('admin.plans.monthsShort', { count: plan.duration_months })} · {t('plan.includes.members', { count: plan.max_members })} · {t('plan.includes.jobs', { count: plan.max_open_jobs })}
                </span>
              </span>
              {canChange && (
                <div className="biz-action-row-actions">
                  <button type="button" className="biz-btn" onClick={() => setEditing({ plan, isNew: false })}>{t('common.edit')}</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </Card>

      <Card title={t('admin.plans.trialTitle')} description={t('admin.plans.trialBody')}>
        <form onSubmit={saveSettings} className="flex flex-wrap items-end gap-3">
          <Field label={t('admin.plans.trialDays')} htmlFor="biz-trial-days">
            <input id="biz-trial-days" className="biz-input w-28" type="number" min={0} max={90} step={1} value={days} disabled={!canChange}
              onChange={(e) => { setTrialDays(Number(e.target.value)); setSettingsSaved(false); }} />
          </Field>
          <Field label={t('admin.plans.trialPlan')} htmlFor="biz-trial-plan">
            <select id="biz-trial-plan" className="biz-select" value={freePlan} disabled={!canChange} onChange={(e) => { setTrialPlan(e.target.value); setSettingsSaved(false); }}>
              {plans.filter((plan) => plan.is_active).map((plan) => <option key={plan.code} value={plan.code}>{plan.name}</option>)}
            </select>
          </Field>
          {canChange && <button type="submit" className="biz-btn">{t('common.save')}</button>}
        </form>
        {settingsSaved && <div className="mt-3"><Notice tone="info">{t('admin.plans.trialSaved')}</Notice></div>}
        <div className="mt-3"><ErrorNote message={settingsError} /></div>
      </Card>

      {canChange && <GrantPlan plans={plans} onDone={data.reload} />}

      <Card title={t('admin.plans.organizations')} flush>
        {organizations.length === 0 ? <EmptyState title={t('admin.plans.noOrganizations')} /> : (
          <ul className="divide-y divide-biz-border">
            {organizations.map((org) => (
              <li key={org.id} className="biz-action-row px-5">
                <span className="biz-action-row-main min-w-0">
                  <span className="block text-sm font-bold text-biz-text">{org.name}</span>
                  <span className="block text-xs text-biz-muted">
                    {countryName(org.country_code)} · {statusLabel(t, org.status)}{org.active_until ? ` · ${formatDate(org.active_until)}` : ''}
                  </span>
                </span>
                {canChange && org.status !== 'none' && (
                  <div className="biz-action-row-actions">
                    <button type="button" className="biz-btn" onClick={() => setEnding({ id: org.id, name: org.name })}>{t('admin.plans.end')}</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title={t('admin.plans.payments')} flush>
        {payments.length === 0 ? <EmptyState title={t('plan.noPayments')} /> : (
          <ul className="divide-y divide-biz-border">
            {payments.map((payment) => (
              <li key={payment.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold text-biz-text">{payment.organization_name}</span>
                  <span className="block text-xs text-biz-muted">
                    {payment.plan_name} · {t(`plan.source.${payment.source}`)} · {formatDateTime(payment.created_at)}{payment.status === 'reversed' ? ` · ${t('plan.reversed')}` : ''}
                  </span>
                </span>
                <span className="text-sm font-bold text-biz-text">{formatUsd(payment.amount_cents)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {!canChange && <Notice>{t('admin.plans.reviewerNote')}</Notice>}
      {editing && <PlanEditor plan={editing.plan} isNew={editing.isNew} onClose={() => setEditing(null)} onSaved={changed} />}
      {deciding && <RequestDecision request={deciding.request} approve={deciding.approve} onClose={() => setDeciding(null)} onDone={changed} />}
      {ending && <EndPlan organization={ending} onClose={() => setEnding(null)} onDone={changed} />}
    </div>
  );
}
