import { describe, expect, it } from 'vitest';
import {
  STORY_TEXT_COLORS,
  STORY_TEXT_LINE_HEIGHT,
  STORY_TEXT_OVERLAY_MAX_LENGTH,
  STORY_TEXT_PAD_X,
  STORY_TEXT_PAD_Y,
  STORY_TEXT_SIZE_MAX,
  STORY_TEXT_SIZE_MIN,
  clampStoryTextOverlay,
  createStoryTextOverlay,
  hasStoryText,
  layoutStoryText,
  lineBoxCornerRadii,
  normalizeStoryTextAngle,
  paintLineBoxes,
  paintStoryTextOverlays,
  snapStoryTextPosition,
  stackLineBoxes,
  storyTextCanvasFont,
  storyTextCssFont,
  storyTextPaint,
} from './storyOverlay';

/** sRGB relative luminance (WCAG 2.x). */
function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function hueAndSaturation(hex: string): { hue: number; saturation: number } {
  const [r, g, b] = [0, 1, 2].map((i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return { hue: 0, saturation: 0 };
  const saturation = delta / (1 - Math.abs(2 * lightness - 1));
  let hue = 0;
  if (max === r) hue = ((g - b) / delta) % 6;
  else if (max === g) hue = (b - r) / delta + 2;
  else hue = (r - g) / delta + 4;
  return { hue: (hue * 60 + 360) % 360, saturation };
}

/** A context that records what was drawn; text is 0.5em wide per character. */
function fakeContext() {
  const calls: string[] = [];
  let font = '';
  const ctx = {
    calls,
    get font() { return font; },
    set font(value: string) { font = value; },
    fillStyle: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetY: 0,
    measureText(text: string) {
      const px = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 10);
      return { width: text.length * px * 0.5, fontBoundingBoxAscent: px * 0.9, fontBoundingBoxDescent: px * 0.25 };
    },
    beginPath: () => calls.push('beginPath'),
    fill: () => calls.push('fill'),
    moveTo: () => {},
    lineTo: () => {},
    arcTo: () => {},
    arc: () => {},
    closePath: () => {},
    save: () => calls.push('save'),
    restore: () => calls.push('restore'),
    translate: () => {},
    rotate: () => {},
    fillText: (text: string) => calls.push(`text:${text}`),
  };
  return ctx as unknown as CanvasRenderingContext2D & { calls: string[] };
}

describe('the text palette', () => {
  // AGENTS.md: no red, no yellow/gold, nothing neon — neutrals and the platform blue.
  it('holds only neutrals and blues', () => {
    for (const color of STORY_TEXT_COLORS) {
      const { hue, saturation } = hueAndSaturation(color.fill);
      const neutral = saturation < 0.12;
      const blue = hue >= 190 && hue <= 230;
      expect(neutral || blue, `${color.id} ${color.fill}`).toBe(true);
    }
  });

  it('writes black on the platform blue', () => {
    const blue = STORY_TEXT_COLORS.find((color) => color.fill.toUpperCase() === '#1D9BF0');
    expect(blue?.ink).toBe('#000000');
  });

  it('keeps the letters on every box legible (WCAG AA)', () => {
    for (const color of STORY_TEXT_COLORS) {
      expect(contrast(color.fill, color.ink), color.id).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('opens on the reference look: white words on a black box', () => {
    const overlay = createStoryTextOverlay();
    expect(storyTextPaint(overlay)).toEqual({ text: '#FFFFFF', box: '#000000', shadow: false });
  });
});

describe('storyTextPaint', () => {
  it('draws the soft box at half strength with the same legible letters', () => {
    expect(storyTextPaint({ colorId: 'white', style: 'soft' })).toEqual({
      text: '#000000',
      box: 'rgba(255, 255, 255, 0.55)',
      shadow: false,
    });
  });

  it('gives bare light letters a shadow and bare dark letters none', () => {
    expect(storyTextPaint({ colorId: 'white', style: 'plain' })).toEqual({ text: '#FFFFFF', box: null, shadow: true });
    expect(storyTextPaint({ colorId: 'black', style: 'plain' })).toEqual({ text: '#000000', box: null, shadow: false });
  });
});

describe('fonts', () => {
  it('uses one face in the DOM editor and on the canvas', () => {
    expect(storyTextCanvasFont(30)).toBe('600 30px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif');
    expect(storyTextCssFont(30)).toBe(`600 30px/${STORY_TEXT_LINE_HEIGHT} system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`);
  });
});

describe('clampStoryTextOverlay', () => {
  it('keeps size, position and angle inside what the editor allows', () => {
    const clamped = clampStoryTextOverlay(createStoryTextOverlay({ size: 9, x: -2, y: 7, rotation: Math.PI * 5 }));
    expect(clamped.size).toBe(STORY_TEXT_SIZE_MAX);
    expect(clamped.x).toBe(0);
    expect(clamped.y).toBe(1);
    expect(clamped.rotation).toBeCloseTo(Math.PI);
    expect(clampStoryTextOverlay(createStoryTextOverlay({ size: 0 })).size).toBe(STORY_TEXT_SIZE_MIN);
  });

  it('only ever carries a colour, style and alignment from the fixed tables', () => {
    const clamped = clampStoryTextOverlay(createStoryTextOverlay({
      colorId: 'red; color: red',
      style: 'neon' as never,
      align: 'justify' as never,
    }));
    expect(clamped.colorId).toBe('black');
    expect(clamped.style).toBe('box');
    expect(clamped.align).toBe('center');
  });

  it('caps the text length', () => {
    const clamped = clampStoryTextOverlay(createStoryTextOverlay({ text: 'x'.repeat(STORY_TEXT_OVERLAY_MAX_LENGTH + 50) }));
    expect(clamped.text.length).toBe(STORY_TEXT_OVERLAY_MAX_LENGTH);
  });

  it('survives a non-number from a broken gesture', () => {
    const clamped = clampStoryTextOverlay(createStoryTextOverlay({ x: Number.NaN, size: Number.POSITIVE_INFINITY }));
    expect(clamped.x).toBe(0);
    expect(clamped.size).toBe(STORY_TEXT_SIZE_MIN);
  });
});

describe('normalizeStoryTextAngle', () => {
  it('folds any turn into (-π, π]', () => {
    expect(normalizeStoryTextAngle(0)).toBe(0);
    expect(normalizeStoryTextAngle(Math.PI * 2 + 0.5)).toBeCloseTo(0.5);
    expect(normalizeStoryTextAngle(-Math.PI * 2 - 0.5)).toBeCloseTo(-0.5);
    expect(normalizeStoryTextAngle(-Math.PI)).toBeCloseTo(Math.PI);
  });
});

describe('snapStoryTextPosition', () => {
  it('clicks onto the centre lines and reports which guide to draw', () => {
    const snap = snapStoryTextPosition(0.505, 0.497, 0.02);
    expect(snap).toEqual({ x: 0.5, y: 0.5, rotation: 0, guideX: true, guideY: true });
  });

  it('leaves a block alone away from the centre', () => {
    const snap = snapStoryTextPosition(0.3, 0.8, 0.5);
    expect(snap.x).toBe(0.3);
    expect(snap.y).toBe(0.8);
    expect(snap.rotation).toBe(0.5);
    expect(snap.guideX || snap.guideY).toBe(false);
  });
});

describe('stackLineBoxes', () => {
  const font = 100;
  const padX = STORY_TEXT_PAD_X * font;
  const padY = STORY_TEXT_PAD_Y * font;
  const lh = STORY_TEXT_LINE_HEIGHT * font;

  it('wraps one line in the reference box: 1.54em tall, padded at the sides', () => {
    const [box] = stackLineBoxes([{ left: padX, right: padX + 400 }], font);
    expect(box).toEqual({ left: 0, right: 400 + 2 * padX, top: 0, bottom: lh + 2 * padY });
    expect((box!.bottom - box!.top) / font).toBeCloseTo(1.54);
  });

  it('makes consecutive boxes touch exactly, so the stack is one shape', () => {
    const boxes = stackLineBoxes(
      [{ left: 50, right: 450 }, { left: 100, right: 400 }, { left: 50, right: 450 }],
      font,
    );
    expect(boxes[0]!.top).toBe(0);
    expect(boxes[0]!.bottom).toBe(boxes[1]!.top);
    expect(boxes[1]!.bottom).toBe(boxes[2]!.top);
    expect(boxes[2]!.bottom).toBeCloseTo(3 * lh + 2 * padY);
  });

  it('leaves a blank paragraph without a box', () => {
    const boxes = stackLineBoxes([{ left: 0, right: 10 }, null, { left: 0, right: 10 }], font);
    expect(boxes[1]).toBeNull();
  });
});

describe('lineBoxCornerRadii', () => {
  it('rounds every corner of a single line', () => {
    const radii = lineBoxCornerRadii([{ left: 0, right: 100, top: 0, bottom: 50 }], 8);
    expect(radii[0]).toEqual([8, 8, 8, 8]);
  });

  it('rounds only the corners that stand out past a neighbour', () => {
    const radii = lineBoxCornerRadii([
      { left: 0, right: 200, top: 0, bottom: 50 },
      { left: 50, right: 150, top: 50, bottom: 100 },
    ], 8);
    // The wide first line: its bottom corners stand out past the narrow second line.
    expect(radii[0]).toEqual([8, 8, 8, 8]);
    // The narrow second line meets the wider one above: square inner corners there.
    expect(radii[1]).toEqual([0, 0, 8, 8]);
  });

  it('draws a straight edge down a left-aligned stack', () => {
    const radii = lineBoxCornerRadii([
      { left: 0, right: 200, top: 0, bottom: 50 },
      { left: 0, right: 120, top: 50, bottom: 100 },
    ], 8);
    expect(radii[0]![3]).toBe(0);
    expect(radii[1]![0]).toBe(0);
  });
});

describe('paintLineBoxes', () => {
  // One path, one fill: a translucent box must never be darker where two lines meet.
  it('fills every line in a single call', () => {
    const ctx = fakeContext();
    paintLineBoxes(ctx, stackLineBoxes([{ left: 0, right: 300 }, { left: 50, right: 250 }, null, { left: 0, right: 100 }], 40), 7, '#000000');
    expect(ctx.calls.filter((call) => call === 'beginPath')).toHaveLength(1);
    expect(ctx.calls.filter((call) => call === 'fill')).toHaveLength(1);
  });
});

describe('layoutStoryText', () => {
  it('sizes the block from its widest line and its line count', () => {
    const ctx = fakeContext();
    const layout = layoutStoryText(ctx, { text: 'ab\nabcd', lines: ['ab', 'abcd'], size: 0.1, align: 'center' }, 100);
    // 0.5em per character: the widest line is 4 × 50 = 200px.
    expect(layout.width).toBeCloseTo(200 + 2 * STORY_TEXT_PAD_X * 100);
    expect(layout.height).toBeCloseTo(2 * STORY_TEXT_LINE_HEIGHT * 100 + 2 * STORY_TEXT_PAD_Y * 100);
    // Centred: the short line sits in the middle of the long one.
    expect(layout.extents[0]!.left).toBeCloseTo(STORY_TEXT_PAD_X * 100 + 50);
    expect(layout.extents[1]!.left).toBeCloseTo(STORY_TEXT_PAD_X * 100);
  });

  it('aligns lines left and right inside the block', () => {
    const ctx = fakeContext();
    const left = layoutStoryText(ctx, { text: '', lines: ['ab', 'abcd'], size: 0.1, align: 'left' }, 100);
    const right = layoutStoryText(ctx, { text: '', lines: ['ab', 'abcd'], size: 0.1, align: 'right' }, 100);
    expect(left.extents[0]!.left).toBeCloseTo(left.extents[1]!.left);
    expect(right.extents[0]!.right).toBeCloseTo(right.extents[1]!.right);
  });

  it('wraps a block that was never laid out at the editor’s maximum width', () => {
    const ctx = fakeContext();
    const size = 0.1;
    const frame = 1000;
    const layout = layoutStoryText(ctx, { text: 'one two three four five six seven eight', lines: [], size, align: 'center' }, size * frame);
    expect(layout.lines.length).toBeGreaterThan(1);
    expect(layout.width).toBeLessThanOrEqual(0.86 * frame + 0.001);
  });
});

describe('paintStoryTextOverlays', () => {
  it('paints every block with words and skips empty ones', () => {
    const ctx = fakeContext();
    paintStoryTextOverlays(ctx, [
      createStoryTextOverlay({ text: 'Olá', lines: ['Olá'] }),
      createStoryTextOverlay({ text: '   ', lines: ['   '] }),
    ], 1080, 1920);
    expect(ctx.calls.filter((call) => call.startsWith('text:'))).toEqual(['text:Olá']);
  });
});

describe('hasStoryText', () => {
  it('is true only when some block has words', () => {
    expect(hasStoryText([])).toBe(false);
    expect(hasStoryText([createStoryTextOverlay({ text: '  ' })])).toBe(false);
    expect(hasStoryText([createStoryTextOverlay({ text: 'x' })])).toBe(true);
  });
});
