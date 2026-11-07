import React, { useEffect, useState } from 'react';
import { useLanguage } from '../lib/LanguageContext';
import { setPermissionAskHost, type PendingAsk, type PermissionAsk } from '../lib/permissionAsk';
import { Modal } from './ui/Modal';
import himmihIcon from '../assets/images/himmih-icon-hd.png';
import './permissionAsk.css';

const BRAND = 'HIMMIH TRIP';

/** What HIMMIH TRIP asks for, and why — the same lines Settings › Permissões do dispositivo shows. */
const TEXT: Record<PermissionAsk, { ask: string; why: string }> = {
  camera: { ask: 'permAskCamera', why: 'permCameraDesc' },
  microphone: { ask: 'permAskMicrophone', why: 'permMicrophoneDesc' },
  'camera+microphone': { ask: 'permAskCameraMicrophone', why: 'permAskCameraMicrophoneDesc' },
  geolocation: { ask: 'permAskGeolocation', why: 'permLocationDesc' },
  notifications: { ask: 'permAskNotifications', why: 'permNotificationsDesc' },
};
/** Why, when the question is for the bank-transfer evidence (lib/transferEvidenceCapture.ts) rather than the usual use. */
const TRANSFER_WHY: Partial<Record<PermissionAsk, string>> = {
  camera: 'permAskCameraTransferDesc',
  geolocation: 'permAskGeolocationTransferDesc',
};

/**
 * HIMMIH TRIP's own question before the browser's (lib/permissionAsk.ts): the logo, the name under
 * it, what is asked and what for, and that the browser confirms next. Mounted once, in App.
 */
export function PermissionAskDialog() {
  const { t } = useLanguage();
  const [pending, setPending] = useState<PendingAsk | null>(null);
  useEffect(() => setPermissionAskHost(setPending), []);
  // The logo is fetched before the first question, so the card never opens without it and grows after.
  useEffect(() => { new Image().src = himmihIcon; }, []);
  if (!pending) return null;
  const text = TEXT[pending.ask];
  const why = (pending.context === 'transfer-evidence' ? TRANSFER_WHY[pending.ask] : undefined) ?? text.why;
  return (
    <Modal alert layer="z-[10050]" title={`${BRAND} ${t(text.ask)}`} onClose={() => pending.answer(false)}>
      <div className="permission-ask">
        <img className="permission-ask-logo" src={himmihIcon} alt="" width={493} height={146} />
        <p className="permission-ask-brand">{BRAND}</p>
        <h2 className="permission-ask-title">{t(text.ask)}</h2>
        <p className="permission-ask-why">{t(why)}</p>
        <p className="permission-ask-next">{t('permAskBrowserNext')}</p>
        <div className="permission-ask-actions">
          <button type="button" className="ui-pill" onClick={() => pending.answer(false)}>{t('permAskNotNow')}</button>
          <button type="button" className="ui-pill ui-pill--primary" onClick={() => pending.answer(true)}>{t('permAskContinue')}</button>
        </div>
      </div>
    </Modal>
  );
}
