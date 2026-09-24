import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { rpc } from '../api';
import { ADVERTISER_TYPES, formatDate, ROLE_LABELS, VERIFICATION_LABELS } from '../format';
import { Card, EmptyState, ErrorNote, Field, Notice, PageHeader, Spinner, Tabs } from '../ui';
import type { AccountSummary } from './Overview';

type Tab = 'account' | 'team' | 'verification' | 'activity';

interface MembersData {
  members: Array<{ user_id: string; role: string; name: string | null; joined_at: string; is_me: boolean }>;
  invitations: Array<{ id: string; role: string; name: string | null; expires_at: string }>;
}

function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  async function run(fn: () => Promise<unknown>, success?: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await fn();
      if (success) setMessage(success);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, message, run };
}

function AccountTab({ summary, reload }: { summary: AccountSummary; reload(): void }) {
  const { refresh } = useAds();
  const [name, setName] = useState(summary.account.name);
  const action = useAction();
  const canManage = summary.permissions['account.manage'];
  return (
    <Card title="Advertiser account">
      <dl className="mb-6 grid gap-4 text-sm sm:grid-cols-3">
        <div><dt className="text-[#818384]">Type</dt><dd className="font-bold text-white">{ADVERTISER_TYPES[summary.account.advertiser_type] ?? summary.account.advertiser_type}</dd></div>
        <div><dt className="text-[#818384]">Plan</dt><dd className="font-bold capitalize text-white">{summary.account.tier}</dd></div>
        <div><dt className="text-[#818384]">HIMMIH page</dt><dd className="font-bold text-white">{summary.account.business_page?.name ?? '—'}</dd></div>
        <div><dt className="text-[#818384]">Verification</dt><dd className="font-bold text-white">{VERIFICATION_LABELS[summary.account.verification_level]}</dd></div>
        <div><dt className="text-[#818384]">Currency</dt><dd className="font-bold text-white">{summary.account.currency}</dd></div>
        <div><dt className="text-[#818384]">Your role</dt><dd className="font-bold text-white">{ROLE_LABELS[summary.role]}</dd></div>
      </dl>
      {canManage && (
        <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={(e: FormEvent) => {
          e.preventDefault();
          action.run(async () => {
            await rpc('ads_update_account', { p_account_id: summary.account.id, p_name: name.trim(), p_country_code: null });
            await refresh();
            reload();
          }, 'Saved.');
        }}>
          <Field label="Account name" htmlFor="set-name"><input id="set-name" className="ads-input sm:w-80" value={name} maxLength={120} minLength={2} required onChange={(e) => setName(e.target.value)} /></Field>
          <button type="submit" className="ads-btn-primary" disabled={action.busy}>Save</button>
        </form>
      )}
      {action.message && <p className="mt-3 text-sm text-white">{action.message}</p>}
      <ErrorNote message={action.error} />
    </Card>
  );
}

