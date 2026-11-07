import React, { useEffect, useState } from 'react';
import { ChevronRight, FileText, Mail } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../../lib/LanguageContext';
import { reduceMotionChosen, setReduceMotion, systemPrefersReducedMotion } from '../../lib/reduceMotion';
import {
  TEXT_SCALES, applyVisionPreset, clearVisionPreset, highContrastChosen, matchesVisionPreset, readingSpacingChosen,
  setHighContrast, setReadingSpacing, setTextScale, subscribeVisionPreferences, systemPrefersMoreContrast, textScaleChosen,
  visionPresetChosen,
} from '../../lib/visionPreferences';
import { safeContactHref } from '../../lib/safeUrl';
import { CONTACT_ADDRESSES } from '../../content/legal/entity';
import { UiCard, UiRow } from '../ui/Surface';
import { Switch } from '../ui/Switch';
import './settings.css';

const percent = (scale: number) => `${Math.round(scale * 100)}%`;

/**
 * Settings › Acessibilidade. Visão first (the owner, 2026-11-06: "o sistema de acessibilidade"):
 * the text size, reading spacing and high contrast (src/lib/visionPreferences.ts), then the
 * member's own "reduce motion" (src/lib/reduceMotion.ts), the accessibility statement and where to
 * write about a barrier. High contrast and reduce motion also follow the device's own settings:
 * while the system asks for either, the switch shows it on and says why.
 *
 * On top, the default vision setting (the owner, 2026-11-07): one switch for text at 150%, reading
 * spacing and high contrast, with "Repor ajuste padrão" once the member has changed any of them.
 */
export function AccessibilitySettings() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const motionBySystem = systemPrefersReducedMotion();
  const [motion, setMotion] = useState(reduceMotionChosen);
  const [scale, setScale] = useState(textScaleChosen);
  const [spacing, setSpacing] = useState(readingSpacingChosen);
  const [contrast, setContrast] = useState(highContrastChosen);
  const [contrastBySystem, setContrastBySystem] = useState(systemPrefersMoreContrast);
  const [preset, setPreset] = useState(visionPresetChosen);
  const [presetIntact, setPresetIntact] = useState(matchesVisionPreset);

  // Every change — a switch here, the default setting (which also sets reduce motion), the system's own
  // contrast — re-reads all of it.
  useEffect(() => subscribeVisionPreferences(() => {
    setMotion(reduceMotionChosen());
    setScale(textScaleChosen());
    setSpacing(readingSpacingChosen());
    setContrast(highContrastChosen());
    setContrastBySystem(systemPrefersMoreContrast());
    setPreset(visionPresetChosen());
    setPresetIntact(matchesVisionPreset());
  }), []);

  const step = Math.max(0, TEXT_SCALES.indexOf(scale));
  const fill = `${(step / (TEXT_SCALES.length - 1)) * 100}%`;

  return (
    <>
      <h2 className="ui-section-label">{t('a11yVision')}</h2>
      <UiCard className="mb-4">
        <UiRow title={t('a11yPresetTitle')} desc={t('a11yPresetDesc')}>
          <span data-guide="a11y-vision-preset" className="inline-flex">
            <Switch checked={preset} label={t('a11yPresetTitle')} onChange={(next) => (next ? applyVisionPreset() : clearVisionPreset())} />
          </span>
        </UiRow>
        {preset && !presetIntact && (
          <div className="vision-preset-changed">
            <p className="ui-row-desc">{t('a11yPresetChanged')}</p>
            <button type="button" className="vision-preset-reset" onClick={applyVisionPreset}>{t('a11yPresetReset')}</button>
          </div>
        )}
      </UiCard>
      <UiCard>
        <div className="vision-size">
          <div className="vision-size-head">
            <p className="ui-row-title" id="vision-size-label">{t('a11yTextSize')}</p>
            <span className="vision-size-value" aria-hidden="true">{percent(scale)}</span>
          </div>
          <p className="ui-row-desc">{t('a11yTextSizeDesc')}</p>
          <div className="vision-size-track">
            <span className="vision-size-a vision-size-a--small" aria-hidden="true">A</span>
            <div className="vision-size-slider">
              <input
                type="range"
                className="vision-size-range"
                min={0}
                max={TEXT_SCALES.length - 1}
                step={1}
                value={step}
                aria-labelledby="vision-size-label"
                aria-valuetext={percent(scale)}
                style={{ ['--vision-fill' as string]: fill }}
                onChange={(event) => {
                  const next = TEXT_SCALES[Number(event.target.value)] ?? 1;
                  setTextScale(next);
                  setScale(next);
                }}
              />
              <div className="vision-size-marks" aria-hidden="true">
                {TEXT_SCALES.map((value) => <span key={value}>{percent(value)}</span>)}
              </div>
            </div>
            <span className="vision-size-a vision-size-a--large" aria-hidden="true">A</span>
          </div>
          <p className="vision-size-sample">{t('a11yTextSizeSample')}</p>
        </div>
        <UiRow title={t('a11yReadingSpacing')} desc={t('a11yReadingSpacingDesc')}>
          <Switch
            checked={spacing}
            label={t('a11yReadingSpacing')}
            onChange={(next) => {
              setReadingSpacing(next);
              setSpacing(next);
            }}
          />
        </UiRow>
        <UiRow title={t('a11yHighContrast')} desc={t(contrastBySystem ? 'a11yHighContrastSystem' : 'a11yHighContrastDesc')}>
          <Switch
            checked={contrast || contrastBySystem}
            disabled={contrastBySystem}
            label={t('a11yHighContrast')}
            onChange={(next) => {
              setHighContrast(next);
              setContrast(next);
            }}
          />
        </UiRow>
      </UiCard>
      <p className="vision-note">{t('a11yVisionDeviceNote')}</p>

      <h2 className="ui-section-label">{t('a11yMotion')}</h2>
      <UiCard>
        <UiRow title={t('a11yReduceMotion')} desc={t(motionBySystem ? 'a11yReduceMotionSystem' : 'a11yReduceMotionDesc')}>
          <Switch
            checked={motion || motionBySystem}
            disabled={motionBySystem}
            label={t('a11yReduceMotion')}
            onChange={(next) => {
              setReduceMotion(next);
              setMotion(next);
            }}
          />
        </UiRow>
      </UiCard>
      <UiCard className="mt-4">
        <button type="button" className="ui-list-row" onClick={() => navigate('/accessibility')}>
          <FileText className="ui-list-icon" aria-hidden />
          <span className="ui-list-main ui-list-title">{t('a11yStatement')}</span>
          <ChevronRight className="ui-list-chevron" aria-hidden="true" />
        </button>
        <a className="ui-list-row" href={safeContactHref(`mailto:${CONTACT_ADDRESSES.accessibility}`)}>
          <Mail className="ui-list-icon" aria-hidden />
          <span className="ui-list-main">
            <span className="ui-list-title">{t('a11yContact')}</span>
            <span className="ui-list-desc">{CONTACT_ADDRESSES.accessibility}</span>
          </span>
          <ChevronRight className="ui-list-chevron" aria-hidden="true" />
        </a>
      </UiCard>
    </>
  );
}
