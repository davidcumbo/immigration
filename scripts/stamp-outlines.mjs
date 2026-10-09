// Generates src/components/stamps/outlines.ts: the pale country outlines drawn inside the passport
// stamps of the platform's stamp folder (src/components/stamps).
//
//   curl -sSLo countries-50m.json https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json
//   node scripts/stamp-outlines.mjs countries-50m.json
//
// Source: Natural Earth 1:50m admin-0 (public domain) as packaged by world-atlas@2.0.2 (ISC).
// Each country is projected (equirectangular, scaled by the cosine of its middle latitude), cut
// to its main territory, simplified (Douglas–Peucker) and fitted into a box whose long side is
// 100 units, with whole-number coordinates — a silhouette under the ink, not a map.
import fs from 'node:fs';
import path from 'node:path';

const [, , source] = process.argv;
if (!source) throw new Error('usage: node scripts/stamp-outlines.mjs <countries-50m.json>');
const topo = JSON.parse(fs.readFileSync(source, 'utf8'));

/** ISO-like key → [world-atlas id, territory box [lonMin, latMin, lonMax, latMax] or null]. */
const WANTED = {
  AO: ['024', null], // Angola, Cabinda included
  CD: ['180', null],
  ZA: ['710', [10, -36, 40, -20]], // without the Prince Edward Islands
  NA: ['516', null],
  ET: ['231', null],
  MZ: ['508', null],
  SN: ['686', null],
  KE: ['404', null],
  NG: ['566', null],
  CV: ['132', null],
  GH: ['288', null],
  BF: ['854', null],
  ES: ['724', [-10, 35, 5, 44.5]], // mainland and the Balearics
  GR: ['300', null],
  GB: ['826', null],
  DE: ['276', null],
  BE: ['056', null],
  RO: ['642', null],
  TR: ['792', null],
  IT: ['380', null],
  PT: ['620', [-10, 36, -6, 42.5]], // mainland
  AT: ['040', null],
  CH: ['756', null],
  FR: ['250', [-6, 41, 10, 52]], // metropolitan France and Corsica
  NL: ['528', [3, 50, 8, 54]], // European Netherlands
  PL: ['616', null],
  SE: ['752', null],
  AU: ['036', [112, -44, 154, -10]], // mainland and Tasmania
  BD: ['050', null],
  AE: ['784', null],
  CL: ['152', [-76, -56, -66, -17]], // without Easter Island
  PH: ['608', null],
  ID: ['360', null],
  US: ['840', [-125, 24, -66, 50]], // the contiguous states
  MX: ['484', null],
  CO: ['170', [-80, -5, -66, 13]], // mainland
  PE: ['604', null],
  BR: ['076', null],
  CA: ['124', null],
};
/** Keep at most this many pieces, each at least this share of the largest. */
const MAX_PIECES = { CV: 10, GR: 9, ID: 9, PH: 9 };
const MIN_SHARE = { CV: 0.02, AO: 0.003, AU: 0.005 };

const { scale, translate } = topo.transform;
const arcs = topo.arcs.map((arc) => {
  let x = 0;
  let y = 0;
  return arc.map(([dx, dy]) => {
    x += dx;
    y += dy;
    return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
  });
});
const arcPoints = (i) => (i >= 0 ? arcs[i] : arcs[~i].slice().reverse());
const ring = (indices) => {
  const out = [];
  indices.forEach((i, k) => out.push(...(k === 0 ? arcPoints(i) : arcPoints(i).slice(1))));
  return out;
};
const area = (pts) => {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  return Math.abs(a / 2);
};
/** A closed ring starts and ends on the same point, which no line can be measured from: split it at its farthest point. */
function simplify(pts, tol) {
  if (pts.length < 4) return pts;
  let far = 0;
  pts.forEach((p, i) => {
    if (Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) > Math.hypot(pts[far][0] - pts[0][0], pts[far][1] - pts[0][1])) far = i;
  });
  return [...simplifyOpen(pts.slice(0, far + 1), tol).slice(0, -1), ...simplifyOpen(pts.slice(far), tol)];
}
function simplifyOpen(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a];
    const [bx, by] = pts[b];
    const len = Math.hypot(bx - ax, by - ay) || 1e-9;
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / len;
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst > tol) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

