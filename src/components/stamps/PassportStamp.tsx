/**
 * Draws one passport stamp of the catalogue (catalog.ts) as an inline SVG at its real size: vector
 * lettering (crisp at any size, never a zoomed picture), today's date as the stamp's own country
 * writes it, the country's pale outline under the ink (outlines.ts). Size it with the CSS custom
 * property --se-h (the height of a wide stamp; stamps.css).
 *
 *   <PassportStamp stamp={findStamp('AO')!} t={t} />
 */
import React, { memo, useId, useMemo } from 'react';
import { STAMP_MAPS } from './outlines';
import type { DateStyle, IconKind, StampKind, StampSpec } from './catalog';
import './stamps.css';

/* ── Lettering ───────────────────────────────────────────────────────────────────────────── */

const COMPLEX = /[\u0590-\u08FF\u0900-\u0DFF\u1200-\u137F\u3000-\u9FFF\uAC00-\uD7AF]/;

/** About how wide a line sets, in units, in a condensed bold face (mono: Courier). */
function natural(text: string, size: number, font: 'c' | 'm' | 's'): number {
  if (font === 'm') return [...text].length * 0.6 * size;
  let w = 0;
  for (const ch of text) {
    if (ch === ' ') w += 0.26;
    else if (".,:;·|!'’()-/".includes(ch)) w += 0.28;
    else if ('MWЖШЩЮФ'.includes(ch)) w += 0.76;
    else if ('IJ1İ'.includes(ch)) w += 0.3;
    else if (/[\u3000-\u9FFF]/.test(ch)) w += 1;
    else if (/[\u1200-\u137F]/.test(ch)) w += 0.82;
    else if (/[\u0900-\u0DFF]/.test(ch)) w += 0.6;
    else if (/[\u0600-\u06FF]/.test(ch)) w += 0.5;
    else w += 0.56;
  }
  return w * size * (font === 's' ? 0.8 : 1);
}

interface TxProps {
  x: number;
  y: number;
  /** Font size, in units. */
  s: number;
  /** The most room the line may take. */
  fit?: number;
  w?: number;
  f?: 'c' | 'm' | 's';
  a?: 'start' | 'middle' | 'end';
  fill?: string;
  /** Extra letter spacing, in ems. */
  ls?: number;
  children: string;
}

/**
 * One line of a stamp. Latin, Greek and Cyrillic lines are set to their measured length, so every
 * phone draws the same stamp whatever condensed face it has; other scripts, and handwriting, keep
 * their own widths unless they would not fit.
 */
function Tx({ x, y, s, fit, w = 700, f = 'c', a = 'middle', fill, ls = 0, children }: TxProps) {
  if (!children) return null;
  const len = natural(children, s, f) + ls * s * Math.max(0, [...children].length - 1);
  const target = fit === undefined ? len : Math.min(len, fit);
  const force = (!COMPLEX.test(children) && f !== 's') || target < len;
  return (
    <text
      x={x}
      y={y}
      fontSize={s}
      fontWeight={f === 's' ? 400 : w}
      textAnchor={a}
      className={f === 'c' ? undefined : `se-${f}`}
      fill={fill}
      textLength={force ? Number(target.toFixed(1)) : undefined}
      lengthAdjust={force ? (ls ? 'spacing' : 'spacingAndGlyphs') : undefined}
    >
      {children}
    </text>
  );
}

/* ── Pictograms (24-unit boxes) ──────────────────────────────────────────────────────────── */

const PLANE = 'M12 1.5c1 0 1.5 1.1 1.5 2.4V9l8 4.6v2.3l-8-2.5v5.1l2.4 1.8v1.9L12 21.1l-3.9 1.1v-1.9l2.4-1.8v-5.1l-8 2.5v-2.3l8-4.6V3.9c0-1.3.5-2.4 1.5-2.4z';
const SHIP = 'M1.5 15h21l-3.2 4.6H5zM5.5 15v-3.6h12.2V15zM8.6 11.4V8.2h6.2v3.2zM12 8.2V5h2.2v3.2z';
const WAVES = 'M1 22.6c1.6-1 2.6-1 4.2 0s2.6 1 4.2 0 2.6-1 4.2 0 2.6 1 4.2 0 2.6-1 4.2 0';
const CAR = 'M2.5 16.5v-3.3l2.3-4.6c.3-.6.9-1 1.6-1h9.9c.6 0 1.2.3 1.5.8l2.9 4H21c.8 0 1.5.7 1.5 1.5v2.6z';
const CRESCENT = 'M15.9 5.7A8 8 0 1 0 15.9 18.3A6.6 6.6 0 1 1 15.9 5.7Z';
const SIGN = 'M0 9C3 1 5 11 8 5s3 7 6 1 3 6 7 0 3 3 5 1';
const ARROW_IN = 'M10 4H4v16h6M8 12h13M16.5 7.5 21 12l-4.5 4.5';

