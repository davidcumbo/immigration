import React from 'react';
import { Check, type LucideIcon } from 'lucide-react';
import { cn } from '../../lib/utils';
import './surface.css';

/**
 * The platform's page furniture: a page shell, grouped cards, one field per row.
 * Wrap a page in `<UiPage>` and it adopts the whole language (font, gutter, card,
 * field, heading) at once — see surface.css for the sizes.
 */

export function UiPage({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn('ui-page', className)}>{children}</div>;
}

export function UiShell({ wide = false, className, children }: { wide?: boolean; className?: string; children: React.ReactNode }) {
  return <div className={cn('ui-shell', wide && 'ui-shell--wide', className)}>{children}</div>;
}

export function UiBar({ left, title, right }: { left?: React.ReactNode; title?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <header className="ui-bar">
      {left ?? <span className="ui-control-spacer" aria-hidden="true" />}
      {title && <h1>{title}</h1>}
      {right ?? <span className="ui-control-spacer" aria-hidden="true" />}
    </header>
  );
}

export function UiSectionLabel({ children }: { children: React.ReactNode }) {
  return <h2 className="ui-section-label">{children}</h2>;
}

export function UiCard({ padded = false, className, children }: { padded?: boolean; className?: string; children: React.ReactNode }) {
  return <section className={cn('ui-card', padded && 'ui-card--padded', className)}>{children}</section>;
}

export function UiField({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="ui-field">
      <span className="ui-field-label">{label}</span>
      {children}
    </label>
  );
}

export function UiRow({ title, desc, children }: { title: React.ReactNode; desc?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="ui-row">
      <div className="min-w-0">
        <p className="ui-row-title">{title}</p>
        {desc && <p className="ui-row-desc">{desc}</p>}
      </div>
      {children}
    </div>
  );
}

/**
 * Arrow keys, Home and End inside a radio group: as the WAI-ARIA radio pattern has it, the focus
 * and the choice move together, wrapping at either end. Only the chosen radio is a Tab stop.
 */
function moveRadio<T>(event: React.KeyboardEvent<HTMLElement>, options: readonly T[], current: T | undefined, choose: (value: T) => void) {
  const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
  const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
  if (!forward && !back && event.key !== 'Home' && event.key !== 'End') return;
  if (options.length === 0) return;
  event.preventDefault();
  const at = Math.max(0, current === undefined ? 0 : options.indexOf(current));
  const next = event.key === 'Home' ? 0
    : event.key === 'End' ? options.length - 1
    : (at + (forward ? 1 : -1) + options.length) % options.length;
  choose(options[next]);
  event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
}

/**
 * Two or three options in one track. As a tab list (the default) it switches what the page
 * shows; as a radio group it is one answer inside a form — or none yet (`value` null), when what
 * the page holds is none of the options: nothing is checked and the first radio is the Tab stop.
 */
export function UiSegmented<T extends string>({ options, value, onChange, renderLabel, className, semantics = 'tablist', label }: {
  options: readonly T[];
  value: T | null;
  onChange: (value: T) => void;
  renderLabel: (value: T) => React.ReactNode;
  className?: string;
  semantics?: 'tablist' | 'radiogroup';
  label?: string;
}) {
  const radio = semantics === 'radiogroup';
  return (
    <div
      className={cn('ui-segmented', className)}
      role={semantics}
      aria-label={label}
      onKeyDown={radio ? (event) => moveRadio(event, options, value ?? undefined, onChange) : undefined}
    >
      {options.map((option) => (
        <button
          key={option}
          type="button"
          role={radio ? 'radio' : 'tab'}
          aria-checked={radio ? value === option : undefined}
          aria-selected={radio ? undefined : value === option}
          tabIndex={radio ? (option === (value ?? options[0]) ? 0 : -1) : undefined}
          onClick={() => onChange(option)}
        >
          {renderLabel(option)}
        </button>
      ))}
    </div>
  );
}

/**
 * More views than a segmented control holds: one row of tabs that slides sideways on a phone
 * instead of running past the page margin (see `.ui-tabstrip`). The selected tab is kept in
 * view — a deep link or a button elsewhere on the page can select one that is off-screen.
 */
