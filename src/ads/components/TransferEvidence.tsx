import { useMemo, type ReactNode } from 'react';
import { PermissionAskHost } from '../../transferEvidence/PermissionAskHost';
import { SelfieCaptureHost } from '../../transferEvidence/SelfieCapture';
import {
  EvidenceChips, TransferEvidencePanel, useTransferEvidence, type EvidenceState, type EvidenceWords,
} from '../../transferEvidence/EvidencePanel';
import { ReferenceLegend, ReferenceParts } from '../../transferEvidence/ReferenceParts';
import { EvidenceRow } from '../../transferEvidence/EvidenceRow';
import { adminTransferEvidence, deleteTransferEvidencePhoto, transferEvidencePhotoUrl } from '../api';
import { useAdsT } from '../i18n';

/**
 * HIMMIH Ads' words and gateway for the shared bank-transfer evidence (src/transferEvidence/): HIMMIH TRIP's question
 * and the selfie countdown, mounted once in AdsApp, and the staff panel of the transfer queue (HA-).
 */
export function AdsDeviceHosts() {
  const { t } = useAdsT();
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

/** The evidence of the HA- references the transfer queue shows. */
export function useAdsTransferEvidence(references: ReadonlyArray<string | null | undefined>) {
  return useTransferEvidence(references, adminTransferEvidence);
}

function useEvidenceWords(): EvidenceWords {
  const { t } = useAdsT();
  return useMemo<EvidenceWords>(() => ({
    heading: t('evidence.heading'), when: t('evidence.when'), where: t('evidence.where'), accuracy: t('evidence.accuracy', { m: '{m}' }),
    openMap: t('evidence.openMap'), noLocation: t('evidence.noLocation'), selfie: t('evidence.selfie'), noSelfie: t('evidence.noSelfie'),
    selfieDeleted: t('evidence.selfieDeleted'), selfieExpired: t('evidence.selfieExpired'), openSelfie: t('evidence.openSelfie'),
    deleteSelfie: t('evidence.deleteSelfie'), confirmDelete: t('evidence.confirmDelete'), confirm: t('evidence.confirm'),
    cancel: t('evidence.cancel'), close: t('evidence.close'), failed: t('evidence.failed'), loadFailed: t('evidence.loadFailed'),
    network: t('evidence.network', { country: '{country}' }),
    ref: {
      prefix: t('evidence.ref.prefix'), code: t('evidence.ref.code'), name: t('evidence.ref.name'), time: t('evidence.ref.time'), place: t('evidence.ref.place'),
      prefixTitle: t('evidence.ref.prefixTitle'), codeTitle: t('evidence.ref.codeTitle'), nameTitle: t('evidence.ref.nameTitle'),
      timeTitle: t('evidence.ref.timeTitle'), placeTitle: t('evidence.ref.placeTitle'),
    },
  }), [t]);
}

/** The legend of the coloured reference, once per queue. */
export function AdsTransferEvidenceLegend() {
  const words = useEvidenceWords();
  return <ReferenceLegend words={words.ref} />;
}

/** One request of the transfer queue as a compact row with its chips; opened, the evidence panel and the money form. */
export function AdsTransferEvidenceRow({ reference, state, onChanged, head, children }: {
  reference: string; state: EvidenceState; onChanged(): void; head: ReactNode; children?: ReactNode;
}) {
  const words = useEvidenceWords();
  return (
    <EvidenceRow label={words.heading} head={head} reference={<ReferenceParts reference={reference} words={words.ref} />}
      chips={<EvidenceChips evidence={state} reference={reference} words={words} />}>
      <AdsTransferEvidence reference={reference} state={state} onChanged={onChanged} />
      {children}
    </EvidenceRow>
  );
}

export function AdsTransferEvidence({ reference, state, onChanged }: { reference: string; state: EvidenceState; onChanged(): void }) {
  const { locale } = useAdsT();
  const words = useEvidenceWords();
  return (
    <TransferEvidencePanel
      reference={reference}
      evidence={state}
      words={words}
      locale={locale}
      photoSrc={transferEvidencePhotoUrl}
      onDeletePhoto={deleteTransferEvidencePhoto}
      onChanged={onChanged}
      errorClassName="text-xs font-semibold text-ads-danger"
    />
  );
}
