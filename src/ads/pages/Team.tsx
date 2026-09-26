import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { UserPlus } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb } from '../AdsManagerShell';
import { rpc } from '../api';
import { formatDate, ROLE_LABELS } from '../format';
import { Card, Dialog, EmptyState, ErrorNote, Field, Notice, PageHeader, Spinner } from '../ui';

interface MembersData {
  members: Array<{ user_id: string; role: string; name: string | null; joined_at: string; is_me: boolean }>;
  invitations: Array<{ id: string; role: string; name: string | null; expires_at: string }>;
}

const ROLE_HELP: Record<string, string> = {
  OWNER: 'Everything, including ownership',
  ADMIN: 'Account, team, campaigns, billing',
  CAMPAIGN_MANAGER: 'Campaigns, budgets and creatives',
  CREATIVE_MANAGER: 'Creatives',
  ANALYST: 'Reports (read only)',
  BILLING_MANAGER: 'Balance and payments',
};

export function Team() {
  useCrumb(null);
  const { account, can, refresh } = useAds();
  const members = useRpc<MembersData>('ads_list_members', account ? { p_account_id: account.id } : null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('ANALYST');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  if (!account) return null;
  const canManage = can('members.manage');
  const isOwner = account.role === 'OWNER';
  const assignable = Object.keys(ROLE_LABELS).filter((r) => isOwner || !['OWNER', 'ADMIN'].includes(r));

  async function run(fn: () => Promise<unknown>, success: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await fn();
      setMessage(success);
      members.reload();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function invite(event: FormEvent) {
    event.preventDefault();
    const ok = await run(() => rpc('ads_invite_member', { p_account_id: account!.id, p_email: email.trim(), p_role: role }),
      'If this email belongs to a HIMMIH account, they will see the invitation when they open HIMMIH Ads.');
    if (ok) { setEmail(''); setInviteOpen(false); }
  }

  return (
    <>
      <PageHeader title="Team" description="People with access to this advertiser account. Everyone signs in with their own HIMMIH account."
        actions={canManage && account.tier !== 'basic' ? <button type="button" className="ads-btn-primary" onClick={() => setInviteOpen(true)}><UserPlus className="h-4 w-4" aria-hidden="true" />Invite member</button> : undefined} />
      {canManage && account.tier === 'basic' && (
        <div className="mb-4"><Notice>Team members are available to business-verified advertisers. <Link className="font-semibold underline" to="/verification">Request verification</Link></Notice></div>
      )}
      {message && <div className="mb-4"><Notice tone="info">{message}</Notice></div>}
      <ErrorNote message={error ?? members.error} />

      <Card flush>
        {members.loading && !members.data ? <Spinner /> : !members.data ? null : (
          <div className="overflow-x-auto">
            <table className="ads-table">
              <caption className="sr-only">Team members and pending invitations</caption>
              <thead><tr><th>Name</th><th>Identity</th><th>Role</th><th>Status</th><th>Since</th>{canManage && <th><span className="sr-only">Actions</span></th>}</tr></thead>
              <tbody>
                {members.data.members.map((m) => {
                  const editable = canManage && !m.is_me && (isOwner || !['OWNER', 'ADMIN'].includes(m.role));
                  return (
                    <tr key={m.user_id}>
                      <td className="font-semibold text-ads-text">{m.name || 'HIMMIH member'}{m.is_me ? <span className="ml-1 text-xs font-normal text-ads-muted">(you)</span> : null}</td>
                      <td className="text-xs">HIMMIH account · <span className="font-mono">{m.user_id.slice(0, 8)}</span></td>
                      <td>
                        {editable ? (
                          <select className="ads-select h-8 w-48" value={m.role} disabled={busy} aria-label={`Role for ${m.name || 'member'}`}
                            onChange={(e) => run(() => rpc('ads_set_member_role', { p_account_id: account.id, p_user_id: m.user_id, p_role: e.target.value }), 'Role updated.')}>
                            {assignable.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                          </select>
                        ) : <span title={ROLE_HELP[m.role]}>{ROLE_LABELS[m.role]}</span>}
                      </td>
                      <td>Active</td>
                      <td className="whitespace-nowrap">{formatDate(m.joined_at)}</td>
                      {canManage && (
                        <td className="text-right">
                          {editable && <button type="button" className="ads-btn h-8" disabled={busy}
                            onClick={() => window.confirm('Remove this member from the advertiser account?') && run(() => rpc('ads_set_member_role', { p_account_id: account.id, p_user_id: m.user_id, p_role: null }), 'Member removed.')}>Remove</button>}
                        </td>
                      )}
                    </tr>
                  );
                })}
                {members.data.invitations.map((i) => (
                  <tr key={i.id}>
                    <td className="font-semibold text-ads-text">{i.name || 'Invited member'}</td>
                    <td className="text-xs">Invitation</td>
                    <td>{ROLE_LABELS[i.role]}</td>
                    <td>Invited · expires {formatDate(i.expires_at)}</td>
                    <td />
                    {canManage && <td className="text-right"><button type="button" className="ads-btn h-8" disabled={busy}
                      onClick={() => run(() => rpc('ads_revoke_invitation', { p_account_id: account.id, p_invitation_id: i.id }), 'Invitation revoked.')}>Revoke</button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {members.data && !members.data.members.length && <EmptyState title="No members" />}
      </Card>

      <Card className="mt-4" title="Roles">
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(ROLE_LABELS).map(([code, label]) => (
            <div key={code}><dt className="font-semibold text-ads-text">{label}</dt><dd className="text-ads-muted">{ROLE_HELP[code]}</dd></div>
          ))}
        </dl>
      </Card>

      <Card className="mt-4" title="Leave this account">
        <p className="mb-3 text-sm text-ads-muted">You keep your HIMMIH account. The last owner must transfer ownership first.</p>
        <button type="button" className="ads-btn" disabled={busy} onClick={() => window.confirm('Leave this advertiser account?') && run(async () => {
          await rpc('ads_leave_account', { p_account_id: account.id });
          await refresh();
        }, 'You left the account.')}>Leave account</button>
      </Card>

      <Dialog open={inviteOpen} title="Invite a team member" onClose={() => setInviteOpen(false)}
        footer={<><button type="button" className="ads-btn" onClick={() => setInviteOpen(false)}>Cancel</button><button type="submit" form="invite-form" className="ads-btn-primary" disabled={busy}>Send invitation</button></>}>
        <form id="invite-form" className="space-y-4" onSubmit={invite}>
          <Field label="HIMMIH account email" htmlFor="inv-email" hint="The invitation appears when they open HIMMIH Ads. We never reveal whether an email is registered.">
            <input id="inv-email" type="email" className="ads-input" value={email} maxLength={320} required onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Role" htmlFor="inv-role" hint={ROLE_HELP[role]}>
            <select id="inv-role" className="ads-select" value={role} onChange={(e) => setRole(e.target.value)}>
              {assignable.filter((r) => r !== 'OWNER').map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
          </Field>
        </form>
      </Dialog>
    </>
  );
}
