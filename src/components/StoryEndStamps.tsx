/**
 * The passport stamps and 3D emojis around the member's photo on the stories viewer's last page
 * (StoryEndSlide) — a chunk of its own, fetched the first time someone reaches that page. The
 * stamps themselves are the platform's stamp folder, ./stamps (the owner: every stamp is taken
 * from there); here they only float: Africa's bigger and always on top (the owner), under the
 * companions' faces, the others taking turns between there and the band over the notes.
 *
 * Light by construction: only the floaters on screen exist (about four stamps and four emojis at
 * a time, a new one every TICK ms, each gone after TICK × LIVE ms), only transform and opacity
 * animate, and nothing runs while the page is off screen.
 */
import React, { memo, useEffect, useMemo, useState } from 'react';
import { PassportStamp } from './stamps/PassportStamp';
import { AFRICAN_STAMPS, WORLD_STAMPS, type StampSpec } from './stamps/catalog';
import { mediaSrc } from '../lib/platform';

/** Africa's spread evenly through the rest, so one shows every few seconds. */
const SEQ: StampSpec[] = (() => {
  const total = AFRICAN_STAMPS.length + WORLD_STAMPS.length;
  const out: StampSpec[] = [];
  let a = 0;
  let w = 0;
  for (let i = 0; i < total; i++) {
    const africaTurn = Math.floor(((i + 1) * AFRICAN_STAMPS.length) / total) > Math.floor((i * AFRICAN_STAMPS.length) / total);
    out.push(africaTurn && a < AFRICAN_STAMPS.length ? AFRICAN_STAMPS[a++] : w < WORLD_STAMPS.length ? WORLD_STAMPS[w++] : AFRICAN_STAMPS[a++]);
  }
  return out;
})();
const AFRICA_AT = SEQ.flatMap((s, i) => (s.africa ? [i] : []));

/* ── What is on screen ───────────────────────────────────────────────────────────────────── */

/**
 * A new floater every TICK ms; each lives LIVE ticks, so about LIVE are on screen at once. Their
 * animations in storyEnd.css last exactly TICK × LIVE (5460 ms) — change both together.
 */
const TICK = 780;
const LIVE = 7;

const EMOJIS = ['heart-eyes', 'plane', 'hearts', 'luggage', 'heart', 'globe', 'star-struck', 'passport', 'party', 'camera', 'kiss', 'hot', 'drum', 'lion', 'map'];
/**
 * Emojis beside the photo, clear of the notes above it, of the arrows at its middle and of the
 * faces under it (`--photo` is the photo's size, storyEnd.css; `--cy` its centre, as StoryEndSlide
 * measured it — the column is centred under the top bar, not on the page's middle).
 */
const SIDE_X = ['calc(25% - var(--photo) / 4)', 'calc(75% + var(--photo) / 4)'];
// Within the photo's own height (the faces' row now sits right under it, side by side), below the
// viewer's page arrows, which are at the card's middle — a little above the photo's centre.
const SIDE_Y = [
  'calc(var(--cy, 50%) - var(--photo) / 4 + 4px)',
  'calc(var(--cy, 50%) - 6px)',
  'calc(var(--cy, 50%) + var(--photo) / 6)',
  'calc(var(--cy, 50%) + var(--photo) / 3 - 12px)',
];
const EMOJI_SLOTS = [[0, 0], [1, 1], [0, 2], [1, 3], [0, 1], [1, 0], [0, 3], [1, 2]] as const;
/** Stamps over the notes (top band, under the close button's bar) and under the faces (bottom band), in % of the band. */
const TOP_SLOTS = [['26%', '50%'], ['44%', '46%'], ['34%', '56%'], ['20%', '44%']] as const;
const BOTTOM_SLOTS = [['27%', '48%'], ['73%', '54%'], ['50%', '42%'], ['33%', '60%'], ['67%', '40%'], ['50%', '62%']] as const;
const TILTS = ['-6deg', '4deg', '-3deg', '7deg', '-5deg', '3deg', '-8deg', '5deg'];

interface Floater {
  n: number;
  delay: number;
}

function StoryEndStamps({ active, t }: { active: boolean; t: (key: string) => string }) {
  const now = useMemo(() => new Date(), []);
  // A different start every visit, always on one of Africa's.
  const [start] = useState(() => AFRICA_AT[Math.floor(Math.random() * AFRICA_AT.length)] ?? 0);
  // The page opens already full: the first LIVE floaters start as if they had been there.
  const [tick, setTick] = useState(LIVE - 1);
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setTick((n) => n + 1), TICK);
    return () => window.clearInterval(id);
  }, [active]);

  const live: Floater[] = [];
  for (let n = Math.max(0, tick - LIVE + 1); n <= tick; n++) live.push({ n, delay: n < LIVE ? (n - (LIVE - 1)) * TICK : 0 });

  const top: React.ReactNode[] = [];
  const bottom: React.ReactNode[] = [];
  const sides: React.ReactNode[] = [];
  for (const { n, delay } of live) {
    const m = n >> 1;
    if (n % 2 === 0) {
      const [sx, sy] = EMOJI_SLOTS[m % EMOJI_SLOTS.length];
      sides.push(
        <img
          key={n}
          className="story-end-floater story-end-emoji"
          src={mediaSrc(`/story-end-emoji/v1/${EMOJIS[(m + start) % EMOJIS.length]}.webp`)}
          alt=""
          width={96}
          height={96}
          decoding="async"
          draggable={false}
          style={{ '--x': SIDE_X[sx], '--y': SIDE_Y[sy], '--delay': `${delay}ms`, '--size': `${34 + (m % 3) * 4}px` } as React.CSSProperties}
        />,
      );
      continue;
    }
    const s = SEQ[(m + start) % SEQ.length];
    // Africa's on the floor under the faces, where the most room is; the rest take turns
    // between the floor and the band over the notes.
    const up = !s.africa && (m + start) % 2 === 0;
    const [x, y] = up ? TOP_SLOTS[m % TOP_SLOTS.length] : BOTTOM_SLOTS[m % BOTTOM_SLOTS.length];
    (up ? top : bottom).push(
      <span
        key={n}
        className={`story-end-floater story-end-floater--stamp${s.africa ? ' story-end-floater--africa' : ''}`}
        style={{ '--x': x, '--y': y, '--delay': `${delay}ms`, '--tilt': TILTS[m % TILTS.length] } as React.CSSProperties}
      >
        <PassportStamp stamp={s} now={now} t={t} />
      </span>,
    );
  }

  return (
    <div className="story-end-float" aria-hidden="true">
      <div className="story-end-band story-end-band--top">{top}</div>
      <div className="story-end-band story-end-band--bottom">{bottom}</div>
      {sides}
    </div>
  );
}

export default memo(StoryEndStamps);
