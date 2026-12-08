import { useState } from 'react';
import { Building2, Loader2 } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { respondEmployerInvitation, type EmployerInvitation } from '../../lib/relocationClient';
import { VerifiedBadge } from '../VerifiedBadge';
import { CardHead } from './RelocationCards';
import { formatDate } from './format';

/** True when accepting this invite would leave two orgs linked at once. */
export function mustEndShareBeforeAccept(
  invitations: EmployerInvitation[],
  accepting: EmployerInvitation,
): EmployerInvitation | null {
  if (accepting.status !== 'invited') return null;
  return invitations.find((row) => row.status === 'linked' && row.id !== accepting.id) ?? null;
}

/**
 * Organizations on HIMMIH Business (Relocation product) that asked to follow this member's Relocação
 * dashboard. Nothing is shared until the member grants access here; after that the organization sees
 * the same Relocação facts as this tab — the member can end it at any time, from this same card.
 * At most one organization may be linked at a time: accepting another invite asks them to end the
 * current share first.
 */
export function EmployerInvitations({ invitations, userId, onChanged }: { invitations: EmployerInvitation[]; userId: string; onChanged: () => void }) {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  if (invitations.length === 0) return null;

  async function respond(invitation: EmployerInvitation, accept: boolean) {
    if (accept) {
      const blocking = mustEndShareBeforeAccept(invitations, invitation);
      if (blocking) {
        addToast(
          t('relocEmployerMustEndFirst').replace('{name}', blocking.organization.name),
          'warning',
        );
        return;
      }
    }
    setBusy(invitation.id);
    try {
      await respondEmployerInvitation(invitation.id, accept, userId);
      addToast(t(accept ? 'relocEmployerAccepted' : 'relocEmployerEnded'), 'success');
      onChanged();
    } catch (err) {
      addToast(err instanceof Error ? err.message : t('relocToolError'), 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="ui-card reloc-card reloc-card--wide">
      <CardHead icon={<Building2 size={18} />} title={t('relocEmployerTitle')} />
      <p className="reloc-muted">{t('relocEmployerDesc')}</p>
      <ul className="reloc-list">
        {invitations.map((invitation) => (
          <li key={invitation.id} className="reloc-row reloc-row--stack">
            <div className="reloc-row-main">
              <p className="reloc-row-title">
                {invitation.organization.name}
                {invitation.organization.verified && <VerifiedBadge label={t('verified')} size={14} className="ml-1 inline-block align-text-bottom" />}
              </p>
              <p className="reloc-row-meta">
                <span>{invitation.destination_country}{invitation.role_title ? ` · ${invitation.role_title}` : ''}</span>
                <span>
                  {invitation.status === 'linked'
                    ? t('relocEmployerLinkedLine').replace('{date}', invitation.linked_at ? formatDate(invitation.linked_at, language) : '—')
                    : t('relocEmployerInvitedLine').replace('{date}', invitation.invited_at ? formatDate(invitation.invited_at, language) : '—')}
                </span>
              </p>
              <p className="reloc-muted mt-1">{t('relocEmployerShares')}</p>
            </div>
            <div className="reloc-proposal-actions">
              {invitation.status === 'invited' && (
                <button type="button" className="reloc-btn-primary reloc-btn--sm" disabled={busy !== null} onClick={() => void respond(invitation, true)}>
                  {busy === invitation.id ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}{t('relocEmployerAccept')}
                </button>
              )}
              <button type="button" className="reloc-btn reloc-btn--sm" disabled={busy !== null} onClick={() => void respond(invitation, false)}>
                {invitation.status === 'linked' ? t('relocEmployerStop') : t('relocEmployerDecline')}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
