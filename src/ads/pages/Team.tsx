import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { UserPlus } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb } from '../AdsManagerShell';
import { rpc } from '../api';
import { formatDate, ROLE_LABELS } from '../format';
import { Card, Dialog, DialogCancelButton, DialogPrimaryButton, EmptyState, ErrorNote, Field, Notice, PageHeader, Spinner } from '../ui';
import { useAdsT } from '../i18n';

interface MembersData {
  members: Array<{ user_id: string; role: string; name: string | null; joined_at: string; is_me: boolean }>;
  invitations: Array<{ id: string; role: string; name: string | null; expires_at: string }>;
}


export function Team() {
  useCrumb(null);
  const { account, can, refresh } = useAds();
  const { t } = useAdsT();
  // What each role may do, in the reader's language (team.roleHelp.<ROLE>).
  const roleHelp = (code: string) => (code in ROLE_LABELS ? t(`team.roleHelp.${code}`) : undefined);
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
      setError(err instanceof Error ? err.message : t('common.actionFailed'));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function invite(event: FormEvent) {
    event.preventDefault();
    const ok = await run(() => rpc('ads_invite_member', { p_account_id: account!.id, p_email: email.trim(), p_role: role }),
      t('team.invited'));
    if (ok) { setEmail(''); setInviteOpen(false); }
  }

  return (
    <>
      <PageHeader title={t('nav.team')} description={t('team.description')}
        actions={canManage && account.tier !== 'basic' ? <button type="button" className="ads-btn-primary" data-guide="ads-team-invite" onClick={() => setInviteOpen(true)}><UserPlus className="h-4 w-4" aria-hidden="true" />{t('team.invite')}</button> : undefined} />
      {canManage && account.tier === 'basic' && (
        <div className="mb-4"><Notice>{t('team.needsVerification')} <Link className="font-semibold underline" to="/verification">{t('verification.request')}</Link></Notice></div>
      )}
      {message && <div className="mb-4"><Notice tone="info">{message}</Notice></div>}
      <ErrorNote message={error ?? members.error} />

      <Card flush>
        {members.loading && !members.data ? <Spinner /> : !members.data ? null : (
          <div className="overflow-x-auto">
            <table className="ads-table">
              <caption className="sr-only">{t('team.tableCaption')}</caption>
              <thead><tr><th>{t('col.name')}</th><th>{t('team.identity')}</th><th>{t('team.role')}</th><th>{t('col.status')}</th><th>{t('team.since')}</th>{canManage && <th><span className="sr-only">{t('col.actions')}</span></th>}</tr></thead>
              <tbody>
                {members.data.members.map((m) => {
                  const editable = canManage && !m.is_me && (isOwner || !['OWNER', 'ADMIN'].includes(m.role));
                  return (
                    <tr key={m.user_id}>
                      <td className="font-semibold text-ads-text">{m.name || t('user.fallbackName')}{m.is_me ? <span className="ml-1 text-xs font-normal text-ads-muted">({t('team.you')})</span> : null}</td>
                      <td className="text-xs">{t('team.himmihAccount')} · <span className="font-mono">{m.user_id.slice(0, 8)}</span></td>
                      <td>
                        {editable ? (
                          <select className="ads-select h-8 w-full max-w-[12rem]" value={m.role} disabled={busy} aria-label={t('team.roleFor', { name: m.name || t('team.member') })}
                            onChange={(e) => run(() => rpc('ads_set_member_role', { p_account_id: account.id, p_user_id: m.user_id, p_role: e.target.value }), t('team.roleUpdated'))}>
                            {assignable.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                          </select>
                        ) : <span title={roleHelp(m.role)}>{ROLE_LABELS[m.role]}</span>}
                      </td>
                      <td>{t('team.active')}</td>
                      <td className="whitespace-nowrap">{formatDate(m.joined_at)}</td>
                      {canManage && (
                        <td className="text-right">
                          {editable && <button type="button" className="ads-btn h-8" disabled={busy}
                            onClick={() => window.confirm(t('team.removeConfirm')) && run(() => rpc('ads_set_member_role', { p_account_id: account.id, p_user_id: m.user_id, p_role: null }), t('team.removed'))}>{t('team.remove')}</button>}
                        </td>
                      )}
                    </tr>
                  );
                })}
                {members.data.invitations.map((i) => (
                  <tr key={i.id}>
                    <td className="font-semibold text-ads-text">{i.name || t('team.invitedMember')}</td>
                    <td className="text-xs">{t('team.invitation')}</td>
                    <td>{ROLE_LABELS[i.role]}</td>
                    <td>{t('team.invitedStatus')} · {t('invitations.expires', { date: formatDate(i.expires_at) })}</td>
                    <td />
                    {canManage && <td className="text-right"><button type="button" className="ads-btn h-8" disabled={busy}
                      onClick={() => run(() => rpc('ads_revoke_invitation', { p_account_id: account.id, p_invitation_id: i.id }), t('team.revoked'))}>{t('team.revoke')}</button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {members.data && !members.data.members.length && <EmptyState title={t('team.noMembers')} />}
      </Card>

      <Card className="mt-4" title={t('team.roles')}>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(ROLE_LABELS).map(([code, label]) => (
            <div key={code}><dt className="font-semibold text-ads-text">{label}</dt><dd className="text-ads-muted">{roleHelp(code)}</dd></div>
          ))}
        </dl>
      </Card>

      <Card className="mt-4" title={t('team.leaveTitle')}>
        <p className="mb-3 text-sm text-ads-muted">{t('team.leaveBody')}</p>
        <button type="button" className="ads-btn" disabled={busy} onClick={() => window.confirm(t('team.leaveConfirm')) && run(async () => {
          await rpc('ads_leave_account', { p_account_id: account.id });
          await refresh();
        }, t('team.left'))}>{t('team.leave')}</button>
      </Card>

      <Dialog open={inviteOpen} title={t('team.inviteTitle')} onClose={() => setInviteOpen(false)}
        footer={<>
          <DialogCancelButton onClick={() => setInviteOpen(false)} label={t('common.cancel')} />
          <DialogPrimaryButton
            type="submit"
            form="invite-form"
            label={t('team.sendInvitation')}
            disabled={busy}
            busy={busy}
            icon="send"
          />
        </>}>
        <form id="invite-form" className="space-y-4" onSubmit={invite}>
          <Field label={t('team.email')} htmlFor="inv-email" hint={t('team.emailHint')}>
            <input id="inv-email" type="email" className="ads-input" value={email} maxLength={320} required onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label={t('team.role')} htmlFor="inv-role" hint={roleHelp(role)}>
            <select id="inv-role" className="ads-select" value={role} onChange={(e) => setRole(e.target.value)}>
              {assignable.filter((r) => r !== 'OWNER').map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
          </Field>
        </form>
      </Dialog>
    </>
  );
}
