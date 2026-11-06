import React, { useCallback, useEffect, useState } from 'react';
import { BellRing, Camera, MapPin, Mic } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { nativeBridge } from '../../lib/nativeBridge';
import {
  requestDevicePermission, shownDevicePermission, watchDevicePermission, type DevicePermissionName, type DevicePermissionShown,
} from '../../lib/devicePermissions';
import { cn } from '../../lib/utils';
import { UiCard, UiRow } from '../ui/Surface';
import './settings.css';

/**
 * Settings › Permissões do dispositivo: what the phone, or the browser, allows this app
 * (src/lib/devicePermissions.ts). A permission not yet asked for can be allowed here with Ativar —
 * the device's own question, asked now instead of in the middle of a story or a voice note (the owner,
 * 2026-11-06). The rows read the device again whenever the screen comes back into view, so one first
 * allowed inside a feature shows as allowed. What the member allowed stays Ativado on this device even
 * when the browser forgets it between visits (Safari on an iPhone): HIMMIH TRIP does not ask again
 * (lib/permissionAsk.ts). Taking one back stays the device's own settings, and the note says where.
 */

const ROWS: Array<{ name: DevicePermissionName; icon: typeof Camera; label: string; desc: string; appOnly?: boolean }> = [
  { name: 'camera', icon: Camera, label: 'permCamera', desc: 'permCameraDesc' },
  { name: 'microphone', icon: Mic, label: 'permMicrophone', desc: 'permMicrophoneDesc' },
  { name: 'geolocation', icon: MapPin, label: 'permLocation', desc: 'permLocationDesc' },
  { name: 'notifications', icon: BellRing, label: 'permNotifications', desc: 'permNotificationsDesc', appOnly: true },
];

const LEVEL_KEYS: Record<DevicePermissionShown, string> = {
  granted: 'permGranted',
  denied: 'permDenied',
  prompt: 'permPrompt',
  unknown: 'permUnknown',
  // Allowed on this device; the browser may only confirm again (Safari on an iPhone, between visits).
  remembered: 'permRemembered',
};

/** Safari on an iPhone or iPad asks again on every visit unless the site is set to Allow. */
function isIosSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const ios = /iP(hone|ad|od)/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return ios && !/CriOS|FxiOS|EdgiOS/.test(ua);
}

export function DevicePermissions() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const native = nativeBridge() !== null;
  const rows = ROWS.filter((row) => native || !row.appOnly);
  const [levels, setLevels] = useState<Partial<Record<DevicePermissionName, DevicePermissionShown>>>({});
  const [asking, setAsking] = useState<DevicePermissionName | null>(null);

  const readAll = useCallback(() => Promise.all(rows.map(async (row) => [row.name, await shownDevicePermission(row.name)] as const)),
    // The rows depend on the bridge only, which never changes while the screen is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [native]);

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      void readAll().then((pairs) => {
        if (!cancelled) setLevels((current) => ({ ...current, ...Object.fromEntries(pairs) }));
      });
    };
    refresh();
    const stops = rows.map((row) => watchDevicePermission(row.name, () => {
      void shownDevicePermission(row.name).then((next) => {
        if (!cancelled) setLevels((current) => ({ ...current, [row.name]: next }));
      });
    }));
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', refresh);
    return () => {
      cancelled = true;
      stops.forEach((stop) => stop());
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', refresh);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readAll]);

  const allow = async (name: DevicePermissionName) => {
    setAsking(name);
    try {
      const next = await requestDevicePermission(name, user?.id);
      setLevels((current) => ({ ...current, [name]: next }));
    } finally {
      setAsking(null);
    }
  };

  return (
    <>
      <UiCard>
        {rows.map(({ name, icon: IconComponent, label, desc }) => {
          const level = levels[name];
          const askable = level === 'prompt' || level === 'unknown';
          return (
            <UiRow key={name} title={<span className="flex items-center gap-3"><IconComponent className="ui-list-icon" aria-hidden />{t(label)}</span>} desc={t(desc)}>
              {askable ? (
                <button
                  type="button"
                  className="ui-chip"
                  onClick={() => void allow(name)}
                  disabled={asking !== null}
                  aria-label={`${t('permAllow')}: ${t(label)}`}
                >
                  {asking === name ? '…' : t('permAllow')}
                </button>
              ) : (
                <span className={cn('settings-status-value', (level === 'granted' || level === 'remembered') && 'settings-status-value--on')}>
                  {level ? t(LEVEL_KEYS[level]) : '…'}
                </span>
              )}
            </UiRow>
          );
        })}
      </UiCard>
      <p className="settings-note">{t(native ? 'permNoteNative' : 'permNoteWeb')}</p>
      {!native && isIosSafari() && <p className="settings-note">{t('permNoteIosSafari')}</p>}
    </>
  );
}