// Some ids are shared (Australia and the Ashmore and Cartier Islands are both 036): keep the larger.
const geometries = new Map();
for (const g of topo.objects.countries.geometries) {
  const had = geometries.get(g.id);
  if (!had || JSON.stringify(g.arcs).length > JSON.stringify(had.arcs).length) geometries.set(g.id, g);
}
const out = {};
for (const [key, [id, box]] of Object.entries(WANTED)) {
  const g = geometries.get(id);
  if (!g) throw new Error(`missing ${key} (${id})`);
  const polys = g.type === 'Polygon' ? [g.arcs] : g.arcs;
  // Each piece: its outer ring and its holes (Lesotho inside South Africa).
  let pieces = polys.map((p) => p.map(ring));
  if (box) {
    pieces = pieces.filter(([outer]) => {
      const [lon, lat] = outer.reduce(([sx, sy], [x, y]) => [sx + x / outer.length, sy + y / outer.length], [0, 0]);
      return lon >= box[0] && lon <= box[2] && lat >= box[1] && lat <= box[3];
    });
  }
  const lat0 = (() => {
    const lats = pieces.flatMap(([outer]) => outer.map((p) => p[1]));
    return ((Math.min(...lats) + Math.max(...lats)) / 2) * (Math.PI / 180);
  })();
  const project = ([lon, lat]) => [lon * Math.cos(lat0), -lat];
  pieces = pieces.map((rings) => rings.map((r) => r.map(project)));
  pieces.sort((a, b) => area(b[0]) - area(a[0]));
  const biggest = area(pieces[0][0]);
  pieces = pieces.filter(([outer]) => area(outer) >= biggest * (MIN_SHARE[key] ?? 0.012)).slice(0, MAX_PIECES[key] ?? 6);
  const all = pieces.flatMap(([outer]) => outer);
  const minX = Math.min(...all.map((p) => p[0]));
  const maxX = Math.max(...all.map((p) => p[0]));
  const minY = Math.min(...all.map((p) => p[1]));
  const maxY = Math.max(...all.map((p) => p[1]));
  const k = 100 / Math.max(maxX - minX, maxY - minY);
  const fit = ([x, y]) => [Math.round((x - minX) * k), Math.round((y - minY) * k)];
  const w = Math.round((maxX - minX) * k);
  const h = Math.round((maxY - minY) * k);
  const d = pieces
    .flatMap((rings) => rings.filter((r, i) => i === 0 || area(r) >= biggest * 0.01))
    .map((r) => simplify(r.map(([x, y]) => [(x - minX) * k, (y - minY) * k]), 0.9).map(([x, y]) => fit([x / k + minX, y / k + minY])))
    .map((r) => r.filter((p, i) => i === 0 || p[0] !== r[i - 1][0] || p[1] !== r[i - 1][1]))
    .filter((r) => r.length >= 4)
    .map((r) => `M${r.map(([x, y]) => `${x} ${y}`).join('L')}Z`)
    .join('');
  out[key] = [w, h, d];
}

const header = `// Generated by scripts/stamp-outlines.mjs — do not edit by hand.
// Country outlines from Natural Earth (public domain), via world-atlas@2.0.2:
// Copyright 2013-2019 Michael Bostock. Permission to use, copy, modify, and/or distribute this
// software for any purpose with or without fee is hereby granted, provided that the above
// copyright notice and this permission notice appear in all copies. (ISC)

/** Country key → [width, height, path] in a box whose long side is 100 units. */
export const STAMP_MAPS: Record<string, readonly [number, number, string]> = {
`;
const body = Object.entries(out)
  .map(([key, [w, h, d]]) => `  ${key}: [${w}, ${h}, '${d}'],`)
  .join('\n');
const target = path.resolve('src/components/stamps/outlines.ts');
fs.writeFileSync(target, `${header}${body}\n};\n`);
const bytes = fs.statSync(target).size;
console.log(`wrote ${target}: ${Object.keys(out).length} countries, ${bytes} bytes`);
for (const [key, [w, h, d]] of Object.entries(out)) console.log(key, w, h, d.length);
