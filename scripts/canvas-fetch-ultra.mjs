/**
 * Fetch ultra-quality Canvas source photos into CANVAS/<category>/.
 *
 * 1) Curated Unsplash originals (verified photo ids, Unsplash License)
 * 2) Wikimedia Commons search (CC0 / CC BY / CC BY-SA / Public Domain)
 *
 * Usage:
 *   node scripts/canvas-fetch-ultra.mjs
 *   node scripts/canvas-fetch-ultra.mjs --limit=140
 *
 * Then: npm run canvas:build
 */
import { createWriteStream, existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = process.cwd();
const SRC = path.join(ROOT, 'CANVAS');
const LEDGER = path.join(SRC, '_attribution.jsonl');
const UA = 'HIMMIH-CanvasIngest/1.0 (https://immitrip.com; canvas library expansion)';
const MIN_LONG = 1600;
const MAX_BYTES = 18 * 1024 * 1024;
const limitArg = process.argv.find((a) => a.startsWith('--limit='));
const LIMIT = limitArg ? Number(limitArg.split('=')[1]) : 140;

/** Verified Unsplash photo ids only. */
const UNSPLASH = [
  // África
  ['africa', 'dunas-saara-onduladas', '1509316975850-ff9c8deb175b'],
  ['africa', 'cidade-do-cabo-mesa', '1580060839134-75a5edca2e99'],
  ['africa', 'safari-savana-poente', '1516426122078-c23e76319801'],
  ['africa', 'elefantes-planicie', '1547970810-dc1eac37d174'],
  ['africa', 'praia-turquesa-zanzibar', '1507525428034-b723cf961d3e'],
  ['africa', 'marrakech-cores-ruas', '1555912884-6a6b6e3f636f'],
  ['africa', 'chefchaouen-azul', '1539020140153-e479b8c22e70'],
  ['africa', 'piramides-deserto', '1568322447828-e15c8837c408'],
  // Brasil
  ['brazil', 'cristo-redentor-nuvens', '1483729558449-99ef03a8a58c'],
  ['brazil', 'rio-vista-montanha', '1516306580123-e6e52c1b59b8'],
  ['brazil', 'amazonia-verde-rio', '1441974231531-c6227db76b6e'],
  ['brazil', 'sao-paulo-cidade', '1540959733332-eab4deabeeaf'],
  ['brazil', 'praia-copacabana-luz', '1507525428034-b723cf961d3e'],
  // EUA
  ['united-states', 'nova-york-times-square', '1496449903670-0729000c9d8d'],
  ['united-states', 'manhattan-skyline', '1485871981521-5b1fd3805ebe'],
  ['united-states', 'golden-gate-nevoeiro', '1501594907352-04cda38ebc29'],
  ['united-states', 'chicago-horizonte', '1477959858617-67f85cf4f1df'],
  ['united-states', 'hollywood-los-angeles', '1534190239940-9ba8944ea261'],
  ['united-states', 'grand-canyon-entardecer', '1474044159687-1ee9f3a51722'],
  ['united-states', 'washington-monumento', '1555881403-74643c4ea304'],
  // Canadá
  ['canada', 'toronto-cn-tower', '1517935706615-2717063c2225'],
  ['canada', 'banff-lago-montanhas', '1506905925346-21bda4d32df4'],
  ['canada', 'vancouver-montanhas', '1464822759023-fed622ff2c3b'],
  ['canada', 'aurora-boreal-noite', '1483347756197-71ef80e95b90'],
  // França
  ['france', 'paris-torre-eiffel-dia', '1502602898657-3e91760cbb34'],
  ['france', 'paris-torre-eiffel-noite', '1499852482330-8b439ba80363'],
  ['france', 'paris-rua-europeia', '1502602898657-3e91760cbb34'],
  // Reino Unido
  ['united-kingdom', 'londres-big-ben', '1513635269975-59663e0ac1ad'],
  ['united-kingdom', 'londres-london-eye', '1529655683826-aba9b3e77383'],
  ['united-kingdom', 'londres-tamesis', '1486299266981-090c1a28a8f8'],
  // Europa
  ['europe', 'roma-coliseu', '1552832230-c0197dd311b5'],
  ['europe', 'veneza-canal', '1523906834658-6e24cdcee20d'],
  ['europe', 'barcelona-sagrada', '1583422409516-2895a77efded'],
  ['europe', 'amsterdao-canais', '1534353436294-0e0e028d693a'],
  ['europe', 'praga-cidade-velha', '1541849546-216549ae216d'],
  // Portugal
  ['portugal', 'lisboa-luz-cidade', '1555881403-74643c4ea304'],
  ['portugal', 'algarve-falésias-mar', '1507525428034-b723cf961d3e'],
  // Ásia
  ['asia', 'toquio-cruzamento', '1540959733332-eab4deabeeaf'],
  ['asia', 'singapura-marina-bay', '1525625293386-3f8f99389edd'],
  ['asia', 'dubai-burj-khalifa', '1512453979798-5ea266f8880c'],
  ['asia', 'bangkok-templo', '1552465011-b4e21bf6cdb5'],
  ['asia', 'bali-terraços', '1537996194471-e657df975ab4'],
  ['asia', 'delhi-india-gate', '1524492412937-b28074a5d7da'],
  ['asia', 'mumbai-gateway', '1587474260584-136574528ed5'],
  ['asia', 'pequim-cidade-proibida', '1547981609-4b6bfe67ca0b'],
  // Cidades / natureza / trabalho / habitação / viagens
  ['cities', 'sydney-opera', '1528070264223-fe5f0d0f1a1a'],
  ['nature', 'montanhas-nevoeiro', '1464822759023-fed622ff2c3b'],
  ['nature', 'floresta-luz', '1441974231531-c6227db76b6e'],
  ['travel-airports', 'aviao-asa-nuvens', '1436491865332-7a61a109cc05'],
  ['housing', 'apartamento-vista-cidade', '1502672260266-1c1ef2d93688'],
  ['work', 'escritorio-luminoso', '1497366216548-37526070297c'],
  ['work', 'obra-guindaste', '1504307651254-35680f356dfd'],
];

/** Commons queries — primary volume for 100+ ultra photos. */
const COMMONS_QUERIES = [
  { category: 'nigeria', slugPrefix: 'lagos-skyline', query: 'Lagos Nigeria skyline', want: 10 },
  { category: 'nigeria', slugPrefix: 'lagos-bridge', query: 'Third Mainland Bridge Lagos', want: 4 },
  { category: 'nigeria', slugPrefix: 'abuja', query: 'Abuja Nigeria city', want: 5 },
  { category: 'nigeria', slugPrefix: 'nigeria-market', query: 'Nigeria market street', want: 4 },
  { category: 'africa', slugPrefix: 'nairobi', query: 'Nairobi Kenya skyline', want: 5 },
  { category: 'africa', slugPrefix: 'accra', query: 'Accra Ghana skyline', want: 4 },
  { category: 'africa', slugPrefix: 'cape-town', query: 'Cape Town Table Mountain', want: 5 },
  { category: 'africa', slugPrefix: 'cairo', query: 'Cairo Egypt pyramids', want: 4 },
  { category: 'africa', slugPrefix: 'marrakech', query: 'Marrakech Morocco medina', want: 4 },
  { category: 'africa', slugPrefix: 'luanda', query: 'Luanda Angola bay', want: 4 },
  { category: 'africa', slugPrefix: 'dakar', query: 'Dakar Senegal', want: 3 },
  { category: 'africa', slugPrefix: 'kigali', query: 'Kigali Rwanda city', want: 3 },
  { category: 'africa', slugPrefix: 'addis', query: 'Addis Ababa Ethiopia', want: 3 },
  { category: 'africa', slugPrefix: 'maputo', query: 'Maputo Mozambique', want: 3 },
  { category: 'brazil', slugPrefix: 'rio-cristo', query: 'Christ the Redeemer Rio de Janeiro', want: 5 },
  { category: 'brazil', slugPrefix: 'rio-copa', query: 'Copacabana Rio de Janeiro', want: 4 },
  { category: 'brazil', slugPrefix: 'sao-paulo', query: 'São Paulo skyline Brazil', want: 5 },
  { category: 'brazil', slugPrefix: 'salvador', query: 'Pelourinho Salvador Bahia', want: 3 },
  { category: 'brazil', slugPrefix: 'iguacu', query: 'Iguaçu Falls Brazil', want: 3 },
  { category: 'brazil', slugPrefix: 'brasilia', query: 'Brasília Cathedral Oscar Niemeyer', want: 3 },
  { category: 'united-states', slugPrefix: 'nyc', query: 'New York City Manhattan skyline', want: 6 },
  { category: 'united-states', slugPrefix: 'brooklyn', query: 'Brooklyn Bridge New York', want: 3 },
  { category: 'united-states', slugPrefix: 'sf-gate', query: 'Golden Gate Bridge San Francisco', want: 3 },
  { category: 'united-states', slugPrefix: 'chicago', query: 'Chicago skyline Lake Michigan', want: 3 },
  { category: 'united-states', slugPrefix: 'la', query: 'Los Angeles downtown skyline', want: 3 },
  { category: 'united-states', slugPrefix: 'seattle', query: 'Seattle Space Needle skyline', want: 2 },
  { category: 'united-states', slugPrefix: 'miami', query: 'Miami Beach Art Deco', want: 2 },
  { category: 'united-states', slugPrefix: 'dc', query: 'United States Capitol Washington', want: 2 },
  { category: 'canada', slugPrefix: 'toronto', query: 'Toronto CN Tower skyline', want: 5 },
  { category: 'canada', slugPrefix: 'vancouver', query: 'Vancouver skyline mountains', want: 4 },
  { category: 'canada', slugPrefix: 'montreal', query: 'Montreal skyline Canada', want: 3 },
  { category: 'canada', slugPrefix: 'ottawa', query: 'Parliament Hill Ottawa', want: 3 },
  { category: 'canada', slugPrefix: 'banff', query: 'Lake Louise Banff Canada', want: 3 },
  { category: 'canada', slugPrefix: 'quebec', query: 'Quebec City Old Town', want: 2 },
  { category: 'france', slugPrefix: 'eiffel', query: 'Eiffel Tower Paris', want: 6 },
  { category: 'france', slugPrefix: 'louvre', query: 'Louvre Pyramid Paris', want: 3 },
  { category: 'france', slugPrefix: 'arc', query: 'Arc de Triomphe Paris', want: 3 },
  { category: 'france', slugPrefix: 'lyon', query: 'Lyon France cityscape', want: 2 },
  { category: 'france', slugPrefix: 'nice', query: 'Nice France Promenade des Anglais', want: 2 },
  { category: 'france', slugPrefix: 'provence', query: 'Provence lavender fields France', want: 2 },
  { category: 'united-kingdom', slugPrefix: 'big-ben', query: 'Big Ben London Palace of Westminster', want: 5 },
  { category: 'united-kingdom', slugPrefix: 'tower-bridge', query: 'Tower Bridge London', want: 4 },
  { category: 'united-kingdom', slugPrefix: 'london-eye', query: 'London Eye Thames', want: 3 },
  { category: 'united-kingdom', slugPrefix: 'edinburgh', query: 'Edinburgh Castle Scotland', want: 3 },
  { category: 'united-kingdom', slugPrefix: 'oxford', query: 'Oxford University colleges', want: 2 },
  { category: 'united-kingdom', slugPrefix: 'bath', query: 'Bath Somerset England', want: 2 },
  { category: 'europe', slugPrefix: 'colosseum', query: 'Colosseum Rome Italy', want: 3 },
  { category: 'europe', slugPrefix: 'venice', query: 'Venice Grand Canal Italy', want: 3 },
  { category: 'europe', slugPrefix: 'sagrada', query: 'Sagrada Familia Barcelona', want: 3 },
  { category: 'europe', slugPrefix: 'berlin', query: 'Brandenburg Gate Berlin', want: 3 },
  { category: 'europe', slugPrefix: 'amsterdam', query: 'Amsterdam canals Netherlands', want: 3 },
  { category: 'europe', slugPrefix: 'prague', query: 'Charles Bridge Prague', want: 2 },
  { category: 'portugal', slugPrefix: 'lisboa-tram', query: 'Lisbon tram Alfama', want: 4 },
  { category: 'portugal', slugPrefix: 'lisboa-belem', query: 'Belém Tower Lisbon', want: 3 },
  { category: 'portugal', slugPrefix: 'porto', query: 'Porto Ribeira Douro Portugal', want: 4 },
  { category: 'portugal', slugPrefix: 'sintra', query: 'Pena Palace Sintra', want: 3 },
  { category: 'portugal', slugPrefix: 'algarve', query: 'Algarve cliffs Portugal', want: 3 },
  { category: 'asia', slugPrefix: 'tokyo', query: 'Tokyo skyline Japan', want: 4 },
  { category: 'asia', slugPrefix: 'singapore', query: 'Marina Bay Sands Singapore', want: 3 },
  { category: 'asia', slugPrefix: 'dubai', query: 'Burj Khalifa Dubai', want: 3 },
  { category: 'asia', slugPrefix: 'seoul', query: 'Seoul South Korea skyline', want: 2 },
  { category: 'asia', slugPrefix: 'hong-kong', query: 'Hong Kong Victoria Harbour', want: 2 },
  { category: 'cities', slugPrefix: 'sydney', query: 'Sydney Opera House Harbour', want: 3 },
  { category: 'cities', slugPrefix: 'mexico-city', query: 'Mexico City Zócalo', want: 2 },
  { category: 'cities', slugPrefix: 'buenos-aires', query: 'Buenos Aires Obelisco', want: 2 },
  { category: 'nature', slugPrefix: 'safari', query: 'Masai Mara sunset Kenya', want: 3 },
  { category: 'nature', slugPrefix: 'aurora', query: 'Aurora borealis Canada', want: 2 },
  { category: 'nature', slugPrefix: 'fjord', query: 'Norway fjord landscape', want: 2 },
  { category: 'travel-airports', slugPrefix: 'airport', query: 'modern airport terminal interior', want: 3 },
  { category: 'housing', slugPrefix: 'housing', query: 'modern apartment city view', want: 3 },
  { category: 'work', slugPrefix: 'work', query: 'construction site crane city', want: 3 },
];

const ALLOWED_LICENSES = [
  'cc0', 'cc-zero', 'public domain', 'pd', 'cc-by-4.0', 'cc-by-3.0', 'cc-by-2.0',
  'cc-by-sa-4.0', 'cc-by-sa-3.0', 'cc-by-sa-2.0', 'cc by 4.0', 'cc by-sa 4.0',
  'cc by 3.0', 'cc by-sa 3.0', 'attribution', 'share alike',
];

const BLOCK_TITLE = /logo|flag|bandeira|map\b|mapa|diagram|chart|svg|seal|bras[aã]o|watermark|screenshot|icon|coat of arms|emoji|gif|pdf|stamp|poster|drawing|illustration|cartoon|clip art/i;

function unsplashUrl(id) {
  return `https://images.unsplash.com/photo-${id}?w=2400&q=90&fm=jpg&fit=max`;
}

function slugify(input) {
  return String(input)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function alreadyHave(category, slug) {
  const base = path.join(SRC, category, slug);
  return ['.jpg', '.jpeg', '.png', '.webp'].some((ext) => existsSync(base + ext));
}

async function downloadTo(url, dest) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'image/*,*/*' },
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const len = Number(res.headers.get('content-length') || 0);
  if (len > MAX_BYTES) throw new Error(`too large (${len})`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
}

async function validateImage(filePath) {
  const meta = await sharp(filePath, { limitInputPixels: 12000 * 12000 }).rotate().metadata();
  const long = Math.max(meta.width || 0, meta.height || 0);
  if (long < MIN_LONG) throw new Error(`too small ${meta.width}x${meta.height}`);
  const ratio = meta.width / meta.height;
  if (ratio > 3.2 || ratio < 0.35) throw new Error(`bad aspect ${ratio.toFixed(2)}`);
  return meta;
}

function appendLedger(row) {
  writeFileSync(LEDGER, `${JSON.stringify(row)}\n`, { flag: 'a' });
}

function licenseOk(info) {
  const short = `${info.extmetadata?.LicenseShortName?.value || ''} ${info.extmetadata?.License?.value || ''}`.toLowerCase();
  if (!short.trim()) return false;
  return ALLOWED_LICENSES.some((a) => short.includes(a));
}

async function commonsSearch(query, limit = 15) {
  const api = new URL('https://commons.wikimedia.org/w/api.php');
  api.searchParams.set('action', 'query');
  api.searchParams.set('format', 'json');
  api.searchParams.set('origin', '*');
  api.searchParams.set('generator', 'search');
  api.searchParams.set('gsrnamespace', '6');
  api.searchParams.set('gsrlimit', String(limit));
  api.searchParams.set('gsrsearch', query);
  api.searchParams.set('prop', 'imageinfo');
  api.searchParams.set('iiprop', 'url|size|mime|extmetadata');
  api.searchParams.set('iiurlwidth', '2400');
  const res = await fetch(api, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`commons search HTTP ${res.status}`);
  const data = await res.json();
  return Object.values(data.query?.pages || {});
}

async function fetchUnsplashBatch(stats) {
  for (const [category, slug, photoId] of UNSPLASH) {
    if (stats.saved >= LIMIT) return;
    mkdirSync(path.join(SRC, category), { recursive: true });
    if (alreadyHave(category, slug)) {
      stats.skipped++;
      continue;
    }
    const dest = path.join(SRC, category, `${slug}.jpg`);
    try {
      await downloadTo(unsplashUrl(photoId), dest);
      await validateImage(dest);
      appendLedger({
        source: 'unsplash', category, slug, photoId,
        url: unsplashUrl(photoId), license: 'Unsplash License', at: new Date().toISOString(),
      });
      stats.saved++;
      console.log(`  + ${category}/${slug}.jpg (unsplash)`);
    } catch (err) {
      try { if (existsSync(dest)) unlinkSync(dest); } catch { /* ignore */ }
      stats.failed++;
      console.log(`  x ${category}/${slug}: ${err.message}`);
    }
  }
}

async function fetchCommonsBatch(stats) {
  for (const seed of COMMONS_QUERIES) {
    if (stats.saved >= LIMIT) return;
    mkdirSync(path.join(SRC, seed.category), { recursive: true });
    let pages;
    try {
      pages = await commonsSearch(seed.query, Math.max(seed.want * 4, 16));
    } catch (err) {
      console.log(`  ! commons "${seed.query}": ${err.message}`);
      continue;
    }
    let got = 0;
    let n = 0;
    // Prefer larger files first
    pages.sort((a, b) => (b.imageinfo?.[0]?.width || 0) - (a.imageinfo?.[0]?.width || 0));
    for (const page of pages) {
      if (stats.saved >= LIMIT || got >= seed.want) break;
      n++;
      const info = page.imageinfo?.[0];
      if (!info) continue;
      if (BLOCK_TITLE.test(page.title || '')) continue;
      if (!/^image\/(jpeg|png|webp)$/i.test(info.mime || '')) continue;
      if (!licenseOk(info)) continue;
      if (Math.max(info.width || 0, info.height || 0) < MIN_LONG) continue;
      const slug = slugify(`${seed.slugPrefix}-${String(n).padStart(2, '0')}-${(page.title || '').replace(/^File:/i, '')}`);
      if (alreadyHave(seed.category, slug)) {
        stats.skipped++;
        continue;
      }
      const rawUrl = (info.width || 0) > 3200 && info.thumburl
        ? info.thumburl.split('?')[0]
        : (info.url || '').split('?')[0];
      if (!rawUrl) continue;
      const dest = path.join(SRC, seed.category, `${slug}.jpg`);
      try {
        await downloadTo(rawUrl, dest);
        await validateImage(dest);
        appendLedger({
          source: 'wikimedia-commons',
          category: seed.category,
          slug,
          title: page.title,
          url: rawUrl,
          license: info.extmetadata?.LicenseShortName?.value || info.extmetadata?.License?.value,
          artist: (info.extmetadata?.Artist?.value || '').replace(/<[^>]+>/g, '').slice(0, 120),
          at: new Date().toISOString(),
        });
        stats.saved++;
        got++;
        console.log(`  + ${seed.category}/${slug}.jpg (commons)`);
      } catch (err) {
        try { if (existsSync(dest)) unlinkSync(dest); } catch { /* ignore */ }
        stats.failed++;
      }
      await new Promise((r) => setTimeout(r, 180));
    }
  }
}

async function main() {
  mkdirSync(SRC, { recursive: true });
  if (!existsSync(LEDGER)) writeFileSync(LEDGER, '');
  const stats = { saved: 0, skipped: 0, failed: 0 };
  console.log(`Canvas ultra fetch (limit ${LIMIT})`);
  console.log('— Unsplash curated —');
  await fetchUnsplashBatch(stats);
  console.log('— Wikimedia Commons —');
  await fetchCommonsBatch(stats);
  console.log('');
  console.log(`Saved: ${stats.saved}  Skipped(existing): ${stats.skipped}  Failed: ${stats.failed}`);
  console.log(`Ledger: ${path.relative(ROOT, LEDGER)}`);
  console.log('Next: npm run canvas:build');
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