export function UiTabStrip<T extends string>({ tabs, value, onChange, label, className }: {
  tabs: readonly { id: T; label: React.ReactNode; icon?: LucideIcon }[];
  value: T;
  onChange: (value: T) => void;
  label?: string;
  className?: string;
}) {
  const strip = React.useRef<HTMLDivElement>(null);
  // Which edges have more tabs beyond them: surface.css fades those, and only those.
  React.useEffect(() => {
    const row = strip.current;
    if (!row) return;
    const mark = () => {
      const start = row.scrollLeft > 1;
      const end = row.scrollLeft + row.clientWidth < row.scrollWidth - 1;
      row.dataset.fade = start && end ? 'both' : start ? 'start' : end ? 'end' : 'none';
    };
    mark();
    row.addEventListener('scroll', mark, { passive: true });
    // A tab changes width with the language; the row, with the screen.
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(mark);
    if (sizes) [row, ...row.children].forEach((node) => sizes.observe(node));
    return () => {
      row.removeEventListener('scroll', mark);
      sizes?.disconnect();
    };
  }, [tabs.length]);
  React.useEffect(() => {
    const row = strip.current;
    const selected = row?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!row || !selected) return;
    // Sideways only (scrollIntoView would move the page as well), and clear of the fading edges.
    const clear = 32;
    const box = row.getBoundingClientRect();
    const tab = selected.getBoundingClientRect();
    if (tab.left < box.left + clear) row.scrollLeft -= box.left + clear - tab.left;
    else if (tab.right > box.right - clear) row.scrollLeft += tab.right - (box.right - clear);
  }, [value]);
  return (
    <div ref={strip} className={cn('ui-tabstrip', className)} role="tablist" aria-label={label}>
      {tabs.map(({ id, label: text, icon: Icon }) => (
        <button key={id} type="button" role="tab" aria-selected={value === id} onClick={() => onChange(id)} className="ui-chip">
          {Icon && <Icon size={14} aria-hidden="true" />}
          {text}
        </button>
      ))}
    </div>
  );
}

/**
 * A row of chips. 'multiple' (the default): each chip toggles on its own. 'single': one answer,
 * a radio group — arrow keys move it, and only the chosen chip (or the first) is a Tab stop.
 * `touch`: the chips are the only way to give this answer, so each is a 44px target under a finger.
 */
export function UiChips({ options, selected, onToggle, renderLabel, mode = 'multiple', label, touch = false, disabledOptions }: {
  options: string[];
  selected: string[];
  onToggle: (value: string) => void;
  renderLabel: (value: string) => string;
  mode?: 'multiple' | 'single';
  label?: string;
  touch?: boolean;
  /** Values shown but not choosable (e.g. planned languages waiting on human dictionaries). */
  disabledOptions?: readonly string[];
}) {
  const single = mode === 'single';
  const locked = new Set(disabledOptions ?? []);
  const choosable = options.filter((value) => !locked.has(value));
  const current = single ? choosable.find((value) => selected.includes(value)) ?? choosable[0] : undefined;
  return (
    <div
      className="ui-chips"
      role={single ? 'radiogroup' : label ? 'group' : undefined}
      aria-label={label}
      onKeyDown={single ? (event) => moveRadio(event, choosable, current, onToggle) : undefined}
    >
      {options.map((value) => {
        const on = selected.includes(value);
        const disabled = locked.has(value);
        return (
          <button
            key={value}
            type="button"
            role={single ? 'radio' : undefined}
            aria-checked={single && !disabled ? on : undefined}
            aria-pressed={single || disabled ? undefined : on}
            aria-disabled={disabled || undefined}
            disabled={disabled}
            tabIndex={disabled ? -1 : single ? (value === current ? 0 : -1) : undefined}
            onClick={() => { if (!disabled) onToggle(value); }}
            className={cn('ui-chip', touch && 'ui-chip--touch', on && 'ui-chip--on', disabled && 'ui-chip--disabled')}
          >
            {renderLabel(value)}
            {on && !disabled && <Check size={13} />}
          </button>
        );
      })}
    </div>
  );
}

/**
 * iOS's "content unavailable" view: an empty list, a failed load, nothing matched. One
 * icon, one sentence-case title, one line of help and at most one action — so every page
 * says "nothing here" the same way instead of each drawing its own box.
 */
export function UiEmptyState({ icon, title, desc, action, className }: {
  icon?: React.ReactNode; title: React.ReactNode; desc?: React.ReactNode; action?: React.ReactNode; className?: string;
}) {
  return (
    <section className={cn('ui-card ui-empty', className)}>
      {icon && <div className="ui-empty-icon" aria-hidden="true">{icon}</div>}
      <h3 className="ui-empty-title">{title}</h3>
      {desc && <p className="ui-empty-desc">{desc}</p>}
      {action && <div className="ui-empty-action">{action}</div>}
    </section>
  );
}
