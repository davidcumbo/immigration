import React, { useEffect, useState } from 'react';
import { Accessibility, Check } from 'lucide-react';
import { THEMES, type Theme } from '../lib/themeModes';
import { reduceMotionChosen, setReduceMotion, systemPrefersReducedMotion } from '../lib/reduceMotion';
import {
  TEXT_SCALES, applyVisionPreset, clearVisionPreset, highContrastChosen, matchesVisionPreset, readingSpacingChosen,
  setHighContrast, setReadingSpacing, setTextScale, subscribeVisionPreferences, systemPrefersMoreContrast, textScaleChosen,
  visionPresetChosen,
} from '../lib/visionPreferences';
import './looks.css';

/**
 * The Aparência page (LooksPicker) and the Acessibilidade page (VisionSettings) of HIMMIH Business and
 * HIMMIH Ads — two pages, as on immitrip.com (the owner, 2026-11-07: "Implementar
 * também todos modos para funcionar no business e no ads"; "Modos e Acessibilidade"). The same four
 * looks and the same Visão controls immitrip.com has (Settings › Aparência / Acessibilidade).
 *
 * Shared like src/panfiloChat: React and the framework-free libraries only — no app dictionary, no
 * data client. Each product passes its own words and its own look of choosing (which saves the look to
 * the account), and maps its tokens onto the `--lk-*` variables (business.css, ads.css).
 */
export interface LooksWords {
  appearance: string;
  looks: Record<Theme, string>;
  appearanceNote: string;
  vision: string;
  textSize: string;
  textSizeDesc: string;
  textSizeSample: string;
  readingSpacing: string;
  readingSpacingDesc: string;
  highContrast: string;
  highContrastDesc: string;
  highContrastSystem: string;
  deviceNote: string;
  motion: string;
  reduceMotion: string;
  reduceMotionDesc: string;
  reduceMotionSystem: string;
  /** Aparência's way to Acessibilidade. */
  a11yTitle: string;
  a11yDesc: string;
  a11yOpen: string;
  /** The default vision setting (text 150%, reading spacing, high contrast) and its reset. */
  presetTitle: string;
  presetDesc: string;
  presetChanged: string;
  presetReset: string;
}

const percent = (scale: number) => `${Math.round(scale * 100)}%`;

/** A small on/off switch with the platform's shape (48 × 24, a white knob). */
function Toggle({ checked, disabled = false, label, onChange }: { checked: boolean; disabled?: boolean; label: string; onChange: (next: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled}
      className="lk-switch" onClick={() => onChange(!checked)}>
      <span aria-hidden="true" />
    </button>
  );
}

function Row({ title, desc, children }: { title: string; desc: string; children: React.ReactNode }) {
  return (
    <div className="lk-row">
      <div className="lk-row-text">
        <p className="lk-row-title">{title}</p>
        <p className="lk-row-desc">{desc}</p>
      </div>
      {children}
    </div>
  );
}

/** A page in miniature, in the look's own colours (the same drawing as immitrip.com's previews). */
function Preview({ look }: { look: Theme }) {
  return (
    <span className={`lk-preview lk-preview--${look}`} aria-hidden="true">
      <span className="lk-preview-bar"><span className="lk-preview-dot" /><span className="lk-preview-line" style={{ width: '42%' }} /></span>
      <span className="lk-preview-card">
        <span className="lk-preview-line" style={{ width: '60%' }} />
        <span className="lk-preview-media" />
        <span className="lk-preview-line lk-preview-line--muted" style={{ width: '85%' }} />
      </span>
      <span className="lk-preview-pill" />
    </span>
  );
}