function starPoints(cx: number, cy: number, r: number): string {
  const p: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.42 : r;
    p.push(`${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`);
  }
  return p.join(' ');
}

const box = (x: number, y: number, size: number, rot = 0) =>
  `translate(${x - size / 2} ${y - size / 2}) scale(${size / 24})${rot ? ` rotate(${rot} 12 12)` : ''}`;

function Icon({ k, x, y, size, rot = 0, color }: { k: IconKind; x: number; y: number; size: number; rot?: number; color?: string }) {
  const fill = color ?? 'currentColor';
  if (k === 'ship') {
    return (
      <g transform={box(x, y, size, rot)}>
        <path d={SHIP} fill={fill} />
        <path d={WAVES} fill="none" stroke={fill} strokeWidth={1.3} strokeLinecap="round" />
      </g>
    );
  }
  if (k === 'car') {
    return (
      <g transform={box(x, y, size, rot)} fill={fill}>
        <path d={CAR} />
        <circle cx={7} cy={17.4} r={2.2} />
        <circle cx={17.4} cy={17.4} r={2.2} />
      </g>
    );
  }
  if (k === 'crescent') {
    return (
      <g transform={box(x, y, size, rot)} fill={fill}>
        <path d={CRESCENT} />
        <polygon points={starPoints(19.6, 9.4, 2.9)} />
      </g>
    );
  }
  if (k === 'star') return <polygon points={starPoints(x, y, size / 2)} fill={fill} />;
  return <path d={PLANE} transform={box(x, y, size, rot)} fill={fill} />;
}

