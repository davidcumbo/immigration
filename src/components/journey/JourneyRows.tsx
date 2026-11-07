import React from 'react';
import { Check, ChevronRight, Circle, CheckCircle2, Plus } from 'lucide-react';
import { cn } from '../../lib/utils';
import '../ui/listRows.css';
import './journey.css';

/** One line of a checklist: a circle that is filled once the item is done, the item and its note. */
export function ChecklistRow({ done, title, note, onToggle }: { done: boolean; title: string; note?: string; onToggle: () => void }) {
  const Mark = done ? CheckCircle2 : Circle;
  return (
    <button type="button" className="ui-list-row" aria-pressed={done} onClick={onToggle}>
      <Mark className={cn('ui-list-icon', done && 'ui-list-icon--accent')} aria-hidden="true" />
      <span className="ui-list-main">
        <span className={cn('ui-list-title', done && 'text-muted-foreground line-through')}>{title}</span>
        {note && <span className="ui-list-desc">{note}</span>}
      </span>
    </button>
  );
}

/** The last row of a list a member can add to: the way to add one more. */
export function AddRow({ label, onAdd, guide }: { label: string; onAdd: () => void; guide?: string }) {
  return (
    <button type="button" className="ui-list-row" onClick={onAdd} data-guide={guide}>
      <Plus className="ui-list-icon ui-list-icon--accent" aria-hidden="true" />
      <span className="ui-list-main ui-list-title text-accent">{label}</span>
    </button>
  );
}

type RowIcon = React.ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }>;

/** A row of a tool's list, as Settings draws one: icon, label (and a note), a quiet value, and the screen it opens. */
export function TopicRow({ icon: Icon, label, note, value, onOpen, guide }: { icon: RowIcon; label: string; note?: string; value?: string; onOpen: () => void; guide?: string }) {
  return (
    <button type="button" className="ui-list-row" onClick={onOpen} data-guide={guide}>
      <Icon className="ui-list-icon" aria-hidden />
      <span className="ui-list-main">
        <span className="ui-list-title">{label}</span>
        {note && <span className="ui-list-desc">{note}</span>}
      </span>
      {value !== undefined && value !== '' && <span className="ui-list-value ui-list-value--quiet">{value}</span>}
      <ChevronRight className="ui-list-chevron" aria-hidden="true" />
    </button>
  );
}

/** A figure of a list that opens nothing: its label on the left and the value on the right. */
export function ValueRow({ label, value, accent = false }: { label: string; value: React.ReactNode; accent?: boolean }) {
  return (
    <div className="ui-list-row">
      <span className="ui-list-main ui-list-title">{label}</span>
      <span className={cn('ui-list-value', accent && 'text-accent')}>{value}</span>
    </div>
  );
}

/** One choice of a dialog's list: the option, with a check on the chosen one (never a tint). */
export function ChoiceRow({ icon: Icon, label, chosen, disabled = false, title, onChoose }: { icon: RowIcon; label: string; chosen: boolean; disabled?: boolean; title?: string; onChoose: () => void }) {
  return (
    <button type="button" className="ui-list-row disabled:opacity-35" aria-pressed={chosen} disabled={disabled} title={title} onClick={onChoose}>
      <Icon className="ui-list-icon" aria-hidden />
      <span className="ui-list-main ui-list-title">{label}</span>
      {chosen && <Check className="ui-list-icon ui-list-icon--accent" aria-hidden="true" />}
    </button>
  );
}