export function LooksPicker({ theme, onChoose, words, onOpenAccessibility }: {
  theme: Theme;
  onChoose: (theme: Theme) => void;
  words: LooksWords;
  /** Opens the Acessibilidade page (the owner: Aparência shows the way there, for whoever needs help to see). */
  onOpenAccessibility?: () => void;
}) {
  return (
    <section className="lk-card" aria-labelledby="lk-appearance">
      <h2 className="lk-heading" id="lk-appearance">{words.appearance}</h2>
      <div className="lk-looks" role="radiogroup" aria-labelledby="lk-appearance">
        {THEMES.map((look) => {
          const on = theme === look;
          return (
            <button key={look} type="button" role="radio" aria-checked={on} className="lk-look" onClick={() => { if (!on) onChoose(look); }}>
              <Preview look={look} />
              <span className="lk-look-label">
                {words.looks[look]}
                <span className="lk-look-radio">{on && <Check size={13} strokeWidth={3} aria-hidden />}</span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="lk-note">{words.appearanceNote}</p>
      {onOpenAccessibility && (
        <div className="lk-a11y">
          <div className="lk-a11y-text">
            <p className="lk-row-title">{words.a11yTitle}</p>
            <p className="lk-row-desc">{words.a11yDesc}</p>
          </div>
          <button type="button" className="lk-btn" onClick={onOpenAccessibility}>
            <Accessibility size={16} aria-hidden="true" />{words.a11yOpen}
          </button>
        </div>
      )}
    </section>
  );
}

export function VisionSettings({ words }: { words: LooksWords }) {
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
  return (
    <>
      <section className="lk-card" aria-labelledby="lk-preset">
        <div className="lk-row lk-row--first">
          <div className="lk-row-text">
            <p className="lk-row-title" id="lk-preset">{words.presetTitle}</p>
            <p className="lk-row-desc">{words.presetDesc}</p>
          </div>
          <Toggle checked={preset} label={words.presetTitle} onChange={(next) => (next ? applyVisionPreset() : clearVisionPreset())} />
        </div>
        {preset && !presetIntact && (
          <div className="lk-preset-changed">
            <p className="lk-row-desc">{words.presetChanged}</p>
            <button type="button" className="lk-btn lk-btn--reset" onClick={applyVisionPreset}>{words.presetReset}</button>
          </div>
        )}
      </section>
      <section className="lk-card" aria-labelledby="lk-vision">
        <h2 className="lk-heading" id="lk-vision">{words.vision}</h2>
        <div className="lk-size">
          <div className="lk-size-head">
            <p className="lk-row-title" id="lk-size-label">{words.textSize}</p>
            <span className="lk-size-value" aria-hidden="true">{percent(scale)}</span>
          </div>
          <p className="lk-row-desc">{words.textSizeDesc}</p>
          <div className="lk-size-track">
            <span className="lk-size-a lk-size-a--small" aria-hidden="true">A</span>
            <div className="lk-size-slider">
              <input type="range" className="lk-size-range" min={0} max={TEXT_SCALES.length - 1} step={1} value={step}
                aria-labelledby="lk-size-label" aria-valuetext={percent(scale)}
                style={{ ['--lk-fill' as string]: `${(step / (TEXT_SCALES.length - 1)) * 100}%` }}
                onChange={(event) => {
                  const next = TEXT_SCALES[Number(event.target.value)] ?? 1;
                  setTextScale(next);
                  setScale(next);
                }} />
              <div className="lk-size-marks" aria-hidden="true">{TEXT_SCALES.map((value) => <span key={value}>{percent(value)}</span>)}</div>
            </div>
            <span className="lk-size-a lk-size-a--large" aria-hidden="true">A</span>
          </div>
          <p className="lk-size-sample">{words.textSizeSample}</p>
        </div>
        <Row title={words.readingSpacing} desc={words.readingSpacingDesc}>
          <Toggle checked={spacing} label={words.readingSpacing} onChange={(next) => { setReadingSpacing(next); setSpacing(next); }} />
        </Row>
        <Row title={words.highContrast} desc={contrastBySystem ? words.highContrastSystem : words.highContrastDesc}>
          <Toggle checked={contrast || contrastBySystem} disabled={contrastBySystem} label={words.highContrast}
            onChange={(next) => { setHighContrast(next); setContrast(next); }} />
        </Row>
      </section>
      <p className="lk-note lk-note--outside">{words.deviceNote}</p>
      <section className="lk-card" aria-labelledby="lk-motion">
        <h2 className="lk-heading" id="lk-motion">{words.motion}</h2>
        <Row title={words.reduceMotion} desc={motionBySystem ? words.reduceMotionSystem : words.reduceMotionDesc}>
          <Toggle checked={motion || motionBySystem} disabled={motionBySystem} label={words.reduceMotion}
            onChange={(next) => { setReduceMotion(next); setMotion(next); }} />
        </Row>
      </section>
    </>
  );
}
