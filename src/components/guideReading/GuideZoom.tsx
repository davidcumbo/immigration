import {
  TEXT_SCALES,
  setTextScale,
  textScaleChosen,
  type TextScale,
} from '../../lib/visionPreferences';

const percent = (scale: TextScale) => `${Math.round(scale * 100)}%`;

type GuideZoomProps = {
  scale: TextScale;
  onScaleChange: (scale: TextScale) => void;
  label: string;
};

/** Reading-size slider shared by formação, legal pages and the Panfilo.ai guide. */
export function GuideZoom({ scale, onScaleChange, label }: GuideZoomProps) {
  const step = Math.max(0, TEXT_SCALES.indexOf(scale));
  const fill = `${(step / (TEXT_SCALES.length - 1)) * 100}%`;

  return (
    <div className="guide-zoom" role="group" aria-label={label}>
      <span className="vision-size-a vision-size-a--small" aria-hidden="true">A</span>
      <div className="vision-size-track">
        <div className="vision-size-slider">
          <input
            type="range"
            className="vision-size-range"
            min={0}
            max={TEXT_SCALES.length - 1}
            step={1}
            value={step}
            aria-label={label}
            aria-valuetext={percent(scale)}
            style={{ ['--vision-fill' as string]: fill }}
            onChange={(event) => {
              const next = TEXT_SCALES[Number(event.target.value)] ?? 1;
              setTextScale(next);
              onScaleChange(next);
            }}
          />
        </div>
      </div>
      <span className="vision-size-a vision-size-a--large" aria-hidden="true">A</span>
      <span className="guide-zoom__value" aria-hidden="true">{percent(scale)}</span>
    </div>
  );
}

export { textScaleChosen };
export type { TextScale };
