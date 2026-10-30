// Generates the small map each country's page draws (the owner, 2026-10-30: "mostrar o mapa,
// somente onde está delimitado o dito país, sem pesar a plataforma").
//
//   node scripts/generate-country-maps.mjs <ne_10m_admin_0_countries.geojson> <ne_10m_admin_0_map_units.geojson>
//
// Source: Natural Earth 1:10m admin-0 countries and map units (public domain), from
// https://github.com/nvkelso/natural-earth-vector/tree/master/geojson. Read on the machine that
// runs the script; nothing is fetched at run time and no map library ships.
//
// Output: public/geo/v1/maps/<CC>.json for each code of GEO_COUNTRIES — the country's outline and
// the land around it, already projected (Web Mercator), cropped to the view, simplified to what a
// 400-unit-wide drawing can show and rounded to one decimal. The page fetches ONE such file, only
// for the country being read, and draws it as an inline SVG in the platform's colours.
//
// Map units fill the ten places the countries layer folds into another country (Réunion,
// Guadeloupe, French Guiana, Martinique, Mayotte, Christmas I., Cocos Is., Caribbean Netherlands,
// Svalbard, Tokelau).
//
// Which part of a country is drawn: its largest landmass and every part of it near that one — so
// France is drawn in Europe and Guadeloupe has its own page, the United States is drawn without
// Hawaii, and an archipelago keeps its islands. A country too small to see at that scale (Monaco,
// Tuvalu) gets a ring around it.
import fs from 'node:fs';
import path from 'node:path';

const [COUNTRIES_SRC, UNITS_SRC] = process.argv.slice(2);
if (!COUNTRIES_SRC || !UNITS_SRC) {
  console.error('usage: node scripts/generate-country-maps.mjs <ne_10m_admin_0_countries.geojson> <ne_10m_admin_0_map_units.geojson>');
  process.exit(2);
}
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const OUT_DIR = path.join(ROOT, 'public/geo/v1/maps');

const WIDTH = 400;
const MIN_HEIGHT = 220;
const MAX_HEIGHT = 320;
/** Douglas–Peucker tolerance, in drawing units (the drawing is WIDTH units wide). */
const TOLERANCE = 0.9;
/** A ring of the surrounding land smaller than this, in drawing units, cannot be seen: dropped. */
const MIN_LAND_RING = 2.5;
/** A file above this is a bug in the simplification, not a detailed country. */
const MAX_BYTES = 32 * 1024;

const geoSource = fs.readFileSync(path.join(ROOT, 'src/lib/geo/countries.generated.ts'), 'utf8');
const CODES = [...geoSource.matchAll(/"code":"([A-Z]{2})"/g)].map((match) => match[1]);

const codeOf = (properties) => [properties.ISO_A2_EH, properties.ISO_A2, properties.WB_A2].find((code) => code && code !== '-99') ?? null;

/** Every feature as { code, polygons: [[ring of [lon, lat]]] }. */
function readPolygons(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8')).features.map((feature) => {
    const { type, coordinates } = feature.geometry ?? {};
    const polygons = type === 'Polygon' ? [coordinates] : type === 'MultiPolygon' ? coordinates : [];
    return { code: codeOf(feature.properties), polygons };
  });
}

const countries = readPolygons(COUNTRIES_SRC);
const units = readPolygons(UNITS_SRC);
const shapeOf = new Map();
for (const feature of countries) {
  if (feature.code && !shapeOf.has(feature.code)) shapeOf.set(feature.code, feature.polygons);
}
for (const feature of units) {
  if (feature.code && !shapeOf.has(feature.code)) shapeOf.set(feature.code, feature.polygons);
}
/** The land around a country: every country feature (map units would draw internal borders). */
const land = countries.flatMap((feature) => feature.polygons.map((polygon) => ({ code: feature.code, polygon })));

// ── Geometry ───────────────────────────────────────────────────────────────────────────────────

const mercatorY = (lat) => Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * Math.PI) / 360)) * (180 / Math.PI);

function ringBox(ring) {
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

function ringArea(ring) {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) sum += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  return Math.abs(sum / 2);
}

/** Moves a ring by a whole turn so that it sits on the same side of the antimeridian as `centre`. */
function wrapRing(ring, centre) {
  const box = ringBox(ring);
  const middle = (box.minX + box.maxX) / 2;
  const shift = middle - centre > 180 ? -360 : centre - middle > 180 ? 360 : 0;
  return shift ? ring.map(([lon, lat]) => [lon + shift, lat]) : ring;
}

