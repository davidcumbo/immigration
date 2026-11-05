/**
 * The app is older than the platform still serves (src/native/version.ts): one screen, over
 * everything, with one action — the store. The platform's dark ground and its one accent,
 * black bold on blue (AGENTS.md).
 */
import { useLanguage } from '../../lib/LanguageContext';
import { nativeBridge, type AppUpdateRequired } from '../../lib/nativeBridge';
import himmihIcon from '../../assets/images/himmih-icon-hd.png';
import './updateRequired.css';

export function UpdateRequired({ info }: { info: AppUpdateRequired }) {
  const { t } = useLanguage();
  const bridge = nativeBridge();
  return (
    <div className="update-required" role="alertdialog" aria-modal="true" aria-labelledby="update-required-title">
      <img className="update-required-mark" src={himmihIcon} alt="" width="493" height="146" />
      <h1 id="update-required-title" className="update-required-title">{t('appUpdateTitle')}</h1>
      <p className="update-required-body">{t('appUpdateBody')}</p>
      {info.storeUrl && bridge && (
        <button type="button" className="update-required-action" onClick={() => void bridge.openUrl(info.storeUrl!)}>
          {t('appUpdateAction')}
        </button>
      )}
    </div>
  );
}
