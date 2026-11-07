import { useLanguage } from '../lib/LanguageContext';
import { SelfieCaptureHost } from '../transferEvidence/SelfieCapture';

/** immitrip.com's words for the bank-transfer selfie countdown (src/transferEvidence/SelfieCapture.tsx), mounted once in App. */
export function TransferSelfieHost() {
  const { t } = useLanguage();
  return (
    <SelfieCaptureHost words={{
      title: t('transferSelfieTitle'), body: t('transferSelfieBody'), countdown: t('transferSelfieCountdown'), skip: t('transferSelfieSkip'),
      locationNote: t('transferSelfieLocationNote'),
    }} />
  );
}
