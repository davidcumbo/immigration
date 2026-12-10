import { useState } from 'react';
import { Link2, Link2Off, Loader2 } from 'lucide-react';
import { Avatar, Card, Notice } from '../ui';
import { useBusinessT } from '../i18n';
import type { RelocationCaseDetail } from './types';
import { BizPersonSuggest, type BizPersonHit } from './BizPersonSuggest';

/**
 * Link a HIMMIH TRIP account to this case. While the invite is pending, nothing from the
 * person's Painel de Viagem is shown — only identity + waiting state. The Relocação mirror
 * appears on the case page only after they grant access.
 */
export function RelocationEmployeeLinkCard({
  row,
  manage,
  closed,
  busy,
  onInvite,
  onUnlink,
  compact = false,
}: {
  row: RelocationCaseDetail;
  manage: boolean;
  closed: boolean;
  busy: string | null;
  onInvite: (person: BizPersonHit) => Promise<void>;
  onUnlink: () => void;
  /** Linked cases: unlink only — identity already lives in the page header. */
  compact?: boolean;
}) {
  const { t } = useBusinessT();
  const [person, setPerson] = useState<BizPersonHit | null>(null);
  const pending = row.link_status === 'invited';
  const linked = row.link_status === 'linked';

  async function invite() {
    if (!person || busy) return;
    await onInvite(person);
    setPerson(null);
  }

  if (compact && linked) {
    return (
      <Card title={t('relocation.accessCardTitle')} description={t('relocation.accessGrantedBody')}>
        {manage && !closed ? (
          <button type="button" className="biz-btn self-start" disabled={busy !== null} onClick={onUnlink} data-testid="case-unlink">
            <Link2Off className="h-4 w-4" aria-hidden="true" />
            {t('relocation.unlink')}
          </button>
        ) : (
          <p className="text-sm text-biz-muted">{t('relocation.accessGrantedBody')}</p>
        )}
      </Card>
    );
  }

  return (
    <Card title={t('relocation.employee')} description={t('relocation.employeeBody')}>
      {row.employee ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <Avatar name={row.employee.name} url={row.employee.avatar_url} size={40} />
            <span className="min-w-0">
              <span className="block truncate text-sm font-bold text-biz-text">{row.employee.name ?? row.employee.username ?? '—'}</span>
              <span className="block truncate text-xs text-biz-muted">
                {row.employee.username ? `@${row.employee.username}` : ''}
              </span>
            </span>
          </div>
          {pending ? (
            <Notice tone="neutral">{t('relocation.invitePendingBody')}</Notice>
          ) : linked ? (
            <p className="text-sm text-biz-text-2">{t('relocation.accessGrantedBody')}</p>
          ) : (
            <p className="text-sm text-biz-muted">{t('relocation.progressNone')}</p>
          )}
          {manage && !closed && (
            <button type="button" className="biz-btn self-start" disabled={busy !== null} onClick={onUnlink}>
              <Link2Off className="h-4 w-4" aria-hidden="true" />
              {linked ? t('relocation.unlink') : t('relocation.withdrawInvite')}
            </button>
          )}
        </div>
      ) : manage && !closed ? (
        <div className="flex flex-col gap-3">
          <BizPersonSuggest
            label={t('advocacia.casos.mentionLabel')}
            hint={t('advocacia.casos.mentionHint')}
            selected={person}
            onSelect={setPerson}
            onClear={() => setPerson(null)}
          />
          <button type="button" className="biz-btn-primary self-start" disabled={busy !== null || !person} onClick={() => void invite()}>
            {busy === 'invite' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Link2 className="h-4 w-4" aria-hidden="true" />}
            {t('relocation.invite')}
          </button>
          <p className="text-xs text-biz-muted">{t('relocation.inviteHint')}</p>
          {(row.link_status === 'declined' || row.link_status === 'revoked') && (
            <p className="text-xs text-biz-muted">{t(`relocation.link.${row.link_status}`)}</p>
          )}
        </div>
      ) : (
        <p className="text-sm text-biz-muted">{t('relocation.noEmployee')}</p>
      )}
    </Card>
  );
}
