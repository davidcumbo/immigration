import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { safeExternalHref } from '../../lib/safeUrl';
import { fetchThirdPartyNotices, type ThirdPartyNotice } from '../../lib/thirdPartyNotices';
import { UiCard } from '../ui/Surface';
import './settings.css';

/**
 * Settings › Sobre › Bibliotecas de código aberto: every library the platform ships, with its
 * version and licence, from the file the site's build writes (scripts/third-party-notices.mjs).
 */
export function OpenSourceLicenses() {
  const { t } = useLanguage();
  const [notices, setNotices] = useState<ThirdPartyNotice[] | null | 'loading'>('loading');

  useEffect(() => {
    let cancelled = false;
    void fetchThirdPartyNotices().then((list) => { if (!cancelled) setNotices(list); });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <p className="settings-note" style={{ margin: '0 4px 14px' }}>{t('licensesIntro')}</p>
      <UiCard>
        {notices === 'loading' && (
          <div className="ui-list-row"><Loader2 size={16} className="animate-spin text-muted-foreground" aria-hidden /><span className="ui-list-desc">{t('loading')}</span></div>
        )}
        {notices === null && <p className="settings-note text-error" style={{ margin: 0, padding: '14px 16px' }} role="alert">{t('licensesFailed')}</p>}
        {Array.isArray(notices) && (
          <ul className="settings-licenses">
            {notices.map((notice) => (
              <li key={notice.name}>
                <span className="settings-license-name">
                  {notice.homepage
                    ? <a href={safeExternalHref(notice.homepage)} target="_blank" rel="noopener noreferrer">{notice.name}</a>
                    : notice.name}
                </span>
                <span className="settings-license-meta">{notice.version} · {notice.license}</span>
              </li>
            ))}
          </ul>
        )}
      </UiCard>
    </>
  );
}