/** Sutherland–Hodgman against an axis-aligned rectangle; enough for filled shapes. */
function clipRing(ring, box) {
  const edges = [
    (p) => p[0] >= box.minX, (p) => p[0] <= box.maxX, (p) => p[1] >= box.minY, (p) => p[1] <= box.maxY,
  ];
  const cut = [
    (a, b) => [box.minX, a[1] + ((b[1] - a[1]) * (box.minX - a[0])) / (b[0] - a[0])],
    (a, b) => [box.maxX, a[1] + ((b[1] - a[1]) * (box.maxX - a[0])) / (b[0] - a[0])],
    (a, b) => [a[0] + ((b[0] - a[0]) * (box.minY - a[1])) / (b[1] - a[1]), box.minY],
    (a, b) => [a[0] + ((b[0] - a[0]) * (box.maxY - a[1])) / (b[1] - a[1]), box.maxY],
  ];
  let output = ring;
  for (let edge = 0; edge < 4 && output.length; edge++) {
    const input = output;
    output = [];
    for (let i = 0; i < input.length; i++) {
      const current = input[i];
      const previous = input[(i + input.length - 1) % input.length];
      const inCurrent = edges[edge](current);
      const inPrevious = edges[edge](previous);
      if (inCurrent) {
        if (!inPrevious) output.push(cut[edge](previous, current));
        output.push(current);
      } else if (inPrevious) {
        output.push(cut[edge](previous, current));
      }
    }
  }
  return output;
}

function simplify(points, tolerance) {
  if (points.length < 4) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1; keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    const [ax, ay] = points[first]; const [bx, by] = points[last];
    const dx = bx - ax; const dy = by - ay; const length = Math.hypot(dx, dy);
    let worst = 0; let index = -1;
    for (let i = first + 1; i < last; i++) {
      // A closed ring starts and ends on the same point: measure from that point.
      const distance = length === 0
        ? Math.hypot(points[i][0] - ax, points[i][1] - ay)
        : Math.abs(dy * points[i][0] - dx * points[i][1] + bx * ay - by * ax) / length;
      if (distance > worst) { worst = distance; index = i; }
    }
    if (worst > tolerance && index > 0) { keep[index] = 1; stack.push([first, index], [index, last]); }
  }
  return points.filter((_, i) => keep[i]);
}

const round = (value) => Math.round(value * 10) / 10;

/** Relative coordinates on a tenth-of-a-unit grid: the shortest path text for the same shape. */
const num = (value) => String(value / 10).replace(/^(-?)0\./, '$1.');

function toPath(rings) {
  let d = '';
  let pen = null;
  for (const ring of rings) {
    const points = [];
    for (const [x, y] of ring) {
      const point = [Math.round(x * 10), Math.round(y * 10)];
      const last = points[points.length - 1];
      if (!last || point[0] !== last[0] || point[1] !== last[1]) points.push(point);
    }
    if (points.length < 3) continue;
    let part = pen ? `m${num(points[0][0] - pen[0])} ${num(points[0][1] - pen[1])}` : `M${num(points[0][0])} ${num(points[0][1])}`;
    for (let i = 1; i < points.length; i++) {
      const dx = num(points[i][0] - points[i - 1][0]);
      const dy = num(points[i][1] - points[i - 1][1]);
      part += `${i === 1 ? 'l' : ' '}${dx}${dy.startsWith('-') ? '' : ' '}${dy}`;
    }
    d += `${part}z`;
    pen = points[0];
  }
  return d;
}

// ── One country ────────────────────────────────────────────────────────────────────────────────

