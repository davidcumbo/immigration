import React, { useEffect, useState } from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import { playAppAlert } from '../../lib/appSounds';
import {
  appSoundsOn, setAppSounds, setShortsAutoAdvance, setShortsStartWithSound, setStoriesStartWithSound,
  shortsAutoAdvance, shortsStartWithSound, storiesStartWithSound, subscribePlayback,
} from '../../lib/playbackPrefs';
import { UiCard, UiRow } from '../ui/Surface';
import { Switch } from '../ui/Switch';

/**
 * Settings › Sons e ecrã. Sound effects, how a Short or a story opens, and whether
 * the next Short arrives on its own. The first three start on. Hands-free advance starts off.
 */
export function PlaybackSettings() {
  const { t } = useLanguage();
  const [sounds, setSounds] = useState(appSoundsOn);
  const [shortsSound, setShortsSound] = useState(shortsStartWithSound);
  const [storiesSound, setStoriesSound] = useState(storiesStartWithSound);
  const [advance, setAdvance] = useState(shortsAutoAdvance);

  useEffect(() => subscribePlayback(() => {
    setSounds(appSoundsOn());
    setShortsSound(shortsStartWithSound());
    setStoriesSound(storiesStartWithSound());
    setAdvance(shortsAutoAdvance());
  }), []);

  return (
    <div className="ui-list-page">
      <UiCard>
        <UiRow title={t('playbackSounds')}>
          <Switch
            checked={sounds}
            label={t('playbackSounds')}
            onChange={(next) => {
              setAppSounds(next);
              setSounds(next);
              if (next) playAppAlert();
            }}
          />
        </UiRow>
        <UiRow title={t('playbackShortsSound')}>
          <Switch
            checked={shortsSound}
            label={t('playbackShortsSound')}
            onChange={(next) => {
              setShortsStartWithSound(next);
              setShortsSound(next);
            }}
          />
        </UiRow>
        <UiRow title={t('playbackStoriesSound')}>
          <Switch
            checked={storiesSound}
            label={t('playbackStoriesSound')}
            onChange={(next) => {
              setStoriesStartWithSound(next);
              setStoriesSound(next);
            }}
          />
        </UiRow>
      </UiCard>
      <section>
        <h2 className="ui-list-heading">{t('playbackAdvanceSection')}</h2>
        <UiCard>
          <UiRow title={t('playbackAdvance')} desc={t('playbackAdvanceDesc')}>
            <Switch
              checked={advance}
              label={t('playbackAdvance')}
              onChange={(next) => {
                setShortsAutoAdvance(next);
                setAdvance(next);
              }}
            />
          </UiRow>
        </UiCard>
      </section>
    </div>
  );
}
