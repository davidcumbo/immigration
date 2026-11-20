/**
 * Keep only short highlight cuts from the N'djili (FIH) YouTube tour and emit a
 * tiny muted WebM loop + day/night posters for the Business landing.
 *
 * Source: https://www.youtube.com/watch?v=zieIUWGWkMQ
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const WORK = 'C:/tmp/ndjili';
const OUT = path.join(ROOT, 'public/landing-ndjili');
const URL = 'https://www.youtube.com/watch?v=zieIUWGWkMQ';

/** ~16s total — not the full ~4 min tour. */
const CUTS = [
  { start: 8, dur: 4.0 },
  { start: 42, dur: 4.0 },
  { start: 95, dur: 4.0 },
  { start: 150, dur: 4.0 },
];

fs.mkdirSync(WORK, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

function run(cmd, args, label) {
  console.log(`> ${label}`);
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: false });
  if (r.status !== 0) throw new Error(`${label} failed (${r.status})`);
}

const sourceMp4 = path.join(WORK, 'source.mp4');
if (!fs.existsSync(sourceMp4) || fs.statSync(sourceMp4).size < 100_000) {
  run('python', ['-m', 'yt_dlp', '-f', '136', '-o', sourceMp4, '--no-playlist', URL], 'yt-dlp download');
}

const cutFiles = [];
CUTS.forEach((cut, i) => {
  const out = path.join(WORK, `cut-${i}.mp4`);
  run('ffmpeg', [
    '-y', '-ss', String(cut.start), '-i', sourceMp4,
    '-t', String(cut.dur),
    '-vf', 'scale=1280:-2:flags=lanczos',
    '-an',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28',
    '-pix_fmt', 'yuv420p',
    out,
  ], `cut ${i} @ ${cut.start}s`);
  cutFiles.push(out);
});

const listPath = path.join(WORK, 'concat.txt');
fs.writeFileSync(listPath, cutFiles.map((f) => `file '${f.replace(/\\/g, '/')}'`).join('\n'));

const concatMp4 = path.join(WORK, 'highlights.mp4');
run('ffmpeg', [
  '-y', '-f', 'concat', '-safe', '0', '-i', listPath,
  '-c', 'copy',
  concatMp4,
], 'concat cuts');

const webmOut = path.join(OUT, 'fih-highlights.webm');
run('ffmpeg', [
  '-y', '-i', concatMp4,
  '-vf', 'scale=960:-2:flags=lanczos,fps=24',
  '-an',
  '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '36', '-row-mt', '1',
  '-deadline', 'good', '-cpu-used', '3',
  webmOut,
], 'webm encode');

const posterOut = path.join(OUT, 'fih-poster.webp');
run('ffmpeg', [
  '-y', '-ss', '1.2', '-i', concatMp4,
  '-frames:v', '1',
  '-vf', 'scale=1280:-2:flags=lanczos',
  posterOut,
], 'poster webp');

const nightPoster = path.join(OUT, 'fih-poster-night.webp');
run('ffmpeg', [
  '-y', '-ss', '1.2', '-i', concatMp4,
  '-frames:v', '1',
  '-vf', 'scale=1280:-2:flags=lanczos,eq=brightness=-0.18:saturation=0.65:gamma=1.1,colorbalance=bs=0.12:rs=-0.05',
  nightPoster,
], 'night poster');

const kb = (p) => `${(fs.statSync(p).size / 1024).toFixed(1)}KB`;
console.log('done', {
  webm: kb(webmOut),
  poster: kb(posterOut),
  nightPoster: kb(nightPoster),
  cuts: CUTS.length,
  seconds: CUTS.reduce((n, c) => n + c.dur, 0),
});
