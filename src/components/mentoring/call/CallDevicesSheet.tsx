import React, { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { useLanguage } from '../../../lib/LanguageContext';
import type { Meeting } from './callTypes';

interface DeviceGroup {
  key: 'mentoringMicrophone' | 'mentoringCamera' | 'mentoringSpeaker';
  devices: MediaDeviceInfo[];
  currentId: string | undefined;
}

/** Output selection is a browser feature (Chromium, Safari 18.4+); without it the speaker list is not offered. */
const canChooseSpeaker = () => typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;

/**
 * "…" in the call's header: the microphone, camera and speaker in use, each switchable — the
 * platform's liquid bottom sheet (ui-liquid-dialog, the sheet head with its round close), drawn
 * inside the call so it stays above the video.
 */
export function CallDevicesSheet({ meeting, onClose }: { meeting: Meeting; onClose: () => void }) {
  const { t } = useLanguage();
  const [groups, setGroups] = useState<DeviceGroup[] | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const self = meeting.self;
    const current = self.getCurrentDevices();
    Promise.all([
      self.getAudioDevices().catch(() => []),
      self.getVideoDevices().catch(() => []),
      canChooseSpeaker() ? self.getSpeakerDevices().catch(() => []) : Promise.resolve([]),
    ]).then(([microphones, cameras, speakers]) => {
      if (cancelled) return;
      const next: DeviceGroup[] = [
        { key: 'mentoringMicrophone', devices: microphones, currentId: current.audio?.deviceId },
        { key: 'mentoringCamera', devices: cameras, currentId: current.video?.deviceId },
      ];
      if (speakers.length > 0) next.push({ key: 'mentoringSpeaker', devices: speakers, currentId: current.speaker?.deviceId });
      setGroups(next);
    });
    return () => {
      cancelled = true;
    };
  }, [meeting, version]);

  const choose = (device: MediaDeviceInfo) => {
    void meeting.self.setDevice(device).catch(() => undefined).finally(() => setVersion((value) => value + 1));
  };

  return (
    <div className="fixed inset-0 z-[92] flex flex-col justify-end sm:items-center sm:justify-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('mentoringDevices')}
        onClick={(event) => event.stopPropagation()}
        className="ui-liquid-dialog ui-liquid-dialog--sheet relative flex max-h-[75vh] w-full flex-col overflow-hidden sm:max-h-[70vh] sm:max-w-md"
      >
        <div className="ui-sheet-head">
          <h3 className="ui-section-label">{t('mentoringDevices')}</h3>
          <button type="button" onClick={onClose} aria-label={t('close')} className="ui-control">
            <X size={18} />
          </button>
        </div>
        <div className="custom-scrollbar flex-1 space-y-4 overflow-y-auto px-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1">
          {(groups ?? []).map((group) => (
            <section key={group.key}>
              <h4 className="px-2 pb-1 text-xs font-bold uppercase tracking-wide text-muted-foreground">{t(group.key)}</h4>
              {group.devices.length === 0 ? (
                <p className="px-2 py-2 text-sm font-semibold text-muted-foreground">{t('mentoringNoDevices')}</p>
              ) : (
                group.devices.map((device, index) => {
                  const selected = device.deviceId === group.currentId;
                  return (
                    <button
                      key={`${device.kind}:${device.deviceId}`}
                      type="button"
                      onClick={() => choose(device)}
                      aria-pressed={selected}
                      // A 44px row, never padding: index.css shrinks `py-2.5` on every button.
                      className="flex min-h-[44px] w-full items-center gap-3 rounded-sm px-2 text-left text-sm font-semibold text-foreground transition-colors hover:bg-surface-2"
                    >
                      <span className="min-w-0 flex-1 truncate">{device.label || `${t(group.key)} ${index + 1}`}</span>
                      {selected && <Check size={16} className="shrink-0 text-accent" aria-hidden="true" />}
                    </button>
                  );
                })
              )}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