function Arrow({ x, y, size, flip = false }: { x: number; y: number; size: number; flip?: boolean }) {
  return (
    <path
      d={ARROW_IN}
      transform={`${box(x, y, size)}${flip ? ' translate(24 0) scale(-1 1)' : ''}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

function Globe({ x, y, size }: { x: number; y: number; size: number }) {
  return (
    <g transform={box(x, y, size)} fill="none" stroke="currentColor" strokeWidth={1.6}>
      <circle cx={12} cy={12} r={9.5} />
      <ellipse cx={12} cy={12} rx={4.2} ry={9.5} />
      <path d="M2.5 12h19M4 7.2h16M4 16.8h16" />
    </g>
  );
}

function Sign({ x, y, w, color }: { x: number; y: number; w: number; color?: string }) {
  return (
    <path
      d={SIGN}
      transform={`translate(${x} ${y}) scale(${w / 26})`}
      fill="none"
      stroke={color ?? 'currentColor'}
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

/** The country's outline, pale under the ink. */
function Outline({ k, x, y, w, h, o = 0.3, color }: { k?: string; x: number; y: number; w: number; h: number; o?: number; color?: string }) {
  const m = k ? STAMP_MAPS[k] : undefined;
  if (!m) return null;
  return (
    <svg x={x} y={y} width={w} height={h} viewBox={`0 0 ${m[0]} ${m[1]}`} preserveAspectRatio="xMidYMid meet">
      <path d={m[2]} fill={color ?? 'currentColor'} fillOpacity={o} fillRule="evenodd" />
    </svg>
  );
}

/* ── Dates, as each country writes them ──────────────────────────────────────────────────── */

interface Day {
  d: string;
  m: string;
  y: string;
  mon: string;
  time: string;
}

function dayIn(lang: string, now: Date): Day {
  const parts = (opts: Intl.DateTimeFormatOptions) => {
    try {
      return new Intl.DateTimeFormat(lang || undefined, opts).formatToParts(now);
    } catch {
      return new Intl.DateTimeFormat('en', opts).formatToParts(now);
    }
  };
  const pick = (ps: Intl.DateTimeFormatPart[], type: string) => ps.find((p) => p.type === type)?.value ?? '';
  const num = parts({ day: '2-digit', month: '2-digit', year: 'numeric' });
  const named = parts({ month: 'short' });
  const clock = parts({ hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  let mon = pick(named, 'month');
  try {
    mon = mon.toLocaleUpperCase(lang || undefined);
  } catch {
    mon = mon.toUpperCase();
  }
  return {
    d: pick(num, 'day'),
    m: pick(num, 'month'),
    y: pick(num, 'year'),
    mon: mon.replace(/\.$/, ''),
    time: [pick(clock, 'hour'), pick(clock, 'minute'), pick(clock, 'second')].join(':'),
  };
}

function dateLine(day: Day, style: DateStyle = 'mon'): string {
  if (style === 'mon') return `${day.d} ${day.mon} ${day.y}`;
  return [day.d, day.m, day.y].join(style === 'slash' ? '/' : style === 'dot' ? '.' : ' ');
}

/* ── The shapes ──────────────────────────────────────────────────────────────────────────── */

const BG = 'var(--se-bg)';
/** The dark of the band's lettering (the card under the ink). */
const PAPER = '#0b0b0c';
const VIEW: Record<StampKind, [number, number]> = {
  hexWide: [220, 120],
  oval: [220, 120],
  dashed: [220, 120],
  ticket: [220, 110],
  rect: [220, 110],
  tri: [170, 150],
  hexTall: [160, 150],
  square: [150, 150],
  square2: [150, 150],
  band: [150, 150],
  ring: [150, 150],
  stars: [150, 150],
  roundSquare: [150, 150],
  circle: [150, 150],
  label: [200, 56],
};
const OUT = { fill: BG, stroke: 'currentColor', strokeWidth: 3.2, strokeLinejoin: 'round' as const };
const IN = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.2, strokeLinejoin: 'round' as const };

function body(s: StampSpec, day: Day, id: string, t: (key: string) => string): React.ReactNode {
  const date = dateLine(day, s.date);
  const c0 = s.codes?.[0] ?? '';
  const c1 = s.codes?.[1] ?? '';
  switch (s.kind) {
    case 'hexWide':
      return (
        <>
          <polygon points="6,60 40,6 180,6 214,60 180,114 40,114" {...OUT} />
          <polygon points="17,60 46,13.5 174,13.5 203,60 174,106.5 46,106.5" {...IN} />
          <Outline k={s.map} x={64} y={14} w={92} h={92} />
          {s.top && <Tx x={110} y={30} s={8} fit={104}>{s.top}</Tx>}
          <Tx x={110} y={54} s={25} w={800} fit={112}>{s.name}</Tx>
          {s.sub && <Tx x={110} y={67} s={8.5} fit={108}>{s.sub}</Tx>}
          <circle cx={52} cy={86} r={2.2} fill="currentColor" />
          <circle cx={168} cy={86} r={2.2} fill="currentColor" />
          <Tx x={110} y={91} s={15} f="m" fit={100}>{date}</Tx>
          {s.eu ? (
            <>
              <EuMark cx={38} cy={60} />
              <EuMark cx={182} cy={60} />
            </>
          ) : (
            <>
              <Tx x={38} y={63} s={9} w={800} fit={26}>{c0}</Tx>
              <Tx x={182} y={63} s={9} w={800} fit={26}>{c1}</Tx>
            </>
          )}
          {s.sign && <Sign x={62} y={95} w={40} />}
          {s.icon && <Icon k={s.icon} x={160} y={100} size={17} />}
        </>
      );
    case 'tri':
      return (
        <>
          <path d="M85 7L163 141H7Z" {...OUT} />
          <path d="M85 22L150 134H20Z" {...IN} />
          {s.v === 'band' ? (
            <>
              <polygon points="85,33 89.5,40 80.5,40" fill="currentColor" />
              {s.entry && <Tx x={85} y={55} s={9} w={800} fit={38}>{s.entry}</Tx>}
              {s.top && <Tx x={85} y={63.5} s={5} fit={46}>{s.top}</Tx>}
              <polygon points="58.9,67 111.1,67 123.3,88 46.7,88" fill="currentColor" />
              <Tx x={85} y={84} s={16} w={800} fit={62} fill={PAPER}>{s.name}</Tx>
              {s.sub && <Tx x={85} y={100} s={8.5} fit={82}>{s.sub}</Tx>}
              <Tx x={85} y={111.5} s={8.5} f="m" fit={86}>{date}</Tx>
              {c0 && <Tx x={36} y={128} s={5.5} a="start" fit={40}>{c0}</Tx>}
              {s.icon && <Icon k={s.icon} x={96} y={122} size={17} />}
              <Arrow x={127} y={124} size={9} />
            </>
          ) : (
            <>
              {s.icon && <Icon k={s.icon} x={85} y={51} size={15} />}
              {s.city && <Tx x={85} y={78} s={14} w={800} fit={50}>{s.city}</Tx>}
              {s.sub && <Tx x={85} y={88} s={5.5} fit={70}>{s.sub}</Tx>}
              <Tx x={85} y={112} s={19} w={800} fit={100}>{s.name}</Tx>
              <Tx x={85} y={126} s={8} f="m" fit={86}>{date}</Tx>
              {s.sign && <Sign x={28} y={122} w={24} color={s.ink2} />}
            </>
          )}
        </>
      );
    case 'square':
      return (
        <>
          <rect x={5} y={5} width={140} height={140} fill={BG} />
          <path d="M6 5V145H144V5" fill="none" stroke="currentColor" strokeWidth={3.2} strokeLinejoin="round" />
          <Outline k={s.map} x={22} y={60} w={106} h={62} o={0.34} />
          <Tx x={75} y={36} s={30} w={800} fit={122}>{s.name}</Tx>
          {s.sub && <Tx x={75} y={56} s={14} fit={126}>{s.sub}</Tx>}
          <Icon k="plane" x={75} y={100} size={28} />
          <Tx x={14} y={92} s={10} f="m" a="start" fit={44}>{`${day.d} ${day.mon}`}</Tx>
          <Tx x={136} y={92} s={10} f="m" a="end" fit={30}>{day.y}</Tx>
          {s.city && <Tx x={14} y={136} s={11} a="start" fit={56}>{s.city}</Tx>}
          {s.entry && <Tx x={136} y={136} s={11} a="end" fit={56}>{s.entry}</Tx>}
        </>
      );
    case 'square2':
      return (
        <>
          <rect x={4} y={4} width={142} height={142} fill={BG} />
          <path d="M62 4H4V146H146V4H88" fill="none" stroke="currentColor" strokeWidth={3} />
          <path d="M64 10H10V140H140V10H86" fill="none" stroke="currentColor" strokeWidth={1.2} />
          <Icon k="plane" x={75} y={7} size={15} rot={90} />
          <Outline k={s.map} x={22} y={24} w={106} h={100} o={0.3} color={s.ink2} />
          {s.top && <Tx x={75} y={35} s={11.5} fit={116}>{s.top}</Tx>}
          {s.sub && <Tx x={75} y={46} s={6.5} fit={104}>{s.sub}</Tx>}
          <path d="M22 61H46M104 61H128" stroke="currentColor" strokeWidth={1.2} />
          {s.num && <Tx x={75} y={65} s={12} f="m" fit={54}>{s.num}</Tx>}
          <Tx x={75} y={92} s={24} w={800} fit={118}>{s.name}</Tx>
          <Tx x={75} y={110} s={12} f="m" fit={108}>{date}</Tx>
          {s.hand && <Tx x={75} y={133} s={16} f="s" fit={96}>{s.hand}</Tx>}
        </>
      );
    case 'band':
      return (
        <>
          <rect x={5} y={5} width={140} height={140} rx={8} {...OUT} />
          <Icon k="plane" x={21} y={21} size={12} rot={-45} />
          <Icon k="plane" x={129} y={21} size={12} rot={45} />
          <Icon k="plane" x={21} y={129} size={12} rot={-135} />
          <Icon k="plane" x={129} y={129} size={12} rot={135} />
          <Outline k={s.map} x={24} y={24} w={102} h={76} o={0.32} />
          {s.entry && <Tx x={75} y={35} s={11} fit={82}>{s.entry}</Tx>}
          {s.sub && <Tx x={75} y={46} s={6.5} fit={100}>{s.sub}</Tx>}
          <Tx x={75} y={76} s={23} w={800} fit={118}>{s.name}</Tx>
          {s.city && <Tx x={75} y={94} s={13} fit={98}>{s.city}</Tx>}
          <rect x={5} y={100} width={140} height={22} fill="currentColor" />
          <Tx x={75} y={117} s={17} w={800} fit={116} fill={PAPER}>{date}</Tx>
          {c0 && <Tx x={75} y={138} s={10} w={800} fit={40}>{c0}</Tx>}
        </>
      );
    case 'ring': {
      const unit = `${s.ring} ✦ `;
      const text = unit.repeat(Math.max(1, Math.round(366 / natural(unit, 8, 'c'))));
      return (
        <>
          <circle cx={75} cy={75} r={71} {...OUT} />
          <circle cx={75} cy={75} r={54} {...IN} />
          <path id={`${id}r`} d="M75 135.5a60.5 60.5 0 1 1 0-121a60.5 60.5 0 1 1 0 121" fill="none" />
          <text fontSize={8} fontWeight={700}>
            <textPath href={`#${id}r`} textLength={366} lengthAdjust="spacingAndGlyphs">
              {text}
            </textPath>
          </text>
          <Outline k={s.map} x={60} y={27} w={30} h={21} o={1} />
          <Tx x={75} y={63} s={10.5} f="m" fit={78}>{date}</Tx>
          <path d="M27 77H43M27 81H43M27 85H43M107 77H123M107 81H123M107 85H123" stroke="currentColor" strokeWidth={1.4} />
          <Tx x={75} y={88} s={17} w={800} fit={60}>{s.name}</Tx>
          <Tx x={53} y={102} s={8} w={800} fit={22}>{c0}</Tx>
          <Tx x={97} y={102} s={8} w={800} fit={22}>{c1}</Tx>
          <Icon k="plane" x={75} y={115} size={14} />
          {s.sign && <Sign x={84} y={108} w={26} />}
        </>
      );
    }
    case 'stars':
      return (
        <>
          <circle cx={75} cy={75} r={71} {...OUT} strokeWidth={3.4} />
          {Array.from({ length: 12 }, (_, i) => {
            const a = (i * Math.PI) / 6;
            return <polygon key={i} points={starPoints(75 + 57 * Math.sin(a), 75 - 57 * Math.cos(a), 5.2)} fill="currentColor" />;
          })}
          <Icon k="plane" x={75} y={41} size={12} />
          <Tx x={75} y={96} s={46} w={800} fit={64}>{s.name}</Tx>
          <Tx x={75} y={111} s={9} f="m" fit={72}>{date}</Tx>
          {s.entry && <Tx x={75} y={122} s={8} fit={44}>{s.entry}</Tx>}
        </>
      );
    case 'roundSquare':
      return (
        <>
          <rect x={5} y={5} width={140} height={140} rx={24} {...OUT} />
          <Icon k="plane" x={26} y={26} size={12} rot={-45} />
          <Icon k="plane" x={124} y={28} size={12} rot={50} />
          <Icon k="plane" x={26} y={122} size={12} rot={-130} />
          <Icon k="plane" x={124} y={122} size={12} rot={130} />
          <Outline k={s.map} x={24} y={36} w={102} h={86} o={0.3} />
          {s.entry && <Tx x={75} y={33} s={11} w={800} fit={74}>{s.entry}</Tx>}
          {s.top && <Tx x={75} y={43} s={6} fit={84}>{s.top}</Tx>}
          <Tx x={75} y={62} s={19} w={800} fit={110}>{s.name}</Tx>
          <Tx x={75} y={75} s={6} fit={60}>{s.labels?.[0] ?? ''}</Tx>
          <Tx x={75} y={87} s={11} f="m" fit={70}>{day.time}</Tx>
          <Tx x={75} y={98} s={6} fit={60}>{s.labels?.[1] ?? ''}</Tx>
          <Tx x={75} y={110} s={11} f="m" fit={80}>{date}</Tx>
          {s.strike && (
            <>
              <Tx x={75} y={131} s={11} w={800} fit={74}>{s.strike}</Tx>
              <path d={`M${75 - Math.min(natural(s.strike, 11, 'c'), 74) / 2 - 3} 127.5H${75 + Math.min(natural(s.strike, 11, 'c'), 74) / 2 + 3}`} stroke="currentColor" strokeWidth={1.6} />
            </>
          )}
        </>
      );
    case 'circle':
      return (
        <>
          <circle cx={75} cy={75} r={71} {...OUT} />
          <circle cx={75} cy={75} r={66} fill="none" stroke="currentColor" strokeWidth={1} />
          <path id={`${id}a`} d="M21 75A54 54 0 0 1 129 75" fill="none" />
          {s.entry && (
            <text fontSize={14} fontWeight={800}>
              <textPath href={`#${id}a`} startOffset="50%" textAnchor="middle">
                {s.entry}
              </textPath>
            </text>
          )}
          <Outline k={s.map} x={28} y={46} w={94} h={78} o={0.3} />
          <path d="M40 57h12M36 62h16M40 67h12" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" />
          <Icon k="plane" x={76} y={62} size={26} rot={90} />
          <Tx x={75} y={94} s={17} w={800} fit={112}>{s.name}</Tx>
          <Tx x={75} y={112} s={15} f="s" fit={96}>{date}</Tx>
          {s.sub && <Tx x={75} y={124} s={6.5} fit={86}>{s.sub}</Tx>}
          {c0 && <Tx x={75} y={133} s={6} fit={56}>{c0}</Tx>}
        </>
      );
    case 'oval':
      return (
        <>
          <ellipse cx={110} cy={60} rx={106} ry={56} {...OUT} />
          <ellipse cx={110} cy={60} rx={99} ry={49} {...IN} />
          <Outline k={s.map} x={64} y={12} w={92} h={96} o={0.3} />
          {s.v === 'globes' ? (
            <>
              {s.entry && <Tx x={110} y={27} s={10} w={800} fit={60}>{s.entry}</Tx>}
              {s.top && <Tx x={110} y={39} s={8} fit={110}>{s.top}</Tx>}
              <Tx x={110} y={69} s={27} w={800} fit={124} ls={0.12}>{s.name}</Tx>
              {s.city && <Tx x={110} y={84} s={9} fit={80}>{s.city}</Tx>}
              <Tx x={110} y={100} s={11} f="m" fit={96}>{date}</Tx>
              <Globe x={30} y={62} size={20} />
              <Globe x={190} y={62} size={20} />
            </>
          ) : (
            <>
              {s.city && <Tx x={110} y={27} s={10} w={800} fit={70}>{s.city}</Tx>}
              {s.sub && <Tx x={110} y={36} s={6.5} fit={96}>{s.sub}</Tx>}
              <Tx x={110} y={68} s={28} w={800} fit={108}>{s.name}</Tx>
              <Tx x={40} y={55} s={9} w={800} fit={26}>{c0}</Tx>
              <Tx x={180} y={55} s={9} w={800} fit={26}>{c1}</Tx>
              <Icon k="plane" x={40} y={67} size={17} rot={90} />
              <Icon k="plane" x={180} y={67} size={17} rot={-90} />
              <circle cx={58} cy={88} r={2} fill="currentColor" />
              <circle cx={162} cy={88} r={2} fill="currentColor" />
              <Tx x={110} y={92} s={13} f="m" fit={94}>{date}</Tx>
              {s.inOut && <Tx x={104} y={105} s={6.5} a="end" fit={30}>{s.inOut[0]}</Tx>}
              {s.inOut?.[1] && <Tx x={116} y={105} s={6.5} a="start" fit={30}>{s.inOut[1]}</Tx>}
            </>
          )}
        </>
      );
    case 'dashed': {
      const dateInk = s.ink2 ?? 'currentColor';
      const headW = Math.min(natural(s.top ?? '', 10, 'c'), 64);
      return (
        <>
          <rect x={4} y={4} width={212} height={112} rx={36} fill={BG} stroke="currentColor" strokeWidth={1.4} />
          <rect x={10} y={10} width={200} height={100} rx={31} fill="none" stroke="currentColor" strokeWidth={3} strokeDasharray="0.1 5.6" strokeLinecap="round" />
          <Icon k="plane" x={110} y={23} size={17} rot={90} />
          <Tx x={30} y={41} s={6} a="start" fit={46}>{c0}</Tx>
          <Tx x={190} y={41} s={6} a="end" fit={46}>{c1}</Tx>
          {s.top && (
            <>
              <circle cx={110 - headW / 2 - 6} cy={39.5} r={1.6} fill="currentColor" />
              <circle cx={110 + headW / 2 + 6} cy={39.5} r={1.6} fill="currentColor" />
              <Tx x={110} y={43} s={10} w={800} fit={64}>{s.top}</Tx>
            </>
          )}
          <Tx x={110} y={71} s={27} w={800} fit={154}>{s.name}</Tx>
          <path d="M44 85H60M44 89H60M160 85H176M160 89H176" stroke={dateInk} strokeWidth={1.6} />
          <Tx x={110} y={92} s={14} f="m" fit={92}>{date}</Tx>
          {s.entry && <Tx x={110} y={106} s={9} w={800} fit={64} ls={0.3}>{s.entry}</Tx>}
        </>
      );
    }
    case 'hexTall':
      return (
        <>
          <polygon points="80,4 154,40 154,110 80,146 6,110 6,40" {...OUT} />
          <polygon points="80,12 147,44.5 147,105.5 80,138 13,105.5 13,44.5" {...IN} />
          <Outline k={s.map} x={30} y={16} w={100} h={118} o={0.3} />
          {s.v === 'emblem' ? (
            <>
              {s.icon && <Icon k={s.icon} x={104} y={30} size={18} />}
              <Icon k="plane" x={38} y={56} size={10} rot={-60} />
              <Tx x={80} y={72} s={16} w={800} fit={110}>{s.name}</Tx>
              {s.name2 && <Tx x={80} y={89} s={13} w={800} fit={118}>{s.name2}</Tx>}
              <Tx x={28} y={104} s={7} a="start" fit={30}>{c0}</Tx>
              <Tx x={132} y={104} s={7} a="end" fit={30}>{c1}</Tx>
              <path d="M48 108H112" stroke="currentColor" strokeWidth={1.2} />
              {s.entry && <Tx x={80} y={123} s={15} w={800} fit={56}>{s.entry}</Tx>}
            </>
          ) : (
            <>
              <Icon k="plane" x={80} y={34} size={20} />
              <Tx x={26} y={58} s={6} a="start" fit={44}>{c0}</Tx>
              <Tx x={134} y={58} s={6} a="end" fit={44}>{c1}</Tx>
              <Arrow x={22} y={76} size={10} />
              <Arrow x={138} y={76} size={10} flip />
              <Tx x={80} y={82} s={21} w={800} fit={92}>{s.name}</Tx>
              <Tx x={80} y={99} s={11} f="m" fit={88}>{date}</Tx>
              {s.sub && <Tx x={80} y={115} s={7} fit={80}>{s.sub}</Tx>}
              {s.sub2 && <Tx x={80} y={124} s={6} fit={48}>{s.sub2}</Tx>}
            </>
          )}
        </>
      );
    case 'ticket':
      return (
        <>
          <path d="M6 6H82L92 16H128L138 6H214V104H6Z" {...OUT} />
          <Tx x={20} y={24} s={7} f="m" a="start" fit={56}>{date}</Tx>
          <path d="M20 27.5H76M144 27.5H200" stroke="currentColor" strokeWidth={0.9} />
          {s.inOut && <Tx x={200} y={24} s={7} a="end" fit={56}>{s.inOut[0]}</Tx>}
          {[28, 36, 44, 176, 184, 192].map((cx) => (
            <polygon key={cx} points={starPoints(cx, 41, 3.2)} fill="currentColor" />
          ))}
          {s.top && <Tx x={110} y={44} s={7} fit={86}>{s.top}</Tx>}
          <Tx x={110} y={65} s={24} w={800} fit={150}>{s.name}</Tx>
          {s.sub && <Tx x={110} y={77} s={6.5} fit={170}>{s.sub}</Tx>}
          {s.entry && <Tx x={110} y={96} s={10} w={800} fit={70} ls={0.3}>{s.entry}</Tx>}
          <Icon k="plane" x={34} y={93} size={13} rot={90} />
          <Icon k="plane" x={186} y={93} size={13} rot={-90} />
        </>
      );
    case 'rect':
      return s.v === 'stripes' ? (
        <>
          <rect x={5} y={5} width={210} height={100} {...OUT} />
          <rect x={11} y={11} width={198} height={88} {...IN} />
          <Outline k={s.map} x={62} y={14} w={96} h={82} o={0.3} />
          <Icon k="plane" x={34} y={56} size={14} rot={120} />
          <Icon k="plane" x={188} y={27} size={14} rot={45} />
          {s.top && <Tx x={110} y={32} s={8} fit={110}>{s.top}</Tx>}
          <Tx x={110} y={58} s={25} w={800} fit={132}>{s.name}</Tx>
          <path d="M62 65H158M62 69H158M62 73H158" stroke="currentColor" strokeWidth={1.4} />
          <Arrow x={32} y={89} size={11} />
          <Tx x={118} y={93} s={12} f="m" fit={150}>{`${date} ${s.entry ?? ''}`.trim()}</Tx>
        </>
      ) : (
        <>
          <rect x={5} y={5} width={210} height={100} {...OUT} />
          <Arrow x={19} y={17} size={11} />
          <Outline k={s.map} x={62} y={12} w={96} h={90} o={0.3} />
          {s.entry && <Tx x={110} y={28} s={12} w={800} fit={120} ls={0.45}>{s.entry}</Tx>}
          <Icon k="plane" x={32} y={60} size={18} rot={90} />
          <Icon k="plane" x={188} y={60} size={18} rot={90} />
          <Tx x={110} y={69} s={25} w={800} fit={116}>{s.name}</Tx>
          <Tx x={110} y={91} s={15} f="s" fit={110}>{date}</Tx>
          <Tx x={14} y={99} s={5.5} a="start" fit={44}>{c0}</Tx>
          <Tx x={206} y={99} s={5.5} a="end" fit={44}>{c1}</Tx>
        </>
      );
    case 'label':
      return (
        <>
          <rect x={4} y={4} width={192} height={48} rx={2} {...OUT} strokeWidth={3.4} />
          {s.v === 'double' && <rect x={9.5} y={9.5} width={181} height={37} {...IN} />}
          <Tx x={100} y={38} s={26} w={800} fit={172}>{t(s.label ?? '')}</Tx>
        </>
      );
  }
}

