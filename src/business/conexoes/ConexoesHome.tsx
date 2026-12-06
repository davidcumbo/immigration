import { useMemo, useState } from 'react';
import { Link2, Users } from 'lucide-react';
import { useBusiness } from '../BusinessContext';
import { useBusinessT } from '../i18n';
import {
  DashCard, DashGreeting, DashGrid, DashPage,
} from '../../dashboard/DashKit';
import { RelocationHome } from '../relocation/RelocationHome';
import { HiredConnections } from './HiredConnections';
import { ComingSoon } from '../pages/ComingSoon';

type Segment = 'links' | 'hired';

/**
 * Conexões — one professional place for Painel de Viagem invites/cases and hired talent follow-up.
 * Outside Advocacia so employers and travel agencies can use it without the practice hub.
 */
export function ConexoesHome() {
  const { can, bootstrap } = useBusiness();
  const { t } = useBusinessT();
  const isStaff = Boolean(bootstrap?.access.is_staff);
  const relocationOpen = bootstrap?.flags['business.relocation.enabled'] === true || isStaff;
  const talentOpen = bootstrap?.flags['business.talent.enabled'] === true || isStaff;
  const showLinks = relocationOpen && can('relocation.read');
  const showHired = talentOpen && can('talent.read');

  const initial = useMemo<Segment>(() => (showLinks ? 'links' : 'hired'), [showLinks]);
  const [segment, setSegment] = useState<Segment>(initial);

  if (!showLinks && !showHired) {
    return <ComingSoon product="conexoes" />;
  }

  const active: Segment = showLinks && showHired ? segment : showLinks ? 'links' : 'hired';

  return (
    <DashPage testId="business-conexoes">
      <DashGreeting
        text={t('conexoes.title')}
        subtitle={t('conexoes.lead')}
      />

      {showLinks && showHired ? (
        <DashGrid>
          <DashCard span={12} index={0} title={t('conexoes.sections')} description={t('conexoes.sectionsBody')}
            action={(
              <div className="dash-tabs" role="tablist" aria-label={t('conexoes.sections')}>
                <button type="button" className="dash-tab" role="tab" aria-selected={active === 'links'} onClick={() => setSegment('links')}>
                  <Link2 className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />{t('conexoes.tab.links')}
                </button>
                <button type="button" className="dash-tab" role="tab" aria-selected={active === 'hired'} onClick={() => setSegment('hired')}>
                  <Users className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />{t('conexoes.tab.hired')}
                </button>
              </div>
            )}
          >
            {active === 'links' ? <RelocationHome embedded /> : <HiredConnections />}
          </DashCard>
        </DashGrid>
      ) : active === 'links' ? (
        <RelocationHome embedded />
      ) : (
        <DashGrid>
          <DashCard span={12} index={0} title={t('conexoes.tab.hired')} description={t('conexoes.hiredLead')}>
            <HiredConnections />
          </DashCard>
        </DashGrid>
      )}
    </DashPage>
  );
}
