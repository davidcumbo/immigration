import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AFRICAN_STAMPS, STAMPS, findStamp } from './catalog';
import { STAMP_MAPS } from './outlines';
import { PassportStamp } from './PassportStamp';

const DAY = new Date(2026, 9, 9, 8, 30, 25);
const t = (key: string) => ({ storyEndStampApproved: 'APROVADO', storyEndStampVisas: 'CARIMBOS DE VISTO' })[key] ?? key;
const draw = (code: string) => renderToStaticMarkup(React.createElement(PassportStamp, { stamp: findStamp(code)!, now: DAY, t }));

describe('the stamp folder', () => {
  it('holds every stamp once, Africa first', () => {
    expect(STAMPS).toHaveLength(50);
    expect(new Set(STAMPS.map((s) => s.code)).size).toBe(STAMPS.length);
    expect(AFRICAN_STAMPS.map((s) => s.code)).toEqual(['AO', 'CD', 'ZA', 'NA', 'ET', 'MZ', 'SN', 'KE', 'MA', 'NG', 'CV', 'GH', 'BF']);
    expect(STAMPS.slice(0, AFRICAN_STAMPS.length).every((s) => s.africa)).toBe(true);
  });

  it('finds a stamp by its code or its country, in any case', () => {
    expect(findStamp('ao')).toBe(findStamp('Angola'));
    expect(findStamp(' burkina faso ')?.code).toBe('BF');
    expect(findStamp('Atlântida')).toBeUndefined();
  });

  it('only names outlines that exist', () => {
    for (const s of STAMPS) if (s.map) expect(STAMP_MAPS[s.map], s.code).toBeDefined();
  });

  it('draws every stamp, in its own language, with white lettering', () => {
    for (const s of STAMPS) {
      const svg = draw(s.code);
      expect(svg, s.code).toMatch(/^<svg class="se se--(wide|sq|tri|hex|label)"/);
      expect(svg, s.code).toContain('fill="#ffffff"');
      if (s.lang) expect(svg, s.code).toContain(`lang="${s.lang}"`);
      if (s.name) expect(svg, s.code).toContain(s.name);
    }
  });

  it('writes the date as the stamp’s own country does', () => {
    expect(draw('ES')).toContain('09 OCT 2026');
    expect(draw('GR')).toContain('09 ΟΚΤ 2026');
    expect(draw('RU')).toContain('09 ОКТ');
    expect(draw('DE')).toContain('09.10.2026');
    expect(draw('GH')).toContain('08:30:25');
  });

  it('puts the two word stamps in the reader’s language', () => {
    expect(draw('APPROVED')).toContain('APROVADO');
    expect(draw('VISA-STAMPS')).toContain('CARIMBOS DE VISTO');
  });
});
