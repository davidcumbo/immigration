import React, { useEffect, useState } from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import { dataSaverChosen, setDataSaver, subscribeDataUsage, systemSaveData } from '../../lib/dataUsage';
import { UiCard, UiRow } from '../ui/Surface';
import { Switch } from '../ui/Switch';

/**
 * Settings › Uso de dados. One switch, the same shape as Instagram and Facebook: while it is
 * on, in-feed video waits for a tap and the next Short is not downloaded ahead. The browser's
 * own Save-Data hint is shown the same way and cannot be switched off from here.
 */
export function DataUsageSettings() {
  const { t } = useLanguage();
  const bySystem = systemSaveData();
  const [chosen, setChosen] = useState(dataSaverChosen);

  useEffect(() => subscribeDataUsage(() => setChosen(dataSaverChosen())), []);

  return (
    <UiCard>
      <UiRow title={t('dataUsageSaver')} desc={t(bySystem ? 'dataUsageSaverSystem' : 'dataUsageSaverDesc')}>
        <Switch
          checked={chosen || bySystem}
          disabled={bySystem}
          label={t('dataUsageSaver')}
          onChange={(next) => {
            setDataSaver(next);
            setChosen(next);
          }}
        />
      </UiRow>
    </UiCard>
  );
}
