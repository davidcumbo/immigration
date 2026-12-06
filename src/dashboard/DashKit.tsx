import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useCountUp } from './countUp';
import './dashboard.css';

/**
 * The dashboard kit (see dashboard.css): the pieces the reference video is made of, each with its
 * own entrance. Framework-free on purpose — React and CSS only, no router, no data client, no
 * dictionary — so HIMMIH Business and the staff console share it; every text arrives as a prop.
 */

const cx = (...names: Array<string | false | null | undefined>) => names.filter(Boolean).join(' ');

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

/** The part of the day a greeting names ("Bom dia", "Boa tarde", "Boa noite"). */
export type DayPart = 'morning' | 'afternoon' | 'evening';
export function dayPart(date: Date = new Date()): DayPart {
  const hour = date.getHours();
  return hour >= 5 && hour < 12 ? 'morning' : hour >= 12 && hour < 19 ? 'afternoon' : 'evening';
}

/**
 * The page: the kit's colours and spacing for everything inside. It brings its own entrance, so
 * the apps' route spring and scroll reveals leave it alone (`data-motion="off"`).
 */
export function DashPage({ children, className, testId }: { children: ReactNode; className?: string; testId?: string }) {
  return <div className={cx('dash dash-page', className)} data-testid={testId} data-motion="off">{children}</div>;
}

/** The greeting, its words arriving one after another out of a blur. */
export function DashGreeting({ text, subtitle, actions }: { text: string; subtitle?: ReactNode; actions?: ReactNode }) {
  const words = text.match(/\S+\s*/g) ?? [text];
  return (
    <header className="dash-head">
      <div className="dash-min0">
        <h1 className="dash-greeting">
          {words.map((word, index) => (
            <span key={index} className="dash-greeting-word" style={{ animationDelay: `${index * 90}ms` }}>{word}</span>
          ))}
        </h1>
        {subtitle && <p className="dash-subtitle">{subtitle}</p>}
      </div>
      {actions}
    </header>
  );
}

export function DashGrid({ children }: { children: ReactNode }) {
  return <div className="dash-grid">{children}</div>;
}

/** Four small cards in the room of one card (the video's 2 × 2 block). */
export function DashCluster({ span, children }: { span: 3 | 4 | 6 | 8 | 12; children: ReactNode }) {
  return <div className={cx('dash-cluster', `dash-span-${span}`)}>{children}</div>;
}

/**
 * One card. `index` is its place in the page's stagger; `accent` is the orange card of the video;
 * `span` is its width in the 12-column grid (none inside a DashCluster, which has its own cells).
 */
