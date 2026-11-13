import React, { useEffect, useState } from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import {
  dataSaverChosen, hdrPresentationOff, setDataSaver, setHdrPresentationOff, setUploadHighQuality,
  subscribeDataUsage, systemSaveData, uploadHighQuality,
} from '../../lib/dataUsage';
import { UiCard, UiRow } from '../ui/Surface';
import { Switch } from '../ui/Switch';

/**
 * Settings › Qualidade dos conteúdos. Three switches. Less mobile data makes videos wait
 * for a tap. The browser's own Save-Data hint locks that first switch on.
 */
export function DataUsageSettings() {
  const { t } = useLanguage();
  const bySystem = systemSaveData();
  const [lessData, setLessData] = useState(dataSaverChosen);
  const [highUpload, setHighUpload] = useState(uploadHighQuality);
  const [hdrOff, setHdrOff] = useState(hdrPresentationOff);

  useEffect(() => subscribeDataUsage(() => {
    setLessData(dataSaverChosen());
    setHighUpload(uploadHighQuality());
    setHdrOff(hdrPresentationOff());
  }), []);

  return (
    <UiCard>
      <UiRow title={t('dataUsageLess')} desc={t(bySystem ? 'dataUsageLessSystem' : 'dataUsageLessDesc')}>
        <Switch
          checked={lessData || bySystem}
          disabled={bySystem}
          label={t('dataUsageLess')}
          onChange={(next) => {
            setDataSaver(next);
            setLessData(next);
          }}
        />
      </UiRow>
      <UiRow title={t('dataUsageHigh')} desc={t('dataUsageHighDesc')}>
        <Switch
          checked={highUpload}
          label={t('dataUsageHigh')}
          onChange={(next) => {
            setUploadHighQuality(next);
            setHighUpload(next);
          }}
        />
      </UiRow>
      <UiRow title={t('dataUsageHdr')} desc={t('dataUsageHdrDesc')}>
        <Switch
          checked={hdrOff}
          label={t('dataUsageHdr')}
          onChange={(next) => {
            setHdrPresentationOff(next);
            setHdrOff(next);
          }}
        />
      </UiRow>
    </UiCard>
  );
}