function countryMap(code) {
  const polygons = shapeOf.get(code);
  if (!polygons?.length) throw new Error(`no shape for ${code}`);
  // The largest landmass decides the side of the antimeridian and the centre of the view.
  const sized = polygons.map((polygon) => ({ polygon, area: ringArea(polygon[0]) * Math.cos((ringBox(polygon[0]).minY * Math.PI) / 180) }));
  sized.sort((a, b) => b.area - a.area);
  const mainBox = ringBox(sized[0].polygon[0]);
  const centreLon = (mainBox.minX + mainBox.maxX) / 2;
  const wrapped = sized.map(({ polygon }) => polygon.map((ring) => wrapRing(ring, centreLon)));

  // Grow the view from the main landmass to every part near it.
  let view = ringBox(wrapped[0][0]);
  const chosen = new Set([0]);
  for (let grown = true; grown;) {
    grown = false;
    const reach = Math.max(4, 0.6 * Math.hypot(view.maxX - view.minX, view.maxY - view.minY));
    wrapped.forEach((polygon, index) => {
      if (chosen.has(index)) return;
      const box = ringBox(polygon[0]);
      const gapX = Math.max(0, box.minX - view.maxX, view.minX - box.maxX);
      const gapY = Math.max(0, box.minY - view.maxY, view.minY - box.maxY);
      if (Math.hypot(gapX, gapY) <= reach) {
        chosen.add(index);
        view = { minX: Math.min(view.minX, box.minX), minY: Math.min(view.minY, box.minY), maxX: Math.max(view.maxX, box.maxX), maxY: Math.max(view.maxY, box.maxY) };
        grown = true;
      }
    });
  }

  // Into Mercator, padded, at least a few degrees across, and in the drawing's proportions.
  let x0 = view.minX; let x1 = view.maxX;
  let y0 = mercatorY(view.minY); let y1 = mercatorY(view.maxY);
  const padX = Math.max((x1 - x0) * 0.18, 1.2); const padY = Math.max((y1 - y0) * 0.18, 1.2);
  x0 -= padX; x1 += padX; y0 -= padY; y1 += padY;
  const height = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.round((WIDTH * (y1 - y0)) / (x1 - x0))));
  const wantRatio = height / WIDTH;
  if ((y1 - y0) / (x1 - x0) < wantRatio) {
    const extra = (wantRatio * (x1 - x0) - (y1 - y0)) / 2; y0 -= extra; y1 += extra;
  } else {
    const extra = ((y1 - y0) / wantRatio - (x1 - x0)) / 2; x0 -= extra; x1 += extra;
  }
  const scale = WIDTH / (x1 - x0);
  const project = ([lon, lat]) => [(lon - x0) * scale, (y1 - mercatorY(lat)) * scale];
  const frame = { minX: -2, minY: -2, maxX: WIDTH + 2, maxY: height + 2 };
  const lonBox = { minX: x0 - 1, maxX: x1 + 1 };

  const draw = (rings, minSize = 0) => rings
    .map((ring) => clipRing(ring.map(project), frame))
    .filter((ring) => {
      if (ring.length < 3) return false;
      const box = ringBox(ring);
      return box.maxX - box.minX >= minSize || box.maxY - box.minY >= minSize;
    })
    .map((ring) => simplify([...ring, ring[0]], TOLERANCE).slice(0, -1))
    .filter((ring) => ring.length >= 3);

  // A large country's islets under a unit across cannot be seen; a small country keeps every part.
  const extent = Math.max(view.maxX - view.minX, view.maxY - view.minY) * scale;
  const countryRings = draw(wrapped.flat(), extent > 40 ? 1.5 : 0);
  const landRings = [];
  for (const { code: other, polygon } of land) {
    if (other === code) continue;
    for (const ring of polygon) {
      const shifted = wrapRing(ring, (x0 + x1) / 2);
      const box = ringBox(shifted);
      if (box.maxX < lonBox.minX || box.minX > lonBox.maxX) continue;
      landRings.push(shifted);
    }
  }

  const all = countryRings.flat();
  const box = all.length ? ringBox(all) : { minX: WIDTH / 2, maxX: WIDTH / 2, minY: height / 2, maxY: height / 2 };
  const small = box.maxX - box.minX < 10 && box.maxY - box.minY < 10;
  return {
    v: 1,
    w: WIDTH,
    h: height,
    land: toPath(draw(landRings, MIN_LAND_RING)),
    country: toPath(countryRings),
    ...(small ? { ring: [round((box.minX + box.maxX) / 2), round((box.minY + box.maxY) / 2)] } : {}),
  };
}

fs.mkdirSync(OUT_DIR, { recursive: true });
let total = 0;
for (const code of CODES) {
  const body = JSON.stringify(countryMap(code));
  if (body.length > MAX_BYTES) throw new Error(`${code}: ${body.length} bytes is over the ${MAX_BYTES}-byte budget`);
  fs.writeFileSync(path.join(OUT_DIR, `${code}.json`), body);
  total += body.length;
}
console.log(`wrote ${CODES.length} maps to public/geo/v1/maps (${Math.round(total / 1024)} KB in all, ${Math.round(total / CODES.length)} bytes on average)`);
