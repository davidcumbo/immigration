/**
 * Conexões hub must match the specialist Creator panel organisation and keep
 * letters readable in every look (Escuro / Claro / Pink / Preto e branco).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.join(process.cwd(), 'src/business/conexoes');
const DASH_CSS = path.join(process.cwd(), 'src/dashboard/dashboard.css');

function tokens(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(selector);
  if (start < 0) return {};
  const brace = css.indexOf('{', start);
  let depth = 0;
  let end = brace;
  for (let i = brace; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  // Strip comments so a note before --dash-muted is not glued into the property name.
  const body = css.slice(brace + 1, end).replace(/\/\*[\s\S]*?\*\//g, ' ');
  const out: Record<string, string> = {};
  for (const line of body.split(';')) {
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    if (key.startsWith('--dash-') && value.startsWith('#')) out[key] = value;
  }
  return out;
}

function luminance(hex: string): number {
  const raw = hex.length === 4
    ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
    : hex;
  const channels = [1, 3, 5].map((i) => Number.parseInt(raw.slice(i, i + 2), 16) / 255);
  const lin = channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
}

function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('Conexões specialist dashboard', () => {
  it('keeps Creator sections always mounted with scroll tabs like the specialist panel', () => {
    const source = fs.readFileSync(path.join(ROOT, 'ConexoesHome.tsx'), 'utf8');
    expect(source).toContain('dash-creator');
    expect(source).toContain('dash-creator-tabs');
    expect(source).toContain('dash-creator-week');
    expect(source).toContain('dash-creator-metrics');
    expect(source).toContain('dash-creator-analytics-extra');
    expect(source).toContain('dash-creator-content');
    expect(source).toContain('dash-creator-rail');
    expect(source).toContain('dash-creator-other');
    expect(source).toContain('dash-creator-community');
    expect(source).toContain('dash-creator-periods');
    expect(source).toContain('dash-creator-period');
    expect(source).toContain('dash-creator-metric-delta');
    expect(source).toContain('DashRing');
    expect(source).toContain('DashBars');
    expect(source).toContain('DashMeter');
    expect(source).toContain('conexoes-overview');
    expect(source).toContain('conexoes-links');
    expect(source).toContain('conexoes-hired');
    expect(source).toContain('conexoes-tools');
    expect(source).toContain('scrollIntoView');
    expect(source).toContain('listFocus');
    expect(source).toContain("tone: 'blue'");
    expect(source).toContain("tone: 'purple'");
    expect(source).toMatch(/tone:.*'pink'/);
    // Specialist pattern: sections stay mounted; tabs only scroll (no exclusive panel swap).
    expect(source).not.toMatch(/active === 'overview' &&/);
    expect(source).not.toMatch(/active === 'links' && showLinks && \(/);
    expect(source).not.toContain('text-biz-');
  });

  it('HiredConnections uses community rows and dash tokens only', () => {
    const source = fs.readFileSync(path.join(ROOT, 'HiredConnections.tsx'), 'utf8');
    expect(source).toContain('dash-creator-community');
    expect(source).toContain('dash-creator-community-row');
    expect(source).toContain('conexoes-hired-title');
    expect(source).not.toContain('text-biz-');
  });

  it('RelocationHome listFocus uses Creator community rows and period pills', () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), 'src/business/relocation/RelocationHome.tsx'),
      'utf8',
    );
    expect(source).toContain('listFocus');
    expect(source).toContain('!listFocus');
    expect(source).toContain('dash-creator-community');
    expect(source).toContain('dash-creator-period');
    expect(source).toContain('dash-chip');
  });
});

describe('dash Creator letters readable in every look', () => {
  const css = fs.readFileSync(DASH_CSS, 'utf8');

  it('defines Creator colours for Escuro, Claro, Pink and Preto e branco', () => {
    expect(css).toContain(':root[data-theme="light"] .dash');
    expect(css).toContain(':root[data-mode="pink"] .dash');
    expect(css).toContain(':root[data-mode="mono"] .dash');
    expect(css).toContain('color-mix(in srgb, var(--dash-muted) 55%, var(--dash-text))');
    expect(css).toContain('.dash-creator .dash-row-desc');
    expect(css).toContain('.dash-creator-community-meta');
  });

  it.each([
    ['Escuro', ['.dash'], 4.5],
    ['Claro', ['.dash', ':root[data-theme="light"] .dash'], 4.5],
    ['Pink', ['.dash', ':root[data-theme="light"] .dash', ':root[data-mode="pink"] .dash'], 4.5],
    ['Preto e branco', ['.dash', ':root[data-mode="mono"] .dash'], 4.5],
    ['high contrast Escuro', ['.dash', ':root[data-contrast="high"] .dash'], 7],
    ['high contrast Claro', ['.dash', ':root[data-theme="light"] .dash', ':root[data-contrast="high"] .dash', ':root[data-contrast="high"][data-theme="light"] .dash'], 7],
    ['high contrast Pink', ['.dash', ':root[data-theme="light"] .dash', ':root[data-mode="pink"] .dash', ':root[data-contrast="high"] .dash', ':root[data-contrast="high"][data-theme="light"] .dash', ':root[data-contrast="high"][data-mode="pink"] .dash'], 7],
    ['high contrast Preto e branco', ['.dash', ':root[data-contrast="high"] .dash', ':root[data-contrast="high"][data-mode="mono"] .dash'], 7],
  ] as const)('%s keeps text and muted readable on card and tile', (name, selectors, min) => {
    const t = Object.assign({}, ...selectors.map((sel) => tokens(css, sel)));
    expect(t['--dash-text'], `${name} text`).toBeTruthy();
    expect(t['--dash-muted'], `${name} muted`).toBeTruthy();
    expect(t['--dash-card'], `${name} card`).toBeTruthy();
    expect(t['--dash-tile'], `${name} tile`).toBeTruthy();
    expect(contrast(t['--dash-text']!, t['--dash-card']!), `${name} text/card`).toBeGreaterThanOrEqual(min);
    expect(contrast(t['--dash-text']!, t['--dash-tile']!), `${name} text/tile`).toBeGreaterThanOrEqual(min);
    // Secondary words: AA on card (4.5); high-contrast looks also hit muted ≥4.5 on tile.
    expect(contrast(t['--dash-muted']!, t['--dash-card']!), `${name} muted/card`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t['--dash-muted']!, t['--dash-tile']!), `${name} muted/tile`).toBeGreaterThanOrEqual(4.5);
  });
});
