import { Link } from 'react-router-dom';
import { BookOpen, FileStack, Users } from 'lucide-react';
import { Card, EmptyState, Notice } from '../ui';
import { useBusinessT } from '../i18n';
import { navigateToTrustedBusinessOrigin, socialOrigin } from '../../lib/businessHandoff';

/** Passaporte Digital — universal profile layer (wired next; Sala + Panfilo already live). */
export function AdvocaciaPassaporte() {
  const { t } = useBusinessT();
  return (
    <div className="flex flex-col gap-4" data-testid="advocacia-passaporte">
      <Notice tone="info">{t('advocacia.passaporte.notice')}</Notice>
      <Card>
        <EmptyState
          icon={<BookOpen className="h-6 w-6" aria-hidden="true" />}
          title={t('advocacia.passaporte.title')}
          body={t('advocacia.passaporte.body')}
          action={(
            <Link to="/advocacia/sala" className="font-bold text-biz-accent-text no-underline hover:opacity-80">
              {t('advocacia.passaporte.ctaSala')}
            </Link>
          )}
        />
      </Card>
    </div>
  );
}

/** Official forms packs — mapped from the Passaporte via Panfilo + PDF motor. */
export function AdvocaciaFormularios() {
  const { t } = useBusinessT();
  return (
    <div className="flex flex-col gap-4" data-testid="advocacia-formularios">
      <Notice tone="info">{t('advocacia.formularios.notice')}</Notice>
      <Card>
        <EmptyState
          icon={<FileStack className="h-6 w-6" aria-hidden="true" />}
          title={t('advocacia.formularios.title')}
          body={t('advocacia.formularios.body')}
          action={(
            <Link to="/advocacia/panfilo" className="font-bold text-biz-accent-text no-underline hover:opacity-80">
              {t('advocacia.formularios.ctaPanfilo')}
            </Link>
          )}
        />
      </Card>
    </div>
  );
}

/** Clients arrive from HIMMIH Social; cases stay in Business. */
export function AdvocaciaClientes() {
  const { t } = useBusinessT();
  return (
    <div className="flex flex-col gap-4" data-testid="advocacia-clientes">
      <Notice tone="info">{t('advocacia.clientes.notice')}</Notice>
      <Card>
        <EmptyState
          icon={<Users className="h-6 w-6" aria-hidden="true" />}
          title={t('advocacia.clientes.title')}
          body={t('advocacia.clientes.body')}
          action={(
            <button
              type="button"
              className="font-bold text-biz-accent-text hover:opacity-80"
              onClick={() => navigateToTrustedBusinessOrigin(`${socialOrigin()}/`)}
            >
              {t('advocacia.clientes.ctaSocial')}
            </button>
          )}
        />
      </Card>
    </div>
  );
}
