import React, { useEffect, useState } from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import {
  autoDataManage, dataSaverChosen, dataSaverOn, hdrPresentationOff, setAutoDataManage, setDataSaver,
  setHdrPresentationOff, setUploadHighQuality, subscribeDataUsage, systemSaveData, uploadHighQuality,
} from '../../lib/dataUsage';
import { UiCard, UiRow } from '../ui/Surface';
import { Switch } from '../ui/Switch';

/**
 * Settings › Qualidade dos conteúdos. Automatic data management is on until the member
 * turns it off. While it is on, a slow link uses less data and covers still load.
 */
export function DataUsageSettings() {
  const { t } = useLanguage();
  const bySystem = systemSaveData();
  const [automatic, setAutomatic] = useState(autoDataManage);
  const [lessData, setLessData] = useState(dataSaverChosen);
  const [highUpload, setHighUpload] = useState(uploadHighQuality);
  const [hdrOff, setHdrOff] = useState(hdrPresentationOff);

  useEffect(() => subscribeDataUsage(() => {
    setAutomatic(autoDataManage());
    setLessData(dataSaverChosen());
    setHighUpload(uploadHighQuality());
    setHdrOff(hdrPresentationOff());
  }), []);

  const lessLocked = automatic || bySystem;
  const lessDesc = automatic ? 'dataUsageLessAuto' : bySystem ? 'dataUsageLessSystem' : 'dataUsageLessDesc';

  return (
    <UiCard>
      <UiRow title={t('dataUsageAuto')} desc={t('dataUsageAutoDesc')}>
        <Switch
          checked={automatic}
          label={t('dataUsageAuto')}
          onChange={(next) => {
            setAutoDataManage(next);
            setAutomatic(next);
          }}
        />
      </UiRow>
      <UiRow title={t('dataUsageLess')} desc={t(lessDesc)}>
        <Switch
          checked={lessLocked ? dataSaverOn() : lessData}
          disabled={lessLocked}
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
