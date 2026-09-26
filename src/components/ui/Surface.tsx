import React from 'react';
import { Check } from 'lucide-react';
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

export function UiSegmented<T extends string>({ options, value, onChange, renderLabel, className }: {
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  renderLabel: (value: T) => React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('ui-segmented', className)} role="tablist">
      {options.map((option) => (
        <button
          key={option}
          type="button"
          role="tab"
          aria-selected={value === option}
          onClick={() => onChange(option)}
        >
          {renderLabel(option)}
        </button>
      ))}
    </div>
  );
}

export function UiChips({ options, selected, onToggle, renderLabel }: {
  options: string[];
  selected: string[];
  onToggle: (value: string) => void;
  renderLabel: (value: string) => string;
}) {
  return (
    <div className="ui-chips">
      {options.map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={selected.includes(value)}
          onClick={() => onToggle(value)}
          className={cn('ui-chip', selected.includes(value) && 'ui-chip--on')}
        >
          {renderLabel(value)}
          {selected.includes(value) && <Check size={13} />}
        </button>
      ))}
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
