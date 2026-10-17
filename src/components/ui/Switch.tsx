import React from 'react';
import { cn } from '../../lib/utils';

/**
 * The platform's on/off switch. It is a real `role="switch"` button, so a screen reader announces
 * the label and the state and the keyboard toggles it like any button. The track and knob keep the
 * shape the settings screens already drew (48 × 24, a white knob), so converting a screen does not
 * move it. A screen that also shows the state in words renders the words beside it.
 */
export function Switch({ checked, onChange, label, disabled = false }: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn('relative h-6 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50', checked ? 'bg-accent' : 'bg-border')}
    >
      <span
        aria-hidden="true"
        className={cn('absolute top-1 h-4 w-4 rounded-full bg-white transition-all', checked ? 'left-7' : 'left-1')}
      />
    </button>
  );
}
