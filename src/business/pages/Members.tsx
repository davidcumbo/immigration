import { useState, type FormEvent } from 'react';
import { MoreHorizontal, UserPlus } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { rpc } from '../api';
import { Avatar, Card, Dialog, DialogCancelButton, DialogPrimaryButton, EmptyState, ErrorNote, Field, Notice, PageHeader, Spinner, usePopover } from '../ui';
import { formatDate, roleLabel } from '../format';
import { INVITABLE_ROLES, ORG_ROLES, type InvitationRow, type MemberRow, type OrgRole } from '../types';
import { useBusinessT } from '../i18n';
import { PlanGate, usePlanGate } from '../plans/PlanGate';

interface MembersPayload { members: MemberRow[]; invitations: InvitationRow[] }

function InviteDialog({ open, onClose, onDone, actorRole }: { open: boolean; onClose(): void; onDone(): void; actorRole: OrgRole }) {
  const { organization } = useBusiness();
  const { t } = useBusinessT();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<OrgRole>('MEMBER');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  // Only owners may invite administrators (the database enforces it either way).
  const roles = INVITABLE_ROLES.filter((r) => r !== 'ADMIN' || actorRole === 'OWNER');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!organization) return;
    setBusy(true);
    setError(null);
    try {
      await rpc('business_invite_member', { p_org_id: organization.id, p_email: email.trim(), p_role: role });
      setSent(true);
      setEmail('');
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  const close = () => { setSent(false); setError(null); onClose(); };

  return (
    <Dialog open={open} title={t('members.inviteTitle')} onClose={close}
      footer={<>
        <DialogCancelButton onClick={close} label={t('common.close')} />
        <DialogPrimaryButton
          type="submit"
          form="biz-invite"
          label={busy ? t('common.sending') : t('members.sendInvite')}
          disabled={busy || !email.trim()}
          busy={busy}
          icon="send"
        />
      </>}>
      <form id="biz-invite" onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-sm text-biz-muted">{t('members.inviteBody')}</p>
        <Field label={t('members.email')} htmlFor="biz-invite-email" required>
          <input id="biz-invite-email" className="biz-input" data-guide="biz-invite-email" type="email" autoComplete="off" value={email} onChange={(e) => { setEmail(e.target.value); setSent(false); }} maxLength={320} required />
        </Field>
        <Field label={t('members.role')} htmlFor="biz-invite-role" hint={t(`roleHint.${role}`)}>
          <select id="biz-invite-role" className="biz-select" value={role} onChange={(e) => setRole(e.target.value as OrgRole)}>
            {roles.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
          </select>
        </Field>
        {sent && <Notice tone="info">{t('members.inviteSent')}</Notice>}
        <ErrorNote message={error} />
      </form>
    </Dialog>
  );
}

function MemberActions({ member, actorRole, onChanged }: { member: MemberRow; actorRole: OrgRole; onChanged(): void }) {
  const { organization } = useBusiness();
  const { t } = useBusinessT();
  const menu = usePopover();
  const [error, setError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const senior = (role: OrgRole) => role === 'OWNER' || role === 'ADMIN';
  // Mirrors business_set_member_role: admins manage roles below admin; nobody edits themselves.
  if (member.is_self || (actorRole !== 'OWNER' && senior(member.role))) return null;
  const options = ORG_ROLES.filter((r) => r !== member.role && (actorRole === 'OWNER' || !senior(r)));

  async function change(role: OrgRole | null) {
    if (!organization) return;
    menu.setOpen(false);
    setConfirmRemove(false);
    setError(null);
    try {
      await rpc('business_set_member_role', { p_org_id: organization.id, p_user_id: member.user_id, p_role: role });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    }
  }

  return (
    <div className="relative" ref={menu.ref}>
      <button type="button" className="biz-icon-btn" aria-haspopup="menu" aria-expanded={menu.open} onClick={menu.toggle}
        aria-label={t('members.actionsFor', { name: member.full_name ?? t('members.unnamed') })}>
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
      </button>
      {menu.open && (
        <div role="menu" className="biz-popover absolute right-0 top-10 z-40 w-60 p-1">
          <p className="px-3 pb-1 pt-2 text-xs font-bold uppercase tracking-wider text-biz-muted">{t('members.changeRole')}</p>
          {options.map((role) => (
            <button key={role} type="button" role="menuitem" className="biz-menu-item" onClick={() => change(role)}>{roleLabel(role)}</button>
          ))}
          <div className="my-1 border-t border-biz-border" />
          <button type="button" role="menuitem" className="biz-menu-item" onClick={() => { menu.setOpen(false); setConfirmRemove(true); }}>{t('members.remove')}</button>
        </div>
      )}
      <Dialog open={confirmRemove} title={t('members.removeTitle')} onClose={() => setConfirmRemove(false)}
        footer={<>
          <DialogCancelButton onClick={() => setConfirmRemove(false)} label={t('common.cancel')} />
          <DialogPrimaryButton label={t('members.remove')} onClick={() => change(null)} icon="check" />
        </>}>
        <p className="text-sm text-biz-text-2">{t('members.removeBody', { name: member.full_name ?? t('members.unnamed') })}</p>
      </Dialog>
      {error && <div className="absolute right-0 top-10 z-30 w-64"><ErrorNote message={error} /></div>}
    </div>
  );
}

export function Members() {
  const { organization, can, refresh } = useBusiness();
  const { t } = useBusinessT();
  const [inviting, setInviting] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const list = useRpc<MembersPayload>('business_list_members', organization ? { p_org_id: organization.id } : null);
  // Inviting needs a plan (or the free month) once plans are on; the database checks the places too.
  const planStops = usePlanGate('members');
  if (!organization) return null;
  const manage = can('members.manage');

  async function revoke(id: string) {
    try {
      await rpc('business_revoke_invitation', { p_org_id: organization!.id, p_invitation_id: id });
      list.reload();
    } catch (err) {
      setLeaveError(err instanceof Error ? err.message : t('error.generic'));
    }
  }

  async function leave() {
    setLeaveError(null);
    try {
      await rpc('business_leave_organization', { p_org_id: organization!.id });
      setLeaveOpen(false);
      await refresh();
    } catch (err) {
      setLeaveError(err instanceof Error ? err.message : t('error.generic'));
    }
  }

  return (
    <div className="flex flex-col gap-5" data-testid="business-members">
      <PageHeader title={t('members.title')} description={t('members.description')}
        actions={manage && (
          <button type="button" className="biz-btn-primary" data-guide="biz-invite" disabled={planStops !== null} onClick={() => setInviting(true)}>
            <UserPlus className="h-4 w-4" aria-hidden="true" />{t('members.invite')}
          </button>
        )} />
      {manage && <PlanGate feature="members" />}
      <ErrorNote message={list.error} onRetry={list.reload} />
      <ErrorNote message={leaveError} />
      {!list.data && !list.error ? <Spinner /> : list.data && (
        <>
          <Card title={t('members.count', { count: list.data.members.length })} flush>
            <ul className="divide-y divide-biz-border">
              {list.data.members.map((member) => (
                <li key={member.user_id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar name={member.full_name} url={member.avatar_url} size={36} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-biz-text">
                        {member.full_name ?? t('members.unnamed')}{member.is_self && <span className="font-normal text-biz-muted"> · {t('members.you')}</span>}
                      </p>
                      <p className="truncate text-xs text-biz-muted">
                        {member.username ? `@${member.username} · ` : ''}{t('members.since', { date: formatDate(member.created_at) })}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="max-w-[7.5rem] truncate rounded-full border border-biz-border px-2 py-0.5 text-xs font-semibold text-biz-text-2 sm:max-w-none" title={roleLabel(member.role)}>{roleLabel(member.role)}</span>
                    {manage && <MemberActions member={member} actorRole={organization.role} onChanged={list.reload} />}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
          {manage && (
            <Card title={t('members.pending')} flush>
              {list.data.invitations.length === 0 ? (
                <EmptyState title={t('members.noPending')} />
              ) : (
                <ul className="divide-y divide-biz-border">
                  {list.data.invitations.map((invitation) => (
                    <li key={invitation.id} className="biz-action-row">
                      <div className="biz-action-row-main min-w-0">
                        <p className="text-sm font-bold text-biz-text">{invitation.full_name ?? t('members.unnamed')}</p>
                        <p className="text-xs text-biz-muted">{roleLabel(invitation.role)} · {t('members.expires', { date: formatDate(invitation.expires_at) })}</p>
                      </div>
                      <div className="biz-action-row-actions">
                        <button type="button" className="biz-btn" onClick={() => revoke(invitation.id)}>{t('members.revoke')}</button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </>
      )}
      <div>
        <button type="button" className="biz-btn" onClick={() => setLeaveOpen(true)}>{t('members.leave')}</button>
      </div>
      <InviteDialog open={inviting} onClose={() => setInviting(false)} onDone={list.reload} actorRole={organization.role} />
      <Dialog open={leaveOpen} title={t('members.leaveTitle')} onClose={() => setLeaveOpen(false)}
        footer={<>
          <DialogCancelButton onClick={() => setLeaveOpen(false)} label={t('common.cancel')} />
          <DialogPrimaryButton label={t('members.leave')} onClick={leave} icon="check" />
        </>}>
        <p className="text-sm text-biz-text-2">{t('members.leaveBody', { name: organization.name })}</p>
        <div className="mt-3"><ErrorNote message={leaveError} /></div>
      </Dialog>
    </div>
  );
}