function TeamTab({ summary }: { summary: AccountSummary }) {
  const { refresh } = useAds();
  const navigate = useNavigate();
  const accountId = summary.account.id;
  const members = useRpc<MembersData>('ads_list_members', { p_account_id: accountId });
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('ANALYST');
  const action = useAction();
  const canManage = summary.permissions['members.manage'];
  const isOwner = summary.role === 'OWNER';
  const assignable = Object.keys(ROLE_LABELS).filter((r) => isOwner || !['OWNER', 'ADMIN'].includes(r));

  return (
    <div className="space-y-6">
      <Card title="Team">
        <ErrorNote message={members.error ?? action.error} />
        {action.message && <p className="mb-3 text-sm text-white">{action.message}</p>}
        {members.loading && !members.data ? <Spinner /> : (
          <ul className="divide-y divide-[#343536]">
            {(members.data?.members ?? []).map((m) => {
              const editable = canManage && !m.is_me && (isOwner || !['OWNER', 'ADMIN'].includes(m.role));
              return (
                <li key={m.user_id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-bold text-white">{m.name || 'HIMMIH member'}{m.is_me ? ' (you)' : ''}</p>
                    <p className="text-xs text-[#818384]">Joined {formatDate(m.joined_at)}</p>
                  </div>
                  {editable ? (
                    <div className="flex gap-2">
                      <select className="ads-select w-48" value={m.role} disabled={action.busy} aria-label={`Role for ${m.name || 'member'}`}
                        onChange={(e) => action.run(async () => { await rpc('ads_set_member_role', { p_account_id: accountId, p_user_id: m.user_id, p_role: e.target.value }); members.reload(); }, 'Role updated.')}>
                        {assignable.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                      </select>
                      <button type="button" className="ads-btn" disabled={action.busy}
                        onClick={() => window.confirm('Remove this member from the advertiser account?') && action.run(async () => {
                          await rpc('ads_set_member_role', { p_account_id: accountId, p_user_id: m.user_id, p_role: null }); members.reload();
                        }, 'Member removed.')}>Remove</button>
                    </div>
                  ) : <span className="text-sm font-bold text-[#d7dadc]">{ROLE_LABELS[m.role]}</span>}
                </li>
              );
            })}
          </ul>
        )}
        {!!members.data?.invitations.length && (
          <div className="mt-4 border-t border-[#343536] pt-4">
            <p className="ads-label">Pending invitations</p>
            <ul className="space-y-2">
              {members.data.invitations.map((i) => (
                <li key={i.id} className="flex items-center justify-between text-sm">
                  <span className="text-[#d7dadc]">{i.name || 'Invited member'} · {ROLE_LABELS[i.role]} · expires {formatDate(i.expires_at)}</span>
                  <button type="button" className="ads-btn px-3 py-1" disabled={action.busy}
                    onClick={() => action.run(async () => { await rpc('ads_revoke_invitation', { p_account_id: accountId, p_invitation_id: i.id }); members.reload(); }, 'Invitation revoked.')}>Revoke</button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      {canManage && (
        <Card title="Invite a team member">
          {summary.account.tier === 'basic' ? (
            <Notice>Team members are available to business-verified advertisers. <Link className="font-bold underline" to="/settings?tab=verification">Request verification</Link></Notice>
          ) : (
            <form className="grid gap-4 sm:grid-cols-[1fr_14rem_auto] sm:items-end" onSubmit={(e: FormEvent) => {
              e.preventDefault();
              action.run(async () => { await rpc('ads_invite_member', { p_account_id: accountId, p_email: email.trim(), p_role: role }); setEmail(''); members.reload(); },
                'If this email belongs to a HIMMIH account, they will see the invitation when they open HIMMIH Ads.');
            }}>
              <Field label="HIMMIH account email" htmlFor="inv-email"><input id="inv-email" type="email" className="ads-input" value={email} maxLength={320} required onChange={(e) => setEmail(e.target.value)} /></Field>
              <Field label="Role" htmlFor="inv-role">
                <select id="inv-role" className="ads-select" value={role} onChange={(e) => setRole(e.target.value)}>
                  {assignable.filter((r) => r !== 'OWNER').map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                </select>
              </Field>
              <button type="submit" className="ads-btn-primary" disabled={action.busy}>Invite</button>
            </form>
          )}
          <p className="ads-hint mt-3">Owners and admins manage the team; campaign managers run campaigns; creative managers build ads; analysts view reports; billing managers handle payments.</p>
        </Card>
      )}

      <Card title="Leave this account">
        <p className="mb-3 text-sm text-[#818384]">You keep your HIMMIH account. The last owner must transfer ownership first.</p>
        <button type="button" className="ads-btn" disabled={action.busy} onClick={() => window.confirm('Leave this advertiser account?') && action.run(async () => {
          await rpc('ads_leave_account', { p_account_id: accountId });
          await refresh();
          navigate('/overview', { replace: true });
        })}>Leave account</button>
      </Card>
    </div>
  );
}

function VerificationTab({ summary, reload }: { summary: AccountSummary; reload(): void }) {
  const action = useAction();
  const [level, setLevel] = useState('BUSINESS_VERIFIED');
  const [legalName, setLegalName] = useState('');
  const [registration, setRegistration] = useState('');
  const [website, setWebsite] = useState('https://');
  const [country, setCountry] = useState('');
  const canManage = summary.permissions['account.manage'];
  return (
    <Card title="Advertiser verification">
      <p className="mb-4 text-sm text-[#d7dadc]">
        Current level: <span className="font-bold text-white">{VERIFICATION_LABELS[summary.account.verification_level]}</span>.
        Immigration, visa, education, insurance, financial, employment and housing advertisers need business verification before ads go live.
      </p>
      {summary.pending_verification ? <Notice tone="info">A verification request is under review.</Notice> : canManage ? (
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e: FormEvent) => {
          e.preventDefault();
          action.run(async () => {
            await rpc('ads_request_verification', {
              p_account_id: summary.account.id, p_requested_level: level, p_legal_name: legalName.trim(),
              p_registration_number: registration.trim() || null, p_website_url: website.trim() === 'https://' ? null : website.trim(), p_country_code: country.trim().toUpperCase(),
            });
            reload();
          }, 'Request sent. HIMMIH will contact you if documents are needed.');
        }}>
          <Field label="Level" htmlFor="v-level">
            <select id="v-level" className="ads-select" value={level} onChange={(e) => setLevel(e.target.value)}>
              <option value="BASIC_VERIFIED">Verified professional</option>
              <option value="BUSINESS_VERIFIED">Business verified</option>
              <option value="ENTERPRISE_VERIFIED">Enterprise verified</option>
            </select>
          </Field>
          <Field label="Legal name" htmlFor="v-legal"><input id="v-legal" className="ads-input" value={legalName} maxLength={200} required minLength={2} onChange={(e) => setLegalName(e.target.value)} /></Field>
          <Field label="Registration number" htmlFor="v-reg" hint="Company or professional licence number, if any."><input id="v-reg" className="ads-input" value={registration} maxLength={80} onChange={(e) => setRegistration(e.target.value)} /></Field>
          <Field label="Website" htmlFor="v-web"><input id="v-web" className="ads-input" type="url" value={website} maxLength={2048} onChange={(e) => setWebsite(e.target.value)} /></Field>
          <Field label="Country of registration" htmlFor="v-country" hint="Two-letter code."><input id="v-country" className="ads-input uppercase" value={country} required pattern="[A-Za-z]{2}" onChange={(e) => setCountry(e.target.value.slice(0, 2))} /></Field>
          <div className="sm:col-span-2"><button type="submit" className="ads-btn-primary" disabled={action.busy}>Request verification</button></div>
        </form>
      ) : <p className="text-sm text-[#818384]">Only owners and admins can request verification.</p>}
      {action.message && <p className="mt-3 text-sm text-white">{action.message}</p>}
      <ErrorNote message={action.error} />
    </Card>
  );
}

function ActivityTab({ accountId }: { accountId: string }) {
  const audit = useRpc<Array<{ action: string; actor: string | null; actor_kind: string; created_at: string; metadata: Record<string, unknown> }>>('ads_list_audit', { p_account_id: accountId, p_limit: 100 });
  return (
    <Card title="Activity">
      <ErrorNote message={audit.error} onRetry={audit.reload} />
      {audit.loading && !audit.data ? <Spinner /> : !audit.data?.length ? <EmptyState title="No activity yet" /> : (
        <div className="overflow-x-auto">
          <table className="ads-table">
            <thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
            <tbody>
              {audit.data.map((row, i) => (
                <tr key={`${row.created_at}-${i}`}>
                  <td className="whitespace-nowrap">{formatDate(row.created_at, true)}</td>
                  <td>{row.actor_kind === 'staff' ? 'HIMMIH staff' : row.actor_kind === 'system' ? 'HIMMIH' : row.actor || 'Member'}</td>
                  <td>{row.action.replace(/[._]/g, ' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function SettingsPage() {
  const { account, bootstrap } = useAds();
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab') as Tab | null;
  const [tab, setTab] = useState<Tab>(requested && ['account', 'team', 'verification', 'activity'].includes(requested) ? requested : 'account');
  useEffect(() => { if (requested && requested !== tab && ['account', 'team', 'verification', 'activity'].includes(requested)) setTab(requested); }, [requested]); // eslint-disable-line react-hooks/exhaustive-deps
  const summary = useRpc<AccountSummary>('ads_account_summary', account ? { p_account_id: account.id } : null);
  if (!account) return null;
  if (summary.loading && !summary.data) return <Spinner />;
  if (!summary.data) return <ErrorNote message={summary.error} onRetry={summary.reload} />;
  const tabs: Array<{ value: Tab; label: string }> = [
    { value: 'account', label: 'Account' }, { value: 'team', label: 'Team' }, { value: 'verification', label: 'Verification' },
    ...(summary.data.permissions['audit.read'] ? [{ value: 'activity' as Tab, label: 'Activity' }] : []),
  ];
  return (
    <>
      <PageHeader title="Settings" actions={bootstrap?.access.is_staff ? <Link to="/admin" className="ads-btn lg:hidden"><ShieldCheck className="h-4 w-4" aria-hidden="true" />Ads administration</Link> : undefined} />
      <Tabs<Tab> tabs={tabs} value={tab} onChange={(v) => { setTab(v); setParams({ tab: v }, { replace: true }); }} />
      {tab === 'account' && <AccountTab summary={summary.data} reload={summary.reload} />}
      {tab === 'team' && <TeamTab summary={summary.data} />}
      {tab === 'verification' && <VerificationTab summary={summary.data} reload={summary.reload} />}
      {tab === 'activity' && <ActivityTab accountId={account.id} />}
    </>
  );
}