/** The "EU" of the sheet's Spanish stamp: the letters in a ring of stars. */
function EuMark({ cx, cy }: { cx: number; cy: number }) {
  return (
    <>
      {Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4;
        return <polygon key={i} points={starPoints(cx + 11 * Math.sin(a), cy - 11 * Math.cos(a), 2.3)} fill="currentColor" />;
      })}
      <Tx x={cx} y={cy + 2.5} s={7} w={800} fit={11}>EU</Tx>
    </>
  );
}

interface PassportStampProps {
  stamp: StampSpec;
  /** The day it is stamped with (today by default). */
  now?: Date;
  /** Only the two word stamps (APPROVED, VISA-STAMPS) read it: they are in the reader's language. */
  t: (key: string) => string;
  className?: string;
}

export const PassportStamp = memo(function PassportStamp({ stamp: s, now, t, className }: PassportStampProps) {
  const id = `se${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const day = useMemo(() => dayIn(s.lang, now ?? new Date()), [s.lang, now]);
  const [w, h] = VIEW[s.kind];
  const shape = w === 150 ? 'sq' : s.kind === 'tri' ? 'tri' : s.kind === 'hexTall' ? 'hex' : s.kind === 'label' ? 'label' : 'wide';
  return (
    <svg
      className={`se se--${shape}${className ? ` ${className}` : ''}`}
      viewBox={`0 0 ${w} ${h}`}
      // Lettering white (the owner); frames, pictograms and outlines in the stamp's own ink.
      fill="#ffffff"
      style={{ color: s.ink }}
      lang={s.lang || undefined}
      direction={/^ar/.test(s.lang) ? 'rtl' : undefined}
    >
      {body(s, day, id, t)}
    </svg>
  );
});