export function DashCard({ title, description, action, tone = 'default', span, index = 0, lift = false, pair = false, children, className }: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  tone?: 'default' | 'accent';
  span?: 3 | 4 | 6 | 8 | 12;
  index?: number;
  /** Rises a little under a mouse, like the video's cards. */
  lift?: boolean;
  /** Small cards stay two side by side on a phone. */
  pair?: boolean;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cx('dash-card dash-enter', span && `dash-span-${span}`, tone === 'accent' && 'dash-card--accent', lift && 'dash-card--lift', pair && 'dash-pair', className)}
      style={{ animationDelay: `${index * 60}ms` }}
    >
      {(title || action) && (
        <div className="dash-card-head">
          <div className="dash-min0">
            {title && <h2 className="dash-card-title">{title}</h2>}
            {description && <p className="dash-card-desc">{description}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/** A figure counting up to its value; `format` writes it (money, a count, a date…). */
export function DashFigure({ value, format = (n) => Math.round(n).toLocaleString(), small = false }: {
  value: number;
  format?: (value: number) => string;
  small?: boolean;
}) {
  const shown = useCountUp(value);
  return <p className={cx('dash-figure', small && 'dash-figure--sm')}>{format(shown)}</p>;
}

/** Bars growing from the floor one after another, each value landing on top; the tallest is the orange one. */
export function DashBars({ data, label, format = (n) => n.toLocaleString() }: {
  data: ReadonlyArray<{ key: string; label: string; value: number }>;
  label: string;
  format?: (value: number) => string;
}) {
  const max = Math.max(0, ...data.map((item) => item.value));
  const hot = max > 0 ? data.findIndex((item) => item.value === max) : -1;
  return (
    <ol className="dash-bars" aria-label={label}>
      {data.map((item, index) => (
        <li key={item.key} className={cx('dash-bar', index === hot && 'dash-bar--hot')}>
          <span className="dash-bar-track">
            <span className="dash-bar-column" style={{ height: `${max > 0 ? (item.value / max) * 100 : 0}%` }}>
              <span className="dash-bar-value" style={{ animationDelay: `${620 + index * 70}ms` }}>{format(item.value)}</span>
              <span className="dash-bar-fill" style={{ animationDelay: `${240 + index * 70}ms` }} aria-hidden="true" />
            </span>
          </span>
          <span className="dash-bar-label" title={item.label}>{item.label}</span>
        </li>
      ))}
    </ol>
  );
}

/** Coloured ring fills for the specialist Creator Dashboard week goals (and any dash that needs them). */
export type DashRingTone = 'accent' | 'blue' | 'purple' | 'pink' | 'good';

/** A ring filling up to a share (0–100). `caption` replaces the percentage when set (e.g. "1/7"). */
export function DashRing({ value, label, size = 76, stroke = 8, tone = 'accent', caption }: {
  value: number;
  label: string;
  size?: number;
  stroke?: number;
  tone?: DashRingTone;
  caption?: string;
}) {
  const share = Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - share / 100);
  return (
    <span className="dash-ring" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className="dash-ring-track" cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={stroke} />
        <circle
          key={`${share}-${tone}`}
          className={cx('dash-ring-fill', tone !== 'accent' && `dash-ring-fill--${tone}`)}
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        >
          {!reducedMotion() && (
            <animate attributeName="stroke-dashoffset" values={`${circumference};${circumference};${offset}`} keyTimes="0;0.2;1"
              dur="1.2s" calcMode="spline" keySplines="0 0 1 1;0.2 0.8 0.2 1" fill="freeze" />
          )}
        </circle>
      </svg>
      <span className="dash-ring-value" aria-hidden="true">{caption ?? `${Math.round(share)}%`}</span>
    </span>
  );
}

/** A bar filling up to `value` of `max`. */
export function DashMeter({ value, max, label }: { value: number; max: number; label: string }) {
  const share = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div className="dash-meter" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <span style={{ width: `${share}%` }} />
    </div>
  );
}

const AVATAR_COLOURS = ['#f26b3a', '#4c6fff', '#a855f7', '#e2a83a', '#22b07d', '#e8508a'];

/** Initials on a colour that stays the person's own (the video's coloured circles). */
export function DashAvatar({ name }: { name: string }) {
  const initials = name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || '?';
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return <span className="dash-avatar" style={{ background: AVATAR_COLOURS[Math.abs(hash) % AVATAR_COLOURS.length] }} aria-hidden="true">{initials}</span>;
}

/**
 * Pill tabs with the active pill sliding under the chosen one. The children are the tabs
 * themselves (links with aria-current, or buttons with aria-selected), so routing stays the app's.
 */
export function DashTabs({ label, children, role }: { label: string; children: ReactNode; role?: 'tablist' }) {
  const container = useRef<HTMLElement>(null);
  const [box, setBox] = useState<{ x: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return undefined;
    const place = () => {
      const active = element.querySelector<HTMLElement>('[aria-current="page"], [aria-selected="true"]');
      const next = active ? { x: active.offsetLeft, width: active.offsetWidth } : null;
      setBox((previous) => (previous && next && previous.x === next.x && previous.width === next.width) || previous === next ? previous : next);
    };
    place();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null;
    observer?.observe(element);
    return () => observer?.disconnect();
  });
  return (
    <nav ref={container} aria-label={label} className="dash-tabs" role={role}>
      {box && <span className="dash-tab-indicator" style={{ transform: `translateX(${box.x}px)`, width: box.width }} aria-hidden="true" />}
      {children}
    </nav>
  );
}

/** A search field with its magnifier; the label is for screen readers (the placeholder is not one). */
export function DashSearch({ value, onChange, label, placeholder }: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
}) {
  return (
    <label className="dash-search">
      <span className="dash-sr-only">{label}</span>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input type="search" className="dash-input" value={value} placeholder={placeholder ?? label} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

/** Where a long list is: "26–50 of 312", with the previous and next pages. Every word arrives as a prop. */
export function DashPager({ page, pageSize, total, onPage, previousLabel, nextLabel, rangeLabel }: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
  previousLabel: string;
  nextLabel: string;
  /** Writes "26–50 of 312" in the reader's language. */
  rangeLabel: (from: number, to: number, total: number) => string;
}) {
  if (total <= pageSize && page === 0) return null;
  const from = total === 0 ? 0 : page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);
  return (
    <nav className="dash-pager" aria-label={rangeLabel(from, to, total)}>
      <span>{rangeLabel(from, to, total)}</span>
      <span className="dash-actions">
        <button type="button" className="dash-btn" disabled={page === 0} onClick={() => onPage(page - 1)}>{previousLabel}</button>
        <button type="button" className="dash-btn" disabled={to >= total} onClick={() => onPage(page + 1)}>{nextLabel}</button>
      </span>
    </nav>
  );
}

/** The video's empty cards while a page loads: the shapes of what is coming. */
export function DashSkeleton({ blocks }: { blocks: ReadonlyArray<{ span: 3 | 4 | 6 | 8 | 12; height: number }> }) {
  return (
    <div className="dash dash-page" aria-busy="true" data-motion="off">
      <div className="dash-skeleton" style={{ height: 34, width: 'min(320px, 70%)' }} />
      <div className="dash-grid">
        {blocks.map((block, index) => (
          <div key={index} className={cx('dash-skeleton', `dash-span-${block.span}`)} style={{ height: block.height }} />
        ))}
      </div>
    </div>
  );
}
