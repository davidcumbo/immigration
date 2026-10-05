import { useState } from 'react';
import { Mail } from 'lucide-react';
import { useBusiness } from './BusinessContext';
import { rpc } from './api';
import { Card, ErrorNote } from './ui';
import { formatDate, roleLabel } from './format';
import { useBusinessT } from './i18n';

/** The caller's own pending invitations, with accept / decline. */
export function PendingInvitations() {
  const { bootstrap, refresh, selectOrganization } = useBusiness();
  const { t } = useBusinessT();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const invitations = bootstrap?.invitations ?? [];
  if (!invitations.length) return null;

  async function respond(id: string, accept: boolean) {
    setBusy(id);
    setError(null);
    try {
      const result = await rpc<{ organization_id: string }>('business_respond_invitation', { p_invitation_id: id, p_accept: accept });
      if (accept && result?.organization_id) selectOrganization(result.organization_id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card title={t('invitations.title')} description={t('invitations.description')} flush>
      <ErrorNote message={error} />
      <ul className="divide-y divide-biz-border">
        {invitations.map((invitation) => (
          <li key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex min-w-0 items-start gap-3">
              <Mail className="mt-0.5 h-4 w-4 shrink-0 text-biz-accent-text" aria-hidden="true" />
              <div className="min-w-0">
                <p className="truncate font-bold text-biz-text">{invitation.organization_name}</p>
                <p className="text-xs text-biz-muted">
                  {t('invitations.detail', { role: roleLabel(invitation.role), date: formatDate(invitation.expires_at) })}
                  {invitation.invited_by ? ` · ${t('invitations.by', { name: invitation.invited_by })}` : ''}
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <button type="button" className="biz-btn" disabled={busy !== null} onClick={() => respond(invitation.id, false)}>{t('invitations.decline')}</button>
              <button type="button" className="biz-btn-primary" disabled={busy !== null} onClick={() => respond(invitation.id, true)}>{t('invitations.accept')}</button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
