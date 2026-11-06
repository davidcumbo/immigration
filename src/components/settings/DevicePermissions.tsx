import React, { useEffect, useState } from 'react';
import { BellRing, Camera, MapPin, Mic } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { nativeBridge } from '../../lib/nativeBridge';
import { queryDevicePermission, type DevicePermissionLevel, type DevicePermissionName } from '../../lib/devicePermissions';
import { cn } from '../../lib/utils';
import { UiCard, UiRow } from '../ui/Surface';
import './settings.css';

/**
 * Settings › Permissões do dispositivo: what the phone, or the browser, allows this app — read,
 * never asked for here (src/lib/devicePermissions.ts). The way to change one is the device's own
 * settings, and the note says so; a screen that pretended to flip a system permission would lie.
 */

const ROWS: Array<{ name: DevicePermissionName; icon: typeof Camera; label: string; desc: string; appOnly?: boolean }> = [
  { name: 'camera', icon: Camera, label: 'permCamera', desc: 'permCameraDesc' },
  { name: 'microphone', icon: Mic, label: 'permMicrophone', desc: 'permMicrophoneDesc' },
  { name: 'geolocation', icon: MapPin, label: 'permLocation', desc: 'permLocationDesc' },
  { name: 'notifications', icon: BellRing, label: 'permNotifications', desc: 'permNotificationsDesc', appOnly: true },
];

const LEVEL_KEYS: Record<DevicePermissionLevel, string> = {
  granted: 'permGranted',
  denied: 'permDenied',
  prompt: 'permPrompt',
  unknown: 'permUnknown',
};

export function DevicePermissions() {
  const { t } = useLanguage();
  const native = nativeBridge() !== null;
  const rows = ROWS.filter((row) => native || !row.appOnly);
  const [levels, setLevels] = useState<Partial<Record<DevicePermissionName, DevicePermissionLevel>>>({});

  useEffect(() => {
    let cancelled = false;
    void Promise.all(rows.map(async (row) => [row.name, await queryDevicePermission(row.name)] as const)).then((pairs) => {
      if (!cancelled) setLevels(Object.fromEntries(pairs));
    });
    return () => {
      cancelled = true;
    };
    // The rows depend on the bridge only, which never changes while the screen is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [native]);

  return (
    <>
      <UiCard>
        {rows.map(({ name, icon: IconComponent, label, desc }) => {
          const level = levels[name];
          return (
            <UiRow key={name} title={<span className="flex items-center gap-3"><IconComponent className="ui-list-icon" aria-hidden />{t(label)}</span>} desc={t(desc)}>
              <span className={cn('settings-status-value', level === 'granted' && 'settings-status-value--on')}>
                {level ? t(LEVEL_KEYS[level]) : '…'}
              </span>
            </UiRow>
          );
        })}
      </UiCard>
      <p className="settings-note">{t(native ? 'permNoteNative' : 'permNoteWeb')}</p>
    </>
  );
}
