import { useMemo } from 'react';
import { PermissionAskHost } from '../transferEvidence/PermissionAskHost';
import { SelfieCaptureHost } from '../transferEvidence/SelfieCapture';
import {
  TransferEvidencePanel, useTransferEvidence, type EvidenceState, type EvidenceWords,
} from '../transferEvidence/EvidencePanel';
import { adminTransferEvidence, deleteTransferEvidencePhoto, transferEvidencePhotoUrl } from './api';
import { useBusinessT } from './i18n';

/**
 * HIMMIH Business' words and gateway for the shared bank-transfer evidence (src/transferEvidence/): HIMMIH TRIP's question
 * and the selfie countdown, mounted once in BusinessApp, and the staff panel of the plan (HB-) and Panfilo.ai credit
 * (HC-) queues.
 */
export function BusinessDeviceHosts() {
  const { t } = useBusinessT();
  return (
    <>
      <PermissionAskHost words={{
        ask: { camera: t('evidence.ask.camera'), geolocation: t('evidence.ask.geolocation') },
        why: {},
        transferWhy: { camera: t('evidence.ask.cameraWhy'), geolocation: t('evidence.ask.geolocationWhy') },
        askOther: t('evidence.ask.other'), next: t('evidence.ask.next'), notNow: t('evidence.ask.notNow'), continue: t('evidence.ask.continue'),
      }} />
      <SelfieCaptureHost words={{
        title: t('evidence.selfie.title'), body: t('evidence.selfie.body'),
        countdown: t('evidence.selfie.countdown', { n: '{n}' }), skip: t('evidence.selfie.skip'),
        locationNote: t('evidence.selfie.locationNote'),
      }} />
    </>
  );
}

/** The evidence of the HB-/HC- references a queue shows. */
export function useBusinessTransferEvidence(references: ReadonlyArray<string | null | undefined>) {
  return useTransferEvidence(references, adminTransferEvidence);
}

export function BusinessTransferEvidence({ reference, state, onChanged }: { reference: string; state: EvidenceState; onChanged(): void }) {
  const { t, locale } = useBusinessT();
  const words = useMemo<EvidenceWords>(() => ({
    heading: t('evidence.heading'), when: t('evidence.when'), where: t('evidence.where'), accuracy: t('evidence.accuracy', { m: '{m}' }),
    openMap: t('evidence.openMap'), noLocation: t('evidence.noLocation'), selfie: t('evidence.selfie'), noSelfie: t('evidence.noSelfie'),
    selfieDeleted: t('evidence.selfieDeleted'), selfieExpired: t('evidence.selfieExpired'), openSelfie: t('evidence.openSelfie'),
    deleteSelfie: t('evidence.deleteSelfie'), confirmDelete: t('evidence.confirmDelete'), confirm: t('evidence.confirm'),
    cancel: t('evidence.cancel'), close: t('evidence.close'), failed: t('evidence.failed'), loadFailed: t('evidence.loadFailed'),
    network: t('evidence.network', { country: '{country}' }),
  }), [t]);
  return (
    <TransferEvidencePanel
      reference={reference}
      evidence={state}
      words={words}
      locale={locale}
      photoSrc={transferEvidencePhotoUrl}
      onDeletePhoto={deleteTransferEvidencePhoto}
      onChanged={onChanged}
      errorClassName="text-xs font-semibold text-biz-danger"
    />
  );
}
