/**
 * Event feed card covers — never a hashed photo of the wrong city.
 *
 * Prefer a country-true still (capital Commons / MapTiler / curated local).
 * When that is missing or the image fails, paint a Canvas still from the
 * event's city + country so the fallback stays tied to the location.
 */

import { countryCapitalCoverSrc } from './countryHeroCover';
import { countryByCode, countryCodeByName } from './geo/countries';
import type { GeoContinent } from './geo/types';

const CANVAS_W = 960;
const CANVAS_H = 720;

const cache = new Map<string, string>();

function hashKey(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = ((hash << 5) - hash) + value.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

type Palette = {
  skyTop: string;
  skyMid: string;
  ground: string;
  accent: string;
  mist: string;
};

const CONTINENT_PALETTE: Record<GeoContinent, Palette> = {
  europe: {
    skyTop: '#1a2a3c',
    skyMid: '#2d4a62',
    ground: '#0d141c',
    accent: '#1d9bf0',
    mist: 'rgba(210, 225, 240, 0.14)',
  },
  africa: {
    skyTop: '#2a1c14',
    skyMid: '#5a3a28',
    ground: '#120c08',
    accent: '#c47a4a',
    mist: 'rgba(240, 210, 170, 0.12)',
  },
  america: {
    skyTop: '#102820',
    skyMid: '#1c4a3c',
    ground: '#08140f',
    accent: '#3dbf8c',
    mist: 'rgba(180, 230, 210, 0.12)',
  },
  asia: {
    skyTop: '#1c1428',
    skyMid: '#3a2858',
    ground: '#0c0814',
    accent: '#8a6ad4',
    mist: 'rgba(220, 200, 255, 0.12)',
  },
  oceania: {
    skyTop: '#0e2430',
    skyMid: '#1a4a5c',
    ground: '#071018',
    accent: '#3aa8c9',
    mist: 'rgba(180, 230, 245, 0.12)',
  },
};

const FALLBACK_PALETTE: Palette = CONTINENT_PALETTE.europe;

function paletteFor(countryName: string | null | undefined, city: string | null | undefined): Palette {
  const code = countryCodeByName(countryName);
  const continent = code ? countryByCode(code)?.continent : null;
  if (continent && CONTINENT_PALETTE[continent]) return CONTINENT_PALETTE[continent];
  // City-only seed: still a stable palette when the country name is unknown.
  const seed = hashKey(`${city || ''}|${countryName || ''}`);
  const keys = Object.keys(CONTINENT_PALETTE) as GeoContinent[];
  return CONTINENT_PALETTE[keys[seed % keys.length]] ?? FALLBACK_PALETTE;
}

function accentWash(hex: string, alpha: number): string {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return `rgba(255, 255, 255, ${alpha})`;
  const n = parseInt(match[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function drawSkyline(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  seed: number,
  accent: string,
): void {
  const baseY = height * 0.62;
  const buildings = 10 + (seed % 7);
  let x = width * 0.08;
  const windowFill = accentWash(accent, 0.22);
  for (let i = 0; i < buildings; i += 1) {
    const w = width * (0.035 + ((seed >> (i % 8)) % 5) * 0.012);
    const h = height * (0.08 + ((seed >> ((i + 3) % 10)) % 9) * 0.028);
    const y = baseY - h;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.fillRect(x, y, w, h);
    // Soft accent windows — never a neon glow.
    ctx.fillStyle = windowFill;
    const rows = Math.max(2, Math.floor(h / 18));
    const cols = Math.max(1, Math.floor(w / 14));
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        if (((seed + row * 3 + col * 7) & 3) === 0) continue;
        ctx.fillRect(x + 4 + col * 12, y + 6 + row * 14, 4, 6);
      }
    }
    x += w + width * 0.018;
    if (x > width * 0.92) break;
  }
}

function drawHills(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  seed: number,
  color: string,
): void {
  ctx.beginPath();
  ctx.moveTo(0, height);
  const peaks = 5 + (seed % 4);
  for (let i = 0; i <= peaks; i += 1) {
    const px = (width * i) / peaks;
    const py = height * (0.55 + ((seed >> (i % 6)) % 5) * 0.03);
    ctx.lineTo(px, py);
  }
  ctx.lineTo(width, height);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

/**
 * Preferred still for an event: country-true capital cover, or null so the
 * caller can paint Canvas. Never returns a hashed unrelated city photograph.
 */
export function eventFeedPreferredCoverSrc(input: {
  countryName?: string | null;
  maptilerKey?: string | null;
}): string | null {
  const code = countryCodeByName(input.countryName);
  if (!code) return null;
  return countryCapitalCoverSrc(code, null, { maptilerKey: input.maptilerKey });
}

/**
 * Canvas still keyed by city + country (+ category for subtle variety).
 * Safe to call in the browser only; returns empty string when Canvas is absent.
 */
export function eventFeedCanvasCoverDataUrl(input: {
  city?: string | null;
  countryName?: string | null;
  category?: string | null;
  width?: number;
  height?: number;
}): string {
  const city = (input.city || '').trim();
  const country = (input.countryName || '').trim();
  const category = (input.category || '').trim();
  const width = input.width ?? CANVAS_W;
  const height = input.height ?? CANVAS_H;
  const cacheKey = `${city}|${country}|${category}|${width}x${height}`;
  const hit = cache.get(cacheKey);
  if (hit) return hit;

  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const seed = hashKey(cacheKey);
  const palette = paletteFor(country, city);

  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, palette.skyTop);
  sky.addColorStop(0.45, palette.skyMid);
  sky.addColorStop(1, palette.ground);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  // Soft sun / haze disc — location atmosphere, not a brand glow.
  const hazeX = width * (0.55 + (seed % 20) / 100);
  const hazeY = height * 0.28;
  const haze = ctx.createRadialGradient(hazeX, hazeY, 0, hazeX, hazeY, width * 0.42);
  haze.addColorStop(0, palette.mist);
  haze.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, 0, width, height);

  drawHills(ctx, width, height, seed, 'rgba(0, 0, 0, 0.28)');
  drawSkyline(ctx, width, height, seed, palette.accent);

  // Horizon line — keeps the glass divisions readable over the art.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(0, height * 0.7, width, height * 0.3);

  // Location watermark — large, soft, for place identity without fighting UI type.
  const label = [city, country].filter(Boolean).join(' · ') || 'Evento';
  ctx.save();
  ctx.font = `700 ${Math.round(width * 0.055)}px system-ui, sans-serif`;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText(label, width - width * 0.05, height - height * 0.08, width * 0.85);
  ctx.restore();

  // Accent hairline — professional edge, matches glass rails.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, width - 2, height - 2);

  let dataUrl = '';
  try {
    dataUrl = canvas.toDataURL('image/jpeg', 0.86);
  } catch {
    dataUrl = '';
  }
  if (dataUrl) cache.set(cacheKey, dataUrl);
  return dataUrl;
}

/** Cover for one event: preferred country still, else Canvas location art. */
export function eventFeedCoverSrc(input: {
  city?: string | null;
  countryName?: string | null;
  category?: string | null;
  maptilerKey?: string | null;
}): string {
  const preferred = eventFeedPreferredCoverSrc({
    countryName: input.countryName,
    maptilerKey: input.maptilerKey,
  });
  if (preferred) return preferred;
  return eventFeedCanvasCoverDataUrl(input);
}
