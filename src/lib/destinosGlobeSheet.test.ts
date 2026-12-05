import { describe, expect, it } from 'vitest';
import {
  SHEET_MINI_OFFSET_VH,
  SHEET_PEEK_OFFSET_VH,
  settleDestinosSheet,
  sheetOffsetPx,
} from './destinosGlobeSheet';

const H = 1000;

describe('sheetOffsetPx', () => {
  it('maps snaps to viewport offsets', () => {
    expect(sheetOffsetPx('full', H)).toBe(0);
    expect(sheetOffsetPx('peek', H)).toBe((H * SHEET_PEEK_OFFSET_VH) / 100);
    expect(sheetOffsetPx('mini', H)).toBe((H * SHEET_MINI_OFFSET_VH) / 100);
  });
});

describe('settleDestinosSheet', () => {
  const peekY = sheetOffsetPx('peek', H);
  const miniY = sheetOffsetPx('mini', H);

  it('stays full when released near the top', () => {
    expect(settleDestinosSheet(0, H)).toBe('full');
    expect(settleDestinosSheet(peekY * 0.2, H)).toBe('full');
  });

  it('lands peek on the first lowered release', () => {
    expect(settleDestinosSheet(peekY, H)).toBe('peek');
    expect(settleDestinosSheet(peekY * 0.5, H)).toBe('peek');
  });

  it('lands mini on a second pull further down', () => {
    expect(settleDestinosSheet(miniY, H)).toBe('mini');
    expect(settleDestinosSheet((peekY + miniY) / 2 + 1, H)).toBe('mini');
  });

  it('closes only past the mini strip', () => {
    expect(settleDestinosSheet(miniY + 120, H)).toBe('close');
  });
});
