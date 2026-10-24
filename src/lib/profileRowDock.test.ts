import { describe, expect, it } from 'vitest';
import { ROW_DOCK_GAP, ROW_DOCK_SPAN, rowDockProgress, rowDockedScale, rowScaleAt } from './profileRowDock';

describe('rowDockProgress — the row shrinks over the last stretch before it docks', () => {
  it('is 0 at rest, 1 once docked or past it, and eased in between', () => {
    expect(rowDockProgress(ROW_DOCK_SPAN * 3)).toBe(0);
    expect(rowDockProgress(ROW_DOCK_SPAN)).toBe(0);
    expect(rowDockProgress(0)).toBe(1);
    expect(rowDockProgress(-400)).toBe(1);
    expect(rowDockProgress(ROW_DOCK_SPAN / 2)).toBeCloseTo(0.5, 6);
    // Eased: slower than linear at the ends, so nothing jolts as it starts or lands.
    expect(rowDockProgress(ROW_DOCK_SPAN * 0.9)).toBeLessThan(0.1);
    expect(rowDockProgress(ROW_DOCK_SPAN * 0.1)).toBeGreaterThan(0.9);
  });

  it('only ever grows as the page scrolls on', () => {
    let previous = -1;
    for (let distance = ROW_DOCK_SPAN + 10; distance >= -10; distance -= 1) {
      const progress = rowDockProgress(distance);
      expect(progress).toBeGreaterThanOrEqual(previous);
      previous = progress;
    }
  });
});

describe('rowDockedScale — docked, the circles are the toolbar controls\' size, and fit between them', () => {
  it('a phone (390px): five 53px circles become the 38px controls', () => {
    const scale = rowDockedScale({ circle: 53, control: 38, rowWidth: 5 * 53 + 4 * 12.9, toolbarWidth: 382 });
    expect(scale * 53).toBeCloseTo(38, 6);
  });

  it('a narrow phone (320px): smaller than the controls when that is what fits between them', () => {
    // A 300px toolbar leaves 204px between the controls: less than five 38px circles need.
    const measure = { circle: 48, control: 38, rowWidth: 5 * 48 + 4 * 8, toolbarWidth: 300 };
    const scale = rowDockedScale(measure);
    const room = measure.toolbarWidth - 2 * (measure.control + ROW_DOCK_GAP);
    expect(scale * measure.rowWidth).toBeCloseTo(room, 6);
    expect(scale * 48).toBeLessThan(38);
  });

  it('never grows a row, and leaves an unmeasured one alone', () => {
    expect(rowDockedScale({ circle: 30, control: 38, rowWidth: 120, toolbarWidth: 600 })).toBe(1);
    expect(rowDockedScale({ circle: 0, control: 38, rowWidth: 0, toolbarWidth: 382 })).toBe(1);
  });
});

describe('rowScaleAt', () => {
  it('runs from the rest size to the docked one', () => {
    expect(rowScaleAt(0, 0.7)).toBe(1);
    expect(rowScaleAt(1, 0.7)).toBeCloseTo(0.7, 9);
    expect(rowScaleAt(0.5, 0.7)).toBeCloseTo(0.85, 9);
  });
});
